"""F07-T02 direct price savings and single attribution per ledger posting.

Direct measured savings exist only against a *real* baseline quote for the same product,
quantity, grade and terms within a bounded time window. Anything else is an estimate (modeled
baseline) or not comparable. Savings are signed (losses stay negative) and one posting's
saving can be claimed by exactly one decision.
"""

from datetime import date
from typing import Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.money import Money
from farmmargin.core.numeric import StrictModel
from farmmargin.core.units import NormalizedQuantity


class DoubleAttribution(ValueError):
    """409: this ledger posting's saving is already attributed to another decision."""


class PriceBaseline(StrictModel):
    baseline_id: NonEmpty
    kind: Literal["REAL_QUOTE", "MODELED"]
    product_id: NonEmpty
    quantity: NormalizedQuantity
    delivered_total_paise: int = Field(gt=0)
    quoted_on: date
    quality_grade: NonEmpty
    terms: NonEmpty
    evidence_ref: NonEmpty


class ActualPurchase(StrictModel):
    ledger_event_id: NonEmpty
    product_id: NonEmpty
    quantity: NormalizedQuantity
    delivered_total_paise: int = Field(gt=0)
    purchased_on: date
    quality_grade: NonEmpty
    terms: NonEmpty


class SavingsResult(StrictModel):
    kind: Literal["MEASURED", "ESTIMATED", "NOT_COMPARABLE"]
    amount: Money | None
    baseline_id: NonEmpty
    ledger_event_id: NonEmpty
    reasons: tuple[str, ...] = ()


def _mismatches(actual: ActualPurchase, base: PriceBaseline, max_days: int) -> list[str]:
    out: list[str] = []
    if actual.product_id != base.product_id:
        out.append("PRODUCT_DIFFERS")
    if (actual.quantity.unit, actual.quantity.value) != (base.quantity.unit, base.quantity.value):
        out.append("QUANTITY_DIFFERS")
    if actual.quality_grade != base.quality_grade:
        out.append("GRADE_DIFFERS")
    if actual.terms != base.terms:
        out.append("TERMS_DIFFER")
    if abs((actual.purchased_on - base.quoted_on).days) > max_days:
        out.append("OUTSIDE_TIME_WINDOW")
    return out


def measure_price_savings(
    actual: ActualPurchase, baseline: PriceBaseline, *, max_days: int = 7
) -> SavingsResult:
    """Signed saving = comparable baseline delivered total - actual delivered total."""
    reasons = _mismatches(actual, baseline, max_days)
    delta = Money(amount_paise=baseline.delivered_total_paise - actual.delivered_total_paise)
    if not reasons and baseline.kind == "REAL_QUOTE":
        return SavingsResult(
            kind="MEASURED",
            amount=delta,
            baseline_id=baseline.baseline_id,
            ledger_event_id=actual.ledger_event_id,
        )
    if not (set(reasons) & {"PRODUCT_DIFFERS", "QUANTITY_DIFFERS"}):
        if baseline.kind == "MODELED":
            reasons = ["MODELED_BASELINE", *reasons]
        return SavingsResult(
            kind="ESTIMATED",
            amount=delta,
            baseline_id=baseline.baseline_id,
            ledger_event_id=actual.ledger_event_id,
            reasons=tuple(reasons),
        )
    return SavingsResult(
        kind="NOT_COMPARABLE",
        amount=None,
        baseline_id=baseline.baseline_id,
        ledger_event_id=actual.ledger_event_id,
        reasons=tuple(reasons),
    )


class AttributionBook:
    """Each ledger posting's saving belongs to at most one decision (no double counting)."""

    def __init__(self) -> None:
        self._claims: dict[str, tuple[str, SavingsResult]] = {}

    def claim(self, decision_id: str, result: SavingsResult) -> None:
        held = self._claims.get(result.ledger_event_id)
        if held is not None:
            if held == (decision_id, result):
                return  # idempotent replay
            raise DoubleAttribution(
                f"Posting {result.ledger_event_id!r} already attributed to decision {held[0]!r}"
            )
        self._claims[result.ledger_event_id] = (decision_id, result)

    def total(self, decision_id: str, kind: Literal["MEASURED", "ESTIMATED"]) -> Money:
        return Money(
            amount_paise=sum(
                r.amount.amount_paise
                for d, r in self._claims.values()
                if d == decision_id and r.kind == kind and r.amount is not None
            )
        )
