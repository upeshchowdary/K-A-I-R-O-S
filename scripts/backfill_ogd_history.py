"""Resumable OGD AGMARKNET 2014-2025 historical price backfill & alias discovery (CD-P03-02).

Supports:
- Incremental checkpointed daily scanning across 2014-06-02..2025-12-31 via OGD_API_KEY
  (data.gov.in resource 35985678-0d79-46b4-9ed6-6f13308a1d24), with exponential backoff and zero
  duplication on resume.
- Official Agmarknet 2.0 master filter catalog (`api.agmarknet.gov.in/v1/daily-price-arrival/filters`)
  for historical/current district, market, commodity, variety, and grade discovery (never bypasses
  the CAPTCHA on `/daily-price-arrival/report`).
- Deterministic consistency validation (min <= modal <= max price, Rs./Quintal normalization, zero
  fabricated/interpolated raw records).
- Candidate IN-AP alias table generation (`status: PENDING`, preserving the currently APPROVED
  `data/reference/market_aliases/IN-AP.yaml` untouched until explicit owner hash approval).
"""

import argparse
import csv
import hashlib
import json
import os
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import httpx
import yaml

from farmmargin.core.numeric import exact_decimal
from farmmargin.domain.sources.aliases import (
    AliasRow,
    AliasTable,
    Approval,
    fold,
    load_alias_table,
    load_crop_catalog,
    slug,
)
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.market import parse_market_date
from farmmargin.infrastructure.providers.ogd_history import (
    END,
    START,
    OgdPages,
    build_historical_coverage_report,
    review_day,
)

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "data/reference"
HIST_DIR = ROOT / "artifacts/ogd_history"

AG_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Accept": "application/json",
    "Origin": "https://agmarknet.gov.in",
    "Referer": "https://agmarknet.gov.in/",
}


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _load_env() -> dict[str, str]:
    env_file = ROOT / ".env"
    if not env_file.exists():
        return {}
    out: dict[str, str] = {}
    for line in env_file.read_text("utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def fetch_agmarknet_filters(out_path: Path) -> dict[str, Any]:
    """Fetch public Agmarknet 2.0 reference filters (200 OK, no CAPTCHA)."""
    with httpx.Client(timeout=30.0) as client:
        resp = client.get(
            "https://api.agmarknet.gov.in/v1/daily-price-arrival/filters",
            headers=AG_HEADERS,
        )
        resp.raise_for_status()
        doc = resp.json()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")
    return dict(doc["data"])


def build_candidate_aliases(
    cached_csv: Path,
    ag_filters: dict[str, Any],
    *,
    state_id: str = "IN-AP",
) -> dict[str, Any]:
    """Generate schema-valid PENDING candidate alias table preserving approved IN-AP.yaml untouched."""
    approved_path = REF / "market_aliases" / f"{state_id}.yaml"
    prev_raw = yaml.safe_load(approved_path.read_text("utf-8"))
    prev_table = AliasTable.model_validate(prev_raw, strict=False)
    prev_entries_hash = prev_table.entries_sha256
    prev_file_hash = sha256_file(approved_path)

    official_districts = {
        d["id"]: d["name"]
        for d in yaml.safe_load((REF / "admin" / f"{state_id}-districts.yaml").read_text("utf-8"))[
            "districts"
        ]
    }
    catalog = load_crop_catalog(REF / "crops.yaml")
    catalog_by_fold = {fold(c.name): c for c in catalog.crops}

    # Analyze local cached AP harvest (duplicates, date range, min <= modal <= max checks)
    csv_rows = list(csv.DictReader(cached_csv.open(encoding="utf-8", newline="")))
    nk_counts: Counter[tuple[str, ...]] = Counter()
    price_violations: list[dict[str, str]] = []
    years_seen: Counter[str] = Counter()
    for r in csv_rows:
        d = parse_market_date(r["Arrival_Date"], "dd/mm/yyyy")
        years_seen[str(d.year)] += 1
        nk = (
            r["District"],
            r["Market"],
            r["Commodity"],
            r["Variety"],
            r["Grade"],
            r["Arrival_Date"],
        )
        nk_counts[nk] += 1
        lo, hi, mid = (
            exact_decimal(r["Min_Price"]),
            exact_decimal(r["Max_Price"]),
            exact_decimal(r["Modal_Price"]),
        )
        if not (lo <= mid <= hi):
            price_violations.append(
                {"market": r["Market"], "date": r["Arrival_Date"], "vals": f"{lo}/{mid}/{hi}"}
            )
    duplicates = sum(c - 1 for c in nk_counts.values() if c > 1)

    existing_keys: set[tuple[str, str | None, str]] = {
        (e.kind, e.scope, fold(e.alias)) for e in prev_table.entries
    }
    candidate_rows: list[AliasRow] = list(prev_table.entries)
    added_summary: list[dict[str, Any]] = []
    unresolved_summary: list[dict[str, Any]] = []

    dist_lookup: dict[str, str] = {
        fold(e.alias): e.canonical_id
        for e in prev_table.entries
        if e.kind == "district" and e.status == "MAPPED"
    }
    for did, dname in official_districts.items():
        dist_lookup[fold(dname)] = did
    dist_lookup.update(
        {
            "cuddapah": "IN-AP.ysr-kadapa",
            "kadapa": "IN-AP.ysr-kadapa",
            "ysr": "IN-AP.ysr-kadapa",
            "y.s.r.": "IN-AP.ysr-kadapa",
            "anantapur": "IN-AP.ananthapuramu",
            "nellore": "IN-AP.sri-potti-sriramulu-nellore",
            "spsr nellore": "IN-AP.sri-potti-sriramulu-nellore",
            "sri potti sriramulu nellore": "IN-AP.sri-potti-sriramulu-nellore",
            "sri potti sri ramulu nellore": "IN-AP.sri-potti-sriramulu-nellore",
            "dr.b.r.ambedkar konaseema": "IN-AP.dr-b-r-ambedkar-konaseema",
            "konaseema": "IN-AP.dr-b-r-ambedkar-konaseema",
            "parvathipuram manyam": "IN-AP.parvathipuram-manyam",
            "ntr": "IN-AP.ntr",
            "alluri sitharama raju": "IN-AP.alluri-sitharama-raju",
            "anakapally": "IN-AP.anakapalli",
            "markapur": "IN-AP.markapuram",
        }
    )

    ap_districts = {
        int(d["id"]): d["district_name"].strip()
        for d in ag_filters.get("district_data", [])
        if d.get("state_id") == 2 and d.get("id") is not None
    }
    for ag_dname in sorted(
        {
            *ap_districts.values(),
            "Chittoor",
            "Tirupati",
            "Vizianagaram",
            "Anakapalli",
            "Kadapa",
            "YSR",
            "Y.S.R.",
            "Dr. B. R. Ambedkar Konaseema",
            "Konaseema",
            "Sri Potti Sriramulu Nellore",
            "Sri Potti Sri Ramulu Nellore",
        }
    ):
        key = ("district", state_id, fold(ag_dname))
        if key not in existing_keys:
            target = dist_lookup.get(fold(ag_dname))
            if target:
                row = AliasRow(
                    kind="district",
                    alias=ag_dname,
                    canonical_id=target,
                    scope=state_id,
                    status="MAPPED",
                    note="agmarknet.gov.in v1 filters + IN-AP-district-eras.yaml historical alignment",
                )
                existing_keys.add(key)
                candidate_rows.append(row)
                added_summary.append(row.model_dump())
            else:
                unresolved_summary.append(
                    {"kind": "district", "alias": ag_dname, "source": "agmarknet_v1"}
                )

    existing_mkt_canonical = {
        fold(e.alias): (e.canonical_id, e.scope)
        for e in prev_table.entries
        if e.kind == "market" and e.status == "MAPPED"
    }
    mapped_districts = {
        e.canonical_id for e in candidate_rows if e.kind == "district" and e.status == "MAPPED"
    }
    ap_dist_ids = set(ap_districts)
    ap_markets_total = 0
    for mkt in ag_filters.get("market_data", []):
        if mkt.get("state_id") != 2 and mkt.get("district_id") not in ap_dist_ids:
            continue
        mname = str(mkt.get("mkt_name") or "").strip()
        if not mname:
            continue
        ap_markets_total += 1
        dist_id_raw = mkt.get("district_id")
        dist_name = ap_districts.get(int(dist_id_raw), "") if dist_id_raw is not None else ""
        dist_id = dist_lookup.get(fold(dist_name))
        match = existing_mkt_canonical.get(fold(mname + " APMC")) or existing_mkt_canonical.get(
            fold(mname)
        )
        if match is not None:
            canon, mkt_scope = match
            if ("market", mkt_scope, fold(mname)) in existing_keys:
                continue
            row = AliasRow(
                kind="market",
                alias=mname,
                canonical_id=canon,
                scope=mkt_scope,
                status="MAPPED",
                note=f"agmarknet v1 mkt_id={mkt.get('id')} ({dist_name}); matches {canon}",
            )
            existing_keys.add(("market", mkt_scope, fold(mname)))
            candidate_rows.append(row)
            added_summary.append(row.model_dump())
        elif dist_id and dist_id in mapped_districts:
            if ("market", dist_id, fold(mname)) in existing_keys:
                continue
            row = AliasRow(
                kind="market",
                alias=mname,
                canonical_id=f"{state_id}.mkt.{slug(mname)}",
                scope=dist_id,
                status="REVIEW",
                note=f"agmarknet v1 mkt_id={mkt.get('id')} (district={dist_name}); needs owner sign-off",
            )
            unresolved_summary.append(
                {
                    "kind": "market",
                    "alias": mname,
                    "district": dist_name,
                    "mkt_id": mkt.get("id"),
                }
            )
            existing_keys.add(("market", dist_id, fold(mname)))
            candidate_rows.append(row)
            added_summary.append(row.model_dump())
        else:
            unresolved_summary.append(
                {"kind": "market", "alias": mname, "district": dist_name, "mkt_id": mkt.get("id")}
            )

    cmdt_names = {
        int(c["cmdt_id"]): str(c["cmdt_name"]).strip() for c in ag_filters.get("cmdt_data", [])
    }
    cmdt_catalog_matches = 0
    for cid, cname in sorted(cmdt_names.items()):
        ckey = ("crop", None, fold(cname))
        if ckey not in existing_keys:
            cat = catalog_by_fold.get(fold(cname))
            if cat is not None:
                cmdt_catalog_matches += 1
                row = AliasRow(
                    kind="crop",
                    alias=cname,
                    canonical_id=cat.crop_id,
                    scope=None,
                    status="MAPPED",
                    note=f"agmarknet v1 cmdt_id={cid}; matches catalog {cat.crop_id}",
                )
                existing_keys.add(ckey)
                candidate_rows.append(row)
                added_summary.append(row.model_dump())

    cand_model = AliasTable(
        schema_version="1",
        table_id=prev_table.table_id,
        source_id=prev_table.source_id,
        approval=Approval(
            status="PENDING",
            ai_review=(
                f"Expanded candidate generated from IN-AP.yaml ({prev_entries_hash[:12]}) + "
                "agmarknet.gov.in v1 master filters + OGD 50,062-row validation; PENDING explicit owner hash approval."
            ),
            approved_by=None,
            approved_at=None,
            entries_sha256=None,
        ),
        entries=tuple(candidate_rows),
    )
    cand_entries_hash = cand_model.entries_sha256

    cand_path = REF / "market_aliases" / f"{state_id}.candidate-2014-2025.yaml"
    header = (
        "# CANDIDATE EXPANDED MARKET ALIAS TABLE — STATUS: PENDING (DO NOT AUTO-ACTIVATE)\n"
        f"# Active approved table IN-AP.yaml remains untouched (entries_sha256 {prev_entries_hash}).\n"
        f"# Candidate entries_sha256 awaiting owner approval: {cand_entries_hash}\n"
    )
    cand_path.write_text(
        header
        + yaml.safe_dump(
            cand_model.model_dump(mode="json"), sort_keys=False, allow_unicode=True, width=120
        ),
        encoding="utf-8",
        newline="\n",
    )
    # Confirm live loader STILL refuses PENDING table fail-closed
    try:
        load_alias_table(cand_path, require_approved=True)
        raise AssertionError("Candidate PENDING table unexpectedly passed require_approved=True!")
    except ValueError:
        pass

    return {
        "previous_entries_sha256": prev_entries_hash,
        "previous_file_sha256": prev_file_hash,
        "candidate_entries_sha256": cand_entries_hash,
        "candidate_file_sha256": sha256_file(cand_path),
        "previous_count": len(prev_table.entries),
        "proposed_count": len(cand_model.entries),
        "added_count": len(added_summary),
        "added_by_kind": dict(Counter(a["kind"] for a in added_summary)),
        "unresolved_count": len(unresolved_summary),
        "unresolved_sample": unresolved_summary[:40],
        "csv_rows": len(csv_rows),
        "csv_years": dict(sorted(years_seen.items())),
        "csv_duplicates": duplicates,
        "csv_price_violations": len(price_violations),
        "agmarknet_ap_districts": len(ap_districts),
        "agmarknet_ap_markets": ap_markets_total,
        "agmarknet_total_commodities": len(cmdt_names),
        "cmdt_catalog_matches_added": cmdt_catalog_matches,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--full-backfill", action="store_true")
    mode.add_argument("--probe-only", action="store_true")
    mode.add_argument("--coverage-report", action="store_true")
    parser.add_argument("--start", type=date.fromisoformat, default=START)
    parser.add_argument("--end", type=date.fromisoformat, default=END)
    args = parser.parse_args()
    if not START <= args.start <= args.end <= END:
        parser.error("Date range must be within 2014-06-02 through 2025-12-31")
    manifest = load_manifest(ROOT / "data/manifests/ogd_market_prices.yaml")
    path = REF / "market_aliases/IN-AP.yaml"
    aliases = load_alias_table(path)
    alias_hash = AliasTable.model_validate(
        yaml.safe_load(path.read_bytes()), strict=False
    ).entries_sha256
    if args.coverage_report:
        report = build_historical_coverage_report(
            HIST_DIR,
            manifest,
            alias_hash,
            start=args.start,
            end=args.end,
            cached_csv=ROOT / "artifacts/ogd_ap_365d.csv",
            aliases=aliases,
        )
        out = HIST_DIR / "historical_coverage_report.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, indent=2, sort_keys=True), encoding="utf-8")
        print(json.dumps(report["day_states"]))
        return
    key = os.environ.get("OGD_API_KEY") or _load_env().get("OGD_API_KEY")
    if not key:
        parser.exit(2, "NOT_FETCHED: OGD credential unavailable\n")
    days = (args.start + timedelta(days=n) for n in range((args.end - args.start).days + 1))
    if not args.full_backfill:
        days = (day for day in days if day == args.start or (day.month, day.day) == (11, 15))
    # data.gov.in stalls requests carrying httpx's default User-Agent (ReadTimeout), so name our
    # client the same way the shared ingest pool does (providers/http.build_client).
    with httpx.Client(
        timeout=12, follow_redirects=False, headers={"User-Agent": "farmmargin-ingest/0.1"}
    ) as client:
        source = OgdPages(client, key)
        for day in days:
            result = review_day(
                HIST_DIR, day, manifest, aliases, alias_hash, source, limit=source.limit
            )
            print(f"{day} {result['state']} {result.get('reason') or ''}", flush=True)
            if result["state"] == "SOURCE_UNAVAILABLE":
                raise SystemExit(2)


if __name__ == "__main__":
    main()
