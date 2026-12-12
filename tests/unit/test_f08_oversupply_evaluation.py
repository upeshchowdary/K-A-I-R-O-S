"""F08 oversupply evaluation. ALL fixtures here are SYNTHETIC (invented numbers, invented ids)."""

from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal

import pytest

from farmmargin.domain.agronomy.profiles import MonthDay, SeasonWindow
from farmmargin.domain.market.oversupply_evaluation import (
    THRESHOLDS,
    Anomaly,
    BacktestCounts,
    Confidence,
    EvaluationThresholds,
    OversupplyResult,
    PriceObservation,
    ProductionRecord,
    Reason,
    UnresolvedRow,
    assess,
    price_anomaly,
    price_window,
    production_anomaly,
    run_backtest,
)
from farmmargin.domain.market.stats_mapping import SeasonKind

pytestmark = pytest.mark.unit

SYNTHETIC_REGION = "XX-SYN.district-a@2014"  # SYNTHETIC
SYNTHETIC_CROP = "SyntheticCrop"
SYNTHETIC_CROP_ID = "synthetic-crop"
WINDOW = SeasonWindow(start=MonthDay(month=11, day=1), end=MonthDay(month=12, day=31))
D = Decimal


def _prod(year: str, value: str | None, *, crop: str = SYNTHETIC_CROP, unit: str = "Tonnes",
          season: SeasonKind = SeasonKind.KHARIF, region: str = SYNTHETIC_REGION) -> ProductionRecord:  # fmt: skip
    return ProductionRecord(region, crop, season, year, None if value is None else D(value), unit)


def _prices(start_year: int, price: str, days: int = 40) -> list[PriceObservation]:
    """SYNTHETIC: one market, one price per day from 1 Nov of `start_year`."""
    first = date(start_year, 11, 1)
    return [
        PriceObservation(
            SYNTHETIC_REGION, SYNTHETIC_CROP_ID, "syn.mkt.1", first + timedelta(i), D(price)
        )
        for i in range(days)
    ]


def _run(production: list[ProductionRecord], prices: list[PriceObservation], **kw: object):  # type: ignore[no-untyped-def]
    return run_backtest(
        production, prices, crop_map={SYNTHETIC_CROP: SYNTHETIC_CROP_ID},
        harvest_windows={(SYNTHETIC_CROP_ID, SeasonKind.KHARIF): WINDOW}, **kw,  # type: ignore[arg-type]
    )  # fmt: skip


def test_production_needs_three_strictly_prior_seasons() -> None:
    series = {"2015-16": D(100), "2016-17": D(100), "2017-18": D(130)}
    a = production_anomaly(series, "2017-18")
    assert a.ratio is None and Reason.MISSING_SEASONS in a.reasons
    series["2018-19"] = D(150)
    b = production_anomaly(series, "2018-19")
    assert b.ratio == D(150) / D(100) and b.prior_seasons == ("2015-16", "2016-17", "2017-18")


def test_missing_season_is_skipped_not_zero() -> None:
    series: dict[str, Decimal | None] = {
        "2015-16": D(100), "2016-17": None, "2017-18": D(100), "2018-19": D(120),
    }  # fmt: skip
    a = production_anomaly(series, "2018-19")
    assert a.ratio is None and Reason.MISSING_SEASONS in a.reasons  # only 2 prior, gap not filled
    series["2014-15"] = D(100)
    assert production_anomaly(series, "2018-19").baseline == D(100)  # never a 0 in the median


def test_reported_zero_baseline_is_not_positive() -> None:
    series = {y: D(0) for y in ("2015-16", "2016-17", "2017-18")} | {"2018-19": D(5)}
    a = production_anomaly(series, "2018-19")
    assert a.ratio is None and Reason.PRODUCTION_BASELINE_NOT_POSITIVE in a.reasons


def test_future_season_does_not_change_result() -> None:
    base = {"2015-16": D(100), "2016-17": D(110), "2017-18": D(90), "2018-19": D(150)}
    before = production_anomaly(base, "2018-19")
    after = production_anomaly(base | {"2019-20": D(999), "2020-21": D(1)}, "2018-19")
    assert before == after
    prices = _prices(2015, "20") + _prices(2016, "20") + _prices(2017, "20") + _prices(2018, "15")
    daily = {p.day: p.modal_inr_per_kg for p in prices}
    p1, _ = price_anomaly(daily, WINDOW, "2018-19")
    daily_future = daily | {p.day: p.modal_inr_per_kg for p in _prices(2019, "1")}
    p2, _ = price_anomaly(daily_future, WINDOW, "2018-19")
    assert p1 == p2 and p1.ratio == D("0.75")


def test_rabi_window_anchors_in_second_calendar_year() -> None:
    rabi = SeasonWindow(start=MonthDay(month=2, day=1), end=MonthDay(month=4, day=30))
    assert price_window(rabi, "2018-19", 30) == (date(2019, 2, 1), date(2019, 5, 30))
    assert price_window(WINDOW, "2018-19", 0) == (date(2018, 11, 1), date(2018, 12, 31))


def test_price_days_below_minimum_and_no_days() -> None:
    daily = {p.day: p.modal_inr_per_kg for p in _prices(2018, "20", days=5)}
    a, days = price_anomaly(daily, WINDOW, "2018-19")
    assert days == 5 and Reason.PRICE_DAYS_BELOW_MIN in a.reasons
    b, days = price_anomaly(daily, WINDOW, "2019-20")
    assert days == 0 and Reason.NO_PRICE_DAYS in b.reasons
    assert Reason.PRICE_BASELINE_BELOW_MIN_SEASONS in b.reasons


def _full_history() -> tuple[list[ProductionRecord], list[PriceObservation]]:
    """SYNTHETIC history: 2018-19 high production + price fall (TP); 2019-20 normal, flat (TN);
    2020-21 high production but price flat (FP)."""
    prod = [_prod("2015-16", "100"), _prod("2016-17", "100"), _prod("2017-18", "100"),
            _prod("2018-19", "130"), _prod("2019-20", "100"), _prod("2020-21", "140")]  # fmt: skip
    prices = (_prices(2015, "20") + _prices(2016, "20") + _prices(2017, "20")
              + _prices(2018, "16") + _prices(2019, "20") + _prices(2020, "20"))  # fmt: skip
    return prod, prices


def test_backtest_counts_and_rates() -> None:
    prod, prices = _full_history()
    report = _run(prod, prices)
    c = report.counts
    assert (c.tp, c.fp, c.fn, c.tn) == (1, 1, 0, 1)
    out = report.as_dict()
    assert out["overall"]["hit_rate"] == "1.0000"
    assert out["overall"]["false_alarm_rate"] == "0.5000"
    assert out["overall"]["small_sample"] is True
    assert out["coverage"]["attempted_cells"] == 6 and out["coverage"]["evaluated_cells"] == 3
    assert out["coverage"]["abstained_by_primary_reason"] == {"MISSING_SEASONS": 3}
    assert out["thresholds"]["version"] == THRESHOLDS.version
    assert out["thresholds"]["price_deflation"].startswith("NONE")
    assert all("ARRIVALS_UNAVAILABLE" in case["reasons"] for case in out["cases"])
    bands = out["calibration_by_production_ratio_band"]
    assert sum(b["cases"] for b in bands) == 3


def test_rates_are_none_with_zero_denominator() -> None:
    out = BacktestCounts().as_dict()
    assert out["hit_rate"] is None and out["false_alarm_rate"] is None
    assert out["precision"] is None and out["base_rate"] is None and out["small_sample"] is True


def test_no_mapped_market_and_unmapped_crop() -> None:
    prod, _ = _full_history()
    report = _run(prod, [])
    assert report.counts.evaluated == 0
    assert all(Reason.NO_MAPPED_MARKET in c.reasons for c in report.cases)
    other = run_backtest(prod, [], crop_map={}, harvest_windows={})
    assert all(Reason.CROP_NOT_MAPPED in c.reasons for c in other.cases)


def test_harvest_window_missing_blocks_price() -> None:
    prod, prices = _full_history()
    report = run_backtest(prod, prices, crop_map={SYNTHETIC_CROP: SYNTHETIC_CROP_ID},
                          harvest_windows={})  # fmt: skip
    assert report.counts.evaluated == 0
    assert all(Reason.HARVEST_WINDOW_MISSING in c.reasons for c in report.cases)


def test_unit_and_basis_blocked_crops_are_not_evaluated() -> None:
    prod, prices = _full_history()
    bales = [_prod(r.crop_year, str(r.production), unit="Bales") for r in prod]
    report = _run(bales, prices)
    assert report.counts.evaluated == 0
    assert all(Reason.UNIT_BLOCKED_CROP in c.reasons for c in report.cases)
    rice = [_prod(r.crop_year, str(r.production), crop="Rice") for r in prod]
    report = run_backtest(rice, prices, crop_map={"Rice": SYNTHETIC_CROP_ID},
                          harvest_windows={(SYNTHETIC_CROP_ID, SeasonKind.KHARIF): WINDOW})  # fmt: skip
    assert all(Reason.UNIT_BLOCKED_CROP in c.reasons for c in report.cases)


def test_era_straddle_rows_are_counted_not_merged() -> None:
    prod, prices = _full_history()
    straddle = UnresolvedRow("Synthetic District", SYNTHETIC_CROP, "2021-22", Reason.ERA_STRADDLE)
    out = _run(prod, prices, unresolved=[straddle]).as_dict()
    assert out["coverage"]["unresolved_production_rows"] == {"ERA_STRADDLE": 1}
    assert all(c["crop_year"] != "2021-22" for c in out["cases"])


def test_other_era_prices_do_not_leak() -> None:
    prod, prices = _full_history()
    moved = [PriceObservation("XX-SYN.district-a@2022", p.crop_id, p.market_id, p.day,
                              p.modal_inr_per_kg) for p in prices]  # fmt: skip
    report = _run(prod, moved)
    assert report.counts.evaluated == 0
    assert all(Reason.NO_MAPPED_MARKET in c.reasons for c in report.cases)


def test_conflicting_production_values_abstain() -> None:
    prod, prices = _full_history()
    report = _run([*prod, _prod("2018-19", "90")], prices)
    case = next(c for c in report.cases if c.crop_year == "2018-19")
    assert Reason.PRODUCTION_CONFLICT in case.reasons and not case.evaluated


def test_granularity_conflict_abstains() -> None:
    prod, prices = _full_history()
    whole = _prod("2018-19", "500", season=SeasonKind.WHOLE_YEAR)
    report = _run([*prod, whole], prices)
    case = next(c for c in report.cases
                if c.crop_year == "2018-19" and c.season is SeasonKind.KHARIF)  # fmt: skip
    assert Reason.GRANULARITY_CONFLICT in case.reasons and report.counts.evaluated == 2


def _anomaly(ratio: str) -> Anomaly:
    return Anomaly(D(ratio), D(ratio), D(1), ("a", "b", "c"), ())


SKILLED = BacktestCounts(tp=10, fp=5, fn=5, tn=20)  # SYNTHETIC: precision 0.67 > base 0.375


def test_assess_elevated_is_capped_low_without_arrivals() -> None:
    a = assess(_anomaly("1.40"), 3, SKILLED)
    assert a.result is OversupplyResult.OVERSUPPLY_RISK_ELEVATED
    assert a.uncapped_confidence is Confidence.HIGH and a.confidence is Confidence.LOW
    assert a.reasons == (Reason.ARRIVALS_UNAVAILABLE,)
    n = assess(_anomaly("1.00"), 3, SKILLED)
    assert n.result is OversupplyResult.NOT_ELEVATED and n.confidence is Confidence.LOW
    assert Reason.ARRIVALS_UNAVAILABLE in n.reasons


def test_assess_never_from_production_alone() -> None:
    small = assess(_anomaly("2.00"), 3, BacktestCounts(tp=3))
    assert small.result is OversupplyResult.INSUFFICIENT_EVIDENCE
    assert Reason.BACKTEST_EVIDENCE_INSUFFICIENT in small.reasons
    no_price = assess(_anomaly("2.00"), 2, SKILLED)
    assert Reason.PRICE_BASELINE_BELOW_MIN_SEASONS in no_price.reasons
    assert no_price.confidence is None
    no_skill = assess(_anomaly("2.00"), 3, BacktestCounts(tp=5, fp=15, fn=5, tn=15))
    assert no_skill.result is OversupplyResult.INSUFFICIENT_EVIDENCE
    assert Reason.BACKTEST_NO_SKILL in no_skill.reasons
    unsupported = assess(Anomaly(None, None, None, (), (Reason.MISSING_SEASONS,)), 3, SKILLED)
    assert unsupported.result is OversupplyResult.INSUFFICIENT_EVIDENCE
    assert unsupported.reasons[0] is Reason.MISSING_SEASONS


def test_thresholds_validate_and_region_needs_version() -> None:
    with pytest.raises(ValueError):
        EvaluationThresholds("v", D("0.9"), D("1.3"), D("0.9"), 15, 30, 30, (D(1),))
    with pytest.raises(ValueError):
        ProductionRecord("XX-SYN.district-a", SYNTHETIC_CROP, SeasonKind.KHARIF, "2018-19",
                         D(1), "Tonnes")  # fmt: skip
    with pytest.raises(ValueError):
        PriceObservation(SYNTHETIC_REGION, SYNTHETIC_CROP_ID, "m", date(2019, 1, 1), D(0))


def test_report_declares_that_it_shows_association_not_foresight() -> None:
    prod, prices = _full_history()
    out = _run(prod, prices).as_dict()
    assert out["timing"].startswith("ASSOCIATION_ONLY")


def test_a_prior_price_window_still_open_at_the_target_is_never_used() -> None:
    prices = _prices(2015, "20") + _prices(2016, "20") + _prices(2017, "20") + _prices(2018, "15")
    daily = {p.day: p.modal_inr_per_kg for p in prices}
    # a long tail makes the 2017-18 window run past the opening of the 2018-19 window: it is skipped
    anomaly, _ = price_anomaly(daily, WINDOW, "2018-19", replace(THRESHOLDS, post_harvest_days=400))
    assert "2017-18" not in anomaly.prior_seasons
    assert all(y < "2017-18" for y in anomaly.prior_seasons)


def test_a_baseline_uses_only_its_own_region_version_never_a_later_boundary() -> None:
    old, new = "XX-SYN.district-a@2014", "XX-SYN.district-a@2022"
    # the 2022 version has huge values; they must not enter the 2014 baseline or its anomaly
    prod = [_prod(y, v, region=old) for y, v in
            (("2015-16", "100"), ("2016-17", "100"), ("2017-18", "100"), ("2018-19", "100"))]  # fmt: skip
    prod += [_prod(y, "100000", region=new) for y in ("2015-16", "2016-17", "2017-18")]
    prices = _prices(2015, "20") + _prices(2016, "20") + _prices(2017, "20") + _prices(2018, "20")
    report = _run(prod, prices)
    case = next(c for c in report.cases if c.crop_year == "2018-19" and c.region_id == old)
    assert case.production is not None and case.production.ratio == D("1")
