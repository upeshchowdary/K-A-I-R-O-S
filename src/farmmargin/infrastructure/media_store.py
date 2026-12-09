"""PostgreSQL farm media records (migration 020_farm_media: append-only, owner-only RLS; erasure
log in 021_media_retention).

Rows are visible only to the farm owner and only while the consent they were stored under is
active. A loaded record is re-hashed and re-validated, so an edited row fails closed.
"""

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.application.media import MediaRecord
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError


class StoredMediaCorrupt(RuntimeError):
    """A stored media record no longer matches its hash."""


@dataclass(frozen=True)
class StoredMedia:
    record: MediaRecord
    sha256: str
    actor_id: UUID
    consent_id: UUID
    request_sha256: str


_COLUMNS = "record,record_sha256,actor_membership_id,consent_id,request_sha256"


def _stored(m: Any) -> StoredMedia:
    if canonical_hash(m["record"]) != m["record_sha256"]:
        raise StoredMediaCorrupt("Media record failed integrity check")
    try:
        record = MediaRecord.model_validate_json(canonical_json(m["record"]))
    except ValueError:
        raise StoredMediaCorrupt("Media record failed validation") from None
    return StoredMedia(
        record=record,
        sha256=m["record_sha256"],
        actor_id=m["actor_membership_id"],
        consent_id=m["consent_id"],
        request_sha256=m["request_sha256"],
    )


async def _one(db: AsyncSession, where: str, args: dict[str, Any]) -> StoredMedia | None:
    r = (
        await db.execute(
            text(f"SELECT {_COLUMNS} FROM fm.farm_media WHERE {where} ORDER BY created_at, id"),
            args,
        )
    ).first()
    return None if r is None else _stored(r._mapping)


async def get(db: AsyncSession, media_id: UUID) -> StoredMedia | None:
    return await _one(db, "id=:v", {"v": media_id})


async def by_idempotency(db: AsyncSession, key: str) -> StoredMedia | None:
    return await _one(db, "idempotency_key=:v", {"v": key})


async def duplicate(
    db: AsyncSession, farm: UUID, original_sha256: str, stored_sha256: str
) -> StoredMedia | None:
    """The first visible record of this farm with the same upload or the same stored image."""
    return await _one(
        db,
        "farm_id=:f AND (original_sha256=:o OR stored_sha256=:s)",
        {"f": farm, "o": original_sha256, "s": stored_sha256},
    )


async def lock_farm(db: AsyncSession, farm: UUID) -> None:
    """Serialize media writes of one farm (duplicate check and insert are one step)."""
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"fm.farm_media:{farm}"},
    )


def object_lock_key(stored_sha256: str) -> str:
    """Advisory lock key shared by an upload writing an object and retention deleting it."""
    return f"fm.media_object:{stored_sha256}"


async def lock_object(db: AsyncSession, stored_sha256: str) -> None:
    """Hold the object's lock until commit: retention cannot delete it before the row is visible,
    and an object retention already deleted is written again by this upload."""
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": object_lock_key(stored_sha256)},
    )


async def insert(
    db: AsyncSession,
    *,
    tenant: UUID,
    actor: UUID,
    consent_id: UUID,
    record: MediaRecord,
    request_sha256: str,
    idempotency_key: str,
) -> str:
    doc = record.model_dump(mode="json")
    sha = canonical_hash(doc)
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.farm_media(tenant_id,id,farm_id,season_id,consent_id,kind,
                original_sha256,stored_sha256,stored_bytes,record,record_sha256,request_sha256,
                idempotency_key,actor_membership_id,created_at) VALUES (:t,:id,:farm,:season,
                :consent,:kind,:orig,:stored,:size,CAST(:doc AS jsonb),:sha,:req,:idem,:actor,:at)"""),
                dict(
                    t=tenant,
                    id=record.media_id,
                    farm=record.farm_id,
                    season=record.season_id,
                    consent=consent_id,
                    kind=record.kind,
                    orig=record.image.original_sha256,
                    stored=record.image.stored_sha256,
                    size=record.image.stored_bytes,
                    doc=canonical_json(doc),
                    sha=sha,
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=actor,
                    at=record.created_at,
                ),
            )
    except IntegrityError:
        raise AppError(
            code="WRITE_CONFLICT",
            message="This image or Idempotency-Key was just stored; retry",
            status_code=409,
            retryable=True,
        ) from None
    return sha
