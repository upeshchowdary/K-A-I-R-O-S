"""Flatten LightGBM models to a small JSON file, and score that file in plain Python.

`frontend/lib/forecast/trees.ts` reads the same file. Every number in the report comes from this flat
copy, not from LightGBM, so what is tested is what the site runs.

One tree: `f` feature of each split, `t` threshold, `l`/`r` next node (negative = leaf, -1 is leaf 0),
`m` missing-value rule (0 a missing value counts as 0; 1 goes right; 2 goes left), `c` crop lists for
splits on the crop (`t` is then the place in `c`), `v` leaf values.
"""

import math

import lightgbm as lgb

CATEGORY = -1  # `m` for a split on the crop


def cut(t: float) -> float:
    """Features are rounded to 9 decimals. LightGBM puts a split next to zero at 1e-35: keep its side."""
    return math.copysign(5e-10, t) if abs(t) < 5e-10 else round(t, 11)


def flatten(model: lgb.Booster) -> list[dict]:
    trees = []
    for info in model.dump_model()["tree_info"]:
        tree: dict[str, list] = {"f": [], "t": [], "l": [], "r": [], "m": [], "c": [], "v": []}

        def walk(node: dict, tree: dict[str, list] = tree) -> int:
            if "leaf_value" in node:
                tree["v"].append(float(f"{node['leaf_value']:.6g}"))
                return -len(tree["v"])
            at = len(tree["f"])
            tree["f"].append(node["split_feature"])
            if node["decision_type"] == "==":
                tree["t"].append(len(tree["c"]))
                tree["c"].append([int(x) for x in str(node["threshold"]).split("||")])
                tree["m"].append(CATEGORY)
            else:
                tree["t"].append(cut(node["threshold"]))
                tree["m"].append(
                    (2 if node["default_left"] else 1) if node["missing_type"] == "NaN" else 0
                )
            tree["l"].append(0)
            tree["r"].append(0)
            tree["l"][at] = walk(node["left_child"])
            tree["r"][at] = walk(node["right_child"])
            return at

        walk(info["tree_structure"])
        trees.append(tree)
    return trees


def score(trees: list[dict], x: list[float]) -> float:
    total = 0.0
    for tree in trees:
        at = 0 if tree["f"] else -1
        while at >= 0:
            value, kind, limit = x[tree["f"][at]], tree["m"][at], tree["t"][at]
            if kind == CATEGORY:
                left = value in tree["c"][limit]
            elif math.isnan(value) and kind:
                left = kind == 2
            else:
                left = (0.0 if math.isnan(value) else value) <= limit
            at = tree["l"][at] if left else tree["r"][at]
        total += tree["v"][-at - 1]
    return total
