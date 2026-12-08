"""F03 purchase check (MASTER_SPEC §8 F03 steps 1-5) at the shop counter.

Inputs are what the farmer states (product identifiers, pack, quoted total, pest, stage, planned
harvest, applications so far) plus the farm twin (the season's crop and budget) and the live
reviewed reference data (approved catalog, published label rules). Rules:
- The crop comes from the registered season, never from the request; a closed season is refused.
- Farmer-stated facts are used as stated and listed in `farmer_reported`; a fact not stated is
  UNKNOWN for the label rule that needs it, never assumed.
- The pack must be a catalog pack size of the identified product; another size (short-weight or
  relabelled bag) asks for review.
- Need comes from the farm's reviewed input plans and the latest stock count
  (`application/input_plan.py`); without them it is UNKNOWN, never zero, and nothing is
  approvable. Label restrictions block whatever the need.
- The price is compared only against the tenant price pool (`quote_observations`): other farms'
  and the farmer's own recorded quotes for the same product, pack size and payment terms, shared
  under opt-in `price_benchmark` consent, priced at the counter (no transport, as here). Without
  the payment terms, or for a pack size the catalog does not list, the price is NOT_ASSESSED.
  Too few readings or farms is INSUFFICIENT_EVIDENCE, never "fair".
- The budget check needs a quoted total and expense consent; otherwise it is NOT_ASSESSED.
- A result expires after CHECK_VALIDITY or when the label review expires, whichever is first.
  Nothing here creates an order or a cart.
- A check may name one of the farm's recorded quotes instead of restating it. Product, pack,
  count, payment terms and price then come from that stored quote only (restating any of them
  is refused: two versions of one price are never reconciled silently). The price check uses
  the quote's counter total; the budget uses what the farmer actually pays out, delivery or own
  fetch cost included. The quote is excluded from its own price benchmark. An expired quote, or
  one the same shop has since replaced or withdrawn, makes the check INSUFFICIENT_EVIDENCE (ask
  the shop again); a valid one caps the result's expiry at the quote's validity.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import localcontext
from typing import Any, Literal

from pydantic import Field, model_validator

from farmmargin.application.farm_ledger import MAX_ENTRY_PAISE
from farmmargin.application.input_plan import NeedEvidence, assess_farm_need
from farmmargin.core.clock import local_india_date
from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_json
from farmmargin.core.money import Money
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel
from farmmargin.core.units import NormalizedQuantity, normalize_quantity
from farmmargin.domain.farm.twin import FarmSnapshot
from farmmargin.domain.outcomes.cashflow import BudgetCheck, check_budget
from farmmargin.domain.procurement import (
    IdentityObservation,
    LabelCheck,
    LabelRuleRegistry,
    NeedResult,
    PriceAssessment,
    PriceObservation,
    ProductCatalog,
    PurchaseCheckResult,
    Quote,
    UseRequest,
    assess_need,
    assess_price,
    check_label,
    decide,
    delivered_unit_cost,
)

CHECK_POLICY = "fm-purchase-check-2026-12"
CHECK_VALIDITY = timedelta(hours=72)  # checked at home, bought in town within a day or two


class PackIn(StrictModel):
    value: ExactDecimal = Field(gt=0)
    unit: Literal["g", "kg", "ml", "L"]


class PurchaseFacts(StrictModel):
    """What the farmer states. None means not stated: never zero, never 'any'."""

    product: IdentityObservation
    pack: PackIn
    pack_count: int = Field(ge=1, le=10_000)
    quoted_total_paise: int | None = Field(
        default=None, ge=0, le=MAX_ENTRY_PAISE
    )  # all-in counter price
    available_cash_paise: int | None = Field(default=None, ge=0, le=MAX_ENTRY_PAISE)
    target_id: NonEmpty | None = None  # pest, disease or weed the farmer is treating
    stage: NonEmpty | None = None
    planned_harvest_date: date | None = None  # India date
    applications_this_season: int | None = Field(default=None, ge=0, le=100)
    payment: Literal["CASH", "CREDIT"] | None = None  # a credit price is not a cash price
    credit_days: int | None = Field(default=None, ge=1, le=365)

    @model_validator(mode="after")
    def terms(self) -> "PurchaseFacts":
        if (self.payment == "CREDIT") != (self.credit_days is not None):
            raise ValueError("Credit needs the number of days; cash has none")
        return self

    def payment_terms(self) -> str | None:
        if self.payment is None:
            return None
        return "CASH" if self.payment == "CASH" else f"CREDIT_{self.credit_days}D"


QUOTE_FIELDS = ("product", "pack", "pack_count", "quoted_total_paise", "payment", "credit_days")


@dataclass(frozen=True)
class QuoteRef:
    """A stored quote of this farm the check is bound to."""

    quote: Quote
    sha256: str
    superseded_by: str | None  # later quote, refusal or withdrawal from the same shop


def facts_from_quote(stated: dict[str, Any], quote: Quote) -> PurchaseFacts:
    """The farmer's other facts plus the stored quote's product, pack, count, price and terms."""
    restated = sorted(k for k in QUOTE_FIELDS if k in stated)
    if restated:
        raise PurchaseCheckRejected(
            "QUOTE_FACTS_CONFLICT", f"Taken from the recorded quote; do not restate: {restated}"
        )
    content = quote.pack_net_content
    if quote.status != "RESPONDED" or content is None or quote.pack_count is None:
        raise PurchaseCheckRejected("QUOTE_NOT_PRICED", f"The shop's quote is {quote.status}")
    terms = quote.payment_terms or ""
    credit = terms.removeprefix("CREDIT_").removesuffix("D") if terms != "CASH" else None
    doc = stated | {
        "product": {"source": "USER_SELECTED", "product_id": quote.product_id},
        "pack": {"value": str(content.value), "unit": content.unit},
        "pack_count": quote.pack_count,
        "quoted_total_paise": quote.counter_total().amount_paise,
        "payment": "CASH" if credit is None else "CREDIT",
        "credit_days": None if credit is None else int(credit),
    }
    return PurchaseFacts.model_validate_json(canonical_json(doc))


@dataclass(frozen=True)
class PooledQuote:
    contributor: str  # opaque key of the person, from the price pool
    quote: Quote


def quote_observations(
    pooled: Sequence[PooledQuote], product_id: str, pack: NormalizedQuantity, terms: str
) -> list[PriceObservation]:
    """Counter unit cost of each pooled quote for this product, catalog pack size and terms."""
    out = []
    for p in pooled:
        q = p.quote
        content = q.verified_quantity()
        if (
            q.status != "RESPONDED"
            or q.product_id != product_id
            or content is None
            or q.pack_count is None
            or (content.unit, content.value) != (pack.unit, pack.value)
            or q.payment_terms != terms
            or content.unit not in ("kg", "L")
        ):
            continue
        unit: Literal["kg", "L"] = "kg" if content.unit == "kg" else "L"
        try:
            cost = delivered_unit_cost(q.counter_total(), content, q.pack_count)
        except ValueError:
            continue
        if cost <= 0:
            continue
        out.append(
            PriceObservation(
                observation_id=q.quote_id,
                product_id=q.product_id,
                unit=unit,
                unit_cost_inr=cost,
                observed_at=q.received_at,
                available_at=q.recorded_at or q.received_at,
                kind="OBSERVED_QUOTE",
                contributor=p.contributor,
                source_key=q.supplier_id,
            )
        )
    return out


class CheckEvidence(StrictModel):
    check_policy: str = CHECK_POLICY
    season_id: NonEmpty
    crop_id: NonEmpty
    twin_revision: int = Field(ge=0)
    catalog_entry_sha256: str | None = None
    label_version_sha256: str | None = None
    label_review_valid_until: UTCInstant | None = None
    quote_id: str | None = None  # the recorded quote the check is bound to
    quote_sha256: str | None = None
    quote_valid_until: UTCInstant | None = None
    plan_revisions: tuple[str, ...] = ()  # season@revision of each approved plan consulted
    stock_count_id: str | None = None  # farmer-confirmed count consulted
    farmer_reported: tuple[str, ...]


class PurchaseCheckOutcome(StrictModel):
    decision: PurchaseCheckResult
    identity_status: str
    product_id: str | None
    requested: NormalizedQuantity
    pack_listed: bool | None  # None: identity not exact, so the pack cannot be compared
    label: LabelCheck
    need: NeedResult
    unit_cost_inr: ExactDecimal | None
    price: PriceAssessment | None
    budget: BudgetCheck | None
    not_assessed: tuple[str, ...]
    evidence: CheckEvidence
    checked_at: UTCInstant
    expires_at: UTCInstant


class PurchaseCheckRejected(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def run_check(
    facts: PurchaseFacts,
    snap: FarmSnapshot,
    season_id: str,
    catalog: ProductCatalog,
    labels: LabelRuleRegistry,
    now: datetime,
    *,
    budget_consented: bool,
    need_evidence: NeedEvidence | None,
    pooled_quotes: Sequence[PooledQuote] = (),
    quote: QuoteRef | None = None,
) -> PurchaseCheckOutcome:
    season = snap.seasons.get(season_id)
    if season is None:
        raise PurchaseCheckRejected("UNKNOWN_SEASON", "Season not recorded on this farm")
    if season.status != "ACTIVE":
        raise PurchaseCheckRejected("SEASON_CLOSED", "Check purchases against an active season")
    today = local_india_date(now)
    days_to_harvest: int | None = None
    if facts.planned_harvest_date is not None:
        if facts.planned_harvest_date < today or facts.planned_harvest_date < season.sowing_date:
            raise PurchaseCheckRejected(
                "HARVEST_DATE_INVALID", "Planned harvest must be today or later and after sowing"
            )
        days_to_harvest = (facts.planned_harvest_date - today).days

    identity = catalog.identify(facts.product)
    product = identity.product if identity.status == "EXACT" else None
    if quote is not None and product is not None and product.product_id != quote.quote.product_id:
        raise PurchaseCheckRejected("QUOTE_FACTS_CONFLICT", "The quote is for another product")
    pack = normalize_quantity(facts.pack.value, facts.pack.unit, source="manual")
    with localcontext(WORK_CONTEXT):
        total = facts.pack.value * facts.pack_count
    requested = normalize_quantity(total, facts.pack.unit, source="manual")
    pack_listed = (
        None
        if product is None
        else any(p.unit == pack.unit and p.value == pack.value for p in product.pack_sizes)
    )
    use = UseRequest(
        crop_id=season.crop_id,
        target_id=facts.target_id,
        stage=facts.stage,
        days_to_planned_harvest=days_to_harvest,
        applications_this_season=facts.applications_this_season,
    )
    label = check_label(identity, use, labels, now)
    if product is None or need_evidence is None:  # nothing to compare against: UNKNOWN
        need = assess_need(
            product.product_id if product else "", requested, None, None, None, today
        )
    else:
        need = assess_farm_need(product.product_id, requested, need_evidence, now)

    not_assessed: list[str] = []
    unit_cost = None
    price = None
    budget = None
    if facts.quoted_total_paise is None:
        not_assessed += ["price:NO_QUOTED_TOTAL", "budget:NO_QUOTED_TOTAL"]
    else:
        quoted = Money(amount_paise=facts.quoted_total_paise)
        if product is None:
            not_assessed.append("price:IDENTITY_NOT_EXACT")
        else:
            unit_cost = delivered_unit_cost(quoted, pack, facts.pack_count)
            terms = facts.payment_terms()
            if not pack_listed:  # the content is unverified, so a per-kg price means nothing
                not_assessed.append("price:PACK_SIZE_NOT_IN_CATALOG")
            elif terms is None:
                not_assessed.append("price:PAYMENT_TERMS_NOT_STATED")
            else:
                own = [
                    p
                    for p in pooled_quotes
                    if quote is None or p.quote.quote_id != quote.quote.quote_id
                ]
                cohort = quote_observations(own, product.product_id, pack, terms)
                price = assess_price(product.product_id, pack.unit, unit_cost, cohort, now)
        if budget_consented:
            cash = facts.available_cash_paise
            paid_out = quoted if quote is None else quote.quote.total_delivered()
            budget = check_budget(
                snap, season_id, paid_out, None if cash is None else Money(amount_paise=cash)
            )
        else:
            not_assessed.append("budget:NO_EXPENSE_CONSENT")

    review_until = None
    expires = now + CHECK_VALIDITY
    if product is not None and product.registration_no and label.label_version:
        version, _ = labels.current(product.registration_no, today)
        if version is not None and version.review_valid_until is not None:
            review_until = version.review_valid_until
            expires = max(now, min(expires, review_until))  # stale review: expired at once
    quote_state: tuple[bool, str] | None = None
    if quote is not None:
        until = quote.quote.valid_until
        assert until is not None  # a responded quote always states its validity
        if quote.superseded_by is not None:
            quote_state = (False, f"SUPERSEDED_BY:{quote.superseded_by}")
        elif now >= until:
            quote_state = (False, "QUOTE_EXPIRED")
        else:
            quote_state = (True, "VALID")
        expires = max(now, min(expires, until))
    reported = [
        name
        for name in (
            "quoted_total_paise",
            "target_id",
            "stage",
            "planned_harvest_date",
            "applications_this_season",
            "available_cash_paise",
            "payment",
            "credit_days",
        )
        if getattr(facts, name) is not None
    ]
    return PurchaseCheckOutcome(
        decision=decide(identity, label, need, price, quote_state, budget, pack_listed),
        identity_status=identity.status,
        product_id=product.product_id if product else None,
        requested=requested,
        pack_listed=pack_listed,
        label=label,
        need=need,
        unit_cost_inr=unit_cost,
        price=price,
        budget=budget,
        not_assessed=tuple(not_assessed),
        evidence=CheckEvidence(
            season_id=season_id,
            crop_id=season.crop_id,
            twin_revision=snap.revision,
            catalog_entry_sha256=identity.catalog_entry_sha256 if product else None,
            label_version_sha256=label.label_version_sha256,
            label_review_valid_until=review_until,
            quote_id=quote.quote.quote_id if quote else None,
            quote_sha256=quote.sha256 if quote else None,
            quote_valid_until=quote.quote.valid_until if quote else None,
            plan_revisions=tuple(
                f"{s}@{p.revision}"
                for s, p in sorted((need_evidence.plans if need_evidence else {}).items())
                if p is not None
            ),
            stock_count_id=need_evidence.count.count_id
            if need_evidence and need_evidence.count
            else None,
            farmer_reported=(
                ("product", "pack", "pack_count", *reported)
                if quote is None
                else ("recorded_quote", *(r for r in reported if r not in QUOTE_FIELDS))
            ),
        ),
        checked_at=now,
        expires_at=expires,
    )
