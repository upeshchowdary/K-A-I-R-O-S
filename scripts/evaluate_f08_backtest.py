"""F08 oversupply backtest over DES web APY rows and reviewed OGD price history (offline).

Inputs (read-only):
- DES rows `artifacts/des_apy_web/<date>/<STATE>_*.rows.jsonl` (newest by default);
- OGD review partitions `artifacts/ogd_history/reviews/<manifest_sha>/<alias_sha>/<day>.json`,
  only `state == REPORTED` days and `price_status == REPORTED` facts (anything else is missing,
  never zero; no day is invented);
- admin history, reviewed crop profiles (harvest windows) and the crop alias table.

The crop alias table must be APPROVED (hash-matched) for the headline numbers. With
`--include-pending-aliases` a separate, clearly labelled dry-run section uses PENDING MAPPED rows.
Writes `artifacts/f08_backtest/<UTC date>/report.json` (git-ignored) and prints a short summary.
"""

import argparse
import hashlib
import json
from collections import Counter
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import yaml

from farmmargin.domain.admin import AdminHistory, load_admin_history
from farmmargin.domain.agronomy.profiles import SeasonWindow, load_crop_profiles
from farmmargin.domain.market.oversupply_evaluation import (
    THRESHOLDS,
    PriceObservation,
    ProductionRecord,
    Reason,
    UnresolvedRow,
    run_backtest,
)
from farmmargin.domain.market.stats_mapping import (
    Quarantine,
    SeasonKind,
    resolve_region,
    season_of,
)
from farmmargin.domain.sources.aliases import AliasTable
from farmmargin.domain.sources.manifest import load_manifest

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "data/reference"
_PROFILE_SEASONS = {"KHARIF": SeasonKind.KHARIF, "RABI": SeasonKind.RABI}


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _dec(text: object) -> Decimal | None:
    if text is None or str(text).strip() == "":
        return None
    try:
        return Decimal(str(text).strip())
    except InvalidOperation:
        return None


def load_production(
    path: Path, history: AdminHistory
) -> tuple[list[ProductionRecord], list[UnresolvedRow], Counter[str]]:
    records: list[ProductionRecord] = []
    unresolved: list[UnresolvedRow] = []
    skipped: Counter[str] = Counter()
    for line in path.read_text("utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        season = season_of(str(row["season_label"]))
        if season is None:
            skipped["UNKNOWN_SEASON"] += 1
            continue
        resolved = resolve_region(history, str(row["district_label"]), str(row["agri_year"]))
        if resolved.region_id is None:
            reason = (
                Reason.ERA_STRADDLE
                if resolved.reason is Quarantine.STRADDLES_ERA
                else Reason.REGION_UNRESOLVED
            )
            unresolved.append(UnresolvedRow(row["district_label"], row["crop_label"],
                                            row["agri_year"], reason))  # fmt: skip
            continue
        records.append(
            ProductionRecord(
                region_id=resolved.region_id,
                crop_label=str(row["crop_label"]),
                season=season,
                crop_year=str(row["agri_year"]),
                production=_dec(row.get("production")),
                unit=str(row.get("production_unit") or ""),
            )
        )
    return records, unresolved, skipped


def load_crop_map(path: Path, *, allow_pending: bool) -> tuple[dict[str, str], str]:
    if not path.exists():
        return {}, "MISSING"
    table = AliasTable.model_validate(yaml.safe_load(path.read_bytes()), strict=False)
    approved = (
        table.approval.status == "APPROVED"
        and table.approval.entries_sha256 == table.entries_sha256
    )
    status = "APPROVED" if approved else table.approval.status
    if not approved and not allow_pending:
        return {}, status
    return {
        r.alias: r.canonical_id for r in table.entries if r.kind == "crop" and r.status == "MAPPED"
    }, status


def load_windows(state: str) -> dict[tuple[str, SeasonKind], SeasonWindow]:
    registry, _ = load_crop_profiles(REF / "agronomy/crop_profiles.yaml", REF / "crops.yaml")
    windows: dict[tuple[str, SeasonKind], SeasonWindow] = {}
    for p in registry.profiles:
        season = _PROFILE_SEASONS.get(p.season)
        if season and p.region_id == state and p.approval.status in ("REVIEWED", "APPROVED"):
            windows[(p.crop_id, season)] = p.harvest_window
    return windows


def load_prices(
    ogd_root: Path, state: str, history: AdminHistory, alias_path: Path | None = None
) -> tuple[list[PriceObservation], dict[str, Any]]:
    manifest = load_manifest(ROOT / "data/manifests/ogd_market_prices.yaml")
    alias_path = alias_path or REF / f"market_aliases/{state}.yaml"
    alias_hash = AliasTable.model_validate(
        yaml.safe_load(alias_path.read_bytes()), strict=False
    ).entries_sha256
    scope = ogd_root / "reviews" / manifest.sha256 / alias_hash
    day_states: Counter[str] = Counter()
    facts: Counter[str] = Counter()
    observations: list[PriceObservation] = []
    days: list[str] = []
    for path in sorted(scope.glob("*.json")) if scope.is_dir() else []:
        review = json.loads(path.read_text("utf-8"))
        day_states[str(review.get("state"))] += 1
        if review.get("state") != "REPORTED":
            continue
        days.append(str(review["date"]))
        for fact in review.get("facts", []):
            values = dict(fact["values"])
            reported = dict(fact.get("reported", []))
            modal = _dec(values.get("modal_inr_per_kg"))
            if values.get("price_status") != "REPORTED" or modal is None or modal <= 0:
                facts["NO_REPORTED_MODAL_PRICE"] += 1
                continue
            day = date.fromisoformat(str(values["market_date"]))
            label = reported.get("district")
            version = history.resolve(str(label), day) if label else None
            if version is None:
                facts["MARKET_DISTRICT_UNRESOLVED"] += 1
                continue
            facts["ATTRIBUTED"] += 1
            observations.append(
                PriceObservation(
                    region_id=version.key,
                    crop_id=str(values["crop_id"]),
                    market_id=str(values["market_id"]),
                    day=day,
                    modal_inr_per_kg=modal,
                )
            )
    summary = {
        "review_scope": str(scope.relative_to(ROOT)) if scope.is_relative_to(ROOT) else str(scope),
        "scope_exists": scope.is_dir(),
        "day_files_by_state": dict(sorted(day_states.items())),
        "reported_days": len(days),
        "first_reported_day": min(days) if days else None,
        "last_reported_day": max(days) if days else None,
        "facts": dict(sorted(facts.items())),
        "market_to_region": "fact's source-reported district label resolved with AdminHistory "
        "on the market date (era-correct); the current-district registry is never used for "
        "historical days",
    }
    return observations, summary


def _newest_rows(state: str) -> Path:
    found = sorted((ROOT / "artifacts/des_apy_web").glob(f"*/{state}_2015-*.rows.jsonl"))
    if not found:
        raise SystemExit(f"no DES web rows for {state} under artifacts/des_apy_web/")
    return found[-1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", default="IN-AP")
    parser.add_argument("--des-rows", type=Path)
    parser.add_argument("--crop-aliases", type=Path,
                        default=ROOT / "artifacts/des_apy_web/mapping/crop_aliases.pending.yaml")  # fmt: skip
    parser.add_argument("--ogd-root", type=Path, default=ROOT / "artifacts/ogd_history")
    parser.add_argument("--out-root", type=Path, default=ROOT / "artifacts/f08_backtest")
    parser.add_argument("--include-pending-aliases", action="store_true")
    parser.add_argument("--market-aliases", type=Path,
                        help="RESEARCH ONLY: a PENDING market alias table whose replayed reviews sit under --ogd-root")  # fmt: skip
    args = parser.parse_args()
    state: str = args.state
    rows_path: Path = args.des_rows or _newest_rows(state)
    history = load_admin_history(REF / f"admin/{state}-admin-history.yaml")
    production, unresolved, skipped = load_production(rows_path, history)
    windows = load_windows(state)
    prices, price_summary = load_prices(args.ogd_root, state, history, args.market_aliases)
    if args.market_aliases:
        price_summary["RESEARCH_ONLY"] = "market aliases are PENDING; not a production result"
    crop_map, alias_status = load_crop_map(args.crop_aliases, allow_pending=False)

    def section(mapping: dict[str, str]) -> dict[str, Any]:
        return run_backtest(
            production, prices, crop_map=mapping, harvest_windows=windows, unresolved=unresolved
        ).as_dict()

    report: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(),
        "spec": "MASTER_SPEC.md#§8-F08",
        "state": state,
        "thresholds_fixed_before_evaluation": THRESHOLDS.as_dict(),
        "inputs": {
            "des_rows": str(rows_path.relative_to(ROOT)),
            "des_rows_sha256": _sha256(rows_path),
            "production_records": len(production),
            "production_rows_skipped": dict(skipped),
            "crop_aliases": str(args.crop_aliases),
            "crop_alias_approval": alias_status,
            "reviewed_harvest_windows": sorted(f"{c}|{s}" for c, s in windows),
            "prices": price_summary,
        },
        "headline": section(crop_map),
    }
    if args.include_pending_aliases:
        pending, _ = load_crop_map(args.crop_aliases, allow_pending=True)
        dry = section(pending)
        dry["label"] = "DRY RUN with PENDING (unreviewed) crop aliases; not a headline result"
        report["pending_alias_dry_run"] = dry
    out = args.out_root / datetime.now(UTC).date().isoformat()
    out = out / ("report.research.json" if args.market_aliases else "report.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding="utf-8")

    head = report["headline"]
    print(f"report: {out}")
    print(f"crop aliases: {alias_status}; reviewed harvest windows: {len(windows)}; "
          f"reported price days: {price_summary['reported_days']}; "
          f"attributed price facts: {len(prices)}")  # fmt: skip
    print(
        f"coverage: {json.dumps({k: v for k, v in head['coverage'].items() if k != 'reason_occurrences'})}"
    )
    print(f"overall: {json.dumps(head['overall'])}")
    if "pending_alias_dry_run" in report:
        dry = report["pending_alias_dry_run"]
        print(f"[DRY RUN pending aliases] coverage: {dry['coverage']['evaluated_cells']}/"
              f"{dry['coverage']['attempted_cells']}; primary: "
              f"{json.dumps(dry['coverage']['abstained_by_primary_reason'])}")  # fmt: skip


if __name__ == "__main__":
    main()
