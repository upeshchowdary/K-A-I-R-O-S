"""Expected outlooks for tests/unit/forecast-parity.test.ts, worked out by Python and LightGBM itself.

The TypeScript test gets the same reported prices and must reach the same features and rupees.
Run after `train_outlook.py export` and `build_snapshot.py`, with the m01-venv python.
"""

import json
import math
from datetime import date

import lightgbm as lgb
import numpy as np
import outlook_features as of
import outlook_model as om
from outlook_rows import OUT, ROOT

SITE = ROOT / "frontend" / "data" / "forecast"
CROPS = ("turmeric", "tomato", "chilli-dry", "onion", "cotton", "black-gram", "lemon", "jaggery")


def main() -> None:
    model = json.loads((SITE / "model.json").read_text(encoding="utf-8"))
    snap = json.loads((SITE / "history.json").read_text(encoding="utf-8"))
    base, issue = (
        date.fromisoformat(snap["first"]).toordinal(),
        date.fromisoformat(snap["last"]).toordinal() + 1,
    )
    files = {
        (h, q): OUT / f"served_h{h}_q{int(q * 100)}.txt" for h in of.HORIZONS for q in om.QUANTILES
    }
    boosters = {
        k: lgb.Booster(model_file=str(p))
        for k, p in files.items()
        if model["trees"][of.HORIZONS.index(k[0])]
    }
    crops, cases = {}, []
    for crop in CROPS:
        series = [s for s in snap["series"] if snap["crops"][s[1]] == crop]
        crops[crop] = [[*s[:4], [base + d for d in s[4]], s[5], s[6]] for s in series]
        info = model["crops"][crop]
        # the same prices, looked at from three different mornings
        for at in (issue, issue - 9, issue - 23):
            ctx = of.contexts([([base + d for d in s[4]], s[5]) for s in series], at, at)[at]
            for i, s in enumerate(series):
                days = [base + d for d in s[4]]
                if not of.enough(days, at):
                    continue
                low = [math.nan] * (len(days) - 1) + [s[6][0] if s[6][0] is not None else math.nan]
                high = [math.nan] * (len(days) - 1) + [s[6][1] if s[6][1] is not None else math.nan]
                x = of.row(days, s[5], low, high, at, ctx)
                last = s[5][of.bisect_left(days, at) - 1]
                if of.out_of_line(days, s[5], at, ctx):
                    continue
                shown: list[list[int] | None] = []
                for h, cell in enumerate(info["cells"]):
                    if cell is None:
                        shown.append(None)
                        continue
                    if cell["method"] == "MODEL":
                        logs = [
                            float(boosters[of.HORIZONS[h], q].predict([[*x, info["id"]]])[0])
                            for q in om.QUANTILES
                        ]
                    else:
                        logs = [
                            math.log(
                                of.baselines(days, s[5], at, of.HORIZONS[h])[cell["method"]] / last
                            )
                        ] * 3
                    p = om.prices(
                        np.sort([[logs]], axis=2),
                        np.array([last]),
                        np.array([[cell["range"]]]),
                        np.array([0]),
                    )
                    low, mid, high = p[0, 0]  # the site also keeps the last price inside the range
                    shown.append(
                        [int(min(low, math.floor(last))), int(mid), int(max(high, math.ceil(last)))]
                    )
                cases.append({"crop": crop, "series": i, "issue": at, "shown": shown,
                              "x": [None if v != v else v for v in x]})  # fmt: skip
    out = ROOT / "frontend" / "tests" / "unit" / "forecast-parity.fixture.json"
    out.write_text(
        json.dumps(
            {"model": model["version"], "crops": crops, "cases": cases}, separators=(",", ":")
        ),
        encoding="utf-8",
    )
    print(f"{len(cases)} cases, {out.stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
