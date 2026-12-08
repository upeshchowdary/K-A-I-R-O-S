"""PostgreSQL F11 scheme screenings, append-only and owner-only (RLS).

Loaded documents are re-hashed, so an edited row fails closed instead of being shown.
"""

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.application.schemes import ScreeningRecord
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError


class StoredScreeningCorrupt(RuntimeError):
    """A stored screening no longer matches its hash."""


@dataclass(frozen=True)
class StoredScreening:
    record: ScreeningRecord
    farm_id: UUID
    actor_id: UUID
    request_sha256: str


_COLUMNS = "farm_id,document,document_sha256,actor_membership_id,request_sha256"


def _row(r: Any) -> StoredScreening:
    m = r._mapping
    if canonical_hash(m["document"]) != m["document_sha256"]:
        raise StoredScreeningCorrupt("Stored screening failed integrity check")
    return StoredScreening(
        record=ScreeningRecord.model_validate_json(canonical_json(m["document"])),
        farm_id=m["farm_id"],
        actor_id=m["actor_membership_id"],
        request_sha256=m["request_sha256"],
    )


async def by_idempotency(db: AsyncSession, key: str) -> StoredScreening | None:
    r = (
        await db.execute(
            text(f"SELECT {_COLUMNS} FROM fm.eligibility_checks WHERE idempotency_key=:k"),
            {"k": key},
        )
    ).first()
    return None if r is None else _row(r)


async def get(db: AsyncSession, check_id: UUID) -> StoredScreening | None:
    r = (
        await db.execute(
            text(f"SELECT {_COLUMNS} FROM fm.eligibility_checks WHERE id=:i"), {"i": check_id}
        )
    ).first()
    return None if r is None else _row(r)


async def insert(
    db: AsyncSession,
    *,
    tenant: UUID,
    farm: UUID,
    consent_id: UUID,
    record: ScreeningRecord,
    actor: UUID,
    request_sha256: str,
    idempotency_key: str,
) -> None:
    document = record.model_dump(mode="json")
    try:
        async with db.begin_nested():
            await _insert(
                db,
                tenant,
                farm,
                consent_id,
                record,
                document,
                actor,
                request_sha256,
                idempotency_key,
            )
    except IntegrityError:  # a concurrent retry under the same key landed first
        raise AppError(
            code="WRITE_CONFLICT",
            message="Another write landed first; retry",
            status_code=409,
            retryable=True,
        ) from None


async def _insert(
    db: AsyncSession,
    tenant: UUID,
    farm: UUID,
    consent_id: UUID,
    record: ScreeningRecord,
    document: dict[str, Any],
    actor: UUID,
    request_sha256: str,
    idempotency_key: str,
) -> None:
    await db.execute(
        text("""INSERT INTO fm.eligibility_checks(tenant_id,id,farm_id,consent_id,scheme_id,
        created_at,document,document_sha256,request_sha256,idempotency_key,actor_membership_id)
        VALUES (:t,:i,:f,:c,:s,:at,CAST(:doc AS jsonb),:sha,:req,:idem,:actor)"""),
        dict(
            t=tenant,
            i=UUID(record.check_id),
            f=farm,
            c=consent_id,
            s=record.scheme_id,
            at=record.checked_at,
            doc=canonical_json(document),
            sha=canonical_hash(document),
            req=request_sha256,
            idem=idempotency_key,
            actor=actor,
        ),
    )
