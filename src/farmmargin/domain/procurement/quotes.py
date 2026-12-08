"""F03 quote normalization and comparison (MASTER_SPEC §8 F03 step 4; F03-T01, F03-T05).

`delivered_unit_cost = total_delivered_cost / verified_quantity`, in the canonical unit (INR/kg or
INR/L). Pack price is never compared. Only quotes for the same catalog product (same formulation,
grade and canonical unit) are ranked against each other; anything else is reported as excluded
with a reason, never silently normalized. A supplier that did not respond has no price (it is never
fabricated). A preview built from quotes becomes invalid as soon as any of them expires.

Only a supplier's latest quote for the product counts (a later price, refusal or withdrawal from the
same shop supersedes the earlier one). With a basis, only quotes for the same total quantity and
payment terms are ranked: a bulk or credit price is not comparable with a one-bag cash price.
"""

from datetime import datetime
from decimal import Decimal, localcontext
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.money import Money, sum_money
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel
from farmmargin.core.units import NormalizedQuantity

QuoteStatus = Literal["RESPONDED", "NO_RESPONSE", "WITHDRAWN"]
Exclusion = Literal[
    "NO_RESPONSE",
    "WITHDRAWN",
    "EXPIRED",
    "NOT_YET_RECEIVED",
    "UNVERIFIED_NET_CONTENT",
    "DIFFERENT_PRODUCT",
    "DIFFERENT_UNIT",
    "SUPERSEDED",
    "DIFFERENT_QUANTITY",
    "DIFFERENT_TERMS",
]
UNIT_COST_PLACES = Decimal("1e-18")


def _nonneg(m: Money | None, what: str) -> None:
    if m is not None and m.amount_paise < 0:
        raise ValueError(f"{what} cannot be negative")


class Quote(StrictModel):
    quote_id: NonEmpty
    supplier_id: NonEmpty
    supplier_verified: bool
    product_id: NonEmpty
    status: QuoteStatus
    received_at: UTCInstant
    recorded_at: UTCInstant | None = None  # orders two quotes from one supplier on one day
    valid_until: UTCInstant | None = None
    pack_net_content: NormalizedQuantity | None = None
    net_content_verified: bool = False
    pack_count: int | None = Field(default=None, ge=1)
    price_per_pack: Money | None = None
    tax: Money | None = None  # None only when tax is included in the pack price
    tax_included: bool = False
    delivery_fee: Money | None = None
    other_fees: Money | None = None
    discount: Money | None = None
    minimum_order_packs: int | None = Field(default=None, ge=1)
    payment_terms: NonEmpty | None = None

    @model_validator(mode="after")
    def coherent(self) -> "Quote":
        priced = (self.price_per_pack, self.pack_count, self.valid_until)
        if self.status == "NO_RESPONSE":
            if any(
                x is not None
                for x in (
                    self.price_per_pack,
                    self.pack_count,
                    self.tax,
                    self.delivery_fee,
                    self.other_fees,
                    self.discount,
                )
            ):
                raise ValueError("A supplier that did not respond cannot carry a price")
            return self
        if self.status == "RESPONDED":
            if any(x is None for x in priced) or self.pack_net_content is None:
                raise ValueError("A responded quote needs pack content, count, price and validity")
            if (
                self.pack_net_content.dimension not in ("mass", "volume")
                or self.pack_net_content.value <= 0
            ):
                raise ValueError("Pack net content must be a positive mass or volume")
            if self.tax is None and not self.tax_included:
                raise ValueError("State the tax amount or that tax is included")
            if self.tax is not None and self.tax_included:
                raise ValueError("Tax cannot be both included and added")
            assert self.valid_until is not None
            if self.valid_until <= self.received_at:
                raise ValueError("Quote validity must end after it was received")
            if (
                self.minimum_order_packs
                and self.pack_count
                and self.pack_count < self.minimum_order_packs
            ):
                raise ValueError("Pack count is below the supplier minimum order")
        for m, what in (
            (self.price_per_pack, "Pack price"),
            (self.tax, "Tax"),
            (self.delivery_fee, "Delivery fee"),
            (self.other_fees, "Fees"),
            (self.discount, "Discount"),
        ):
            _nonneg(m, what)
        return self

    def verified_quantity(self) -> NormalizedQuantity | None:
        if (
            self.pack_net_content is None
            or self.pack_count is None
            or not self.net_content_verified
        ):
            return None
        return self.pack_net_content

    def total_delivered(self) -> Money:
        return self._total(with_delivery=True)

    def counter_total(self) -> Money:
        """What is paid at the shop: goods, tax, other charges, less discount; no transport."""
        return self._total(with_delivery=False)

    def _total(self, *, with_delivery: bool) -> Money:
        if self.status != "RESPONDED" or self.price_per_pack is None or self.pack_count is None:
            raise ValueError("Only a responded quote has a total")
        goods = Money(amount_paise=self.price_per_pack.amount_paise * self.pack_count)
        parts = (self.tax, self.delivery_fee if with_delivery else None, self.other_fees)
        total = sum_money([goods, *(m for m in parts if m is not None)])
        total = total - (self.discount or Money(amount_paise=0))
        if total.amount_paise < 0:
            raise ValueError("Discount exceeds the total")
        return total


def delivered_unit_cost(total: Money, pack: NormalizedQuantity, packs: int) -> Decimal:
    """INR per canonical unit (kg or L), half-up to 18 places; comparison only, never posted."""
    if pack.dimension not in ("mass", "volume") or pack.value <= 0 or packs < 1:
        raise ValueError("Unit cost needs a positive verified net mass or volume")
    if total.amount_paise < 0:
        raise ValueError("Delivered total cannot be negative")
    with localcontext(WORK_CONTEXT):
        qty = pack.value * packs
        result = (Decimal(total.amount_paise) / 100 / qty).quantize(UNIT_COST_PLACES)
    if total.amount_paise > 0 and result == 0:
        raise ValueError("Positive unit cost is below supported comparison precision")
    return result


class RankedQuote(StrictModel):
    quote_id: NonEmpty
    supplier_id: NonEmpty
    supplier_verified: bool
    total_delivered: Money
    quantity: Decimal
    unit: Literal["kg", "L"]
    unit_cost_inr: Decimal
    valid_until: UTCInstant


class QuoteComparison(StrictModel):
    product_id: NonEmpty
    ranked: tuple[RankedQuote, ...]  # cheapest delivered unit cost first; ties by quote_id
    excluded: tuple[tuple[str, Exclusion], ...]
    as_of: UTCInstant


class RankBasis(StrictModel):
    """What the farmer would buy: total verified quantity and payment terms."""

    quantity: NormalizedQuantity
    payment_terms: NonEmpty | None


def _order(q: Quote) -> tuple[datetime, datetime, str]:
    return (q.received_at, q.recorded_at or q.received_at, q.quote_id)


def superseded_by(q: Quote, others: list[Quote], as_of: datetime) -> str | None:
    """The later quote, refusal or withdrawal from the same shop for the same product, if any."""
    later = [
        o
        for o in others
        if o.quote_id != q.quote_id
        and (o.supplier_id, o.product_id) == (q.supplier_id, q.product_id)
        and o.received_at <= as_of
        and _order(o) > _order(q)
    ]
    return max(later, key=_order).quote_id if later else None


def compare_quotes(
    product_id: str, quotes: list[Quote], as_of: datetime, basis: RankBasis | None = None
) -> QuoteComparison:
    ranked: list[RankedQuote] = []
    excluded: list[tuple[str, Exclusion]] = []
    unit: str | None = None
    latest: dict[str, Quote] = {}
    for q in quotes:
        if q.product_id == product_id and q.received_at <= as_of:
            prior = latest.get(q.supplier_id)
            if prior is None or _order(q) > _order(prior):
                latest[q.supplier_id] = q
    for q in sorted(quotes, key=lambda x: x.quote_id):
        if q.product_id != product_id:
            excluded.append((q.quote_id, "DIFFERENT_PRODUCT"))
            continue
        if q.received_at > as_of:
            excluded.append((q.quote_id, "NOT_YET_RECEIVED"))
            continue
        if latest[q.supplier_id] is not q:
            excluded.append((q.quote_id, "SUPERSEDED"))
            continue
        if q.status != "RESPONDED":
            excluded.append((q.quote_id, q.status))
            continue
        assert q.valid_until is not None
        if q.valid_until <= as_of:
            excluded.append((q.quote_id, "EXPIRED"))
            continue
        qty = q.verified_quantity()
        if qty is None:
            excluded.append((q.quote_id, "UNVERIFIED_NET_CONTENT"))
            continue
        if basis is not None:
            unit = basis.quantity.unit
        if unit is None:
            unit = qty.unit
        elif qty.unit != unit:
            excluded.append((q.quote_id, "DIFFERENT_UNIT"))
            continue
        assert q.pack_count is not None
        with localcontext(WORK_CONTEXT):
            quantity = qty.value * q.pack_count
        if basis is not None:
            if quantity != basis.quantity.value:
                excluded.append((q.quote_id, "DIFFERENT_QUANTITY"))
                continue
            if q.payment_terms != basis.payment_terms:
                excluded.append((q.quote_id, "DIFFERENT_TERMS"))
                continue
        total = q.total_delivered()
        ranked.append(
            RankedQuote(
                quote_id=q.quote_id,
                supplier_id=q.supplier_id,
                supplier_verified=q.supplier_verified,
                total_delivered=total,
                quantity=quantity,
                unit=qty.unit,  # type: ignore[arg-type]
                unit_cost_inr=delivered_unit_cost(total, qty, q.pack_count),
                valid_until=q.valid_until,
            )
        )
    ranked.sort(key=lambda r: (r.unit_cost_inr, r.quote_id))
    return QuoteComparison(
        product_id=product_id, ranked=tuple(ranked), excluded=tuple(excluded), as_of=as_of
    )


class PurchasePreview(StrictModel):
    """What the farmer saw. It binds the exact quotes; no order or cart is created here (F10)."""

    preview_id: NonEmpty
    created_at: UTCInstant
    quote_ids: tuple[str, ...] = Field(min_length=1)
    valid_until: UTCInstant  # the earliest validity among the quotes shown


def build_preview(
    preview_id: str, comparison: QuoteComparison, chosen: list[str]
) -> PurchasePreview:
    by_id = {r.quote_id: r for r in comparison.ranked}
    missing = [c for c in chosen if c not in by_id]
    if missing or not chosen:
        raise ValueError(f"Preview can only use ranked, valid quotes: {missing}")
    return PurchasePreview(
        preview_id=preview_id,
        created_at=comparison.as_of,
        quote_ids=tuple(chosen),
        valid_until=min(by_id[c].valid_until for c in chosen),
    )


def preview_still_valid(preview: PurchasePreview, now: datetime) -> tuple[bool, str]:
    if now < preview.created_at:
        return False, "CLOCK_BEFORE_PREVIEW"
    if now >= preview.valid_until:
        return False, "QUOTE_EXPIRED_AFTER_PREVIEW"
    return True, "VALID"
