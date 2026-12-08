"""M01 naive baselines and their empirical intervals (MASTER_SPEC §9.1 M01, §9.3 steps 2-3).

The bar any later model must beat. Three point methods, each a pure function of a `FeatureRow`,
so training, backtest and serving compute the same thing:
- LAST_OBSERVED: the latest reported modal price, if it is at most 14 days old;
- SEASONAL_NAIVE_7: the latest reported price on the target's weekday, at most 4 weeks back;
- ROLLING_MEDIAN_28: the median of the last 28 days' reported prices, if there are at least 5.
A method with no basis abstains; it never guesses. A series with fewer than 56 reported days in
the last year is UNSUPPORTED.

Interval P10..P90: the method's own past errors at the same horizon, over the last 90 daily
issues that were themselves supported and whose target price was already published at this issue
time. Each past error uses that past issue's own features, so nothing from the future enters. Fewer than 20 errors gives a point
with no interval. The bounds are clamped so P10 <= P50 <= P90 and P10 >= 0. Coverage is
empirical and not guaranteed under market shocks. None of this is a registered or promoted model.
"""

from datetime import date, datetime, time, timedelta
from decimal import ROUND_CEILING, Decimal
from typing import Literal

from pydantic import AwareDatetime, Field

from farmmargin.core.numeric import StrictModel
from farmmargin.intelligence.ml.forecast.series import (
    FEATURE_VERSION,
    IST,
    FeatureRow,
    SeriesHistory,
    SeriesKey,
    features,
)

BASELINE_POLICY = "m01-baselines-2026-12"
HORIZONS = (1, 3, 7, 14)
Method = Literal["LAST_OBSERVED", "SEASONAL_NAIVE_7", "ROLLING_MEDIAN_28"]
METHODS: tuple[Method, ...] = ("LAST_OBSERVED", "SEASONAL_NAIVE_7", "ROLLING_MEDIAN_28")
MAX_LAST_AGE_DAYS = 14
MIN_ROLLING = 5
MIN_SUPPORT_DAYS = 56
RESIDUAL_WINDOW = 90
MIN_RESIDUALS = 20
DEFAULT_ISSUE_CLOCK = time(9, 0)  # India time, after the previous day's prices are published
_P10, _P90 = Decimal("0.1"), Decimal("0.9")


def point(method: Method, row: FeatureRow) -> Decimal | None:
    if method == "LAST_OBSERVED":
        age = row.last_reported_age_days
        return row.last_reported_modal if age is not None and age <= MAX_LAST_AGE_DAYS else None
    if method == "SEASONAL_NAIVE_7":
        return row.same_weekday_modal
    return row.median_28 if row.reported_28 >= MIN_ROLLING else None


def _abstain_reason(method: Method) -> str:
    return {
        "LAST_OBSERVED": "NO_RECENT_PRICE",
        "SEASONAL_NAIVE_7": "NO_SAME_WEEKDAY_PRICE",
        "ROLLING_MEDIAN_28": "TOO_FEW_RECENT_PRICES",
    }[method]


def empirical_quantile(values: list[Decimal], q: Decimal) -> Decimal:
    """Inverted-CDF quantile: the smallest value with at least q of the sample at or below it."""
    s = sorted(values)
    rank = int((q * len(s)).to_integral_value(rounding=ROUND_CEILING))
    return s[max(rank, 1) - 1]


class PriceForecast(StrictModel):
    target: Literal["MANDI_MODAL_PRICE"] = "MANDI_MODAL_PRICE"
    unit: Literal["INR/kg"] = "INR/kg"
    key: SeriesKey
    method: Method
    model_version: str
    feature_version: Literal["m01-features-2026-12"] = FEATURE_VERSION
    registry_status: Literal["UNREGISTERED_BASELINE"] = "UNREGISTERED_BASELINE"
    issue_time: AwareDatetime
    issue_date: date
    horizon_days: int
    target_date: date
    expires_at: AwareDatetime
    support: Literal["SUPPORTED", "UNSUPPORTED", "ABSTAINED"]
    reason: str | None
    p10: Decimal | None
    p50: Decimal | None
    p90: Decimal | None
    uncertainty: Literal["EMPIRICAL_RESIDUAL_QUANTILES", "NONE_TOO_FEW_RESIDUALS"] | None
    residual_count: int = Field(ge=0)
    data_cutoff: AwareDatetime | None
    inputs_sha256: str | None


class Forecaster:
    """Baseline forecasts for one series, issued daily at a fixed India-time clock.

    Results are memoised per (method, issue date, horizon), so a backtest over many issue dates
    reuses the past forecasts its intervals need instead of recomputing them.
    """

    def __init__(self, history: SeriesHistory, issue_clock: time = DEFAULT_ISSUE_CLOCK) -> None:
        self.history = history
        self.issue_clock = issue_clock
        self._rows: dict[tuple[date, int], FeatureRow] = {}
        self._points: dict[tuple[Method, date, int], Decimal | None] = {}

    def issue_time(self, d: date) -> datetime:
        return datetime.combine(d, self.issue_clock, IST)

    def features(self, d: date, h: int) -> FeatureRow:
        if (d, h) not in self._rows:
            self._rows[d, h] = features(self.history, self.issue_time(d), h)
        return self._rows[d, h]

    def point(self, method: Method, d: date, h: int) -> Decimal | None:
        if (method, d, h) not in self._points:
            self._points[method, d, h] = point(method, self.features(d, h))
        return self._points[method, d, h]

    def residuals(self, method: Method, d: date, h: int) -> list[Decimal]:
        """Past errors (actual - forecast) whose target price was published by this issue."""
        now, out = self.issue_time(d), []
        for j in range(RESIDUAL_WINDOW):
            past = d - timedelta(days=h + j)
            seen = self.history.at(past + timedelta(days=h), now)
            if seen is None or seen.modal is None:
                continue
            p = self.point(method, past, h)
            # Only forecasts that would have been issued then (enough history) count.
            if p is not None and self.features(past, h).reported_365 >= MIN_SUPPORT_DAYS:
                out.append(seen.modal - p)
        return out

    def forecast(self, method: Method, d: date, h: int) -> PriceForecast:
        t = self.issue_time(d)
        base = dict(
            key=self.history.key,
            method=method,
            model_version=f"{method}@{BASELINE_POLICY}",
            issue_time=t,
            issue_date=d,
            horizon_days=h,
            target_date=d + timedelta(days=h),
            expires_at=t + timedelta(days=1),
        )
        empty = dict(p10=None, p50=None, p90=None, uncertainty=None, residual_count=0)
        if h not in HORIZONS:
            return PriceForecast.model_validate(
                base
                | empty
                | dict(
                    support="UNSUPPORTED",
                    reason="HORIZON_NOT_SUPPORTED",
                    data_cutoff=None,
                    inputs_sha256=None,
                )
            )
        row = self.features(d, h)
        evidence = dict(data_cutoff=row.data_cutoff, inputs_sha256=row.inputs_sha256)
        if row.reported_365 < MIN_SUPPORT_DAYS:
            return PriceForecast.model_validate(
                base | empty | evidence | dict(support="UNSUPPORTED", reason="SPARSE_HISTORY")
            )
        p50 = self.point(method, d, h)
        if p50 is None:
            return PriceForecast.model_validate(
                base | empty | evidence | dict(support="ABSTAINED", reason=_abstain_reason(method))
            )
        errors = self.residuals(method, d, h)
        p10 = p90 = None
        if len(errors) >= MIN_RESIDUALS:
            p10 = max(Decimal(0), min(p50, p50 + empirical_quantile(errors, _P10)))
            p90 = max(p50, p50 + empirical_quantile(errors, _P90))
        return PriceForecast.model_validate(
            base
            | evidence
            | dict(
                support="SUPPORTED",
                reason=None,
                p10=p10,
                p50=p50,
                p90=p90,
                uncertainty=(
                    "EMPIRICAL_RESIDUAL_QUANTILES" if p10 is not None else "NONE_TOO_FEW_RESIDUALS"
                ),
                residual_count=len(errors),
            )
        )
