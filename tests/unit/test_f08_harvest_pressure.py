from decimal import Decimal as D

import pytest

from farmmargin.domain.market.harvest_pressure import (
    PressureClass,
    PressureThresholds,
    aggregate_samples,
    pressure,
    production_kg,
    split_harvest,
)

pytestmark = pytest.mark.unit

T = PressureThresholds(low=D("0.7"), high=D("1.3"), reviewed=True)


def test_f08_t01_production_and_weekly_split() -> None:
    prod = production_kg(D(1000), D(4000))
    assert prod == D(4_000_000)
    s = split_harvest(prod, {"W1": D("0.25"), "W2": D("0.50"), "W3": D("0.25")})
    assert list(s.weekly_kg.values()) == [D(1_000_000), D(2_000_000), D(1_000_000)]
    assert s.out_of_window_kg == 0
    assert sum(s.weekly_kg.values()) + s.out_of_window_kg == prod


def test_out_of_window_mass_is_explicit_and_fractions_must_sum_to_one() -> None:
    s = split_harvest(D(1000), {"W1": D("0.6")}, D("0.4"))
    assert s.out_of_window_kg == D(400)
    with pytest.raises(ValueError):
        split_harvest(D(1000), {"W1": D("0.6")}, D("0.3"))
    with pytest.raises(ValueError):
        split_harvest(D(1000), {"W1": D("1.2"), "W2": D("-0.2")})


def test_state_samples_are_the_samplewise_sum_of_districts() -> None:
    state = aggregate_samples({"A": [D(1), D(5)], "B": [D(2), D(1)]})
    assert state == [D(3), D(6)]
    with pytest.raises(ValueError):
        aggregate_samples({"A": [D(1)], "B": [D(1), D(2)]})


def test_f08_t02_ratio_reported_but_not_high_until_calibrated() -> None:
    p = pressure(D(150_000), D(1), D(100_000), 5, None)
    assert p.ratio == D("1.5")
    assert p.classification is PressureClass.INSUFFICIENT_EVIDENCE
    assert p.reasons == ("THRESHOLDS_UNCALIBRATED",)
    unreviewed = PressureThresholds(low=D("0.7"), high=D("1.3"), reviewed=False)
    assert pressure(D(150_000), D(1), D(100_000), 5, unreviewed).classification is (
        PressureClass.INSUFFICIENT_EVIDENCE
    )


def test_classification_with_reviewed_thresholds() -> None:
    assert (
        pressure(D(150_000), D(1), D(100_000), 5, T).classification is PressureClass.HIGH_PRESSURE
    )
    assert pressure(D(100_000), D(1), D(100_000), 5, T).classification is PressureClass.NORMAL_RANGE
    assert pressure(D(60_000), D(1), D(100_000), 5, T).classification is PressureClass.LOW_PRESSURE


def test_unknown_inputs_are_never_zero_or_high() -> None:
    for share, ref, seasons, reason in [
        (None, D(100), 5, "ARRIVAL_SHARE_UNKNOWN"),
        (D(1), None, 5, "REFERENCE_ARRIVAL_MISSING"),
        (D(1), D(0), 5, "REFERENCE_ARRIVAL_NOT_POSITIVE"),
        (D(1), D(100), 2, "REFERENCE_SUPPORT_BELOW_3_SEASONS"),
    ]:
        p = pressure(D(500), share, ref, seasons, T)
        assert p.classification is PressureClass.INSUFFICIENT_EVIDENCE
        assert p.ratio is None
        assert reason in p.reasons


def test_production_is_not_arrival_and_demand_stays_unknown() -> None:
    p = pressure(D(1000), D("0.4"), D(400), 5, T)
    assert p.ratio == D(1)  # only 40% of production is treated as market arrival
    assert p.demand_unknown is True
    assert (
        pressure(D(1000), D("0.4"), D(400), 5, T, verified_demand_kg=D(900)).demand_unknown is False
    )
