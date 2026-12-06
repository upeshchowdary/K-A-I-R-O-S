"""Integer-paise money. Half-up is provisional for local/synthetic calculation."""

from collections.abc import Iterable
from decimal import Decimal, localcontext
from typing import Literal

from pydantic import Field

from farmmargin.core.numeric import WORK_CONTEXT, StrictModel, exact_decimal
from farmmargin.core.units import NormalizedQuantity

MIN_PAISE = -(2**63)
MAX_PAISE = 2**63 - 1


class Money(StrictModel):
    currency: Literal["INR"] = "INR"
    amount_paise: int = Field(ge=MIN_PAISE, le=MAX_PAISE)

    def __add__(self, other: "Money") -> "Money":
        if not isinstance(other, Money):
            return NotImplemented
        return Money(amount_paise=self.amount_paise + other.amount_paise)

    def __sub__(self, other: "Money") -> "Money":
        if not isinstance(other, Money):
            return NotImplemented
        return Money(amount_paise=self.amount_paise - other.amount_paise)

    def reverse(self) -> "Money":
        return Money(amount_paise=-self.amount_paise)

    def format_inr(self) -> str:
        sign = "-" if self.amount_paise < 0 else ""
        rupees, paise = divmod(abs(self.amount_paise), 100)
        return f"INR {sign}{rupees}.{paise:02d}"


def sum_money(values: Iterable[Money]) -> Money:
    # Python integers accumulate exactly; enforce storage bounds on the final total.
    return Money(amount_paise=sum(item.amount_paise for item in values))


def line_total_paise(quantity: Decimal, unit_price_inr: Decimal) -> int:
    """Multiply compatible normalized quantity/price, round once at line boundary.

    Negative prices represent credits. Negative physical quantities are forbidden.
    This does not post a ledger entry or approve an accounting policy.
    """
    qty, price = exact_decimal(quantity), exact_decimal(unit_price_inr)
    if qty < 0:
        raise ValueError("Physical quantity cannot be negative")
    with localcontext(WORK_CONTEXT):
        total = (qty * price * 100).quantize(Decimal("1"))
    return Money(amount_paise=int(total)).amount_paise


def unit_cost_inr(total: Money, quantity: NormalizedQuantity) -> Decimal:
    """Comparison INR/kg rounded half-up to 18 places; never used for posting."""
    if quantity.dimension != "mass" or quantity.unit != "kg" or quantity.value <= 0:
        raise ValueError("Unit-cost comparison requires positive verified mass in kg")
    if total.amount_paise < 0:
        raise ValueError("Purchase comparison total cannot be negative")
    with localcontext(WORK_CONTEXT):
        result = (Decimal(total.amount_paise) / 100 / quantity.value).quantize(Decimal("1e-18"))
    if total.amount_paise > 0 and result == 0:
        raise ValueError("Positive unit cost is below supported comparison precision")
    return result
