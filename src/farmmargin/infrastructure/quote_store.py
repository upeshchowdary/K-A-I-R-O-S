"""PostgreSQL farmer-recorded quotes, frozen comparisons (F03) and M05 price reviews (migration
022_quote_price_reviews), append-only, owner-only (RLS).

Loaded documents are re-hashed, so an edited row fails closed instead of being ranked.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.application.quote_review import QuotePriceReview
from farmmargin.application.quotes import ComparisonRecord, StoredQuoteView
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError


class StoredQuoteCorrupt(RuntimeError):
    """A stored quote or comparison no longer matches its hash."""


@dataclass(frozen=True)
class StoredQuote:
    view: StoredQuoteView
    farm_id: UUID
    sha256: str
    consent_id: UUID
    actor_id: UUID
    request_sha256: str


@dataclass(frozen=True)
class StoredComparison:
    record: ComparisonRecord
    farm_id: UUID
    actor_id: UUID
    request_sha256: str


_QUOTE = "farm_id,consent_id,document,document_sha256,actor_membership_id,request_sha256"


def _checked(document: Any, sha: str) -> str:
    if canonical_hash(document) != sha:
        raise StoredQuoteCorrupt("Stored record failed integrity check")
    return canonical_json(document)


def _quote(r: Any) -> StoredQuote:
    m = r._mapping
    return StoredQuote(
        view=StoredQuoteView.model_validate_json(_checked(m["document"], m["document_sha256"])),
        farm_id=m["farm_id"],
        sha256=m["document_sha256"],
        consent_id=m["consent_id"],
        actor_id=m["actor_membership_id"],
        request_sha256=m["request_sha256"],
    )


def _comparison(r: Any) -> StoredComparison:
    m = r._mapping
    return StoredComparison(
        record=ComparisonRecord.model_validate_json(_checked(m["document"], m["document_sha256"])),
        farm_id=m["farm_id"],
        actor_id=m["actor_membership_id"],
        request_sha256=m["request_sha256"],
    )


async def get_quote(db: AsyncSession, quote_id: UUID) -> StoredQuote | None:
    r = (
        await db.execute(text(f"SELECT {_QUOTE} FROM fm.quotes WHERE id=:id"), {"id": quote_id})
    ).first()
    return None if r is None else _quote(r)


async def quote_by_idempotency(db: AsyncSession, key: str) -> StoredQuote | None:
    r = (
        await db.execute(
            text(f"SELECT {_QUOTE} FROM fm.quotes WHERE idempotency_key=:k"), {"k": key}
        )
    ).first()
    return None if r is None else _quote(r)


async def quotes_since(
    db: AsyncSession, farm: UUID, product_id: str, since: datetime, limit: int = 200
) -> list[StoredQuote]:
    rows = await db.execute(
        text(f"""SELECT {_QUOTE} FROM fm.quotes WHERE farm_id=:f AND product_id=:p
        AND received_at>=:since ORDER BY received_at DESC, recorded_at DESC LIMIT :n"""),
        {"f": farm, "p": product_id, "since": since, "n": limit},
    )
    return [_quote(r) for r in rows]


def _conflict() -> AppError:
    return AppError(
        code="WRITE_CONFLICT",
        message="Another request changed this record; reload and retry",
        status_code=409,
        retryable=True,
    )


async def insert_quote(
    db: AsyncSession,
    *,
    tenant: UUID,
    farm: UUID,
    view: StoredQuoteView,
    consent_id: UUID,
    actor: UUID,
    request_sha256: str,
    idempotency_key: str,
) -> None:
    doc = view.model_dump(mode="json")
    q = view.quote
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.quotes(tenant_id,id,farm_id,product_id,supplier_id,status,
                received_at,consent_id,recorded_at,document,document_sha256,request_sha256,
                idempotency_key,actor_membership_id) VALUES (:t,:id,:farm,:p,:s,:status,:recv,
                :consent,:rec,CAST(:doc AS jsonb),:sha,:req,:idem,:actor)"""),
                dict(
                    t=tenant,
                    id=UUID(q.quote_id),
                    farm=farm,
                    p=q.product_id,
                    s=q.supplier_id,
                    status=q.status,
                    recv=q.received_at,
                    consent=consent_id,
                    rec=q.recorded_at,
                    doc=canonical_json(doc),
                    sha=canonical_hash(doc),
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=actor,
                ),
            )
    except IntegrityError:
        raise _conflict() from None


_CMP = "farm_id,document,document_sha256,actor_membership_id,request_sha256"


async def get_comparison(db: AsyncSession, comparison_id: UUID) -> StoredComparison | None:
    r = (
        await db.execute(
            text(f"SELECT {_CMP} FROM fm.quote_comparisons WHERE id=:id"), {"id": comparison_id}
        )
    ).first()
    return None if r is None else _comparison(r)


async def comparison_by_idempotency(db: AsyncSession, key: str) -> StoredComparison | None:
    r = (
        await db.execute(
            text(f"SELECT {_CMP} FROM fm.quote_comparisons WHERE idempotency_key=:k"), {"k": key}
        )
    ).first()
    return None if r is None else _comparison(r)


async def insert_comparison(
    db: AsyncSession,
    *,
    tenant: UUID,
    farm: UUID,
    record: ComparisonRecord,
    actor: UUID,
    request_sha256: str,
    idempotency_key: str,
) -> None:
    doc = record.model_dump(mode="json")
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.quote_comparisons(tenant_id,id,farm_id,anchor_quote_id,
                created_at,expires_at,document,document_sha256,request_sha256,idempotency_key,
                actor_membership_id) VALUES (:t,:id,:farm,:anchor,:at,:exp,CAST(:doc AS jsonb),
                :sha,:req,:idem,:actor)"""),
                dict(
                    t=tenant,
                    id=UUID(record.comparison_id),
                    farm=farm,
                    anchor=UUID(record.anchor_quote_id),
                    at=record.comparison.as_of,
                    exp=record.expires_at,
                    doc=canonical_json(doc),
                    sha=canonical_hash(doc),
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=actor,
                ),
            )
    except IntegrityError:
        raise _conflict() from None


POOL_LIMIT = 2000  # fm.pooled_quotes returns at most this many rows, newest first


async def pooled_quotes(
    db: AsyncSession, product_id: str, since: datetime
) -> list[tuple[str, StoredQuoteView]]:
    """The tenant price pool (opt-in `price_benchmark` consent; see migration 016_price_pool)."""
    rows = await db.execute(
        text(
            "SELECT contributor,document,document_sha256 FROM fm.pooled_quotes(:p, CAST(:since AS timestamptz))"
        ),
        {"p": product_id, "since": since},
    )
    out = []
    for r in rows:
        m = r._mapping
        view = StoredQuoteView.model_validate_json(_checked(m["document"], m["document_sha256"]))
        out.append((m["contributor"], view))
    return out


@dataclass(frozen=True)
class StoredPriceReview:
    record: QuotePriceReview
    farm_id: UUID
    actor_id: UUID
    request_sha256: str


_REVIEW = "farm_id,document,document_sha256,actor_membership_id,request_sha256"


def _review(r: Any) -> StoredPriceReview:
    m = r._mapping
    return StoredPriceReview(
        record=QuotePriceReview.model_validate_json(_checked(m["document"], m["document_sha256"])),
        farm_id=m["farm_id"],
        actor_id=m["actor_membership_id"],
        request_sha256=m["request_sha256"],
    )


async def get_price_review(db: AsyncSession, review_id: UUID) -> StoredPriceReview | None:
    r = (
        await db.execute(
            text(f"SELECT {_REVIEW} FROM fm.quote_price_reviews WHERE id=:id"), {"id": review_id}
        )
    ).first()
    return None if r is None else _review(r)


async def price_review_by_idempotency(db: AsyncSession, key: str) -> StoredPriceReview | None:
    r = (
        await db.execute(
            text(f"SELECT {_REVIEW} FROM fm.quote_price_reviews WHERE idempotency_key=:k"),
            {"k": key},
        )
    ).first()
    return None if r is None else _review(r)


async def insert_price_review(
    db: AsyncSession,
    *,
    tenant: UUID,
    farm: UUID,
    record: QuotePriceReview,
    consent_id: UUID,
    actor: UUID,
    request_sha256: str,
    idempotency_key: str,
) -> None:
    doc = record.model_dump(mode="json")
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.quote_price_reviews(tenant_id,id,farm_id,quote_id,
                consent_id,status,created_at,document,document_sha256,request_sha256,
                idempotency_key,actor_membership_id) VALUES (:t,:id,:farm,:quote,:consent,
                :status,:at,CAST(:doc AS jsonb),:sha,:req,:idem,:actor)"""),
                dict(
                    t=tenant,
                    id=UUID(record.review_id),
                    farm=farm,
                    quote=UUID(record.quote_id),
                    consent=consent_id,
                    status=record.review.status,
                    at=record.reviewed_at,
                    doc=canonical_json(doc),
                    sha=canonical_hash(doc),
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=actor,
                ),
            )
    except IntegrityError:
        raise _conflict() from None
