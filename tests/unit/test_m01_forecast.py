"""M01 point-in-time features, baselines and backtest (P05-T01). SYNTHETIC prices only.

The synthetic market keeps real mandi habits: closed on Sundays (a documented closure), a day's
price published that evening at 18:00 India time, the odd unreported day, and corrections
published days later.
"""

from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from farmmargin.intelligence.ml.forecast import (
    HORIZONS,
    IST,
    METHODS,
    Forecaster,
    PriceRevision,
    SeriesHistory,
    SeriesKey,
    backtest,
    empirical_quantile,
    features,
    label,
    median,
    pinball,
)

pytestmark = pytest.mark.unit
KEY = SeriesKey(market_id="SYN-MKT", crop_id="paddy", variety_id="common", grade_id="FAQ")
START = date(2026, 1, 5)  # a Monday


def _rev(
    d: date, price: str | None, *, revision: int = 1, delay_h: int = 18, key: SeriesKey = KEY
) -> PriceRevision:
    return PriceRevision(
        key=key,
        market_date=d,
        revision=revision,
        available_at=datetime.combine(d, time(), IST) + timedelta(hours=delay_h),
        status="REPORTED" if price is not None else "SOURCE_CLOSED",
        modal_inr_per_kg=None if price is None else Decimal(price),
    )


def _synthetic(days: int, *, step: int = 7) -> list[PriceRevision]:
    """SYNTHETIC: a deterministic saw-tooth around Rs 22/kg, Sundays closed, every 11th day
    unreported, every 13th day corrected three days later."""
    out = []
    for i in range(days):
        d = START + timedelta(days=i)
        if d.weekday() == 6:
            out.append(_rev(d, None))
            continue
        if i % 11 == 10:
            continue
        paise = 2200 + (i * step) % 60 - 30
        out.append(_rev(d, f"{paise / 100:.2f}"))
        if i % 13 == 12:
            out.append(_rev(d, f"{(paise + 40) / 100:.2f}", revision=2, delay_h=18 + 72))
    return out


HISTORY = SeriesHistory(KEY, _synthetic(400))


def test_revision_is_used_only_once_published() -> None:
    d = START + timedelta(days=12)  # corrected three days later
    before = features(HISTORY, datetime.combine(d + timedelta(days=1), time(9), IST), 1)
    after = features(HISTORY, datetime.combine(d + timedelta(days=4), time(9), IST), 1)
    first, fixed = HISTORY.at(d, before.issue_time), HISTORY.at(d, after.issue_time)
    assert first is not None and fixed is not None
    assert first.modal is not None and (first.revision, fixed.revision) == (1, 2)
    assert fixed.modal == first.modal + Decimal("0.4")
    assert before.lags[0].modal_inr_per_kg == first.modal
    # The same day is not yet published at 09:00; yesterday's evening price is.
    assert before.last_reported_date == d and before.last_reported_age_days == 1


def test_closure_and_missing_stay_distinct_and_are_never_filled() -> None:
    monday = START + timedelta(days=7)
    row = features(HISTORY, datetime.combine(monday, time(9), IST), 1)
    sunday = row.lags[0]
    assert (sunday.status, sunday.modal_inr_per_kg) == ("SOURCE_CLOSED", None)
    assert row.last_reported_date == monday - timedelta(days=2)  # Saturday, skipping the closure
    gap = START + timedelta(days=10)  # i=10: unreported
    after_gap = features(HISTORY, datetime.combine(gap + timedelta(days=1), time(9), IST), 1)
    assert (after_gap.lags[0].status, after_gap.lags[0].modal_inr_per_kg) == ("NOT_REPORTED", None)
    assert label(HISTORY, gap, datetime.combine(gap, time(), IST) + timedelta(days=30)).status == (
        "NOT_REPORTED"
    )
    assert label(HISTORY, START + timedelta(days=6), row.issue_time).status == "SOURCE_CLOSED"


def test_revisions_are_validated_and_series_never_mixed() -> None:
    with pytest.raises(ValueError, match="not a price"):
        _rev(START, "0")
    with pytest.raises(ValueError, match="before its market day"):
        _rev(START, "22", delay_h=-1)
    with pytest.raises(ValueError, match="closed day has none"):
        PriceRevision.model_validate(_rev(START, None).model_dump() | dict(status="REPORTED"))
    other = KEY.model_copy(update=dict(grade_id="A"))
    with pytest.raises(ValueError, match="never combine"):
        SeriesHistory(KEY, [_rev(START, "22"), _rev(START, "23", key=other)])
    with pytest.raises(ValueError, match="Duplicate revision"):
        SeriesHistory(KEY, [_rev(START, "22"), _rev(START, "23")])


def test_support_abstention_and_horizons() -> None:
    f = Forecaster(HISTORY)
    early = START + timedelta(days=30)  # under 56 reported days so far
    assert f.forecast("LAST_OBSERVED", early, 1).reason == "SPARSE_HISTORY"
    late = START + timedelta(days=200)
    assert f.forecast("LAST_OBSERVED", late, 5).reason == "HORIZON_NOT_SUPPORTED"
    gone = SeriesHistory(KEY, [r for r in _synthetic(400) if r.market_date < late - timedelta(15)])
    stale = Forecaster(gone).forecast("LAST_OBSERVED", late, 1)
    assert (stale.support, stale.reason, stale.p50) == ("ABSTAINED", "NO_RECENT_PRICE", None)
    rolling = Forecaster(gone).forecast("ROLLING_MEDIAN_28", late, 1)
    assert rolling.support == "SUPPORTED"  # 13+ prices still inside its 28-day window


def test_intervals_are_ordered_and_need_enough_past_errors() -> None:
    f = Forecaster(HISTORY)
    for method in METHODS:
        for h in HORIZONS:
            p = f.forecast(method, START + timedelta(days=301), h)  # a Monday
            assert p.support == "SUPPORTED" and p.p10 is not None and p.p90 is not None
            assert p.p50 is not None and Decimal(0) <= p.p10 <= p.p50 <= p.p90
            assert p.residual_count >= 20 and p.uncertainty == "EMPIRICAL_RESIDUAL_QUANTILES"
            assert p.expires_at - p.issue_time == timedelta(days=1)
    # A Sunday target: every same-weekday price is a closure, so seasonal naive abstains.
    sunday = f.forecast("SEASONAL_NAIVE_7", START + timedelta(days=300), 7)
    assert (sunday.support, sunday.reason) == ("ABSTAINED", "NO_SAME_WEEKDAY_PRICE")
    young = f.forecast("LAST_OBSERVED", START + timedelta(days=75), 14)
    assert young.p50 is not None and young.p10 is None
    assert young.uncertainty == "NONE_TOO_FEW_RESIDUALS" and young.residual_count < 20


def test_metric_formulas() -> None:
    assert median([Decimal(3), Decimal(1), Decimal(2), Decimal(10)]) == Decimal("2.5")
    xs = [Decimal(i) for i in range(1, 11)]
    assert (
        empirical_quantile(xs, Decimal("0.1")) == 1 and empirical_quantile(xs, Decimal("0.9")) == 9
    )
    assert pinball(Decimal("0.9"), Decimal(10), Decimal(8)) == Decimal("1.8")
    assert pinball(Decimal("0.9"), Decimal(8), Decimal(10)) == Decimal("0.2")


def test_backtest_is_paired_counts_closures_and_is_deterministic() -> None:
    issues = [START + timedelta(days=150 + i) for i in range(120)]
    as_of = datetime.combine(START + timedelta(days=400), time(), IST)
    report = backtest(Forecaster(HISTORY), issues, as_of)
    assert report.mase_scale is not None and report.mase_scale_pairs > 50
    for h in HORIZONS:
        assert report.labels_closed[h] >= 17  # every Sunday target is a closure, not a zero
        scored = [s for s in report.scores if s.horizon_days == h]
        assert len({s.n for s in scored}) == 1 and scored[0].n > 80  # one paired set per horizon
        for s in scored:
            assert s.mae is not None and s.rmse is not None and s.mae <= s.rmse
            assert s.coverage_p10_p90 is not None and Decimal(0) <= s.coverage_p10_p90 <= 1
    again = backtest(Forecaster(HISTORY), issues, as_of)
    assert again == report
    with pytest.raises(ValueError, match="ascending"):
        backtest(Forecaster(HISTORY), issues[::-1], as_of)
    with pytest.raises(ValueError, match="after the last issue"):
        backtest(Forecaster(HISTORY), issues, Forecaster(HISTORY).issue_time(issues[0]))


def test_flat_price_has_no_mase() -> None:
    flat = SeriesHistory(KEY, [_rev(START + timedelta(days=i), "22.00") for i in range(120)])
    report = backtest(
        Forecaster(flat),
        [START + timedelta(days=90 + i) for i in range(10)],
        datetime.combine(START + timedelta(days=200), time(), IST),
    )
    assert report.mase_scale is None and all(s.mase is None for s in report.scores)
    assert all(s.mae == 0 for s in report.scores)


def _later(issue_time: datetime) -> Any:
    """Revisions published strictly after `issue_time`: new days, corrections, closures."""
    first = issue_time.astimezone(IST).date() - timedelta(days=120)
    return st.lists(
        st.builds(
            lambda day, price, rev, hours: PriceRevision(
                key=KEY,
                market_date=first + timedelta(days=day),
                revision=rev,
                available_at=max(
                    issue_time + timedelta(hours=hours),
                    datetime.combine(first + timedelta(days=day), time(), IST),
                ),
                status="REPORTED" if price else "SOURCE_CLOSED",
                modal_inr_per_kg=Decimal(price) / 100 if price else None,
            ),
            st.integers(0, 140),
            st.sampled_from([0, 1, 999_999, 1500, 2600]),
            st.integers(3, 9),
            st.integers(1, 500),
        ),
        max_size=25,
        unique_by=lambda r: (r.market_date, r.revision),
    )


@settings(max_examples=40, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(data=st.data(), offset=st.integers(0, 60))
def test_nothing_published_after_the_issue_time_changes_a_forecast(
    data: st.DataObject, offset: int
) -> None:
    base = _synthetic(220)
    issue = START + timedelta(days=150 + offset)
    f = Forecaster(SeriesHistory(KEY, base))
    extra = data.draw(_later(f.issue_time(issue)))
    g = Forecaster(SeriesHistory(KEY, base + extra))
    for h in HORIZONS:
        assert f.features(issue, h) == g.features(issue, h)
        for m in METHODS:
            assert f.forecast(m, issue, h) == g.forecast(m, issue, h)
