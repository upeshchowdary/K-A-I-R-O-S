"""F03 supplier quotes the farmer recorded, and frozen comparisons (no order, no supplier contact).

- `POST /quotes`: the farm owner records what a shop quoted, refused or withdrew, under a margin
  analysis consent that covers expenses (a quote is a prospective expense).
- `GET /quotes/{id}`: the owner reads it back.
- `POST /quotes/{id}/compare`: ranks the quote against the farm's other current quotes for the
  same product, total quantity and payment terms by delivered unit cost, and freezes the result.
  Quotes whose consent was revoked are not processed.
- `GET /quote-comparisons/{id}`: the frozen comparison, with whether it has expired.
- `POST /quotes/{id}/price-reviews?consent_id=`: the M05 review score of the quote's counter price
  against the tenant price pool (other people's quotes shared under opt-in `price_benchmark`),
  computed now and kept append-only as what was shown (`application/quote_review.py`). It needs the
  same expense consent as the quote itself (margin_analysis covering expenses) and the quote's own
  recording consent still active. "Needs review" is never a finding of fraud.
- `GET /quote-price-reviews/{id}`: that stored review.
Every POST needs an `Idempotency-Key`: a retry replays (200), another request under the key is 409.
"""

from datetime import datetime, timedelta
from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import AfterValidator, BaseModel, ConfigDict

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.application.farm_ledger import MARGIN
from farmmargin.application.purchase_check import PooledQuote
from farmmargin.application.quote_review import (
    QuoteNotReviewable,
    QuotePriceReview,
    review_quote,
)
from farmmargin.application.quotes import (
    QUOTE_LOOKBACK_DAYS,
    ComparisonRecord,
    QuoteIn,
    QuoteRejected,
    StoredQuoteView,
    build_quote,
    compare_for_anchor,
)
from farmmargin.application.reference_review import build_catalog
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError
from farmmargin.infrastructure import farm_store, quote_store, reference_store
from farmmargin.infrastructure.consent import permits_processing
from farmmargin.intelligence.ml.anomaly import AnomalyPolicy

router = APIRouter(prefix="/api/v1", tags=["quotes"])
BODY_LIMIT = 16_384
FIELDS = frozenset({"expenses"})


def _bounded(v: dict[str, Any]) -> dict[str, Any]:
    try:
        size = len(canonical_json(v))
    except (TypeError, ValueError):
        raise ValueError("Must be canonical JSON without floats") from None
    if size > BODY_LIMIT:
        raise ValueError("Too large")
    return v


class QuoteBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    farm_id: UUID
    consent_id: UUID
    quote: Annotated[dict[str, Any], AfterValidator(_bounded)]  # QuoteIn as JSON


class QuoteOut(BaseModel):
    farm_id: UUID
    record: StoredQuoteView
    expired: bool


class ComparisonOut(BaseModel):
    farm_id: UUID
    record: ComparisonRecord
    expired: bool


class PriceReviewOut(BaseModel):
    farm_id: UUID
    record: QuotePriceReview


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def _integrity() -> AppError:
    return AppError(
        code="REFERENCE_INTEGRITY", message="Stored record failed integrity check", status_code=500
    )


def _idempotency_conflict() -> AppError:
    return AppError(
        code="IDEMPOTENCY_CONFLICT",
        message="Idempotency-Key reused with a different request",
        status_code=409,
    )


def _no_consent() -> AppError:
    return AppError(
        code="CONSENT_REQUIRED", message="Active consent for this data required", status_code=403
    )


async def _permitted(ctx: Context, consent: UUID, farm: UUID) -> bool:
    for purpose in sorted(MARGIN):
        if await permits_processing(
            ctx.db, consent_id=consent, farm_id=farm, purpose=purpose, fields=FIELDS, version=1
        ):
            return True
    return False


def _quote_out(q: quote_store.StoredQuote, now: datetime) -> QuoteOut:
    until = q.view.quote.valid_until
    return QuoteOut(farm_id=q.farm_id, record=q.view, expired=until is None or now >= until)


def _farmer(ctx: Context) -> None:
    if ctx.member.role != "farmer":
        raise denied()


@router.post("/quotes", status_code=201)
async def record_quote(
    body: QuoteBody,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> QuoteOut:
    _farmer(ctx)
    try:
        stated = QuoteIn.model_validate_json(canonical_json(body.quote))
    except ValueError as exc:
        raise AppError(code="INVALID_QUOTE", message=str(exc)[:300], status_code=422) from None
    if await farm_store.owned_farm_name(ctx.db, body.farm_id, lock=False) is None:
        raise _missing()
    if not await _permitted(ctx, body.consent_id, body.farm_id):
        raise _no_consent()
    key = str(idempotency_key)
    request_sha = canonical_hash(body.model_dump(mode="json"))
    now = clock.now_utc()
    try:
        prior = await quote_store.quote_by_idempotency(ctx.db, key)
        if prior is not None:
            if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
                raise _idempotency_conflict()
            response.status_code = 200
            return _quote_out(prior, now)
        catalog = build_catalog(await reference_store.load(ctx.db, "CATALOG_PRODUCT"))
    except (quote_store.StoredQuoteCorrupt, reference_store.StoredReferenceCorrupt):
        raise _integrity() from None
    try:
        quote = build_quote(stated, catalog, str(uuid4()), now)
    except QuoteRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=422) from None
    view = StoredQuoteView(
        quote=quote, supplier_name=stated.supplier_name.strip(), fulfilment=stated.fulfilment
    )
    await quote_store.insert_quote(
        ctx.db,
        tenant=ctx.member.tenant_id,
        farm=body.farm_id,
        view=view,
        consent_id=body.consent_id,
        actor=ctx.member.membership_id,
        request_sha256=request_sha,
        idempotency_key=key,
    )
    out = QuoteOut(farm_id=body.farm_id, record=view, expired=False)
    await ctx.audit("QUOTE_RECORDED", out)
    return out


@router.get("/quotes/{quote_id}")
async def get_quote(
    quote_id: UUID, ctx: Authorized, clock: Annotated[Clock, Depends(get_clock)]
) -> QuoteOut:
    _farmer(ctx)
    try:
        q = await quote_store.get_quote(ctx.db, quote_id)
    except quote_store.StoredQuoteCorrupt:
        raise _integrity() from None
    if q is None:  # another farmer's quote is invisible (RLS)
        raise _missing()
    return _quote_out(q, clock.now_utc())


@router.post("/quotes/{quote_id}/compare", status_code=201)
async def compare_quote(
    quote_id: UUID,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> ComparisonOut:
    _farmer(ctx)
    key = str(idempotency_key)
    request_sha = canonical_hash({"quote_id": str(quote_id)})
    now = clock.now_utc()
    try:
        prior = await quote_store.comparison_by_idempotency(ctx.db, key)
        if prior is not None:
            if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
                raise _idempotency_conflict()
            response.status_code = 200
            return ComparisonOut(
                farm_id=prior.farm_id, record=prior.record, expired=now >= prior.record.expires_at
            )
        anchor = await quote_store.get_quote(ctx.db, quote_id)
        if anchor is None:
            raise _missing()
        if not await _permitted(ctx, anchor.consent_id, anchor.farm_id):
            raise _no_consent()
        since = now - timedelta(days=QUOTE_LOOKBACK_DAYS + 1)
        stored = await quote_store.quotes_since(
            ctx.db, anchor.farm_id, anchor.view.quote.product_id, since
        )
    except quote_store.StoredQuoteCorrupt:
        raise _integrity() from None
    active = {anchor.consent_id}
    for consent in {q.consent_id for q in stored} - active:
        if await _permitted(ctx, consent, anchor.farm_id):
            active.add(consent)
    usable = [q for q in stored if q.consent_id in active]  # a revoked consent is not processed
    try:
        record = compare_for_anchor(
            str(uuid4()),
            anchor.view.quote,
            [q.view.quote for q in usable],
            {q.view.quote.quote_id: q.sha256 for q in usable},
            now,
        )
    except QuoteRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=409) from None
    await quote_store.insert_comparison(
        ctx.db,
        tenant=ctx.member.tenant_id,
        farm=anchor.farm_id,
        record=record,
        actor=ctx.member.membership_id,
        request_sha256=request_sha,
        idempotency_key=key,
    )
    out = ComparisonOut(farm_id=anchor.farm_id, record=record, expired=False)
    await ctx.audit("QUOTES_COMPARED", out)
    return out


@router.get("/quote-comparisons/{comparison_id}")
async def get_comparison(
    comparison_id: UUID, ctx: Authorized, clock: Annotated[Clock, Depends(get_clock)]
) -> ComparisonOut:
    _farmer(ctx)
    try:
        c = await quote_store.get_comparison(ctx.db, comparison_id)
    except quote_store.StoredQuoteCorrupt:
        raise _integrity() from None
    if c is None:
        raise _missing()
    return ComparisonOut(
        farm_id=c.farm_id, record=c.record, expired=clock.now_utc() >= c.record.expires_at
    )


@router.post("/quotes/{quote_id}/price-reviews", status_code=201)
async def review_quote_price(
    quote_id: UUID,
    consent_id: Annotated[UUID, Query()],
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> PriceReviewOut:
    _farmer(ctx)
    try:
        anchor = await quote_store.get_quote(ctx.db, quote_id)
    except quote_store.StoredQuoteCorrupt:
        raise _integrity() from None
    if anchor is None:  # another farmer's quote is invisible (RLS)
        raise _missing()
    if not await _permitted(ctx, consent_id, anchor.farm_id) or not await _permitted(
        ctx, anchor.consent_id, anchor.farm_id
    ):
        raise _no_consent()  # a quote whose consent was revoked is not processed
    key = str(idempotency_key)
    request_sha = canonical_hash({"quote_id": str(quote_id), "consent_id": str(consent_id)})
    now = clock.now_utc()
    policy = AnomalyPolicy()
    try:
        prior = await quote_store.price_review_by_idempotency(ctx.db, key)
        if prior is not None:
            if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
                raise _idempotency_conflict()
            response.status_code = 200
            return PriceReviewOut(farm_id=prior.farm_id, record=prior.record)
        catalog = build_catalog(await reference_store.load(ctx.db, "CATALOG_PRODUCT"))
        quote = anchor.view.quote
        since = quote.received_at - timedelta(days=policy.window_days)
        pool = await quote_store.pooled_quotes(ctx.db, quote.product_id, since)
    except (quote_store.StoredQuoteCorrupt, reference_store.StoredReferenceCorrupt):
        raise _integrity() from None
    if len(pool) >= quote_store.POOL_LIMIT:  # older comparable quotes may be cut off
        raise AppError(
            code="PRICE_POOL_INCOMPLETE",
            message="Too many pooled quotes to review this price completely",
            status_code=503,
        )
    try:
        record = review_quote(
            str(uuid4()),
            quote,
            anchor.sha256,
            [PooledQuote(contributor=c, quote=v.quote) for c, v in pool],
            catalog,
            now,
            policy,
        )
    except QuoteNotReviewable as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=409) from None
    await quote_store.insert_price_review(
        ctx.db,
        tenant=ctx.member.tenant_id,
        farm=anchor.farm_id,
        record=record,
        consent_id=consent_id,
        actor=ctx.member.membership_id,
        request_sha256=request_sha,
        idempotency_key=key,
    )
    out = PriceReviewOut(farm_id=anchor.farm_id, record=record)
    await ctx.audit("QUOTE_PRICE_REVIEWED", out)
    return out


@router.get("/quote-price-reviews/{review_id}")
async def get_price_review(review_id: UUID, ctx: Authorized) -> PriceReviewOut:
    _farmer(ctx)
    try:
        r = await quote_store.get_price_review(ctx.db, review_id)
    except quote_store.StoredQuoteCorrupt:
        raise _integrity() from None
    if r is None:
        raise _missing()
    return PriceReviewOut(farm_id=r.farm_id, record=r.record)
