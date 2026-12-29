"""Test the outlook model once on the final year, apply the gates of docs/models/m01-price-forecast.md, export.

    <m01-venv>/python scripts/prices/train_outlook.py test      # artifacts/forecast/test.npz + report.json
    <m01-venv>/python scripts/prices/train_outlook.py export    # frontend/data/forecast/model.json

`test` refits monthly and scores every eligible day of the test year. `export` fits the served model on all
published outcomes, takes its range constants from the test year's out-of-time forecasts, and writes the
verdicts next to it, so the site can only serve what passed.
"""

import json
import sys
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import outlook_export as ox
import outlook_features as of
import outlook_model as om
from outlook_rows import OUT, ROOT

SITE = ROOT / "frontend" / "data" / "forecast"
LEAST_ROWS, LEAST_DAYS = 200, 60  # gate 5
WORSE = 1.05  # gate 3
CONSTANTS_FROM = 300


def load() -> tuple[om.Rows, dict]:
    info = json.loads((OUT / "series.json").read_text(encoding="utf-8"))
    if info["version"] != of.VERSION:
        raise SystemExit("rows were built with other features; run outlook_rows.py")
    return om.Rows(OUT / "rows.npz", info["series"]), info


def months(first: int, last: int) -> list[int]:
    out, d = [first], date.fromordinal(first)
    while True:
        d = date(d.year + d.month // 12, d.month % 12 + 1, 1)
        if d.toordinal() > last:
            return out
        out.append(d.toordinal())


def residual_range(rows: om.Rows, method: str, origin: int) -> np.ndarray:
    """A simple method has no range of its own: how far its forecasts of the year before `origin` lay
    from the outcome, tenth and ninetieth percentile of the log error, per crop and horizon."""
    pick, y = year_before(rows, origin)
    point = np.log(rows.base[method][pick] / rows.last[pick, None])
    flat = np.stack([point, point, point], axis=2)
    return om.widen(flat, y, rows.crop[pick], len(rows.crops), CONSTANTS_FROM)


def year_before(rows: om.Rows, origin: int) -> tuple[np.ndarray, np.ndarray]:
    """The rows of the year before `origin` and their outcomes, blank where not yet published by then."""
    pick = np.flatnonzero((rows.day >= origin - 365 - of.TOLERANCE - 14) & (rows.day < origin))
    y = rows.y[pick]
    for h, days in enumerate(of.HORIZONS):
        y[rows.day[pick] + days + of.TOLERANCE >= origin, h] = np.nan
    return pick, y


def baseline_prices(
    rows: om.Rows, method: str, pick: np.ndarray, constants: np.ndarray
) -> np.ndarray:
    point = np.log(rows.base[method][pick] / rows.last[pick, None])
    return om.prices(np.stack([point] * 3, axis=2), rows.last[pick], constants, rows.crop[pick])


def share(forecast: np.ndarray, rows: om.Rows, pick: np.ndarray) -> np.ndarray:
    return np.abs(forecast - rows.out[pick]) / rows.last[pick, None]


def covered(p: np.ndarray, out: np.ndarray) -> np.ndarray:
    return (out >= p[:, :, 0]) & (out <= p[:, :, 2])


def test() -> None:
    rows, info = load()
    first, last = (date.fromisoformat(info[k]).toordinal() for k in ("eval_start", "last_issue"))
    print("year before the test year (for the range constants)", flush=True)
    before = om.rolling(rows, [first - 365], first - 1)
    print("test year", flush=True)
    origins = months(first, last)
    after = om.rolling(rows, origins, last)
    pred = np.where(np.isfinite(before), before, after)
    np.savez(OUT / "test.npz", pred=pred, origins=np.asarray(origins))
    report(rows, info, pred, origins, first, last)


def again() -> None:
    """Score the saved forecasts again (no refit)."""
    rows, info = load()
    z = np.load(OUT / "test.npz")
    first, last = (date.fromisoformat(info[k]).toordinal() for k in ("eval_start", "last_issue"))
    report(rows, info, z["pred"], z["origins"].tolist(), first, last)


def constants_known(rows: om.Rows, pred: np.ndarray, origin: int) -> np.ndarray:
    """The same for the model, from its out-of-time forecasts."""
    pick, y = year_before(rows, origin)
    return om.widen(pred[pick], y, rows.crop[pick], len(rows.crops), CONSTANTS_FROM)


def report(rows, info, pred, origins, first, last) -> None:
    T = np.flatnonzero((rows.day >= first) & (rows.day <= last))
    crop, day, out = rows.crop[T], rows.day[T], rows.out[T]
    fixed = constants_known(rows, pred, first)
    model = om.prices(pred[T], rows.last[T], fixed, crop)
    rolled = np.full_like(model, np.nan)
    simple = {m: baseline_prices(rows, m, T, residual_range(rows, m, first)) for m in om.METHODS}
    simple_rolled = {m: np.full_like(model, np.nan) for m in om.METHODS[:2]}
    for a, b in zip(origins, [*origins[1:], last + 1], strict=True):
        at = np.flatnonzero((day >= a) & (day < b))
        rolled[at] = om.prices(
            pred[T[at]], rows.last[T[at]], constants_known(rows, pred, a), crop[at]
        )
        for m, table in simple_rolled.items():
            table[at] = baseline_prices(rows, m, T[at], residual_range(rows, m, a))
    raw = om.prices(pred[T], rows.last[T], None, crop)
    err = {m: share(simple[m][:, :, 1], rows, T) for m in om.METHODS}
    err_model = share(model[:, :, 1], rows, T)
    lines = []
    for h, days in enumerate(of.HORIZONS):
        ok = np.isfinite(out[:, h])
        both = ok & np.isfinite(err["SEASONAL_NAIVE_7"][:, h])
        best = min(om.METHODS, key=lambda m: np.mean(err[m][both, h]))
        pair = ok & np.isfinite(err[best][:, h])
        diff = err_model[pair, h] - err[best][pair, h]
        ci = om.bootstrap(diff, day[pair], first)
        hit = {k: covered(v, out)[ok, h] for k, v in
               {"fixed": model, "rolling": rolled, "uncalibrated": raw}.items()}  # fmt: skip
        coverage = {k: float(v.mean()) for k, v in hit.items()}
        gates = {"beats_simple": ci[1] < 0, "range_70_90": 0.7 <= coverage["fixed"] <= 0.9}
        crops: dict[str, dict[str, Any]] = {}
        for c, name in enumerate(rows.crops):
            mine = ok & (crop == c)
            n, n_days = int(mine.sum()), len(np.unique(day[mine]))
            if not n:
                continue
            of_crop = {m: float(np.nanmean(err[m][mine, h])) for m in om.METHODS}
            # The site refreshes its range constants, so a range must hold up both ways: with the constants
            # fixed before the test year (the gate) and with refreshed ones. The lower figure is shown.
            sure = {
                m: min(float(covered(v[m], out)[mine, h].mean()) for v in (simple, simple_rolled))
                for m in om.METHODS[:2]
            }
            mc = float(covered(model, out)[mine, h].mean())
            mr = float(covered(rolled, out)[mine, h].mean())
            e = float(err_model[mine, h].mean())
            tested = n >= LEAST_ROWS and n_days >= LEAST_DAYS
            # each simple method is compared on the days it had an answer for
            ratio = max(
                float(err_model[mine & np.isfinite(err[m][:, h]), h].mean() / of_crop[m])
                for m in om.METHODS
                if of_crop[m] > 0
            )
            passes = tested and all(gates.values()) and ratio <= WORSE and min(mc, mr) >= 0.7
            usable = [m for m in sorted(om.METHODS[:2], key=lambda m: of_crop[m]) if sure[m] >= 0.7]
            served = "MODEL" if passes else usable[0] if tested and usable else None
            rng: float | None
            lo_hi: Any
            if served == "MODEL":
                rng, lo_hi = min(mc, mr), rolled[mine, h]
            else:
                rng, lo_hi = (
                    (sure[served], simple_rolled[served][mine, h]) if served else (None, None)
                )
            moved = mine & (out[:, h] != rows.last[T])
            ways = {
                "MODEL": (model, rolled),
                **{m: (simple[m], simple_rolled[m]) for m in om.METHODS[:2]},
            }.get(served, ())
            crops[name] = {
                "served_coverage_when_price_changed": min(float(covered(v, out)[moved, h].mean()) for v in ways) if ways and moved.any() else None,
                "n": n, "days": n_days, "mandi_series": len(np.unique(rows.series[T][mine])),
                "no_outcome": int(((crop == c) & ~ok).sum()), "model_error": e, "simple_errors": of_crop,
                "error_against_best_simple": ratio, "model_coverage": mc,
                "model_coverage_rolling": mr,
                "simple_coverage": sure, "tested": tested, "served": served, "served_coverage": rng,
                "served_error": e if served == "MODEL" else of_crop[served] if served else None,
                "served_width": float(np.mean((lo_hi[:, 2] - lo_hi[:, 0]) / rows.last[T][mine])) if served else None,
                "unchanged": float(np.mean(out[mine, h] == rows.last[T][mine])),
            }  # fmt: skip
        failing = [
            k
            for k, v in crops.items()
            if v["tested"] and (v["error_against_best_simple"] > WORSE or v["model_coverage"] < 0.7)
        ]
        lines.append({
            "horizon": days, "n": int(ok.sum()), "no_outcome": int((~ok).sum()), "best_simple": best,
            "model_error": float(err_model[ok, h].mean()), "model_error_paired": float(err_model[pair, h].mean()),
            "best_simple_error": float(err[best][pair, h].mean()), "difference": float(diff.mean()), "ci95": ci,
            "simple_errors_common_rows": {m: float(np.mean(err[m][both, h])) for m in om.METHODS},
            "coverage": coverage, "gates": gates, "passes": all(gates.values()),
            "crops_failing": failing, "strict_pass": all(gates.values()) and not failing, "crops": crops,
        })  # fmt: skip
        print(f"h={days:2d} n={ok.sum()} model {lines[-1]['model_error_paired']:.4f} vs {best} {lines[-1]['best_simple_error']:.4f} "
              f"diff CI {ci[0]:+.4f}..{ci[1]:+.4f} coverage {coverage} -> {'PASS' if lines[-1]['passes'] else 'FAIL'}; crops failing {failing}")  # fmt: skip
    (OUT / "report.json").write_text(json.dumps({
        "made": datetime.now(UTC).strftime("%Y-%m-%d"), "test_year": [info["eval_start"], info["last_issue"]],
        "data_end": info["data_end"], "refits": [str(date.fromordinal(o)) for o in origins],
        "params": om.PARAMS, "rounds": om.ROUNDS, "horizons": lines}, indent=1), encoding="utf-8")  # fmt: skip


def export() -> None:
    rows, info = load()
    pred = np.load(OUT / "test.npz")["pred"]
    result = json.loads((OUT / "report.json").read_text(encoding="utf-8"))
    end = date.fromisoformat(info["data_end"]).toordinal() + 1
    passing = [
        line["passes"] and any(c["served"] == "MODEL" for c in line["crops"].values())
        for line in result["horizons"]
    ]
    trees, check = [], np.flatnonzero(rows.day >= end - 40)[::40]
    for h in range(4):
        fits = (
            [om.fit(rows, om.published_before(rows, end, h), h, q) for q in om.QUANTILES]
            if passing[h]
            else []
        )
        flat = [ox.flatten(m) for m in fits]
        for m, q in zip(fits, om.QUANTILES, strict=False):  # kept for the parity fixture
            m.save_model(OUT / f"served_h{of.HORIZONS[h]}_q{int(q * 100)}.txt")
        for m, f in zip(fits, flat, strict=True):
            gap = np.abs(
                m.predict(rows.X[check]) - [ox.score(f, x) for x in rows.X[check].tolist()]
            ).max()
            if gap > 1e-4:
                raise SystemExit(f"flat copy differs from LightGBM by {gap}")
        trees.append(flat)
    constants = {"MODEL": constants_known(rows, pred, end)}
    for m in om.METHODS[:2]:
        constants[m] = residual_range(rows, m, end)
    seen = {c: [float(np.exp(rows.X[rows.crop == i, 0].min())), float(np.exp(rows.X[rows.crop == i, 0].max()))]
            for i, c in enumerate(rows.crops)}  # fmt: skip
    crops: dict[str, dict[str, Any]] = {}
    for i, name in enumerate(rows.crops):
        cells: list[dict[str, Any] | None] = []
        for h, line in enumerate(result["horizons"]):
            c = line["crops"].get(name)
            if not c or not c["served"]:
                cells.append(None)
                continue
            cells.append({"method": c["served"], "range": [round(float(v), 6) for v in constants[c["served"]][i, h]],
                          "covered": round(c["served_coverage"], 3), "n": c["n"], "same": round(c["unchanged"], 3),
                          "moved": None if c["served_coverage_when_price_changed"] is None else round(c["served_coverage_when_price_changed"], 3), "error": round(c["served_error"], 4)})  # fmt: skip
        crops[name] = {"id": i, "seen": [round(v, 2) for v in seen[name]], "cells": cells}
    body = {
        "version": f"m01-outlook-{info['data_end']}", "features": of.VERSION, "horizons": of.HORIZONS,
        "trained_to": info["data_end"], "tested": result["test_year"], "crops": crops, "trees": trees,
    }  # fmt: skip
    SITE.mkdir(parents=True, exist_ok=True)
    text = json.dumps(body, separators=(",", ":"))
    (SITE / "model.json").write_text(text, encoding="utf-8")
    print(
        f"model.json {len(text) / 1e6:.2f} MB;",
        {k: [c and c["method"][:5] for c in v["cells"]] for k, v in crops.items()},
    )


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    {"test": test, "export": export, "report": again}[sys.argv[1]]()
