"""Research replay: re-review every stored historical day under a PENDING alias table, offline.

Reads only the stored raw pages of `artifacts/ogd_history`, never the network. Writes review partitions
(keyed by the candidate's `entries_sha256`) into a SEPARATE root so the production review tree is never
touched. Replayed `available_at` is the replay time, so these partitions are for research backtests only
and must never be read as a point-in-time ingestion record.
"""

from __future__ import annotations

import argparse
import json
from datetime import date
from pathlib import Path

import yaml

from farmmargin.domain.sources.aliases import AliasTable, load_alias_table
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.ogd_history import review_day
from farmmargin.infrastructure.providers.raw_store import RawStore

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--table", type=Path, required=True)
    parser.add_argument("--source-root", type=Path, default=ROOT / "artifacts/ogd_history")
    parser.add_argument("--out-root", type=Path, default=ROOT / "artifacts/ogd_history_research")
    args = parser.parse_args()
    if args.out_root.resolve() == args.source_root.resolve():
        raise SystemExit("The research root must differ from the production review root")
    manifest = load_manifest(ROOT / "data/manifests/ogd_market_prices.yaml")
    aliases = load_alias_table(args.table, require_approved=False)
    alias_hash = AliasTable.model_validate(
        yaml.safe_load(args.table.read_bytes()), strict=False
    ).entries_sha256
    source = RawStore(args.source_root / "objects")
    states: dict[str, int] = {}
    for path in sorted((args.source_root / "reviews").glob("*/*/*.json")):
        old = json.loads(path.read_bytes())
        day = date.fromisoformat(old["date"])
        pages = {p["offset"]: p for p in old["pages"]}

        def fetch(_day: date, offset: int, pages: dict[int, dict[str, str]] = pages) -> bytes:
            page = pages[offset]  # an offset never stored is a bug, not an empty page
            return source.read(page["object"], page["sha256"])

        result = review_day(args.out_root, day, manifest, aliases, alias_hash, fetch)
        states[str(result["state"])] = states.get(str(result["state"]), 0) + 1
    print(json.dumps({"alias_hash": alias_hash, "days_by_state": states}))


if __name__ == "__main__":
    main()
