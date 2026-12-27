"""The outlook model: three LightGBM quantile models per horizon, their range calibration and scoring.

The target is log(outcome / last reported price), so one pooled model serves crops at any price level.
"""

import math
from collections.abc import Sequence
from pathlib import Path

import lightgbm as lgb
import numpy as np
import outlook_features as of

QUANTILES = (0.1, 0.5, 0.9)
PARAMS = {
    "objective": "quantile", "learning_rate": 0.05, "num_leaves": 15, "min_data_in_leaf": 200,
    "feature_fraction": 0.7, "bagging_fraction": 0.7, "bagging_freq": 1, "lambda_l2": 5.0,
    "max_cat_to_onehot": 1, "cat_smooth": 50, "seed": 20261224, "deterministic": True,
    "force_row_wise": True, "num_threads": 4, "verbose": -1,
}  # fmt: skip
ROUNDS = 150
METHODS = ("LAST_OBSERVED", "ROLLING_MEDIAN_28", "SEASONAL_NAIVE_7")


class Rows:
    """The table written by outlook_rows.py, with the crop as the last, categorical feature."""

    def __init__(self, path: Path, series: list[list[str]]) -> None:
        z = np.load(path)
        self.crops = sorted({s[0] for s in series})
        crop_of = np.array([self.crops.index(s[0]) for s in series])
        self.series, self.day = z["meta"][:, 0], z["meta"][:, 1]
        self.crop = crop_of[self.series]
        self.X = np.column_stack([z["X"], self.crop])
        self.last = z["B"][:, 0]
        self.out = z["Y"]
        with np.errstate(divide="ignore", invalid="ignore"):
            self.y = np.log(z["Y"] / self.last[:, None])
        b = z["B"]
        self.base = {
            "LAST_OBSERVED": np.repeat(b[:, :1], 4, axis=1),
            "ROLLING_MEDIAN_28": np.repeat(b[:, 1:2], 4, axis=1),
            "SEASONAL_NAIVE_7": b[:, 2:6],
        }


def fit(rows: Rows, pick: np.ndarray, h: int, q: float, params: dict | None = None,
        rounds: int = ROUNDS, weight: np.ndarray | None = None) -> lgb.Booster:  # fmt: skip
    pick = pick[np.isfinite(rows.y[pick, h])]
    data = lgb.Dataset(rows.X[pick], rows.y[pick, h], weight=None if weight is None else weight[pick],
                       feature_name=[*of.FEATURES, "crop"], categorical_feature=["crop"])  # fmt: skip
    return lgb.train({**PARAMS, **(params or {}), "alpha": q}, data, num_boost_round=rounds)


def published_before(rows: Rows, origin: int, h: int) -> np.ndarray:
    """Rows whose outcome window had closed, and was published, before the refit at `origin`."""
    return np.flatnonzero(rows.day + of.HORIZONS[h] + of.TOLERANCE < origin)


def rolling(rows: Rows, origins: Sequence[int], end: int, **kw) -> np.ndarray:
    """Out-of-time quantiles (log ratios): refit at each origin, predict the days up to the next one."""
    out = np.full((len(rows.day), 4, 3), np.nan)
    for a, b in zip(origins, [*origins[1:], end + 1], strict=True):
        test = np.flatnonzero((rows.day >= a) & (rows.day < b))
        for h in range(4):
            train = published_before(rows, a, h)
            for k, q in enumerate(QUANTILES):
                out[test, h, k] = fit(rows, train, h, q, **kw).predict(rows.X[test])
        print(f"  refit {a}: {len(test)} rows", flush=True)
    return np.sort(out, axis=2)


def widen(
    pred: np.ndarray, y: np.ndarray, crop: np.ndarray, crops: int, least: int = 300
) -> np.ndarray:
    """Calibration constants (crop, horizon, [low, high]): how far each end of the range must move so
    that a tenth of past outcomes lie beyond it. Crops with few outcomes use the figure for all crops."""
    out = np.zeros((crops, 4, 2))
    for h in range(4):
        ok = np.isfinite(y[:, h]) & np.isfinite(pred[:, h, 0])
        lo, hi = pred[ok, h, 0] - y[ok, h], y[ok, h] - pred[ok, h, 2]
        every = [upper(lo), upper(hi)]
        for c in range(crops):
            own = crop[ok] == c
            out[c, h] = [upper(lo[own]), upper(hi[own])] if own.sum() >= least else every
    return out


def upper(misses: np.ndarray, level: float = 0.9) -> float:
    if not len(misses):
        return 0.0
    rank = min(len(misses), math.ceil((len(misses) + 1) * level))
    return float(np.partition(misses, rank - 1)[rank - 1])


def prices(
    pred: np.ndarray, last: np.ndarray, widening: np.ndarray | None, crop: np.ndarray
) -> np.ndarray:
    """Quantiles as shown: rupees per quintal; the low end rounded down, the high end up."""
    lo, mid, hi = (pred[:, :, k].copy() for k in range(3))
    if widening is not None:
        lo, hi = lo - widening[crop, :, 0], hi + widening[crop, :, 1]
    mid = np.rint(last[:, None] * np.exp(mid))
    low = np.minimum(np.floor(last[:, None] * np.exp(lo) + 1e-6), mid)
    high = np.maximum(np.ceil(last[:, None] * np.exp(hi) - 1e-6), mid)
    return np.stack([low, mid, high], axis=2)


def bootstrap(diff: np.ndarray, day: np.ndarray, first: int, block: int = 14, draws: int = 2000,
              seed: int = 20261224) -> list[float]:  # fmt: skip
    """95% interval of the mean difference, resampling whole blocks of issue days."""
    which = (day - first) // block
    sums = np.bincount(which, diff)
    counts = np.bincount(which)
    keep = counts > 0
    sums, counts = sums[keep], counts[keep]
    pick = np.random.default_rng(seed).integers(0, len(sums), (draws, len(sums)))
    means = sums[pick].sum(axis=1) / counts[pick].sum(axis=1)
    return [float(np.quantile(means, 0.025)), float(np.quantile(means, 0.975))]
