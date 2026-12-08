"""M01 rolling-origin backtest and forecast metrics (MASTER_SPEC §9.3 steps 2 and 4).

Each issue date gets forecasts from data published by its issue time only. Each forecast is scored
against the price later published for its target day, as known at `label_as_of`. A closed or
unreported target day has no label: it is counted, never scored as zero.

Point metrics (MAE, RMSE, bias, MASE, P50 pinball) use one shared set per horizon: the issues where
every method gave a forecast and the target has a label. This keeps the comparison paired.
Interval metrics (P10/P90 pinball, coverage, width) use the forecasts in that set that have an
interval; their count is reported beside them.
- MASE scale: mean absolute change between consecutive reported calendar days before the first
  issue, as published at its issue time. It is None when there are no such pairs or the scale is 0.
- MAPE is not reported (it is unstable near zero).
"""

from collections.abc import Sequence
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_EVEN, Decimal

from pydantic import AwareDatetime

from farmmargin.core.contracts import canonical_hash
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel
from farmmargin.intelligence.ml.forecast.baselines import (
    BASELINE_POLICY,
    HORIZONS,
    METHODS,
    Forecaster,
    Method,
    PriceForecast,
)
from farmmargin.intelligence.ml.forecast.series import FEATURE_VERSION, SeriesKey, label

_Q = Decimal("0.0001")


def _r(x: Decimal | None) -> Decimal | None:
    return None if x is None else x.quantize(_Q, rounding=ROUND_HALF_EVEN, context=WORK_CONTEXT)


def _mean(xs: Sequence[Decimal]) -> Decimal:
    return WORK_CONTEXT.divide(sum(xs, Decimal(0)), Decimal(len(xs)))


def pinball(q: Decimal, actual: Decimal, predicted: Decimal) -> Decimal:
    e = actual - predicted
    return max(q * e, (q - 1) * e)


class Score(StrictModel):
    method: Method
    horizon_days: int
    n: int
    mae: Decimal | None
    rmse: Decimal | None
    bias: Decimal | None  # mean of forecast - actual; positive means forecasts ran high
    mase: Decimal | None
    pinball_p50: Decimal | None
    n_interval: int
    pinball_p10: Decimal | None
    pinball_p90: Decimal | None
    coverage_p10_p90: Decimal | None  # nominal 0.80
    mean_width: Decimal | None
    abstained: int
    unsupported: int


class BacktestReport(StrictModel):
    policy: str = BASELINE_POLICY
    feature_version: str = FEATURE_VERSION
    key: SeriesKey
    first_issue: date
    last_issue: date
    issues: int
    label_as_of: AwareDatetime
    mase_scale: Decimal | None
    mase_scale_pairs: int
    labels_closed: dict[int, int]  # per horizon: target day was a documented closure
    labels_missing: dict[int, int]  # per horizon: target day has no published price
    scores: tuple[Score, ...]
    forecasts_sha256: str


def _scale(f: Forecaster, first: date) -> tuple[Decimal | None, int]:
    t, h = f.issue_time(first), f.history
    days = [d for d in h.dates_between(date.min, first - timedelta(days=1))]
    seen = {d: o.modal for d in days if (o := h.at(d, t)) is not None and o.modal is not None}
    steps = [
        abs(p - seen[d - timedelta(days=1)])
        for d, p in seen.items()
        if d - timedelta(days=1) in seen
    ]
    if not steps:
        return None, 0
    scale = _mean(steps)
    return (scale if scale > 0 else None), len(steps)


def _score(
    method: Method,
    h: int,
    rows: list[tuple[PriceForecast, Decimal]],
    scale: Decimal | None,
    abstained: int,
    unsupported: int,
) -> Score:
    n = len(rows)
    errs = [p.p50 - y for p, y in rows if p.p50 is not None]
    ranged = [(p, y) for p, y in rows if p.p10 is not None and p.p90 is not None]
    mae = _mean([abs(e) for e in errs]) if errs else None

    def avg(xs: list[Decimal]) -> Decimal | None:
        return _mean(xs) if xs else None

    return Score(
        method=method,
        horizon_days=h,
        n=n,
        mae=_r(mae),
        rmse=_r(_mean([e * e for e in errs]).sqrt(WORK_CONTEXT)) if errs else None,
        bias=_r(avg(errs)),
        mase=_r(None if mae is None or scale is None else WORK_CONTEXT.divide(mae, scale)),
        pinball_p50=_r(
            avg([pinball(Decimal("0.5"), y, p.p50) for p, y in rows if p.p50 is not None])
        ),
        n_interval=len(ranged),
        pinball_p10=_r(
            avg([pinball(Decimal("0.1"), y, p.p10) for p, y in ranged if p.p10 is not None])
        ),
        pinball_p90=_r(
            avg([pinball(Decimal("0.9"), y, p.p90) for p, y in ranged if p.p90 is not None])
        ),
        coverage_p10_p90=_r(
            avg(
                [
                    Decimal(
                        1 if p.p10 is not None and p.p90 is not None and p.p10 <= y <= p.p90 else 0
                    )
                    for p, y in ranged
                ]
            )
        ),
        mean_width=_r(
            avg([p.p90 - p.p10 for p, _ in ranged if p.p10 is not None and p.p90 is not None])
        ),
        abstained=abstained,
        unsupported=unsupported,
    )


def backtest(
    forecaster: Forecaster,
    issues: Sequence[date],
    label_as_of: datetime,
    horizons: Sequence[int] = HORIZONS,
    methods: Sequence[Method] = METHODS,
) -> BacktestReport:
    if not issues or list(issues) != sorted(set(issues)):
        raise ValueError("Issue dates must be non-empty, ascending and distinct")
    if forecaster.issue_time(issues[-1]) > label_as_of:
        raise ValueError("Labels must be read after the last issue")
    scale, pairs = _scale(forecaster, issues[0])
    scores: list[Score] = []
    closed: dict[int, int] = {}
    missing: dict[int, int] = {}
    digest: list[object] = []
    for h in horizons:
        closed[h] = missing[h] = 0
        paired: dict[Method, list[tuple[PriceForecast, Decimal]]] = {m: [] for m in methods}
        abstained = dict.fromkeys(methods, 0)
        unsupported = dict.fromkeys(methods, 0)
        for d in issues:
            made = {m: forecaster.forecast(m, d, h) for m in methods}
            digest.extend(p.model_dump(mode="json") for p in made.values())
            for m, p in made.items():
                abstained[m] += p.support == "ABSTAINED"
                unsupported[m] += p.support == "UNSUPPORTED"
            truth = label(forecaster.history, d + timedelta(days=h), label_as_of)
            if truth.modal_inr_per_kg is None:
                if truth.status == "SOURCE_CLOSED":
                    closed[h] += 1
                else:
                    missing[h] += 1
                continue
            if all(p.p50 is not None for p in made.values()):
                for m, p in made.items():
                    paired[m].append((p, truth.modal_inr_per_kg))
        scores.extend(_score(m, h, paired[m], scale, abstained[m], unsupported[m]) for m in methods)
    return BacktestReport(
        key=forecaster.history.key,
        first_issue=issues[0],
        last_issue=issues[-1],
        issues=len(issues),
        label_as_of=label_as_of,
        mase_scale=_r(scale),
        mase_scale_pairs=pairs,
        labels_closed=closed,
        labels_missing=missing,
        scores=tuple(scores),
        forecasts_sha256=canonical_hash(digest),
    )
