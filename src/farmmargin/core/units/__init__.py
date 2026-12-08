"""Exact canonical conversions. No inference of bag weight or measurement source."""

from decimal import Decimal, localcontext
from typing import Literal
from uuid import UUID

from pydantic import Field, model_validator

from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel, exact_decimal

Dimension = Literal["area", "mass", "length", "volume"]
QuantitySource = Literal["manual", "geodesic", "observed", "derived", "unspecified"]
# Canonical volume is litres; m3 is exactly 1000 L.
FACTORS: dict[str, tuple[Dimension, str, Decimal]] = {
    "ha": ("area", "ha", Decimal("1")),
    "acre": ("area", "ha", Decimal("0.40468564224")),
    # Land-record units in AP/Telangana, exact from the acre: 100 cents = 40 guntas = 1 acre.
    "cent": ("area", "ha", Decimal("0.0040468564224")),
    "gunta": ("area", "ha", Decimal("0.010117141056")),
    "kg": ("mass", "kg", Decimal("1")),
    "g": ("mass", "kg", Decimal("0.001")),
    "quintal": ("mass", "kg", Decimal("100")),
    "tonne": ("mass", "kg", Decimal("1000")),  # metric tonne
    "m": ("length", "m", Decimal("1")),
    "cm": ("length", "m", Decimal("0.01")),
    "L": ("volume", "L", Decimal("1")),
    "ml": ("volume", "L", Decimal("0.001")),  # pesticide bottles are sold in ml
    "m3": ("volume", "L", Decimal("1000")),
}


class PackageWeight(StrictModel):
    """Reference to a verified net-weight record; caller must authorize that evidence."""

    value_kg: ExactDecimal = Field(gt=0)
    evidence_id: UUID


class NormalizedQuantity(StrictModel):
    original_value: ExactDecimal = Field(ge=0)
    original_unit: str
    value: ExactDecimal = Field(ge=0)
    unit: Literal["ha", "kg", "m", "L"]
    dimension: Dimension
    source: QuantitySource = "unspecified"
    package_weight: PackageWeight | None = None

    @model_validator(mode="after")
    def validate_conversion(self) -> "NormalizedQuantity":
        dimension, unit, factor = _factor(self.original_unit, self.package_weight)
        with localcontext(WORK_CONTEXT):
            expected = self.original_value * factor
        if self.dimension != dimension or self.unit != unit or self.value != expected:
            raise ValueError("Canonical quantity does not match original value and unit")
        return self


def _factor(unit: str, package: PackageWeight | None) -> tuple[Dimension, str, Decimal]:
    if unit == "bag":
        if package is None:
            raise ValueError("Bag conversion requires verified package weight and evidence")
        return "mass", "kg", package.value_kg
    if package is not None:
        raise ValueError("Package weight is only valid for bags")
    if unit not in FACTORS:
        raise ValueError("Unsupported or ambiguous unit")
    return FACTORS[unit]


def normalize_quantity(
    value: Decimal,
    unit: str,
    *,
    package_weight: PackageWeight | None = None,
    expected_dimension: Dimension | None = None,
    source: QuantitySource = "unspecified",
) -> NormalizedQuantity:
    original = exact_decimal(value)
    dimension, canonical_unit, factor = _factor(unit, package_weight)
    if expected_dimension is not None and dimension != expected_dimension:
        raise ValueError("Incompatible quantity dimension")
    with localcontext(WORK_CONTEXT):
        canonical = original * factor
        # Remove insignificant zeros when product scale exceeds the storage contract.
        digits = canonical.as_tuple()
        if len(digits.digits) > 38 or (isinstance(digits.exponent, int) and digits.exponent < -30):
            canonical = canonical.normalize()
    return NormalizedQuantity.model_validate(
        dict(
            original_value=original,
            original_unit=unit,
            value=canonical,
            unit=canonical_unit,
            dimension=dimension,
            source=source,
            package_weight=package_weight,
        )
    )
