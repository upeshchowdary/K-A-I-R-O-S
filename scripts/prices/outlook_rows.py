"""Turn the clean price table into outlook rows: features, later prices and naive baselines.

Every eligible day of every mandi series in the test year is kept. Older days are thinned at random
(fixed seed) so that no crop drowns the others and the laptop can hold the table.

    <m01-venv>/python scripts/prices/outlook_rows.py     # writes artifacts/forecast/rows.npz + series.json
"""

import json
import random
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parent))
import outlook_features as of

ROOT = Path(__file__).resolve().parents[2]
TABLE = ROOT / "artifacts" / "prices_clean" / "ap_prices.parquet"
OUT = ROOT / "artifacts" / "forecast"
KEY = ["district", "market_label", "commodity_label", "variety", "grade"]
FIRST = date(2018, 1, 1)  # older years made the two years before the test year worse, not better
EVAL_DAYS = 365
PER_CROP = 45_000  # older rows kept per crop
SEED = 20261224
# `unit_suspect` is decided with the mandi's LATER reports, which nobody has on the day, so those rows stay in:
# as features and as outcomes. The live rule against slips is outlook_features.out_of_line.
USED = ("ok", "unit_suspect")


def windows() -> dict[str, date]:
    """The test year is fixed by the data: the last issue day still has its 14-day outcome in the table."""
    last = pl.scan_parquet(TABLE).filter(pl.col("quality") == "ok").select(pl.col("date").max())
    data_end = last.collect().item()
    last_issue = data_end - timedelta(days=max(of.HORIZONS) + of.TOLERANCE)
    return {"data_end": data_end, "last_issue": last_issue,
            "eval_start": last_issue - timedelta(days=EVAL_DAYS - 1)}  # fmt: skip


def crops() -> list[str]:
    names = pl.scan_parquet(TABLE).select(pl.col("crop").drop_nulls().unique().sort()).collect()
    return names["crop"].to_list()


def load_series(crop: str, first: date = FIRST) -> list[dict]:
    """All reported series of one crop, oldest report first. Series with few reports stay: they count in the
    crop-wide figures, as on the site, and `eligible_days` finds no outlook day for them."""
    rows = (
        pl.scan_parquet(TABLE)
        .filter(pl.col("quality").is_in(USED) & (pl.col("crop") == crop) & (pl.col("date") >= first))
        .sort("date").group_by(KEY, maintain_order=True)
        .agg((pl.col("date").dt.epoch("d") + 719_163).alias("days"), "modal", "min", "max")
        .sort(KEY).collect()
    )  # fmt: skip
    nan = lambda xs: [of.NAN if x is None else x for x in xs]  # noqa: E731
    return [
        {"key": [r[k] for k in KEY], "days": r["days"], "modal": r["modal"],
         "low": nan(r["min"]), "high": nan(r["max"])}
        for r in rows.iter_rows(named=True)
    ]  # fmt: skip


def eligible_days(days: list[int], first: int, last: int) -> np.ndarray:
    d = np.asarray(days)
    issues = np.arange(max(first, d[0] + 1), min(last, d[-1] + of.FRESH) + 1)
    if not len(issues):
        return issues
    end = np.searchsorted(d, issues)
    ok = (
        (issues - d[end - 1] <= of.FRESH)
        & (end - np.searchsorted(d, issues - 27) >= of.MIN_28)
        & (end - np.searchsorted(d, issues - 89) >= of.MIN_90)
    )
    return issues[ok]


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    span, rng, t0 = windows(), random.Random(SEED), time.time()
    lo, mid, hi = (d.toordinal() for d in (FIRST, span["eval_start"], span["last_issue"]))
    X: list[Any] = []
    Y: list[Any] = []
    B: list[Any] = []
    meta: list[tuple[int, int]] = []
    names: list[list[Any]] = []
    for crop in crops():
        series = load_series(crop)
        x: list[list[float]] = []
        y: list[list[float]] = []
        b: list[list[float]] = []
        picks: list[tuple[int, int]] = []
        test: list[tuple[int, int]] = []
        for i, s in enumerate(series):
            for d in eligible_days(s["days"], lo, hi).tolist():
                (test if d >= mid else picks).append((d, i))
        total = len(picks)
        if total > PER_CROP:
            picks = rng.sample(picks, PER_CROP)
        chosen = sorted(picks + test)
        at = slips = 0
        while at < len(chosen):  # crop-wide figures a year at a time, from the series alive then
            a = chosen[at][0]
            z = min(a + 365, chosen[-1][0])
            alive = [
                (s["days"], s["modal"])
                for s in series
                if s["days"][0] <= z and s["days"][-1] >= a - 40
            ]
            ctx = of.contexts(alive, a, z)
            while at < len(chosen) and chosen[at][0] <= z:
                d, i = chosen[at]
                s = series[i]
                at += 1
                if of.out_of_line(s["days"], s["modal"], d, ctx[d]):
                    slips += 1
                    continue
                x.append(of.row(s["days"], s["modal"], s["low"], s["high"], d, ctx[d]))
                y.append([of.outcome(s["days"], s["modal"], d, h) for h in of.HORIZONS])
                base = [of.baselines(s["days"], s["modal"], d, h) for h in of.HORIZONS]
                b.append(
                    [
                        base[0]["LAST_OBSERVED"],
                        base[0]["ROLLING_MEDIAN_28"],
                        *[q["SEASONAL_NAIVE_7"] for q in base],
                    ]
                )
                meta.append((len(names) + i, d))
        names += [[crop, *s["key"]] for s in series]
        if x:
            X.append(np.asarray(x))
            Y.append(np.asarray(y))
            B.append(np.asarray(b))
        print(f"{crop}: {len(series)} series, {total} older days ({len(picks)} kept), {len(test)} test days, {slips} refused as slips, "
              f"{time.time() - t0:.0f}s", flush=True)  # fmt: skip
    OUT.mkdir(parents=True, exist_ok=True)
    np.savez(
        OUT / "rows.npz",
        X=np.concatenate(X),
        Y=np.concatenate(Y),
        B=np.concatenate(B),
        meta=np.asarray(meta),
    )
    (OUT / "series.json").write_text(json.dumps(
        {"series": names, **{k: str(v) for k, v in span.items()}, "first": str(FIRST), "seed": SEED,
         "per_crop": PER_CROP, "features": of.FEATURES, "version": of.VERSION}, ensure_ascii=False), encoding="utf-8")  # fmt: skip
    print(f"{len(meta)} rows in {time.time() - t0:.0f}s", span)


if __name__ == "__main__":
    main()
