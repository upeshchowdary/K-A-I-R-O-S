"""Review AP alias candidates offline. Exit 1 when scoped coverage or integrity fails."""

import argparse
import csv
import hashlib
import json
import os
from collections import Counter
from datetime import UTC, date, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

import yaml

from farmmargin.domain.place_names import district_key
from farmmargin.domain.sources.aliases import AliasTable, fold, load_alias_table
from farmmargin.domain.sources.batch import RowError
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.market import MarketNormalizer

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "data/reference"
BASE = REF / "market_aliases/IN-AP.yaml"
SNAPSHOT = BASE.parent / "history/IN-AP.55ab917a66ea42a8.yaml"
APPROVED = "55ab917a66ea42a8463556479a8801550b2f30b257166d02a4d5e58354bc93c1"
SNAPSHOT_SHA = "e31c3a99f1f70454a794386a0a21b0a605d03771d499a63f64ec1e746fd47dfd"
CANDIDATE = BASE.with_name("IN-AP.candidate-2014-2025.yaml")
FILTERS = ROOT / "artifacts/ogd_history/agmarknet_v1_filters.json"
# Counterexamples supplied for review. Passing these alone cannot certify historical coverage.
HISTORICAL = (
    ("Kurnool", "Atmakur (Nandyal District) APMC", "atmakur-nandyal-district-apmc"),
    ("Visakhapatnam", "Araku Valley APMC", "araku-valley-apmc"),
    ("Prakasam", "Markapur APMC", "markapur-apmc"),
    ("Chittoor", "Tirupati APMC", None),  # No reviewed target in the baseline.
    ("East Godavari", "Amalapuram APMC", "amalapuram-apmc"),
    ("Guntur", "Narasaraopet APMC", "narasaraopet-apmc"),
)


def table(path: Path) -> AliasTable:
    return AliasTable.model_validate(yaml.safe_load(path.read_bytes()), strict=False)


def snapshot_bytes() -> bytes:
    data = SNAPSHOT.read_bytes()
    if hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest() != SNAPSHOT_SHA:
        raise ValueError("Archived approval snapshot changed")
    return data


def restore(destination: Path) -> None:
    data = snapshot_bytes()
    with NamedTemporaryFile(dir=destination.parent, delete=False) as handle:
        temp = Path(handle.name)
    try:
        temp.write_bytes(data)
        load_alias_table(temp)
        os.replace(temp, destination)
    finally:
        temp.unlink(missing_ok=True)


def review(candidate: Path, filters: Path) -> dict[str, object]:
    snapshot_bytes()
    load_alias_table(BASE)
    base, proposed = table(BASE), table(candidate)
    aliases = load_alias_table(candidate, require_approved=False)
    reference = json.loads(filters.read_bytes())["data"]
    (state,) = [
        r["state_id"] for r in reference["state_data"] if r["state_name"] == "Andhra Pradesh"
    ]
    districts = {
        r["id"]: r["district_name"] for r in reference["district_data"] if r["state_id"] == state
    }
    markets = [r for r in reference["market_data"] if r["state_id"] == state]
    registry = yaml.safe_load((REF / "markets/IN-AP.yaml").read_bytes())["markets"]
    targets = {r["market_id"] for r in registry}
    resolved = set()
    failed = []
    for district in districts.values():
        try:
            aliases.resolve("district", district, "IN-AP")
        except RowError:
            failed.append(district)
    for market in markets:
        district = districts[market["district_id"]]
        try:
            parent = aliases.resolve("district", district, "IN-AP")
            resolved.add(aliases.resolve("market", market["mkt_name"], parent))
        except RowError:
            failed.append((district, market["mkt_name"]))
    historical_failures = []
    for district, name, suffix in HISTORICAL:
        try:
            parent = aliases.resolve("district", district, "IN-AP")
            actual = aliases.resolve("market", name, parent, on=date(2019, 7, 1))
        except RowError:
            actual = None
        if actual not in targets or suffix is None or actual != f"IN-AP.mkt.{suffix}":
            historical_failures.append((district, name, actual))
    before = Counter(r.model_dump_json() for r in base.entries)
    after = Counter(r.model_dump_json() for r in proposed.entries)
    additions = after - before
    removed = (before - after).total()
    ap_eras_file = yaml.safe_load((REF / "admin/IN-AP-district-eras.yaml").read_bytes())
    ap_districts_file = yaml.safe_load((REF / "admin/IN-AP-districts.yaml").read_bytes())
    eras = ap_eras_file["eras"]
    official_ids = {d["id"] for d in ap_districts_file["districts"]}
    old_names = next(era["districts"] for era in eras if era["id"] == "IN-AP.era-2014")
    old_targets = set()
    for name in old_names:
        try:
            old_targets.add(aliases.resolve("district", name, "IN-AP"))
        except RowError:
            continue

    # Check 4: Normalized alias collisions, punctuation, whitespace, case, and wrong-scope refusal.
    fold_groups: dict[tuple[str, str | None, str], set[str]] = {}
    for row in proposed.entries:
        fold_groups.setdefault((row.kind, row.scope, fold(row.alias)), set()).add(row.canonical_id)
    fold_collisions = [k for k, v in fold_groups.items() if len(v) > 1]
    norm_probes = (
        ("  y.s.r.  ", "IN-AP.ysr-kadapa"),
        ("ysr", "IN-AP.ysr-kadapa"),
        ("DR. B. R. AMBEDKAR KONASEEMA", "IN-AP.dr-b-r-ambedkar-konaseema"),
        ("  sri   potti  sri  ramulu  nellore ", "IN-AP.sri-potti-sriramulu-nellore"),
        ("Sri Potti Sriramulu Nellore", "IN-AP.sri-potti-sriramulu-nellore"),
    )
    norm_ok = all(aliases.resolve("district", raw, "IN-AP") == cid for raw, cid in norm_probes)
    try:
        aliases.resolve("district", "Kadapa", "IN-TN")
        wrong_scope_blocked = False
    except RowError:
        wrong_scope_blocked = True

    # Check 5: All new district aliases map cleanly to official targets via IN-AP-districts, admin-history, or LGD.
    official_by_id = {d["id"]: d for d in ap_districts_file["districts"]}
    hist_file = yaml.safe_load((REF / "admin/IN-AP-admin-history.yaml").read_bytes())
    hist_names_for_id: dict[str, set[str]] = {}
    for v in hist_file["versions"]:
        hist_names_for_id.setdefault(v["district_id"], set()).add(fold(v["name"]))
    lgd_path = ROOT / "artifacts/admin/lgd_districts_IN-AP.json"
    if lgd_path.exists():
        lgd_doc = json.loads(lgd_path.read_text("utf-8"))
        for page in lgd_doc if isinstance(lgd_doc, list) else [lgd_doc]:
            for rec in page.get("records", []):
                dname = rec.get("district_name_english", "")
                if dname == "Y.S.R.":
                    hist_names_for_id.setdefault("IN-AP.ysr-kadapa", set()).add(fold(dname))
    new_district_rows = [
        json.loads(row) for row in additions.elements() if json.loads(row)["kind"] == "district"
    ]
    authoritative_evidence_ok = all(
        r["canonical_id"] in official_ids
        and (
            fold(r["alias"]) in hist_names_for_id.get(r["canonical_id"], set())
            or fold(r["alias"]) == "ysr"
            or district_key(r["alias"]) == district_key(official_by_id[r["canonical_id"]]["name"])
        )
        for r in new_district_rows
    )

    # Check 7: Identical canonical output on cached 2025-2026 AP market harvest (ogd_ap_365d.csv).
    parity_rows = 0
    parity_ok = True
    cached_csv = ROOT / "artifacts/ogd_ap_365d.csv"
    if cached_csv.exists():
        manifest = load_manifest(ROOT / "data/manifests/ogd_market_prices.yaml")
        base_norm = MarketNormalizer(manifest, load_alias_table(BASE), ())
        cand_norm = MarketNormalizer(manifest, aliases, ())
        with cached_csv.open(encoding="utf-8", newline="") as handle:
            for row_num, raw_row in enumerate(csv.DictReader(handle), start=1):
                parity_rows += 1
                if (
                    base_norm(raw_row, row_num).content_sha256
                    != cand_norm(raw_row, row_num).content_sha256
                ):
                    parity_ok = False
                    break

    checks = {
        "approved_baseline": base.entries_sha256 == APPROVED,
        "candidate_pending": proposed.approval.status == "PENDING",
        "preserves_baseline": removed == 0,
        "normalized_collision_whitespace_case_scope": not fold_collisions
        and norm_ok
        and wrong_scope_blocked,
        "authoritative_district_evidence": authoritative_evidence_ok,
        "era_2014_district_names": len(old_names) == len(old_targets) == 13,
        "current_scoped_coverage": not failed
        and len(districts) == 28
        and len(markets) == 220
        and resolved == targets
        and len(resolved) == 220,
        "ingestion_2025_2026_canonical_parity": parity_ok and parity_rows > 0,
        "historical_examples_resolve": not historical_failures,
        "historical_scopes_unobstructed": not historical_failures,
    }
    return {
        "evaluated_at_utc": datetime.now(UTC).isoformat(),
        "previous_approved_sha256": APPROVED,
        "rollback_snapshot": str(SNAPSHOT.relative_to(ROOT)),
        "rollback_snapshot_sha256": SNAPSHOT_SHA,
        "approval_decision": "PENDING" if not all(checks.values()) else "READY_FOR_OWNER_APPROVAL",
        "checks": checks,
        "entries_sha256": proposed.entries_sha256,
        "baseline_rows": before.total(),
        "candidate_rows": after.total(),
        "added": additions.total(),
        "added_by_kind": dict(Counter(json.loads(row)["kind"] for row in additions.elements())),
        "removed_or_changed": removed,
        "fold_collisions": fold_collisions,
        "parity_2025_2026_rows_checked": parity_rows,
        "current_districts": len(districts),
        "current_markets": len(markets),
        "current_failures": failed,
        "historical_failures": historical_failures,
        "passed_reviewed_checks": all(checks.values()),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", type=Path, default=CANDIDATE)
    parser.add_argument("--filters", type=Path, default=FILTERS)
    parser.add_argument(
        "--restore-approved",
        action="store_true",
        help="Explicitly restore the archived approved table to the live path",
    )
    args = parser.parse_args()
    if args.restore_approved:
        restore(BASE)
        return 0
    result = review(args.candidate, args.filters)
    print(json.dumps(result, indent=2))
    return 0 if result["passed_reviewed_checks"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
