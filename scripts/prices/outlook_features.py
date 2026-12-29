"""What the price outlook reads from the reported history of one mandi price series.

One series = one mandi name, crop, variety and grade. An outlook made on day D (09:00 India time) may
use only reports dated D-1 or earlier: a day's prices are treated as published at 09:00 the next day.
Nothing older than 90 days is read, so the site can compute the same numbers from a small store.
`frontend/lib/forecast/features.ts` is the same code in TypeScript; tests/unit/forecast-parity.test.ts
compares the two. The three simple baselines are those of farmmargin.intelligence.ml.forecast.

Days are integers (date.toordinal()); prices are rupees per quintal.
"""

import math
from bisect import bisect_left
from collections.abc import Mapping, Sequence

import numpy as np

VERSION = "m01-outlook-features-1"
LOOKBACK = 90  # days
FRESH = 7  # the last report may be at most this many days old
MIN_28, MIN_90 = 5, 10  # reports needed in the last 28 and 90 days
TOLERANCE = 3  # a target day without a report takes the next report within this many days
HORIZONS = (1, 3, 7, 14)
MOVES = (*range(1, FRESH + 1), 28)
MIN_SERIES = 3  # a crop-wide figure needs this many mandi series
# A last price this many times above or below the mandi's own last three reports, or the crop's level across
# mandis that day, is taken as a slip or another unit (per kg, a lost zero): no outlook is made from it.
OWN_FACTOR, CROP_FACTOR = 4.0, 5.0
FEATURES = (
    "log_last", "age", "n7", "n28", "n90", "med7", "med28", "med90", "hi28", "lo28",
    "r1", "r2", "r3", "r5", "gap1", "spread", "step28", "same10",
    "crop_level", "crop_n", "crop_since", "crop_move7", "crop_move28", "doy_sin", "doy_cos",
)  # fmt: skip  # the crop itself is added as the last, categorical column
NAN = math.nan


def median(values: Sequence[float]) -> float:
    s, n = sorted(values), len(values)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


class Context:
    """Crop-wide figures on one issue day: the level across mandis and how it has moved."""

    __slots__ = ("level", "moves", "n")

    def __init__(self, level: float, n: int, moves: Mapping[int, float]) -> None:
        self.level, self.n, self.moves = level, n, moves


def enough(days: Sequence[int], issue: int) -> bool:
    """Whether this series has enough recent reports for an outlook made on `issue`."""
    end = bisect_left(days, issue)
    return (
        end > 0
        and issue - days[end - 1] <= FRESH
        and end - bisect_left(days, issue - 27) >= MIN_28
        and end - bisect_left(days, issue - 89) >= MIN_90
    )


def out_of_line(days: Sequence[int], modal: Sequence[float], issue: int, ctx: Context) -> bool:
    """Whether the last price looks like a slip, judged only by what was reported before `issue`."""
    end, start = bisect_left(days, issue), bisect_left(days, issue - 89)
    last, before = modal[end - 1], modal[max(start, end - 4) : end - 1]
    off = lambda ref, factor: last > ref * factor or last < ref / factor  # noqa: E731
    return (bool(before) and off(median(before), OWN_FACTOR)) or (
        ctx.level == ctx.level and off(math.exp(ctx.level), CROP_FACTOR)
    )


def row(
    days: Sequence[int], modal: Sequence[float], low: Sequence[float], high: Sequence[float],
    issue: int, ctx: Context,
) -> list[float]:  # fmt: skip
    """The feature values, in FEATURES order. The caller has checked `enough`."""
    end, start = bisect_left(days, issue), bisect_left(days, issue - 89)
    i28 = bisect_left(days, issue - 27)
    last, lp = modal[end - 1], math.log(modal[end - 1])
    p7, p28 = modal[bisect_left(days, issue - 6) : end], modal[i28:end]
    age = issue - days[end - 1]

    def back(k: int) -> float:  # the k-th report before the last one, against the last one
        return math.log(modal[end - 1 - k]) - lp if end - 1 - k >= start else NAN

    steps = [abs(math.log(modal[j] / modal[j - 1])) for j in range(max(i28, start + 1), end)]
    recent = range(max(start + 1, end - 10), end)
    lo, hi = low[end - 1], high[end - 1]
    turn = 2 * math.pi * (issue % 365.25) / 365.25
    values = [
        lp, float(age), float(len(p7)), float(end - i28), float(end - start),
        math.log(median(p7)) - lp if p7 else NAN, math.log(median(p28)) - lp,
        math.log(median(modal[start:end])) - lp, math.log(max(p28)) - lp, math.log(min(p28)) - lp,
        back(1), back(2), back(3), back(5),
        float(days[end - 1] - days[end - 2]) if end - 2 >= start else NAN,
        (hi - lo) / last if lo == lo and hi == hi else NAN,
        sum(steps) / len(steps) if steps else NAN,
        sum(modal[j] == modal[j - 1] for j in recent) / len(recent) if len(recent) else NAN,
        lp - ctx.level, float(ctx.n), 0.0 if age == 1 else ctx.moves[age - 1],
        ctx.moves[7], ctx.moves[28], math.sin(turn), math.cos(turn),
    ]  # fmt: skip
    # Rounded, so that a last-digit difference between Python and JavaScript never crosses a tree split.
    return [v if v != v else math.floor(v * 1e9 + 0.5) / 1e9 for v in values]


def baselines(days: Sequence[int], modal: Sequence[float], issue: int, h: int) -> dict[str, float]:
    """The package's three naive methods. The last report is always there; the weekday may not be."""
    end = bisect_left(days, issue)
    same = NAN
    for k in range(1, 5):
        day = issue + h - 7 * k
        if day < issue:
            at = bisect_left(days, day, 0, end)
            if at < end and days[at] == day:
                same = modal[at]
                break
    return {
        "LAST_OBSERVED": modal[end - 1],
        "SEASONAL_NAIVE_7": same,
        "ROLLING_MEDIAN_28": median(modal[bisect_left(days, issue - 27) : end]),
    }


def outcome(days: Sequence[int], modal: Sequence[float], issue: int, h: int) -> float:
    """The price later reported on day issue+h, or in the next report up to TOLERANCE days after."""
    at = bisect_left(days, issue + h)
    return modal[at] if at < len(days) and days[at] <= issue + h + TOLERANCE else NAN


def _row_medians(a: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    a = np.sort(a, axis=1)  # NaN sorts last
    n = np.isfinite(a).sum(axis=1)
    take = np.arange(len(a))
    top = np.maximum(n - 1, 0)
    mid = (a[take, top // 2] + a[take, np.minimum((top + 1) // 2, top)]) / 2
    return np.where(n > 0, mid, np.nan), n


def contexts(
    series: Sequence[tuple[Sequence[int], Sequence[float]]], first: int, last: int
) -> dict[int, Context]:
    """Crop-wide figures for every issue day first..last, from all series of one crop.

    A series counts on a day when its last known report is at most FRESH days old. The level is the
    median of log prices; a move over k days is the median change of the series known on both days.
    """
    span = last - first + 1 + 28
    base = first - 28
    known = np.full((span, len(series)), np.nan)
    for c, (days, modal) in enumerate(series):
        d, p = np.asarray(days), np.log(np.asarray(modal, dtype=float))
        issues = np.arange(base, last + 1)
        at = np.searchsorted(d, issues) - 1
        ok = at >= 0
        ok[ok] = issues[ok] - d[at[ok]] <= FRESH
        known[ok, c] = p[at[ok]]
    level, n = _row_medians(known[28:])
    level = np.where(n >= MIN_SERIES, level, np.nan)
    moves = {}
    for k in MOVES:
        m, m_n = _row_medians(known[28:] - known[28 - k : span - k])
        moves[k] = np.where(m_n >= MIN_SERIES, m, np.nan)
    return {
        first + i: Context(float(level[i]), int(n[i]), {k: float(moves[k][i]) for k in MOVES})
        for i in range(last - first + 1)
    }
