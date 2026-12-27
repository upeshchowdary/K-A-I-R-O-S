"""F08 supply outlook rules (scripts/supply/outlook_rules.py): invented numbers only."""

import sys
from collections.abc import Callable, Collection, Iterable, Mapping
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "supply"))
import outlook_rules as rules

LAST = 2026 * 12 + 10  # November 2026 is the last complete month


def mandi(
    years: Iterable[int],
    by_month: Mapping[int, float],
    scale: Callable[[int], float] = lambda y: 1.0,
) -> dict[int, float]:
    """Quantities for whole calendar years; by_month: {0..11: quantity}."""
    return {y * 12 + m: q * scale(y) for y in years for m, q in by_month.items()}


RUSH: dict[int, float] = {0: 100, 1: 900, 2: 900, 3: 200, 4: 100}


def test_filler_values_are_not_trade() -> None:
    # a mandi typing "3.1" every month must not look like one with an even, all-year supply
    cells = mandi(range(2012, 2020), dict.fromkeys(range(12), 3.1))
    assert rules.counted_years(cells, 1, LAST) == {}


def test_a_lasting_switch_from_tonnes_to_quintals_keeps_the_shares() -> None:
    cells = mandi(range(2012, 2024), RUSH, lambda y: 10.0 if y >= 2018 else 1.0)
    crop, _ = rules.shares_by_year({"Adoni": cells}, 1, LAST)
    assert sorted(crop) == list(range(2012, 2024))
    assert crop[2013] == pytest.approx(crop[2020])


def test_one_wild_year_is_dropped() -> None:
    cells = mandi(range(2012, 2020), RUSH, lambda y: 40.0 if y == 2015 else 1.0)
    assert 2015 not in rules.counted_years(cells, 1, LAST)
    assert 2014 in rules.counted_years(cells, 1, LAST)


def test_the_year_still_running_never_counts() -> None:
    cells = mandi(range(2020, 2027), RUSH)
    assert max(rules.counted_years(cells, 1, LAST)) == 2025


def test_mandis_that_come_and_go_do_not_change_the_shares() -> None:
    steady = mandi(range(2010, 2026), RUSH)
    late = mandi(range(2019, 2026), {m: q * 50 for m, q in RUSH.items()})
    crop, _ = rules.shares_by_year({"A": steady, "B": late}, 1, LAST)
    assert crop[2012] == pytest.approx(crop[2022])


def test_rush_crosses_new_year() -> None:
    share = [0.3, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.5]
    assert rules.rush([share]) == [11]
    share = [0.4, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.4]
    assert rules.rush([share]) == [11, 0]


def test_an_even_crop_has_no_rush() -> None:
    assert rules.rush([[1 / 12] * 12]) is None
    assert rules.test_arrivals({y: [1 / 12] * 12 for y in range(2010, 2020)})["pass"] is False


def test_same_months_every_year_pass_and_wandering_months_do_not() -> None:
    peak = [0.02] * 12
    peak[1] = peak[2] = 0.4
    assert rules.test_arrivals({y: peak for y in range(2012, 2020)})["pass"] is True
    moving = {2010 + i: [0.89 if m == (i * 5) % 12 else 0.01 for m in range(12)] for i in range(9)}
    assert rules.test_arrivals(moving)["pass"] is False


def test_too_few_years_never_pass() -> None:
    peak = [0.02] * 12
    peak[1] = peak[2] = 0.4
    assert rules.test_arrivals({y: peak for y in range(2020, 2024)})["pass"] is False


def test_a_steady_rise_over_the_years_is_not_a_dip() -> None:
    prices = {m: 1000 + 10 * (m - 2015 * 12) for m in range(2015 * 12, 2020 * 12)}
    assert rules.dip(prices, 2017 * 12 + 1, 2) == pytest.approx(1.0, abs=0.01)


def test_dip_needs_prices_on_both_sides() -> None:
    prices = {2017 * 12 + m: 1000.0 for m in range(6)}
    assert rules.dip(prices, 2017 * 12 + 1, 2) is None


def series(drop_years: Collection[int]) -> dict[tuple[str, str, str], dict[int, float]]:
    out = {}
    for y in range(2005, 2025):
        for m in range(12):
            out[y * 12 + m] = 800.0 if m in (1, 2) and y in drop_years else 1000.0
    return {(f"M{i}", "Local", "FAQ"): dict(out) for i in range(3)}


def test_a_drop_every_year_passes_and_no_drop_stays_silent() -> None:
    good = rules.test_prices(series(range(2005, 2025)), lambda _: [1, 2], 2, LAST)
    assert good["pass"] and good["right"] == good["years"]
    quiet = rules.test_prices(series([]), lambda _: [1, 2], 2, LAST)
    assert quiet["years"] == 0 and quiet["pass"] is False


def test_a_drop_half_the_time_is_not_proof() -> None:
    half = rules.test_prices(series(range(2005, 2025, 2)), lambda _: [1, 2], 2, LAST)
    assert half["pass"] is False


def test_two_mandis_are_too_few_for_a_year() -> None:
    two = dict(list(series(range(2005, 2025)).items())[:2])
    assert rules.dips_by_year(two, [1, 2], LAST) == {}


def test_so_far_compares_the_same_months_only() -> None:
    cells = mandi(range(2020, 2026), {m: 100 for m in range(12)})
    cells |= {2026 * 12 + m: 150 for m in range(12)}  # December is not over and must not count
    got = rules.so_far(cells, 1, LAST)
    assert got["side"] == "heavier" and got["ratio"] == pytest.approx(1.5) and got["months"] == 11


def test_a_mandi_that_did_not_report_is_not_a_fall() -> None:
    cells = mandi(range(2020, 2026), {m: 100 for m in range(12)})
    cells |= {2026 * 12 + m: 100 for m in range(9)}  # nothing sent for October and November
    assert rules.so_far(cells, 1, LAST) is None


def test_an_unsteady_scale_gives_no_comparison() -> None:
    cells = mandi(range(2020, 2027), {m: 100 for m in range(12)}, lambda y: 9 if y == 2024 else 1)
    assert rules.so_far(cells, 1, LAST) is None


def test_rank_correlation_direction() -> None:
    rho, p = rules.rank_correlation([1, 2, 3, 4, 5, 6, 7, 8], [8, 7, 6, 5, 4, 3, 2, 1])
    assert rho == pytest.approx(-1) and p < 0.01


def test_a_change_of_unit_this_year_is_not_a_rise() -> None:
    cells = mandi(range(2019, 2027), {m: 100 for m in range(12)}, lambda y: 10 if y >= 2025 else 1)
    assert rules.so_far(cells, 1, LAST) is None  # changed last year
    cells = mandi(range(2019, 2027), {m: 100 for m in range(12)}, lambda y: 10 if y == 2026 else 1)
    assert rules.so_far(cells, 1, LAST) is None  # changed this year


def test_a_quiet_first_month_is_not_a_sign() -> None:
    year = {10: 5, 0: 100, 1: 100, 2: 100, 11: 100}
    cells = {k: q * 12 for k, q in mandi(range(2019, 2027), year).items() if k <= LAST}
    assert rules.so_far(cells, 11, LAST) is None  # the crop year began in November


def test_a_mandi_that_repeats_one_price_is_left_out_of_the_later_check() -> None:
    flat = {2017 * 12 + m: 1000.0 for m in range(-12, 24)}
    assert rules.dip(flat, 2017 * 12 + 1, 2) == 1.0
    assert rules.dip(flat, 2017 * 12 + 1, 2, moving=True) is None


def test_a_month_the_whole_site_lost_is_not_a_month_without_crop() -> None:
    lost = {2018 * 12 + m for m in (3, 4, 5)}
    many = {f"M{i}": mandi(range(2012, 2024), dict.fromkeys(range(12), 100)) for i in range(12)}
    many = {n: {k: q for k, q in c.items() if k not in lost} for n, c in many.items()}
    gaps = rules.site_gaps([many])
    assert gaps == lost
    # without the rule the other nine months of 2018 look busier than they were
    assert max(rules.shares_by_year(many, 1, LAST)[0][2018]) == pytest.approx(1 / 9)
    assert 2018 not in rules.shares_by_year(many, 1, LAST, gaps)[0]


def test_one_silent_mandi_is_not_a_lost_month() -> None:
    many = {f"M{i}": mandi(range(2012, 2024), dict.fromkeys(range(12), 100)) for i in range(12)}
    many["M0"] = {k: q for k, q in many["M0"].items() if k != 2018 * 12 + 4}
    assert rules.site_gaps([many]) == set()


def test_an_earlier_year_with_a_missing_month_is_not_the_usual() -> None:
    # seen for real: Kurnool sent no onion figure for September and October 2024, so an ordinary
    # 2026 was shown as 67% more than usual
    cells = mandi(range(2020, 2027), {m: 100 for m in range(12)})
    for y in (2023, 2024):
        del cells[y * 12 + 3]
    got = rules.so_far(cells, 1, LAST)
    assert got["years"] == [2021, 2022, 2025] and got["side"] == "usual"
    del cells[2025 * 12 + 3]
    assert rules.so_far(cells, 1, LAST) is None
