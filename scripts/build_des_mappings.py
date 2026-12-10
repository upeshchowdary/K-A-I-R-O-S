"""Candidate crop-alias table and quarantine report from a real DES pull (CD-P09-02).

Input: JSON-lines of DES rows (`state_name`, `district_name`, `crop_year`, `season`, `crop`) saved
under `artifacts/` (git-ignored; redistribution rights are UNKNOWN, so rows are never committed).
Output: a PENDING AliasTable for `des_crop_statistics` plus counts of rows quarantined by reason.
Approval is a separate, hash-bound step; this script never approves.
"""

import argparse
import json
from collections import Counter
from pathlib import Path

import yaml

from farmmargin.domain.admin import load_admin_history
from farmmargin.domain.market.stats_mapping import (
    candidate_crop_rows,
    resolve_region,
    season_of,
)
from farmmargin.domain.sources.aliases import AliasTable, Approval, load_crop_catalog

REF = Path("data/reference")


def build(rows_path: Path, out_path: Path) -> Counter[str]:
    history = load_admin_history(REF / "admin" / "IN-AP-admin-history.yaml")
    crops: Counter[str] = Counter()
    report: Counter[str] = Counter()
    for line in rows_path.read_text("utf-8").splitlines():
        row = json.loads(line)
        crops[row["crop"].strip()] += 1
        region = resolve_region(history, row["district_name"], row["crop_year"])
        report[region.reason.value if region.reason else "RESOLVED"] += 1
        if season_of(row["season"]) is None:
            report["UNKNOWN_SEASON"] += 1
    table = AliasTable(
        schema_version="1", table_id="IN-AP-DES-CROPS", source_id="des_crop_statistics",
        approval=Approval(status="PENDING", ai_review="Generated candidate; awaiting review"),
        entries=candidate_crop_rows(crops, load_crop_catalog(REF / "crops.yaml")),
    )  # fmt: skip
    out_path.write_text(
        yaml.safe_dump(table.model_dump(mode="json"), sort_keys=False, allow_unicode=True), "utf-8"
    )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rows", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    for reason, count in sorted(build(args.rows, args.out).items()):
        print(f"{reason}: {count}")
