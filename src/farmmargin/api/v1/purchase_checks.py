"""F03 purchase checks: `POST /purchase-checks`, `GET /purchase-checks/{id}`.

Farmer only, on a season of a farm they own, under a consent covering the crop. The budget part
also needs expense consent (margin_analysis), otherwise it is NOT_ASSESSED. The need part uses
the reviewed input plans of every active season of the farm and the latest stock count of the
identified product. The price part uses the tenant price pool (quotes shared under opt-in
`price_benchmark` consent) when the quoted total and payment terms are stated. Every POST needs an
`Idempotency-Key`: a retry replays the stored check (200), another request under the same key is a
409. The stored result is the answer given at that time; a later GET shows it with `expired` once
its validity has passed. No order, cart or ledger entry is ever created here.

With `quote_id`, the check is bound to one of this farm's recorded quotes: product, pack, count,
price and terms come from the stored quote (re-hashed on load), and another farm's quote is a 404.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, ConfigDict, field_validator

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.application.farm_ledger import MARGIN, RECORDS
from farmmargin.application.input_plan import NeedEvidence
from farmmargin.application.purchase_check import (
    PooledQuote,
    PurchaseCheckOutcome,
    PurchaseCheckRejected,
    PurchaseFacts,
    QuoteRef,
    facts_from_quote,
    run_check,
)
from farmmargin.application.reference_review import build_catalog, build_label_registry
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError
from farmmargin.domain.farm import ConsentGuard
from farmmargin.domain.procurement import CatalogProduct, PricePolicy, superseded_by
from farmmargin.infrastructure import (
    farm_store,
    input_plan_store,
    purchase_check_store,
    quote_store,
    reference_store,
)
from farmmargin.infrastructure.consent import permits_processing

router = APIRouter(prefix="/api/v1", tags=["purchase-checks"])
FACTS_LIMIT = 16_384


class PurchaseCheckIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    season_id: UUID
    consent_id: UUID
    quote_id: UUID | None = None
    facts: dict[str, Any]  # PurchaseFacts as JSON (decimals as strings, no floats)

    @field_validator("facts")
    @classmethod
    def bounded(cls, v: dict[str, Any]) -> dict[str, Any]:
        try:
            size = len(canonical_json(v))
        except (TypeError, ValueError):
            raise ValueError("Facts must be canonical JSON without floats") from None
        if size > FACTS_LIMIT:
            raise ValueError("Facts too large")
        return v


class PurchaseCheckOut(BaseModel):
    check_id: UUID
    farm_id: UUID
    season_id: UUID
    created_at: datetime
    expires_at: datetime
    expired: bool
    outcome: PurchaseCheckOutcome


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def _out(check: purchase_check_store.StoredCheck, now: datetime) -> PurchaseCheckOut:
    return PurchaseCheckOut(
        check_id=check.check_id,
        farm_id=check.farm_id,
        season_id=check.season_id,
        created_at=check.created_at,
        expires_at=check.expires_at,
        expired=now >= check.expires_at,
        outcome=PurchaseCheckOutcome.model_validate_json(canonical_json(check.outcome)),
    )


async def _permits(
    ctx: Context, consent_id: UUID, farm: UUID, purposes: frozenset[str], fields: frozenset[str]
) -> bool:
    for purpose in sorted(purposes):
        if await permits_processing(
            ctx.db, consent_id=consent_id, farm_id=farm, purpose=purpose, fields=fields, version=1
        ):
            return True
    return False


def _integrity() -> AppError:
    return AppError(
        code="REFERENCE_INTEGRITY", message="Stored record failed integrity check", status_code=500
    )


@dataclass(frozen=True)
class CheckInputs:
    facts: PurchaseFacts
    quote: quote_store.StoredQuote | None
    budget_consented: bool


async def check_inputs(
    ctx: Context, farm: UUID, consent_id: UUID, quote_id: UUID | None, stated: dict[str, Any]
) -> CheckInputs:
    """The facts to check (from the stored quote when named) under an active crop consent."""
    stored_quote = None
    if quote_id is not None:
        try:
            stored_quote = await quote_store.get_quote(ctx.db, quote_id)
        except quote_store.StoredQuoteCorrupt:
            raise _integrity() from None
        if stored_quote is None or stored_quote.farm_id != farm:
            raise _missing()  # another farm's quote is not disclosed
    try:
        facts = (
            PurchaseFacts.model_validate_json(canonical_json(stated))
            if stored_quote is None
            else facts_from_quote(stated, stored_quote.view.quote)
        )
    except PurchaseCheckRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=422) from None
    except ValueError as exc:
        raise AppError(
            code="INVALID_PURCHASE_FACTS", message=str(exc)[:300], status_code=422
        ) from None
    if not await _permits(ctx, consent_id, farm, RECORDS, frozenset({"crop"})):
        raise AppError(
            code="CONSENT_REQUIRED",
            message="Active consent for this data required",
            status_code=403,
        )
    budget = await _permits(ctx, consent_id, farm, MARGIN, frozenset({"expenses"}))
    return CheckInputs(facts=facts, quote=stored_quote, budget_consented=budget)


async def evaluate(
    ctx: Context,
    farm: UUID,
    farm_name: str,
    season_id: UUID,
    inputs: CheckInputs,
    now: datetime,
    *,
    rerun_of: UUID | None = None,
) -> tuple[PurchaseCheckOutcome, CatalogProduct | None]:
    """Run the check on the farm as it is now. `rerun_of` is a stored check being re-run: it is
    not counted as a purchase that may have followed the stock count."""
    facts = inputs.facts
    try:
        catalog = build_catalog(await reference_store.load(ctx.db, "CATALOG_PRODUCT"))
        labels = build_label_registry(await reference_store.load(ctx.db, "LABEL_RULE"))
    except reference_store.StoredReferenceCorrupt:
        raise _integrity() from None
    try:
        twin = await farm_store.load_twin(
            ctx.db,
            ctx.member.tenant_id,
            farm,
            farm_name,
            ConsentGuard(granted_purposes=frozenset()),
        )
    except farm_store.StoredLogCorrupt:
        raise AppError(
            code="LEDGER_INTEGRITY", message="Farm log failed integrity check", status_code=500
        ) from None
    snap = twin.snapshot(tenant_id=twin.tenant_id)
    identity = catalog.identify(facts.product)
    evidence = None
    pooled: list[PooledQuote] = []
    bound = None
    if inputs.quote is not None:
        q = inputs.quote.view.quote
        try:
            same_shop = await quote_store.quotes_since(ctx.db, farm, q.product_id, q.received_at)
        except quote_store.StoredQuoteCorrupt:
            raise _integrity() from None
        later = superseded_by(q, [s.view.quote for s in same_shop], now)
        bound = QuoteRef(quote=q, sha256=inputs.quote.sha256, superseded_by=later)
    if identity.status == "EXACT" and identity.product is not None:
        pid = identity.product.product_id
        active = [UUID(s) for s, st in snap.seasons.items() if st.status == "ACTIVE"]
        try:
            plans = await input_plan_store.approved_plans(ctx.db, active)
            count = await input_plan_store.latest_count(ctx.db, farm, pid)
            since = (
                await input_plan_store.checks_since(ctx.db, farm, pid, count.counted_at)
                if count is not None
                else ()
            )
            if facts.quoted_total_paise is not None and facts.payment is not None:
                pool_since = now - timedelta(days=PricePolicy().freshness_days + 1)
                pooled = [
                    PooledQuote(contributor=c, quote=v.quote)
                    for c, v in await quote_store.pooled_quotes(ctx.db, pid, pool_since)
                ]
        except (input_plan_store.StoredPlanCorrupt, quote_store.StoredQuoteCorrupt):
            raise _integrity() from None
        evidence = NeedEvidence(
            plans={str(s): plans.get(s) for s in active},
            count=count,
            checks_since_count=tuple(c for c in since if c != str(rerun_of)),
        )
    try:
        outcome = run_check(
            facts,
            snap,
            str(season_id),
            catalog,
            labels,
            now,
            budget_consented=inputs.budget_consented,
            need_evidence=evidence,
            pooled_quotes=pooled,
            quote=bound,
        )
    except PurchaseCheckRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=422) from None
    except ValueError as exc:  # e.g. a quoted total too small to price per unit
        raise AppError(
            code="INVALID_PURCHASE_FACTS", message=str(exc)[:300], status_code=422
        ) from None
    return outcome, identity.product if identity.status == "EXACT" else None


@router.post("/purchase-checks", status_code=201)
async def create_purchase_check(
    body: PurchaseCheckIn,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> PurchaseCheckOut:
    if ctx.member.role != "farmer":
        raise denied()
    farm = await farm_store.season_farm(ctx.db, body.season_id)
    name = None if farm is None else await farm_store.owned_farm_name(ctx.db, farm, lock=False)
    if farm is None or name is None:
        raise _missing()
    inputs = await check_inputs(ctx, farm, body.consent_id, body.quote_id, body.facts)
    key = str(idempotency_key)
    request_sha = canonical_hash(body.model_dump(mode="json"))
    now = clock.now_utc()
    try:
        prior = await purchase_check_store.by_idempotency(ctx.db, key)
    except purchase_check_store.StoredCheckCorrupt:
        raise _integrity() from None
    if prior is not None:
        if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
            raise AppError(
                code="IDEMPOTENCY_CONFLICT",
                message="Idempotency-Key reused with a different request",
                status_code=409,
            )
        response.status_code = 200
        return _out(prior, now)
    outcome, _ = await evaluate(ctx, farm, name, body.season_id, inputs, now)
    check = purchase_check_store.StoredCheck(
        check_id=uuid4(),
        farm_id=farm,
        season_id=body.season_id,
        actor_id=ctx.member.membership_id,
        request_sha256=request_sha,
        outcome=outcome.model_dump(mode="json"),
        created_at=now,
        expires_at=outcome.expires_at,
    )
    await purchase_check_store.insert(
        ctx.db,
        tenant=ctx.member.tenant_id,
        check=check,
        consent_id=body.consent_id,
        request=body.model_dump(mode="json"),
        idempotency_key=key,
    )
    out = _out(check, now)
    await ctx.audit("PURCHASE_CHECK_RECORDED", out)
    return out


@router.get("/purchase-checks/{check_id}")
async def get_purchase_check(
    check_id: UUID, ctx: Authorized, clock: Annotated[Clock, Depends(get_clock)]
) -> PurchaseCheckOut:
    if ctx.member.role != "farmer":
        raise denied()
    try:
        check = await purchase_check_store.get(ctx.db, check_id)
    except purchase_check_store.StoredCheckCorrupt:
        raise _integrity() from None
    if check is None:  # another farmer's check is invisible (RLS), not forbidden
        raise _missing()
    return _out(check, clock.now_utc())
