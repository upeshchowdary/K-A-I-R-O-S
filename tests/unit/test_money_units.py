"""Synthetic numeric slices, not feature or accounting-policy certification."""

from decimal import Decimal, localcontext
from typing import Any
from uuid import uuid4

import pytest
from hypothesis import given
from hypothesis import strategies as st

from farmmargin.core.money import Money, line_total_paise, sum_money, unit_cost_inr
from farmmargin.core.units import PackageWeight, normalize_quantity

pytestmark = pytest.mark.unit
D = Decimal


def test_gold_area_and_mass() -> None:
    area = normalize_quantity(D("2"), "acre", source="manual")
    assert area.value == D("0.80937128448")
    assert area.unit == "ha"
    assert area.original_value == D("2") and area.original_unit == "acre"
    assert area.source == "manual"
    assert normalize_quantity(D("1"), "quintal").value == D("100")
    assert normalize_quantity(D("500"), "g").value == D("0.5")
    assert normalize_quantity(D("1"), "m3").value == D("1000")


@pytest.mark.parametrize("bad", [True, 1.2, "1", None, 2**63, -(2**63) - 1])
def test_money_rejects_non_integer_or_overflow(bad: Any) -> None:
    with pytest.raises(ValueError):
        Money(amount_paise=bad)


@pytest.mark.parametrize("bad", [True, 1.2, None, D("NaN"), D("Infinity"), D("1e100"), D("1e-40")])
def test_quantities_reject_unsafe_inputs(bad: Any) -> None:
    with pytest.raises(ValueError):
        normalize_quantity(bad, "kg")


def test_money_boundaries_and_rounding() -> None:
    assert line_total_paise(D("3"), D("0.005")) == 2
    assert line_total_paise(D("3"), D("-0.005")) == -2
    assert Money(amount_paise=-101).format_inr() == "INR -1.01"
    assert Money(amount_paise=0).format_inr() == "INR 0.00"
    with pytest.raises(ValueError):
        Money(amount_paise=-(2**63)).reverse()
    with pytest.raises(ValueError):
        sum_money([Money(amount_paise=2**63 - 1), Money(amount_paise=1)])
    with pytest.raises(ValueError):
        line_total_paise(D("-1"), D("2"))


def test_context_does_not_change_arithmetic() -> None:
    with localcontext() as ctx:
        ctx.prec = 3
        assert normalize_quantity(D("2"), "acre").value == D("0.80937128448")
        assert line_total_paise(D("123456.78"), D("12.3456")) == 152414802


def test_derived_scale_preserves_exact_convertible_values() -> None:
    assert normalize_quantity(D("1." + "0" * 30), "acre").value == D("0.40468564224")
    assert normalize_quantity(D("0e-30"), "g").value == 0
    with pytest.raises(ValueError):
        normalize_quantity(D("1e-30"), "g")


def test_verified_bag_and_invalid_dimensions() -> None:
    with pytest.raises(ValueError):
        normalize_quantity(D("2"), "bag")
    package = PackageWeight(value_kg=D("50"), evidence_id=uuid4())
    bags = normalize_quantity(D("2"), "bag", package_weight=package)
    assert bags.value == 100 and bags.package_weight == package
    with pytest.raises(ValueError):
        normalize_quantity(D("2"), "acre", expected_dimension="mass")
    with pytest.raises(ValueError):
        normalize_quantity(D("-2"), "kg")
    with pytest.raises(ValueError):
        normalize_quantity(D("1"), "sack")
    with pytest.raises(ValueError):
        normalize_quantity(D("1"), "kg", package_weight=package)
    with pytest.raises(ValueError):
        PackageWeight(value_kg=D("0"), evidence_id=uuid4())


def test_f03_numeric_pack_costs() -> None:
    half = normalize_quantity(D("500"), "g")
    full = normalize_quantity(D("1"), "kg")
    assert unit_cost_inr(Money(amount_paise=30000), half) == D("600")
    assert unit_cost_inr(Money(amount_paise=55000), full) == D("550")
    assert unit_cost_inr(Money(amount_paise=65000), full) == D("650")
    with pytest.raises(ValueError):
        unit_cost_inr(Money(amount_paise=1), normalize_quantity(D("0"), "kg"))
    with pytest.raises(ValueError):
        unit_cost_inr(Money(amount_paise=1), normalize_quantity(D("1"), "ha"))


def test_f07_numeric_sum_and_reversal() -> None:
    costs = [Money(amount_paise=p * 100) for p in [20000, 10000, 5000, 6000, 4000]]
    assert (Money(amount_paise=8000000) - sum_money(costs)).amount_paise == 3500000
    assert (
        sum_money([Money(amount_paise=100000), Money(amount_paise=100000).reverse()]).amount_paise
        == 0
    )


def test_f11_numeric_area_boundary() -> None:
    assert normalize_quantity(D("2"), "ha").value <= 2
    assert normalize_quantity(D("2.0001"), "ha").value > 2


@pytest.mark.property
@given(st.integers(min_value=-(2**63) + 1, max_value=2**63 - 1))
def test_reversal_conserves_paise(paise: int) -> None:
    value = Money(amount_paise=paise)
    assert (value + value.reverse()).amount_paise == 0


@pytest.mark.property
@given(st.integers(min_value=0, max_value=10**12))
def test_mass_roundtrip(milligrams: int) -> None:
    grams = D(milligrams) / 1000
    kg = normalize_quantity(grams, "g").value
    assert normalize_quantity(kg * 1000, "g").value == kg
    assert kg * 1000000 == milligrams


@pytest.mark.property
@given(st.lists(st.integers(min_value=-(10**9), max_value=10**9), max_size=100))
def test_line_sums_reconcile(paise: list[int]) -> None:
    assert sum_money([Money(amount_paise=p) for p in paise]).amount_paise == sum(paise)


@pytest.mark.parametrize("bad", ["1_000", " 1", "1,000", "2 kg", "1/2"])
def test_decimal_text_rejects_ambiguous_notation(bad: Any) -> None:
    with pytest.raises(ValueError):
        normalize_quantity(bad, "kg")


def test_positive_cost_cannot_round_to_zero() -> None:
    with pytest.raises(ValueError, match="precision"):
        unit_cost_inr(Money(amount_paise=1), normalize_quantity(D("1e18"), "kg"))


@pytest.mark.property
@given(
    st.integers(min_value=0, max_value=10**8),
    st.integers(min_value=-(10**8), max_value=10**8),
)
def test_line_rounding_against_integer_oracle(
    qty_thousandths: int, price_ten_thousandths: int
) -> None:
    # Exact independent rational oracle: paise = q*p / 100000.
    numerator = qty_thousandths * price_ten_thousandths
    magnitude = (abs(numerator) * 2 + 100000) // 200000
    expected = -magnitude if numerator < 0 else magnitude
    assert line_total_paise(D(qty_thousandths) / 1000, D(price_ten_thousandths) / 10000) == expected


def test_money_json_and_immutability() -> None:
    value = Money(amount_paise=101)
    assert Money.model_validate_json(value.model_dump_json()) == value
    for payload in (
        '{"amount_paise":1.0}',
        '{"amount_paise":true}',
        '{"amount_paise":1,"currency":"USD"}',
        '{"amount_paise":1,"extra":0}',
    ):
        with pytest.raises(ValueError):
            Money.model_validate_json(payload)
    with pytest.raises(ValueError):
        value.amount_paise = 2


def test_normalized_quantity_cannot_be_forged() -> None:
    from farmmargin.core.units import NormalizedQuantity

    valid = normalize_quantity(D("2"), "acre", source="geodesic")
    assert NormalizedQuantity.model_validate_json(valid.model_dump_json()) == valid
    with pytest.raises(ValueError):
        NormalizedQuantity.model_validate(valid.model_dump() | {"value": D("2")})
