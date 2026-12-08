"""F03 farmer-recorded supplier quotes and their comparison (MASTER_SPEC §8 F03 step 4).

Real-world rules:
- The farmer records what a shop quoted (in person or by phone). The supplier is the shop name
  the farmer gives; there is no verified supplier registry yet, so `supplier_verified` is false.
- The product must be an exact catalog identity. The pack's net content counts as verified only
  when it is a pack size the reviewed catalog lists for that product; any other size (loose,
  short-weight or relabelled) is kept but never ranked.
- Every cost is stated, never assumed: tax (amount, or included in the pack price), delivery
  (the shop's fee, or the farmer's own cost to fetch it from the shop), other charges and
  discount (0 when none). Payment terms are cash or credit for a number of days; a credit price
  is never ranked against a cash price.
- Dates are India dates. A quote is valid through the end of the stated day; a shop that gave no
  validity is recorded as valid through the day received. Old quotes stay as history.
- A later quote, refusal or withdrawal from the same shop for the product supersedes the earlier.
- A comparison ranks the anchor quote against the farm's other current quotes for the same
  product, total quantity and payment terms; it is frozen as evidence and expires with the
  earliest quote it ranks. Nothing here creates an order or contacts a supplier.
"""

from datetime import date, datetime, time, timedelta
from decimal import localcontext
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.application.farm_ledger import MAX_ENTRY_PAISE
from farmmargin.core.clock import INDIA_TZ, local_india_date
from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.money import Money
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel
from farmmargin.core.units import normalize_quantity
from farmmargin.domain.procurement import (
    IdentityObservation,
    ProductCatalog,
    Quote,
    QuoteComparison,
    RankBasis,
    compare_quotes,
    normalize_name,
)

QUOTE_LOOKBACK_DAYS = 30  # older quotes are history, not offers
MAX_VALIDITY_DAYS = 30
MAX_PACKS = 10_000
Paise = int


class QuotePackIn(StrictModel):
    value: ExactDecimal = Field(gt=0)
    unit: Literal["g", "kg", "ml", "L"]


class QuoteIn(StrictModel):
    supplier_name: str = Field(min_length=1, max_length=120)
    product: IdentityObservation
    status: Literal["RESPONDED", "NO_RESPONSE", "WITHDRAWN"]
    received_on: date  # India date
    valid_through: date | None = None  # India date; RESPONDED only
    pack: QuotePackIn | None = None
    pack_count: int | None = Field(default=None, ge=1, le=MAX_PACKS)
    price_per_pack_paise: Paise | None = Field(default=None, ge=1, le=MAX_ENTRY_PAISE)
    tax_included: bool | None = None
    tax_paise: Paise | None = Field(default=None, ge=0, le=MAX_ENTRY_PAISE)
    fulfilment: Literal["DELIVERED", "PICKUP"] | None = None
    delivery_paise: Paise | None = Field(default=None, ge=0, le=MAX_ENTRY_PAISE)
    other_fees_paise: Paise | None = Field(default=None, ge=0, le=MAX_ENTRY_PAISE)
    discount_paise: Paise | None = Field(default=None, ge=0, le=MAX_ENTRY_PAISE)
    minimum_order_packs: int | None = Field(default=None, ge=1, le=MAX_PACKS)
    payment: Literal["CASH", "CREDIT"] | None = None
    credit_days: int | None = Field(default=None, ge=1, le=365)

    @model_validator(mode="after")
    def coherent(self) -> "QuoteIn":
        priced = (
            self.valid_through,
            self.pack,
            self.pack_count,
            self.price_per_pack_paise,
            self.tax_included,
            self.fulfilment,
            self.delivery_paise,
            self.other_fees_paise,
            self.discount_paise,
            self.payment,
        )
        if self.status != "RESPONDED":
            extra = (*priced, self.tax_paise, self.minimum_order_packs, self.credit_days)
            if any(x is not None for x in extra):
                raise ValueError("A shop that did not quote, or withdrew, has no price or terms")
            return self
        if any(x is None for x in priced):
            raise ValueError(
                "State validity, pack, count, pack price, tax, delivery, other charges, "
                "discount and payment (0 when none)"
            )
        if self.tax_included == (self.tax_paise is not None):
            raise ValueError("Give the tax amount, or say it is included, not both")
        if (self.payment == "CREDIT") != (self.credit_days is not None):
            raise ValueError("Credit needs the number of days; cash has none")
        assert self.valid_through is not None
        if self.valid_through < self.received_on:
            raise ValueError("Validity cannot end before the quote was received")
        if self.valid_through > self.received_on + timedelta(days=MAX_VALIDITY_DAYS):
            raise ValueError(f"Validity is limited to {MAX_VALIDITY_DAYS} days")
        return self


class QuoteRejected(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _day_start(d: date) -> datetime:
    return datetime.combine(d, time(0), tzinfo=INDIA_TZ)


def supplier_key(name: str) -> str:
    key = normalize_name(name)
    if not key:
        raise QuoteRejected("INVALID_SUPPLIER", "Give the shop's name")
    return f"farmer-stated:{key}"


def build_quote(stated: QuoteIn, catalog: ProductCatalog, quote_id: str, now: datetime) -> Quote:
    today = local_india_date(now)
    if stated.received_on > today:
        raise QuoteRejected("RECEIVED_IN_FUTURE", "A quote cannot be received after today")
    if stated.received_on < today - timedelta(days=QUOTE_LOOKBACK_DAYS):
        raise QuoteRejected("QUOTE_TOO_OLD", f"Record quotes within {QUOTE_LOOKBACK_DAYS} days")
    identity = catalog.identify(stated.product)
    if identity.status != "EXACT" or identity.product is None:
        raise QuoteRejected(
            "IDENTITY_NOT_EXACT", f"Product identity is {identity.status}; scan or pick it exactly"
        )
    product = identity.product
    received_at = _day_start(stated.received_on)
    common = dict(
        quote_id=quote_id,
        supplier_id=supplier_key(stated.supplier_name),
        supplier_verified=False,
        product_id=product.product_id,
        status=stated.status,
        received_at=received_at,
        recorded_at=now,
    )
    if stated.status != "RESPONDED":
        return Quote.model_validate(common)
    assert stated.pack is not None and stated.valid_through is not None
    pack = normalize_quantity(stated.pack.value, stated.pack.unit, source="manual")
    if pack.dimension not in {p.dimension for p in product.pack_sizes}:
        raise QuoteRejected("UNIT_MISMATCH", f"{product.product_id} is not sold by {pack.unit}")
    listed = any(p.unit == pack.unit and p.value == pack.value for p in product.pack_sizes)
    terms = "CASH" if stated.payment == "CASH" else f"CREDIT_{stated.credit_days}D"
    try:
        quote = Quote.model_validate(
            common
            | dict(
                valid_until=_day_start(stated.valid_through + timedelta(days=1)),
                pack_net_content=pack,
                net_content_verified=listed,
                pack_count=stated.pack_count,
                price_per_pack=Money(amount_paise=stated.price_per_pack_paise or 0),
                tax=None if stated.tax_paise is None else Money(amount_paise=stated.tax_paise),
                tax_included=bool(stated.tax_included),
                delivery_fee=Money(amount_paise=stated.delivery_paise or 0),
                other_fees=Money(amount_paise=stated.other_fees_paise or 0),
                discount=Money(amount_paise=stated.discount_paise or 0),
                minimum_order_packs=stated.minimum_order_packs,
                payment_terms=terms,
            )
        )
        quote.total_delivered()  # discount above the total, or a total beyond the money range
    except ValueError as exc:
        raise QuoteRejected("INVALID_QUOTE", str(exc)[:300]) from None
    return quote


class StoredQuoteView(StrictModel):
    quote: Quote
    supplier_name: NonEmpty
    fulfilment: Literal["DELIVERED", "PICKUP"] | None


class ComparisonRecord(StrictModel):
    comparison_id: NonEmpty
    anchor_quote_id: NonEmpty
    anchor_rank: int = Field(ge=1)  # 1 is the cheapest delivered unit cost
    basis: RankBasis
    comparison: QuoteComparison
    quote_sha256: dict[str, str]  # every quote considered, as stored
    expires_at: UTCInstant


def compare_for_anchor(
    comparison_id: str,
    anchor: Quote,
    quotes: list[Quote],
    quote_sha256: dict[str, str],
    now: datetime,
) -> ComparisonRecord:
    qty = anchor.verified_quantity()
    if anchor.status != "RESPONDED":
        raise QuoteRejected("QUOTE_NOT_COMPARABLE", f"The quote is {anchor.status}")
    if qty is None or anchor.pack_count is None:
        raise QuoteRejected(
            "QUOTE_NOT_COMPARABLE", "The pack is not a catalog size, so its content is unverified"
        )
    with localcontext(WORK_CONTEXT):
        total = qty.value * anchor.pack_count
    basis = RankBasis(
        quantity=normalize_quantity(total, qty.unit, source="derived"),
        payment_terms=anchor.payment_terms,
    )
    result = compare_quotes(anchor.product_id, quotes, now, basis)
    rank = next((i for i, r in enumerate(result.ranked, 1) if r.quote_id == anchor.quote_id), None)
    if rank is None:
        reason = dict(result.excluded).get(anchor.quote_id, "NOT_RANKED")
        raise QuoteRejected("QUOTE_NOT_COMPARABLE", f"The quote is {reason}")
    return ComparisonRecord(
        comparison_id=comparison_id,
        anchor_quote_id=anchor.quote_id,
        anchor_rank=rank,
        basis=basis,
        comparison=result,
        quote_sha256=quote_sha256,
        expires_at=min(r.valid_until for r in result.ranked),
    )
