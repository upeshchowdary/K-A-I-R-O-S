"""Source ingestion use case (MASTER_SPEC §6.2): lease → fetch → raw snapshot → validate → publish.

Publication, revisions, quality report, quarantine rows and the cache-invalidation event commit
in one transaction, so a partial or failed run never becomes a visible partition. No transaction
is held across the network fetch.
"""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Literal, Protocol
from uuid import UUID, uuid4

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_json
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.batch import (
    BatchPlan,
    CanonicalRecord,
    FetchErrorKind,
    Normalizer,
    ParsedTable,
    PartitionKey,
    RawPayload,
    SourceFetchError,
    evaluate_batch,
    freshness,
)
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.infrastructure.providers.http import FetchPolicy, FetchRequest, Validators, fetch
from farmmargin.infrastructure.providers.raw_store import RawStore

RunStatus = Literal[
    "PUBLISHED", "UNCHANGED", "NOT_MODIFIED", "NO_DATA", "QUARANTINED", "FAILED", "RUNNING",
]  # fmt: skip
SummaryStatus = RunStatus | Literal["DISABLED", "LEASE_HELD", "LEASE_LOST", "MANIFEST_CHANGED"]


class SourceAdapter(Protocol):
    @property
    def manifest(self) -> SourceManifest: ...

    def request(self, key: PartitionKey) -> FetchRequest: ...

    def parse(self, payload: RawPayload) -> ParsedTable: ...

    def normalizer(self, key: PartitionKey) -> Normalizer:
        """Row normalizer bound to the requested partition (rows outside it are rejected)."""
        ...


class RunSummary(StrictModel):
    run_key: str
    status: SummaryStatus
    replayed: bool = False
    attempt: int | None = None
    error_code: FetchErrorKind | None = None
    data_version: int | None = None
    inserted: int = 0
    revised: int = 0
    unchanged: int = 0
    quarantined: int = 0


class LeaseLost(Exception):
    pass


@asynccontextmanager
async def ingest_transaction(
    sessions: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    """Short transaction on the restricted ingestion login only."""
    async with sessions.begin() as session:
        restricted = await session.scalar(
            text("""SELECT current_user='farmmargin_ingest' AND session_user=current_user
               AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
               AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=pg_roles.oid)
            FROM pg_roles WHERE rolname=current_user""")
        )
        if restricted is not True:
            raise PermissionError("Restricted farmmargin_ingest login required")
        yield session


async def run_partition(
    sessions: async_sessionmaker[AsyncSession],
    adapter: SourceAdapter,
    key: PartitionKey,
    *,
    client: httpx.AsyncClient,
    store: RawStore,
    clock: Clock,
    allow_synthetic: bool,
    lease_seconds: int = 900,
    policy: FetchPolicy | None = None,
) -> RunSummary:
    manifest = adapter.manifest
    policy = policy or FetchPolicy()
    if key.source_id != manifest.source_id:
        raise ValueError("Partition key belongs to a different source")
    if policy.total_deadline_seconds >= lease_seconds:
        raise ValueError("Fetch deadline must end before the run lease expires")
    if not manifest.runnable(allow_synthetic=allow_synthetic):
        return RunSummary(run_key=key.run_key, status="DISABLED")
    request = None if hasattr(adapter, "fetch_payload") else adapter.request(key)
    across_versions = (
        request.conditional_get_across_versions
        if request is not None
        else bool(getattr(adapter, "conditional_get_across_versions", True))
    )
    token = uuid4()
    async with ingest_transaction(sessions) as db:
        claim = await _claim(db, manifest, key, token, clock.now_utc(), lease_seconds)
        if isinstance(claim, RunSummary):
            return claim
        run_id, attempt = claim
        validators = await _validators(db, key, manifest, across_versions=across_versions)
    summary = RunSummary(run_key=key.run_key, status="FAILED", attempt=attempt)
    try:
        if hasattr(adapter, "fetch_payload"):
            payload = await adapter.fetch_payload(
                client, key, clock=clock, previous=validators, policy=policy
            )
        else:
            assert request is not None
            payload = await fetch(
                client, manifest, request, clock=clock, previous=validators, policy=policy
            )
    except SourceFetchError as exc:
        return await _close(sessions, run_id, token, clock, summary, "FAILED", error=exc.kind)
    if payload.outcome != "CONTENT":
        status: RunStatus = "NOT_MODIFIED" if payload.outcome == "NOT_MODIFIED" else "NO_DATA"
        return await _close(sessions, run_id, token, clock, summary, status, payload=payload)
    storage_key = store.put(manifest.source_id, payload)  # content-addressed; safe to orphan
    plan, parse_error = await asyncio.to_thread(_evaluate, adapter, key, payload)
    try:
        async with ingest_transaction(sessions) as db:
            return await _publish(
                db,
                manifest,
                key,
                run_id,
                token,
                clock,
                summary,
                payload,
                storage_key,
                plan,
                parse_error=parse_error,
            )
    except LeaseLost:
        return summary.model_copy(update={"status": "LEASE_LOST"})


def _evaluate(
    adapter: SourceAdapter, key: PartitionKey, payload: RawPayload
) -> tuple[BatchPlan | None, FetchErrorKind | None]:
    try:
        table = adapter.parse(payload)
    except SourceFetchError as exc:
        return None, exc.kind  # unparseable or rejected body: quarantined, never published
    return evaluate_batch(
        adapter.manifest, table, adapter.normalizer(key), payload.fetched_at
    ), None


async def _claim(
    db: AsyncSession,
    manifest: SourceManifest,
    key: PartitionKey,
    token: UUID,
    now: datetime,
    lease: int,
) -> tuple[UUID, int] | RunSummary:
    args = dict(
        s=key.source_id, p=key.partition, v=key.requested_version, m=manifest.sha256,
        st=manifest.status, lic=manifest.license_ref, tok=token, now=now,
        until=now + timedelta(seconds=lease),
    )  # fmt: skip
    await db.execute(
        text("""INSERT INTO fm.source_manifests(source_id,manifest_sha256,status,license_ref,recorded_at)
        VALUES (:s,:m,:st,:lic,:now) ON CONFLICT DO NOTHING"""),
        args,
    )
    row = (
        await db.execute(
            text("""INSERT INTO fm.ingestion_runs(source_id,partition,requested_version,manifest_sha256,
                status,attempt,lease_token,lease_until,started_at)
            VALUES (:s,:p,:v,:m,'RUNNING',1,:tok,:until,:now)
            ON CONFLICT (source_id,partition,requested_version) DO UPDATE SET status='RUNNING',
                attempt=fm.ingestion_runs.attempt+1, lease_token=EXCLUDED.lease_token,
                lease_until=EXCLUDED.lease_until, error_code=NULL, finished_at=NULL
            WHERE fm.ingestion_runs.manifest_sha256=EXCLUDED.manifest_sha256
              AND (fm.ingestion_runs.status='FAILED'
                   OR (fm.ingestion_runs.status='RUNNING' AND fm.ingestion_runs.lease_until<:now))
            RETURNING id, attempt"""),
            args,
        )
    ).first()
    if row is not None:
        return row.id, row.attempt
    existing = (
        await db.execute(
            text("""SELECT r.status, r.attempt, r.manifest_sha256, r.error_code, p.data_version
            FROM fm.ingestion_runs r LEFT JOIN fm.source_partitions p ON p.run_id=r.id
            WHERE r.source_id=:s AND r.partition=:p AND r.requested_version=:v"""),
            args,
        )
    ).one()
    status: SummaryStatus = existing.status
    if existing.manifest_sha256 != manifest.sha256:
        status = "MANIFEST_CHANGED"
    elif existing.status == "RUNNING":
        status = "LEASE_HELD"
    return RunSummary(
        run_key=key.run_key, status=status, replayed=True, attempt=existing.attempt,
        error_code=existing.error_code, data_version=existing.data_version,
    )  # fmt: skip


async def _validators(
    db: AsyncSession, key: PartitionKey, manifest: SourceManifest, *, across_versions: bool
) -> Validators | None:
    """Conditional-GET validators from the last matching fetch that reached canonical data."""
    version_clause = "" if across_versions else "AND requested_version=:v"
    row = (
        await db.execute(
            text(f"""SELECT etag, last_modified FROM fm.ingestion_runs
            WHERE source_id=:s AND partition=:p AND manifest_sha256=:m {version_clause}
              AND status IN ('PUBLISHED','UNCHANGED','NOT_MODIFIED')
            ORDER BY finished_at DESC LIMIT 1"""),
            dict(s=key.source_id, p=key.partition, v=key.requested_version, m=manifest.sha256),
        )
    ).first()
    if row is None or (row.etag is None and row.last_modified is None):
        return None
    return Validators(etag=row.etag, last_modified=row.last_modified)


async def _own(db: AsyncSession, run_id: UUID, token: UUID, now: datetime) -> None:
    owned = await db.scalar(
        text("""SELECT true FROM fm.ingestion_runs WHERE id=:id AND lease_token=:tok
            AND status='RUNNING' AND lease_until>=:now FOR UPDATE"""),
        dict(id=run_id, tok=token, now=now),
    )
    if owned is not True:
        raise LeaseLost


async def _finish(
    db: AsyncSession, run_id: UUID, now: datetime, status: RunStatus, *,
    error: FetchErrorKind | None = None, payload: RawPayload | None = None, artifact: UUID | None = None,
) -> None:  # fmt: skip
    await db.execute(
        text("""UPDATE fm.ingestion_runs SET status=:st, error_code=:err, lease_token=NULL,
            lease_until=NULL, finished_at=:now, raw_artifact_id=:art, fetched_at=:fa, etag=:etag,
            last_modified=:lm WHERE id=:id"""),
        dict(
            id=run_id, st=status, err=error, now=now, art=artifact,
            fa=payload.fetched_at if payload else None,
            etag=payload.etag if payload else None,
            lm=payload.last_modified if payload else None,
        ),
    )  # fmt: skip


async def _close(
    sessions: async_sessionmaker[AsyncSession], run_id: UUID, token: UUID, clock: Clock,
    summary: RunSummary, status: RunStatus, *, error: FetchErrorKind | None = None,
    payload: RawPayload | None = None,
) -> RunSummary:  # fmt: skip
    try:
        async with ingest_transaction(sessions) as db:
            now = clock.now_utc()
            await _own(db, run_id, token, now)
            if status == "NO_DATA":
                await _report(db, run_id, now, "NO_DATA", None, (0,) * 8, (), {}, None, "UNKNOWN")
            await _finish(db, run_id, now, status, error=error, payload=payload)
    except LeaseLost:
        return summary.model_copy(update={"status": "LEASE_LOST"})
    return summary.model_copy(update={"status": status, "error_code": error})


async def _report(
    db: AsyncSession, run_id: UUID, now: datetime, outcome: str, reason: str | None,
    counts: tuple[int, ...], drift: tuple[str, ...], missing: dict[str, int],
    latest: datetime | None, fresh: str,
) -> None:  # fmt: skip
    names = (
        "rows_total",
        "accepted",
        "quarantined",
        "duplicates",
        "conflicts",
        "inserted",
        "revised",
        "unchanged",
    )
    await db.execute(
        text("""INSERT INTO fm.source_quality_reports(run_id,outcome,reason,rows_total,accepted,
            quarantined,duplicates,conflicts,inserted,revised,unchanged,drift,missing_by_field,
            latest_effective_at,freshness,created_at)
        VALUES (:id,:o,:r,:rows_total,:accepted,:quarantined,:duplicates,:conflicts,:inserted,
            :revised,:unchanged,:drift,CAST(:missing AS jsonb),:latest,:fresh,:now)"""),
        dict(
            id=run_id, o=outcome, r=reason, drift=list(drift), missing=json.dumps(missing),
            latest=latest, fresh=fresh, now=now, **dict(zip(names, counts, strict=True)),
        ),
    )  # fmt: skip


async def _publish(
    db: AsyncSession, manifest: SourceManifest, key: PartitionKey, run_id: UUID, token: UUID,
    clock: Clock, summary: RunSummary, payload: RawPayload, storage_key: str, plan: BatchPlan | None,
    *, parse_error: FetchErrorKind | None = None,
) -> RunSummary:  # fmt: skip
    now = clock.now_utc()
    await _own(db, run_id, token, now)
    source = manifest.source_id
    artifact = await db.scalar(
        text("""INSERT INTO fm.raw_source_artifacts(source_id,sha256,size_bytes,media_type,storage_key,
            first_fetched_at) VALUES (:s,:sha,:n,:mt,:k,:fa) ON CONFLICT (source_id,sha256) DO NOTHING
            RETURNING id"""),
        dict(s=source, sha=payload.sha256, n=len(payload.content), mt=payload.media_type,
             k=storage_key, fa=payload.fetched_at),
    )  # fmt: skip
    if artifact is None:
        artifact = await db.scalar(
            text("SELECT id FROM fm.raw_source_artifacts WHERE source_id=:s AND sha256=:sha"),
            dict(s=source, sha=payload.sha256),
        )
    # Serialize revision numbering per source across concurrent partitions.
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"fm.source:{source}"}
    )
    if plan is None:
        await _report(
            db, run_id, now, "QUARANTINED", "UNPARSEABLE", (0,) * 8, (), {}, None, "UNKNOWN"
        )
        await _finish(db, run_id, now, "QUARANTINED", payload=payload, artifact=artifact)
        return summary.model_copy(update={"status": "QUARANTINED", "error_code": parse_error})
    if plan.rejections:
        await db.execute(
            text("""INSERT INTO fm.source_quarantine(run_id,row_number,reason,natural_key,raw_row)
                VALUES (:id,:n,:r,:k,:raw)"""),
            [
                dict(id=run_id, n=r.row_number, r=r.reason, raw=list(r.raw),
                     k=canonical_json(list(r.natural_key)) if r.natural_key is not None else None)
                for r in plan.rejections
            ],
        )  # fmt: skip
    fresh = freshness(plan.latest_effective_at, now, manifest.stale_after_seconds)
    missing = dict(plan.missing_by_field)
    base = (
        plan.rows_total,
        len(plan.records),
        len(plan.rejections),
        plan.duplicates,
        plan.conflicts,
    )
    if plan.status != "PUBLISHABLE":
        status: RunStatus = "QUARANTINED" if plan.status == "QUARANTINED" else "NO_DATA"
        await _report(db, run_id, now, plan.status, plan.reason, (base[0], 0, *base[2:], 0, 0, 0),
                      plan.drift, missing, None, "UNKNOWN")  # fmt: skip
        await _finish(db, run_id, now, status, payload=payload, artifact=artifact)
        return summary.model_copy(update={"status": status, "quarantined": len(plan.rejections)})
    keyed = {canonical_json(list(r.natural_key)): r for r in plan.records}
    latest = {
        row.natural_key: (row.revision, row.content_sha256)
        for row in await db.execute(
            text("""SELECT DISTINCT ON (natural_key) natural_key, revision, content_sha256
                FROM fm.source_record_revisions WHERE source_id=:s AND natural_key=ANY(:keys)
                ORDER BY natural_key, revision DESC"""),
            dict(s=source, keys=list(keyed)),
        )
    }
    changes = [
        (k, r, latest.get(k, (0, ""))[0] + 1)
        for k, r in keyed.items()
        if latest.get(k, (0, ""))[1] != r.content_sha256
    ]
    inserted = sum(1 for _, _, rev in changes if rev == 1)
    revised = len(changes) - inserted
    unchanged = len(keyed) - len(changes)
    data_version = None
    if changes:
        data_version = await db.scalar(
            text("""SELECT COALESCE(MAX(data_version),0)+1 FROM fm.source_partitions
                WHERE source_id=:s AND partition=:p"""),
            dict(s=source, p=key.partition),
        )
        partition_id = await db.scalar(
            text("""INSERT INTO fm.source_partitions(run_id,source_id,partition,data_version,
                raw_artifact_id,available_at) VALUES (:id,:s,:p,:dv,:art,:now) RETURNING id"""),
            dict(id=run_id, s=source, p=key.partition, dv=data_version, art=artifact, now=now),
        )
        await db.execute(
            text("""INSERT INTO fm.source_record_revisions(source_id,natural_key,revision,content_sha256,
                partition_id,effective_at,source_published_at,source_updated_at,available_at,record)
            VALUES (:s,:k,:rev,:sha,:pid,:eff,:pub,:upd,:now,CAST(:rec AS jsonb))"""),
            [
                dict(s=source, k=k, rev=rev, sha=r.content_sha256, pid=partition_id,
                     eff=r.effective_at, pub=r.source_published_at, upd=r.source_updated_at,
                     now=max(now, payload.fetched_at, r.source_published_at or now,
                             r.source_updated_at or now), rec=_record_json(r))
                for k, r, rev in changes
            ],
        )  # fmt: skip
        await db.execute(
            text("""INSERT INTO fm.source_events(source_id,partition_id,kind,created_at)
                VALUES (:s,:pid,'PARTITION_PUBLISHED',:now)"""),
            dict(s=source, pid=partition_id, now=now),
        )
    status = "PUBLISHED" if changes else "UNCHANGED"
    await _report(db, run_id, now, "PUBLISHABLE", None, (*base, inserted, revised, unchanged),
                  (), missing, plan.latest_effective_at, fresh)  # fmt: skip
    await _finish(db, run_id, now, status, payload=payload, artifact=artifact)
    return summary.model_copy(
        update=dict(
            status=status,
            data_version=data_version,
            inserted=inserted,
            revised=revised,
            unchanged=unchanged,
            quarantined=len(plan.rejections),
        )
    )


def _record_json(record: CanonicalRecord) -> str:
    return canonical_json(
        {
            "natural_key": list(record.natural_key),
            "values": dict(record.values),
            "missing": dict(record.missing),
            "reported": [list(pair) for pair in record.reported],
        }
    )
