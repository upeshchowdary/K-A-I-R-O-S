"""PostgreSQL input plan revisions and stock counts (F03 need inputs), append-only.

Plans are visible to the farm owner and to the tenant's agronomist reviewers; stock counts to the
owner only (RLS). Loaded documents are re-hashed, so an edited row fails closed.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.application.input_plan import ApprovedPlan, PlanDocument, StockCount
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError


class StoredPlanCorrupt(RuntimeError):
    """A stored plan or stock count no longer matches its hash."""


@dataclass(frozen=True)
class PlanRevision:
    revision_id: UUID
    farm_id: UUID
    season_id: UUID
    revision: int
    action: str
    document: PlanDocument
    reason: str | None
    consent_id: UUID
    actor_id: UUID
    request_sha256: str
    recorded_at: datetime


_PLAN = """id,farm_id,season_id,revision,action,document,document_sha256,reason,consent_id,
    actor_membership_id,request_sha256,recorded_at"""


def _checked(document: Any, sha: str) -> Any:
    if canonical_hash(document) != sha:
        raise StoredPlanCorrupt("Stored record failed integrity check")
    return document


def _plan(r: Any) -> PlanRevision:
    m = r._mapping
    doc = _checked(m["document"], m["document_sha256"])
    return PlanRevision(
        revision_id=m["id"],
        farm_id=m["farm_id"],
        season_id=m["season_id"],
        revision=m["revision"],
        action=m["action"],
        document=PlanDocument.model_validate_json(canonical_json(doc)),
        reason=m["reason"],
        consent_id=m["consent_id"],
        actor_id=m["actor_membership_id"],
        request_sha256=m["request_sha256"],
        recorded_at=m["recorded_at"].astimezone(UTC),
    )


async def lock_season(db: AsyncSession, season: UUID) -> None:
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"fm.input_plan_revisions:{season}"},
    )


async def revisions(db: AsyncSession, season: UUID, limit: int = 20) -> list[PlanRevision]:
    rows = await db.execute(
        text(f"""SELECT {_PLAN} FROM fm.input_plan_revisions WHERE season_id=:s
        ORDER BY revision DESC LIMIT :n"""),
        {"s": season, "n": limit},
    )
    return [_plan(r) for r in rows]


async def plan_by_idempotency(db: AsyncSession, key: str) -> PlanRevision | None:
    r = (
        await db.execute(
            text(f"SELECT {_PLAN} FROM fm.input_plan_revisions WHERE idempotency_key=:k"),
            {"k": key},
        )
    ).first()
    return None if r is None else _plan(r)


async def latest_approval(db: AsyncSession, season: UUID) -> PlanRevision | None:
    r = (
        await db.execute(
            text(f"""SELECT {_PLAN} FROM fm.input_plan_revisions WHERE season_id=:s
            AND action='APPROVE' ORDER BY revision DESC LIMIT 1"""),
            {"s": season},
        )
    ).first()
    return None if r is None else _plan(r)


async def same_person(db: AsyncSession, a: UUID, b: UUID) -> bool:
    """Two memberships of one user (e.g. farmer and reviewer roles) are one person."""
    return bool(
        await db.scalar(
            text("""SELECT x.user_id = y.user_id FROM fm.memberships x, fm.memberships y
            WHERE x.id=:a AND y.id=:b"""),
            {"a": a, "b": b},
        )
    )


async def approved_plans(db: AsyncSession, seasons: list[UUID]) -> dict[UUID, ApprovedPlan]:
    """Latest approval per season; a later pending proposal or rejection leaves it live."""
    rows = await db.execute(
        text(f"""SELECT DISTINCT ON (season_id) {_PLAN} FROM fm.input_plan_revisions
        WHERE season_id = ANY(:s) AND action='APPROVE' ORDER BY season_id, revision DESC"""),
        {"s": seasons},
    )
    out = {}
    for r in rows:
        p = _plan(r)
        out[p.season_id] = ApprovedPlan(
            season_id=str(p.season_id), revision=p.revision, document=p.document
        )
    return out


async def pending(db: AsyncSession, limit: int = 100) -> list[PlanRevision]:
    """Proposals that are still the latest revision of their season (awaiting review)."""
    rows = await db.execute(
        text(f"""SELECT {_PLAN} FROM fm.input_plan_revisions p WHERE action='PROPOSE'
        AND NOT EXISTS (SELECT FROM fm.input_plan_revisions n WHERE n.tenant_id=p.tenant_id
            AND n.season_id=p.season_id AND n.revision>p.revision)
        ORDER BY recorded_at LIMIT :n"""),
        {"n": limit},
    )
    return [_plan(r) for r in rows]


def _conflict() -> AppError:
    return AppError(
        code="WRITE_CONFLICT",
        message="Another request changed this record; reload and retry",
        status_code=409,
        retryable=True,
    )


async def insert_revision(
    db: AsyncSession,
    *,
    tenant: UUID,
    rev: PlanRevision,
    reviews: int | None,
    idempotency_key: str,
) -> None:
    doc = rev.document.model_dump(mode="json")
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.input_plan_revisions(tenant_id,id,farm_id,season_id,
                revision,action,reviews_revision,document,document_sha256,reason,consent_id,
                request_sha256,idempotency_key,actor_membership_id,recorded_at) VALUES (:t,:id,
                :farm,:season,:rev,:action,:reviews,CAST(:doc AS jsonb),:sha,:reason,:consent,
                :req,:idem,:actor,:at)"""),
                dict(
                    t=tenant,
                    id=rev.revision_id,
                    farm=rev.farm_id,
                    season=rev.season_id,
                    rev=rev.revision,
                    action=rev.action,
                    reviews=reviews,
                    doc=canonical_json(doc),
                    sha=canonical_hash(doc),
                    reason=rev.reason,
                    consent=rev.consent_id,
                    req=rev.request_sha256,
                    idem=idempotency_key,
                    actor=rev.actor_id,
                    at=rev.recorded_at,
                ),
            )
    except IntegrityError:
        raise _conflict() from None


@dataclass(frozen=True)
class StoredCount:
    count: StockCount
    farm_id: UUID
    actor_id: UUID
    request_sha256: str


_COUNT = "farm_id,document,document_sha256,actor_membership_id,request_sha256"


def _count(r: Any) -> StoredCount:
    m = r._mapping
    doc = _checked(m["document"], m["document_sha256"])
    return StoredCount(
        count=StockCount.model_validate_json(canonical_json(doc)),
        farm_id=m["farm_id"],
        actor_id=m["actor_membership_id"],
        request_sha256=m["request_sha256"],
    )


async def latest_count(db: AsyncSession, farm: UUID, product_id: str) -> StockCount | None:
    r = (
        await db.execute(
            text(f"""SELECT {_COUNT} FROM fm.stock_counts WHERE farm_id=:f AND product_id=:p
            ORDER BY counted_at DESC, id LIMIT 1"""),
            {"f": farm, "p": product_id},
        )
    ).first()
    return None if r is None else _count(r).count


async def count_by_idempotency(db: AsyncSession, key: str) -> StoredCount | None:
    r = (
        await db.execute(
            text(f"SELECT {_COUNT} FROM fm.stock_counts WHERE idempotency_key=:k"), {"k": key}
        )
    ).first()
    return None if r is None else _count(r)


async def insert_count(
    db: AsyncSession,
    *,
    tenant: UUID,
    farm: UUID,
    count: StockCount,
    consent_id: UUID,
    actor: UUID,
    request_sha256: str,
    idempotency_key: str,
) -> None:
    doc = count.model_dump(mode="json")
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.stock_counts(tenant_id,id,farm_id,product_id,document,
                document_sha256,consent_id,request_sha256,idempotency_key,actor_membership_id,
                counted_at) VALUES (:t,:id,:farm,:p,CAST(:doc AS jsonb),:sha,:consent,:req,:idem,
                :actor,:at)"""),
                dict(
                    t=tenant,
                    id=UUID(count.count_id),
                    farm=farm,
                    p=count.product_id,
                    doc=canonical_json(doc),
                    sha=canonical_hash(doc),
                    consent=consent_id,
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=actor,
                    at=count.counted_at,
                ),
            )
    except IntegrityError:
        raise _conflict() from None


async def checks_since(
    db: AsyncSession, farm: UUID, product_id: str, since: datetime
) -> tuple[str, ...]:
    """Purchase checks of this product after the count: a purchase may have followed each."""
    rows = await db.scalars(
        text("""SELECT id::text FROM fm.purchase_checks WHERE farm_id=:f
        AND outcome->>'product_id'=:p AND created_at>:since ORDER BY created_at, id"""),
        {"f": farm, "p": product_id, "since": since},
    )
    return tuple(rows)
