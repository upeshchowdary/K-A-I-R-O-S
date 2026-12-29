"""Explain CONFLICTING_DUPLICATE rejections in a harvest (CD-P03-02 review evidence).

usage: uv run python -m scripts.explain_market_conflicts <state harvest.csv> <state id>
Runs every day through the real normalizer and gates (unapproved table, dry run only).
"""

import csv
import json
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta
from pathlib import Path

from farmmargin.domain.sources.aliases import load_alias_table
from farmmargin.domain.sources.batch import ParsedTable, evaluate_batch
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.market import IST, MarketNormalizer, parse_market_date

ROOT = Path(__file__).resolve().parents[1]
PRICES = ("Min_Price", "Max_Price", "Modal_Price")


def main(harvest: Path, state_id: str) -> int:
    with harvest.open(encoding="utf-8", newline="") as handle:
        reader = csv.reader(handle)
        columns = tuple(next(reader))
        rows = [tuple(r) for r in reader]
    aliases = load_alias_table(
        ROOT / "data" / "reference" / "market_aliases" / f"{state_id}.yaml", require_approved=False
    )
    manifest = load_manifest(ROOT / "data" / "manifests" / "ogd_market_prices.yaml")
    normalizer = MarketNormalizer(manifest, aliases, ())
    by_day: dict[date, list[tuple[str, ...]]] = defaultdict(list)
    for r in rows:
        by_day[parse_market_date(r[columns.index("Arrival_Date")], "dd/mm/yyyy")].append(r)
    groups: dict[tuple[str, ...], list[dict[str, str]]] = defaultdict(list)
    for day, day_rows in sorted(by_day.items()):
        fetched = datetime.combine(day + timedelta(days=1), time(12), IST)
        plan = evaluate_batch(manifest, ParsedTable(columns=columns, rows=tuple(day_rows)),
                              normalizer.bind(day, state_id), fetched)  # fmt: skip
        for rej in plan.rejections:
            if rej.reason == "CONFLICTING_DUPLICATE" and rej.natural_key is not None:
                groups[rej.natural_key].append(dict(zip(columns, rej.raw, strict=True)))
    sizes = Counter(len(g) for g in groups.values())
    labels: Counter[str] = Counter()
    for g in groups.values():
        same_label = len({(r["District"], r["Market"]) for r in g}) == 1
        varied = sorted(p for p in PRICES if len({r[p] for r in g}) > 1)
        labels[f"{'same' if same_label else 'different'} district/market label; differ in {'+'.join(varied)}"] += 1  # fmt: skip
    per_market = Counter(k[0] for k in groups)
    per_crop = Counter(k[1] for k in groups)
    summary = dict(
        rows=sum(len(g) for g in groups.values()), groups=len(groups),
        group_sizes={str(k): v for k, v in sorted(sizes.items())}, patterns=dict(labels.most_common()),
        top_markets=dict(per_market.most_common(8)), top_crops=dict(per_crop.most_common(8)),
        examples=[dict(key=list(k), rows=[{c: r[c] for c in ("District", "Market", *PRICES)} for r in g])
                  for k, g in list(groups.items())[:3]],
    )  # fmt: skip
    out = ROOT / "artifacts" / f"{state_id}_conflicts.json"
    out.write_text(json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "examples"}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1]), sys.argv[2]))
