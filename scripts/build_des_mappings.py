"""Candidate crop-alias table and quarantine report from a real DES pull (CD-P09-02).

Input: JSON-lines of DES rows (`state_name`, `district_name`, `crop_year`, `season`, `crop`) saved
under `artifacts/` (git-ignored; redistribution rights are UNKNOWN, so rows are never committed).
Bare source years are rewritten only under the reviewed `crop_year_convention` in the DES config.
Output: a PENDING AliasTable for `des_crop_statistics`, counts of rows by quarantine reason, and
optionally one JSON line per quarantined row. Approval is a separate, hash-bound step; this script
never approves.
"""

import argparse
import json
from collections import Counter
from pathlib import Path

import yaml

from farmmargin.domain.admin import load_admin_history
from farmmargin.domain.market.stats_mapping import (
    Quarantine,
    candidate_crop_rows,
    granularity_conflicts,
    resolve_region,
    season_of,
    source_crop_year,
)
from farmmargin.domain.sources.aliases import AliasTable, Approval, load_crop_catalog
from farmmargin.infrastructure.providers.crop_stats import load_des_crop_stats_config

REF = Path("data/reference")


def build(rows_path: Path, out_path: Path, quarantine_path: Path | None = None) -> Counter[str]:
    history = load_admin_history(REF / "admin" / "IN-AP-admin-history.yaml")
    convention = load_des_crop_stats_config(
        REF / "weather" / "des_crop_statistics.yaml"
    ).crop_year_convention
    crops: Counter[str] = Counter()
    report: Counter[str] = Counter()
    rows = []
    for line in rows_path.read_text("utf-8").splitlines():
        row = json.loads(line)
        crops[row["crop"].strip()] += 1
        year = source_crop_year(str(row["crop_year"]), convention)
        region = resolve_region(history, row["district_name"], year)
        season = season_of(row["season"])
        reasons = [region.reason.value] if region.reason else []
        if season is None:
            reasons.append(Quarantine.UNKNOWN_SEASON.value)
        rows.append((row, year, region.region_id, season, reasons))
    mixed = granularity_conflicts(
        (rid, row["crop"].strip(), year, season)
        for row, year, rid, season, reasons in rows
        if not reasons and rid is not None and season is not None
    )
    quarantined = []
    for row, year, rid, _season, reasons in rows:
        if not reasons and (rid, row["crop"].strip(), year) in mixed:
            reasons.append(Quarantine.MIXED_GRANULARITY.value)
        report["RESOLVED" if rid else "UNRESOLVED_REGION"] += 1
        report["USABLE" if not reasons else "QUARANTINED"] += 1
        for reason in reasons:
            report[reason] += 1
        if reasons:
            quarantined.append({"district_name": row["district_name"], "crop_year": year,
                                "season": row["season"], "crop": row["crop"],
                                "region_id": rid, "reasons": reasons})  # fmt: skip
    table = AliasTable(
        schema_version="1", table_id="IN-AP-DES-CROPS", source_id="des_crop_statistics",
        approval=Approval(status="PENDING", ai_review="Generated candidate; awaiting review"),
        entries=candidate_crop_rows(crops, load_crop_catalog(REF / "crops.yaml")),
    )  # fmt: skip
    out_path.write_text(
        yaml.safe_dump(table.model_dump(mode="json"), sort_keys=False, allow_unicode=True), "utf-8"
    )
    if quarantine_path is not None:
        quarantine_path.write_text(
            "".join(json.dumps(q, ensure_ascii=False) + "\n" for q in quarantined), "utf-8"
        )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rows", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--quarantine", type=Path, default=None)
    args = parser.parse_args()
    for reason, count in sorted(build(args.rows, args.out, args.quarantine).items()):
        print(f"{reason}: {count}")
