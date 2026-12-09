"""P06 farm media retention job: record erasures for lapsed consent, then free stored bytes.

Runs as the schema owner (`farmmargin_owner`, as `fm.purge_expired_content`), because it needs a
cross-tenant view of media, consents and erasures (migration 021_media_retention). Two steps:

1. Erasures: lapsed, not yet erased media are recorded in `fm.farm_media_erasures`, a page per
   transaction (oldest first). The insert trigger re-checks the lapse and the reason. Two runs at
   once are safe: an erasure already recorded is skipped.
2. Objects: every entry of the media root is classified (links and names outside the
   `<sha[0:2]>/<sha>` layout are never touched). For each object the per-hash advisory lock is
   tried first; an upload of the same bytes holds that lock from before it writes the object until
   its row commits, so the job either sees that row (and keeps the object) or deletes the object
   before the upload writes it again. A held lock is counted as busy and retried on the next run.
   The reference count is a query over every farm, made after the lock is taken.

A dry run takes no lock, records nothing and deletes nothing; it reports what a full run would do.
The report carries counts only, never a media id, hash, path, farm or tenant identifier.
"""

import asyncio
from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from farmmargin.application.media_retention import (
    NO_REFS,
    POLICY_VERSION,
    ObjectCounts,
    ObjectRefs,
    RetentionReport,
    classify_object,
    is_aged,
    lapse_reason,
    validate_grace,
)
from farmmargin.core.clock import Clock
from farmmargin.infrastructure.media_store import object_lock_key
from farmmargin.infrastructure.object_store import (
    LocalContentStore,
    StoredEntry,
    UnsafeObjectPath,
)

MAX_BATCH = 1000


class RetentionRoleRequired(PermissionError):
    """The retention job must run as the schema owner (cross-tenant maintenance)."""


_LAPSED = text("""SELECT m.tenant_id, m.id, m.created_at, c.revoked_at, c.expires_at
    FROM fm.farm_media m JOIN fm.consents c ON c.tenant_id=m.tenant_id AND c.id=m.consent_id
    WHERE (c.revoked_at IS NOT NULL OR c.expires_at <= :now)
      AND NOT EXISTS (SELECT FROM fm.farm_media_erasures e
          WHERE e.tenant_id=m.tenant_id AND e.media_id=m.id)
      AND (m.created_at, m.tenant_id, m.id) > (:after_at, :after_tenant, :after_id)
    ORDER BY m.created_at, m.tenant_id, m.id
    LIMIT :batch""")

_ERASE = text("""INSERT INTO fm.farm_media_erasures(tenant_id,media_id,reason,job_run_id,
    policy_version) VALUES (:tenant,:media,:reason,:job,:policy)
    ON CONFLICT (tenant_id,media_id) DO NOTHING RETURNING reason""")

_REFS = text("""SELECT m.stored_sha256 AS sha,
        count(*) AS total,
        count(*) FILTER (WHERE e.media_id IS NULL) AS unerased,
        count(*) FILTER (WHERE e.media_id IS NULL AND c.revoked_at IS NULL
            AND c.expires_at > clock_timestamp()) AS live
    FROM fm.farm_media m
    JOIN fm.consents c ON c.tenant_id=m.tenant_id AND c.id=m.consent_id
    LEFT JOIN fm.farm_media_erasures e ON e.tenant_id=m.tenant_id AND e.media_id=m.id
    WHERE m.stored_sha256 IN :hashes
    GROUP BY m.stored_sha256""").bindparams(bindparam("hashes", expanding=True))

# Keyset start: before any real row (created_at is a real instant; UUIDs compare bytewise).
_START: tuple[datetime, UUID, UUID] = (
    datetime.fromisoformat("0001-01-01T00:00:00+00:00"),
    UUID(int=0),
    UUID(int=0),
)


async def assert_retention_role(db: AsyncSession) -> None:
    if not await db.scalar(text("SELECT current_user = 'farmmargin_owner'")):
        raise RetentionRoleRequired("Media retention must run as the schema owner")


async def _erase_lapsed(
    sessions: async_sessionmaker[AsyncSession],
    report: RetentionReport,
    *,
    job_run_id: UUID,
    batch: int,
) -> None:
    after = _START
    while True:
        async with sessions() as db, db.begin():
            await assert_retention_role(db)
            now: datetime = await db.scalar(text("SELECT clock_timestamp()"))
            rows = (
                await db.execute(
                    _LAPSED,
                    dict(
                        now=now,
                        after_at=after[0],
                        after_tenant=after[1],
                        after_id=after[2],
                        batch=batch,
                    ),
                )
            ).all()
            for row in rows:
                reason = lapse_reason(row.revoked_at, row.expires_at, now)
                if reason is None:  # the query only returns lapsed consent
                    raise RuntimeError("Lapsed media query returned an active consent")
                if report.dry_run:
                    report.erasures.add(reason)
                    continue
                recorded = await db.scalar(
                    _ERASE,
                    dict(
                        tenant=row.tenant_id,
                        media=row.id,
                        reason=reason,
                        job=job_run_id,
                        policy=POLICY_VERSION,
                    ),
                )
                if recorded is not None:  # None: another run recorded it first
                    report.erasures.add(reason)
        if len(rows) < batch:
            return
        last = rows[-1]
        after = (last.created_at, last.tenant_id, last.id)


async def _refs(db: AsyncSession, hashes: list[str]) -> dict[str, ObjectRefs]:
    if not hashes:
        return {}
    result = await db.execute(_REFS, {"hashes": hashes})
    return {r.sha: ObjectRefs(int(r.total), int(r.unerased), int(r.live)) for r in result}


async def _try_lock(db: AsyncSession, sha: str) -> bool:
    return bool(
        await db.scalar(
            text("SELECT pg_try_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": object_lock_key(sha)},
        )
    )


async def _delete(store: LocalContentStore, sha: str, counts: ObjectCounts, field: str) -> None:
    try:
        removed = await asyncio.to_thread(store.delete, sha)
    except UnsafeObjectPath:
        counts.refused += 1
        return
    if removed:
        setattr(counts, field, getattr(counts, field) + 1)
    else:
        counts.already_gone += 1


async def _sweep_objects(
    sessions: async_sessionmaker[AsyncSession],
    store: LocalContentStore,
    report: RetentionReport,
    *,
    now: datetime,
    grace: timedelta,
    batch: int,
) -> None:
    counts = report.objects
    entries: list[StoredEntry] = await asyncio.to_thread(lambda: list(store.scan()))
    objects: list[tuple[str, datetime]] = []
    for entry in entries:
        counts.scanned += 1
        if entry.kind == "IGNORED" or entry.modified_at is None:
            counts.ignored += 1
        elif entry.kind == "PARTIAL" and entry.partial is not None:
            await _sweep_partial(store, entry.partial, entry.modified_at, now, grace, report)
        elif entry.sha256 is not None:
            objects.append((entry.sha256, entry.modified_at))
    for start in range(0, len(objects), batch):
        chunk = objects[start : start + batch]
        async with sessions() as db, db.begin():
            await assert_retention_role(db)
            if report.dry_run:
                held = chunk
            else:  # the lock is taken before the count is read, and held while deleting
                held = [(sha, at) for sha, at in chunk if await _try_lock(db, sha)]
                counts.busy += len(chunk) - len(held)
            refs = await _refs(db, [sha for sha, _ in held])
            for sha, modified_at in held:
                action = classify_object(
                    refs.get(sha, NO_REFS), modified_at, now, grace, dry_run=report.dry_run
                )
                if action == "KEEP_REFERENCED":
                    counts.kept_referenced += 1
                elif action == "KEEP_YOUNG":
                    counts.kept_young += 1
                else:
                    field = "released" if action == "RELEASE" else "orphans_deleted"
                    if report.dry_run:
                        setattr(counts, field, getattr(counts, field) + 1)
                    else:
                        await _delete(store, sha, counts, field)


async def _sweep_partial(
    store: LocalContentStore,
    partial: tuple[str, str],
    modified_at: datetime,
    now: datetime,
    grace: timedelta,
    report: RetentionReport,
) -> None:
    counts = report.objects
    if not is_aged(modified_at, now, grace):
        counts.kept_young += 1
        return
    if report.dry_run:
        counts.partials_deleted += 1
        return
    try:
        removed = await asyncio.to_thread(store.delete_partial, *partial)
    except UnsafeObjectPath:
        counts.refused += 1
        return
    if removed:
        counts.partials_deleted += 1
    else:
        counts.already_gone += 1


async def run_media_retention(
    sessions: async_sessionmaker[AsyncSession],
    store: LocalContentStore,
    clock: Clock,
    *,
    job_run_id: UUID,
    grace: timedelta,
    dry_run: bool,
    batch: int = 500,
) -> RetentionReport:
    """One retention cycle: erasures first, then the object sweep. Safe to repeat."""
    if not 1 <= batch <= MAX_BATCH:
        raise ValueError(f"Batch must be between 1 and {MAX_BATCH}")
    validate_grace(grace)
    report = RetentionReport(dry_run=dry_run, grace_hours=int(grace.total_seconds() // 3600))
    await _erase_lapsed(sessions, report, job_run_id=job_run_id, batch=batch)
    await _sweep_objects(sessions, store, report, now=clock.now_utc(), grace=grace, batch=batch)
    return report
