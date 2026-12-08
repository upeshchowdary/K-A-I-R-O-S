"""PostgreSQL reference review log (F03 catalog and label rules), tenant-scoped by RLS.

Writers take a per-tenant, per-kind advisory lock, because a review is validated against the whole
live set (GTIN and registration uniqueness, label window overlap). Loaded rows are re-hashed, so an
edited document fails closed instead of reaching a purchase check.
"""

from dataclasses import dataclass
from datetime import UTC
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.application.reference_review import ReferenceRow, RefKind, document_sha256
from farmmargin.core.contracts import canonical_json
from farmmargin.core.errors import AppError


class StoredReferenceCorrupt(RuntimeError):
    """A stored reference document no longer matches its hash."""


@dataclass(frozen=True)
class StoredRevision:
    row: ReferenceRow
    request_sha256: str


async def lock_kind(db: AsyncSession, tenant: UUID, kind: RefKind) -> None:
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"fm.reference_revisions:{tenant}:{kind}"},
    )


def _row(r: Any) -> ReferenceRow:
    m = r._mapping
    if document_sha256(m["document"]) != m["document_sha256"]:
        raise StoredReferenceCorrupt("Reference document failed integrity check")
    return ReferenceRow(
        kind=m["kind"],
        ref_key=m["ref_key"],
        revision=m["revision"],
        action=m["action"],
        reviews_revision=m["reviews_revision"],
        document=m["document"],
        actor_id=str(m["actor_membership_id"]),
        recorded_at=m["recorded_at"].astimezone(UTC),
    )


_COLUMNS = """kind,ref_key,revision,action,reviews_revision,document,document_sha256,
    actor_membership_id,recorded_at,request_sha256"""


async def load(db: AsyncSession, kind: RefKind) -> list[ReferenceRow]:
    rows = await db.execute(
        text(
            f"SELECT {_COLUMNS} FROM fm.reference_revisions WHERE kind=:k ORDER BY ref_key,revision"
        ),
        {"k": kind},
    )
    return [_row(r) for r in rows]


async def by_idempotency(db: AsyncSession, key: str) -> StoredRevision | None:
    r = (
        await db.execute(
            text(f"SELECT {_COLUMNS} FROM fm.reference_revisions WHERE idempotency_key=:k"),
            {"k": key},
        )
    ).first()
    return None if r is None else StoredRevision(_row(r), str(r.request_sha256))


async def insert(
    db: AsyncSession, tenant: UUID, row: ReferenceRow, idempotency_key: str, request_sha256: str
) -> None:
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.reference_revisions(tenant_id,id,kind,ref_key,revision,
                action,reviews_revision,document,document_sha256,request_sha256,idempotency_key,
                actor_membership_id,recorded_at) VALUES (:t,gen_random_uuid(),:kind,:key,:rev,
                :action,:reviews,CAST(:doc AS jsonb),:sha,:req,:idem,:actor,:at)"""),
                dict(
                    t=tenant,
                    kind=row.kind,
                    key=row.ref_key,
                    rev=row.revision,
                    action=row.action,
                    reviews=row.reviews_revision,
                    doc=canonical_json(row.document),
                    sha=document_sha256(row.document),
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=UUID(row.actor_id),
                    at=row.recorded_at,
                ),
            )
    except IntegrityError:
        raise AppError(
            code="WRITE_CONFLICT",
            message="Another reference write landed first; reload and retry",
            status_code=409,
            retryable=True,
        ) from None
