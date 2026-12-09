"""M05 review score for a recorded F03 quote: adapter and cohort from the tenant price pool.

A recorded quote is turned into an M05 `PricedItem` and scored against the quotes other people
shared through `fm.pooled_quotes` (migration 016_price_pool), the only path from another farm's
quotes to this farm. It is a review score: a flag means "look at this price", never that the shop
cheated. Rules, kept the same as the F03 purchase-check price assessment (`purchase_check.py`):

- Price basis is the quote's COUNTER total: goods + tax + other charges - discount, without the
  delivery line. In F03 the delivery line is either the shop's delivery fee or the farmer's own
  cost to fetch the goods (bus fare, tractor); it measures distance, not the shop's price, and the
  F03 price check already uses the counter total for both the quote and the pool. Using it here
  keeps one meaning of "price" for the same quote. The delivered/paid-out total stays the budget's.
- Comparable only with the same payment terms (a credit price is never judged against cash), as
  F03 does; then M05 decides the rest (unit, verified pack within 2x, +/-30 days, shop).
- Identity: every pooled quote has the same catalog product id. The M05 registration key is the
  catalog's registration number, or `catalog:<product_id>` for products that have none (fertiliser,
  seed); formulation likewise. Region: quotes carry no region, so the scope is the tenant's price
  pool (what F03 uses too); see known limits.
- Net content is verified only when the quote recorded it as verified AND the current reviewed
  catalog still lists that pack size. Otherwise M05 abstains (NOT_SCORABLE); it is never guessed.
- A cost that was not stated (other charges, discount) is unknown, never zero: the quote is not
  reviewable rather than priced on a guess.
- Shop: F03 keeps the shop as the farmer named it (`farmer-stated:<normalised name>`). M05's shop key
  is the SHA-256 of that key, so two farmers naming the same shop are one shop (counted once; the
  reviewed quote's own shop is excluded however many people quoted it). Different spellings of one
  shop are not merged; the contributor cap and floor below bound the effect.
- People, as in F03: one contributor (an opaque person hash from the pool) adds at most 3 cohort
  shops (their latest), and fewer than 5 contributors abstains (INSUFFICIENT_COHORT), so a single
  farmer's prices are never shown back as a "market". The farmer's own other quotes are in the
  cohort only through the pool (i.e. under their own `price_benchmark` opt-in), as in F03; the
  reviewed quote itself never is.
Nothing returned names another farm, person, quote or shop; only counts and hashes.
"""

import hashlib
from collections import Counter, defaultdict
from collections.abc import Sequence
from datetime import datetime
from typing import Literal

from pydantic import Field

from farmmargin.application.purchase_check import PooledQuote
from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.procurement import (
    PricePolicy,
    ProductCatalog,
    Quote,
    normalize_name,
)
from farmmargin.domain.procurement.catalog import normalize_registration
from farmmargin.intelligence.ml.anomaly import (
    REVIEW_DISCLAIMER,
    AnomalyPolicy,
    AnomalyReview,
    PricedItem,
    comparable_cohort,
    score_item,
)

PRICE_BASIS: Literal["COUNTER_TOTAL"] = "COUNTER_TOTAL"
POOL_SCOPE = "TENANT_PRICE_POOL"  # quotes carry no region; the pool is tenant-scoped
MIN_CONTRIBUTORS = PricePolicy().min_contributors  # privacy floor, same as F03
MAX_PER_CONTRIBUTOR = PricePolicy().max_per_contributor  # same as F03
PoolReason = Literal["DIFFERENT_TERMS", "NOT_PRICEABLE", "CONTRIBUTOR_CAP"]
_POOL_ORDER: tuple[PoolReason, ...] = ("DIFFERENT_TERMS", "NOT_PRICEABLE", "CONTRIBUTOR_CAP")


class QuoteNotReviewable(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class PoolExclusion(StrictModel):
    reason: PoolReason
    count: int = Field(ge=1)


class QuotePriceReview(StrictModel):
    """One review, as shown to the farmer at `reviewed_at`. Holds no other farm's identifiers."""

    review_id: NonEmpty
    quote_id: NonEmpty
    quote_sha256: NonEmpty
    reviewed_at: UTCInstant
    price_basis: Literal["COUNTER_TOTAL"] = PRICE_BASIS
    payment_terms: NonEmpty
    cohort_contributors: int = Field(ge=0)
    min_contributors: int = Field(ge=5)
    max_per_contributor: int = Field(ge=1)
    pool_excluded: tuple[PoolExclusion, ...] = ()
    review: AnomalyReview


def shop_key(supplier_id: str) -> str:
    """Opaque shop key: the same farmer-stated shop key gives the same hash on every farm."""
    return hashlib.sha256(f"shop:{supplier_id}".encode()).hexdigest()


def priced_item(quote: Quote, catalog: ProductCatalog) -> PricedItem:
    """The M05 item for a recorded quote, priced at the counter (see module docstring)."""
    if quote.status != "RESPONDED":
        raise QuoteNotReviewable("QUOTE_NOT_PRICED", f"The shop's quote is {quote.status}")
    product = catalog.get(quote.product_id)
    if product is None:
        raise QuoteNotReviewable(
            "PRODUCT_NOT_IN_CATALOG", "The product is no longer in the reviewed catalog"
        )
    pack, packs = quote.pack_net_content, quote.pack_count
    if pack is None or packs is None or pack.unit not in ("kg", "L") or pack.value <= 0:
        raise QuoteNotReviewable("QUOTE_NOT_PRICED", "The quote has no pack mass or volume")
    if quote.other_fees is None or quote.discount is None:
        raise QuoteNotReviewable(
            "COSTS_NOT_STATED", "Other charges or discount were not stated, so the price is unknown"
        )
    total = quote.counter_total().amount_paise
    if total <= 0:
        raise QuoteNotReviewable("ZERO_COUNTER_TOTAL", "The counter total is zero")
    listed = any(p.unit == pack.unit and p.value == pack.value for p in product.pack_sizes)
    fallback = f"catalog:{product.product_id}"
    return PricedItem(
        item_id=quote.quote_id,
        kind="QUOTE",
        registration_no=(
            normalize_registration(product.registration_no) if product.registration_no else fallback
        ),
        formulation=normalize_name(product.formulation) if product.formulation else fallback,
        region_id=POOL_SCOPE,
        shop_id=shop_key(quote.supplier_id),
        observed_at=quote.received_at,
        recorded_at=quote.recorded_at or quote.received_at,
        pack_net_content=pack,
        net_content_verified=quote.net_content_verified and listed,
        pack_count=packs,
        delivered_total_paise=total,
    )


def _capped(cohort: list[PricedItem], contributor: dict[str, str]) -> tuple[list[PricedItem], int]:
    """At most MAX_PER_CONTRIBUTOR shops per person: their latest readings (F03 rule)."""
    per: dict[str, list[PricedItem]] = defaultdict(list)
    for o in sorted(cohort, key=lambda o: (o.observed_at, o.recorded_at, o.item_id)):
        per[contributor[o.item_id]].append(o)
    kept = [o for readings in per.values() for o in readings[-MAX_PER_CONTRIBUTOR:]]
    return sorted(kept, key=lambda o: o.item_id), len(cohort) - len(kept)


def _below_privacy_floor(review: AnomalyReview, people: int) -> AnomalyReview:
    reason = f"FEWER_THAN_{MIN_CONTRIBUTORS}_CONTRIBUTORS"
    if review.status == "INSUFFICIENT_COHORT":
        return AnomalyReview.model_validate(
            review.model_dump() | dict(reasons=(*review.reasons, reason))
        )
    message = (
        f"Not scored: comparable prices come from {people} farmer(s), at least "
        f"{MIN_CONTRIBUTORS} are needed before they are used. Whether this price needs review "
        f"is unknown. {REVIEW_DISCLAIMER}"
    )
    return AnomalyReview.model_validate(
        review.model_dump()
        | dict(
            status="INSUFFICIENT_COHORT",
            message=message,
            median_paise=None,
            scale_method=None,
            mad_paise=None,
            iqr_paise=None,
            robust_z=None,
            lower_bound_paise=None,
            upper_bound_paise=None,
            reasons=(reason,),
        )
    )


def review_quote(
    review_id: str,
    quote: Quote,
    quote_sha256: str,
    pooled: Sequence[PooledQuote],
    catalog: ProductCatalog,
    now: datetime,
    policy: AnomalyPolicy | None = None,
) -> QuotePriceReview:
    """Point-in-time M05 review of one recorded quote against the tenant price pool at `now`."""
    pol = policy or AnomalyPolicy()
    item = priced_item(quote, catalog)
    if item.recorded_at > now:
        raise QuoteNotReviewable("CLOCK_BEFORE_QUOTE", "The quote was recorded after now")
    terms = quote.payment_terms
    if terms is None:
        raise QuoteNotReviewable("PAYMENT_TERMS_NOT_STATED", "The quote states no payment terms")
    dropped: Counter[PoolReason] = Counter()
    history: list[PricedItem] = []
    contributor: dict[str, str] = {}
    for p in pooled:
        q = p.quote
        if q.quote_id == quote.quote_id or q.product_id != quote.product_id:
            continue  # the reviewed quote itself; the pool is already one product
        if q.payment_terms != terms:
            dropped["DIFFERENT_TERMS"] += 1
            continue
        try:
            other = priced_item(q, catalog)
        except ValueError:  # includes QuoteNotReviewable
            dropped["NOT_PRICEABLE"] += 1
            continue
        history.append(other)
        contributor[other.item_id] = p.contributor
    cohort, excluded = comparable_cohort(item, history, now, pol)
    kept, over_cap = _capped(cohort, contributor)
    if over_cap:
        dropped["CONTRIBUTOR_CAP"] += over_cap
    scored = score_item(item, kept, now, pol)
    review = AnomalyReview.model_validate(scored.model_dump() | dict(excluded=excluded))
    people = len({contributor[o.item_id] for o in kept})
    if review.status != "NOT_SCORABLE" and people < MIN_CONTRIBUTORS:
        review = _below_privacy_floor(review, people)
    return QuotePriceReview(
        review_id=review_id,
        quote_id=quote.quote_id,
        quote_sha256=quote_sha256,
        reviewed_at=now,
        payment_terms=terms,
        cohort_contributors=people,
        min_contributors=MIN_CONTRIBUTORS,
        max_per_contributor=MAX_PER_CONTRIBUTOR,
        pool_excluded=tuple(
            PoolExclusion(reason=r, count=dropped[r]) for r in _POOL_ORDER if dropped[r]
        ),
        review=review,
    )
