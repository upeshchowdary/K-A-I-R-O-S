"""Build the corrected historical alias candidate from stored raw price pages (CD-P03-02).

    uv run python -m scripts.build_historical_alias_candidate

Reads (never writes) the approved production table `IN-AP.yaml` and the pending v2 candidate, the
canonical market registry, the crop catalog, the LGD sub-district cache and the era file, then
derives ONLY the rows the stored raw rows and those reviewed files can support, and writes
`IN-AP.candidate-v3-2014-2025.yaml` (status PENDING, no approval fields), the evidence file
`artifacts/ogd_history/mapping_audit/v3_evidence.json` and the entries hash computed by the
project's own `AliasTable.entries_sha256`. It never edits the approved table.

Rules (every one is checkable in the evidence file):
- MARKET. A raw (district, market) label pair is mapped only if `fold(label + " APMC")` (a trailing
  "(AP)" state tag on the label is dropped first) names exactly one canonical market in the
  approved table (label identity; no fuzzy match, no transliteration guess) AND the raw district
  resolves to a district of the 2014 era. The district scope is the one the SOURCE reported: no
  repository file or cached official list gives a mandal's 2014-era district, so the reported
  district is lineage, not independently proven. Tiers, recorded per pair:
  A_UNCHANGED_LGD_CORROBORATED: the LGD cache lists a same-named mandal in the market's current
  district and that district is the raw district (nothing moved);
  B_DISTRICT_CHANGED: the raw district differs from the market's current district (a territory
  change the repository does not document, except the Markapuram move, G.O.Ms.No.524), so the row
  carries a window from the 2014 era start to the day before the change (2022-04-03; 2025-12-30
  for Markapuram) and later rows stay unmapped;
  C_UNCORROBORATED: the district is unchanged but the LGD cache has no same-named mandal there.
  The LGD `district_census2011_code` belongs to the LGD DISTRICT, not to the mandal's 2011
  district, so it is NOT used as era evidence.
- CROP. A raw commodity label is mapped only through its Agmarknet commodity code to the crop
  catalog (codes are 1:1 with labels in the stored data); a label whose code is not in the catalog
  stays out. A label that already resolves is never re-pointed.
- VARIETY / GRADE. Same convention as the approved table (canonical id = slug of the label, scoped
  to the crop). Two different labels that would share one id are BOTH left out.
Anything else is reported as unresolved with its evidence gap. Nothing is guessed or merged.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from typing import Any

import yaml

from farmmargin.domain.place_names import district_key, market_place, name_key
from farmmargin.domain.sources.aliases import AliasTable, fold, slug
from scripts.audit_historical_mapping import HEADERS, raw_rows

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "data/reference"
BASE = REF / "market_aliases/IN-AP.yaml"
V2 = REF / "market_aliases/IN-AP.candidate-v2-2014-2025.yaml"
OUT = REF / "market_aliases/IN-AP.candidate-v3-2014-2025.yaml"
EVIDENCE = ROOT / "artifacts/ogd_history/mapping_audit/v3_evidence.json"
LGD = ROOT / "artifacts/admin/lgd_subdistricts_IN-AP.json"
ERA_2014_START = date(2014, 6, 2)
ERA_2014_END = date(2022, 4, 3)  # day before the 2022 districts took effect
MARKAPURAM_END = date(2025, 12, 30)  # G.O.Ms.No.524: the move takes effect 2025-12-31
ERA_2014_DISTRICTS = frozenset({
    "IN-AP.srikakulam", "IN-AP.vizianagaram", "IN-AP.visakhapatnam", "IN-AP.east-godavari",
    "IN-AP.west-godavari", "IN-AP.krishna", "IN-AP.guntur", "IN-AP.prakasam",
    "IN-AP.sri-potti-sriramulu-nellore", "IN-AP.ysr-kadapa", "IN-AP.kurnool",
    "IN-AP.ananthapuramu", "IN-AP.chittoor",
})  # fmt: skip


def _yaml(path: Path) -> Any:
    return yaml.safe_load(path.read_text("utf-8"))


def build() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    base = _yaml(BASE)["entries"]
    v2 = _yaml(V2)["entries"]
    registry = {m["market_id"]: m for m in _yaml(REF / "markets/IN-AP.yaml")["markets"]}
    catalog = _yaml(REF / "crops.yaml")["crops"]
    by_code = {c: e["crop_id"] for e in catalog for c in e.get("agmarknet_codes", [])}
    lgd = json.loads(LGD.read_text("utf-8"))[0]["records"]
    by_place: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in lgd:
        by_place[name_key(rec["subdistrict_name_english"])].append(rec)
    district_ids = {fold(r["alias"]): r["canonical_id"] for r in v2 if r["kind"] == "district"}
    era14 = ERA_2014_DISTRICTS
    rows, _, _ = raw_rows()

    # ---- start from v2 minus the four rows whose window was not supported ----
    kept = [
        r for r in v2
        if not (r["kind"] == "market" and r.get("scope") == "IN-AP.prakasam" and r.get("market_dates"))
    ]  # fmt: skip
    new: list[dict[str, Any]] = []
    evidence: dict[str, Any] = {
        "markets": [],
        "crops": [],
        "varieties": [],
        "grades": [],
        "unresolved": [],
    }

    # ---- markets ----
    market_ids_by_fold: dict[str, set[str]] = defaultdict(set)
    scopes_of: dict[tuple[str, str], set[str]] = defaultdict(set)  # (fold alias, id) -> scopes
    market_alias_of: dict[str, str] = {}
    for r in base:
        if r["kind"] == "market":
            market_ids_by_fold[fold(r["alias"])].add(r["canonical_id"])
            scopes_of[(fold(r["alias"]), r["canonical_id"])].add(r["scope"])
            market_alias_of.setdefault(r["canonical_id"], r["alias"])
    pairs: dict[tuple[str, str], list[Any]] = defaultdict(lambda: [None, None, 0])
    for r in rows:
        key = (r[HEADERS["district"]].strip(), r[HEADERS["market"]].strip())
        v = pairs[key]
        v[0], v[1], v[2] = (
            min(v[0] or r["_day"], r["_day"]),
            max(v[1] or r["_day"], r["_day"]),
            v[2] + 1,
        )
    existing_market = {(r["scope"], fold(r["alias"])) for r in kept if r["kind"] == "market"}
    for (district, label), (first, last, n) in sorted(pairs.items()):
        item: dict[str, Any] = {
            "district": district,
            "market": label,
            "rows": n,
            "first": first,
            "last": last,
        }
        d_id = district_ids.get(fold(district))
        # Only two label forms are read as a market name: "<name>" and "<name>(AP)" (the source's own
        # state tag on a row whose State is Andhra Pradesh). Nothing else is normalised.
        ids = market_ids_by_fold.get(fold(re.sub(r"\s*\(AP\)\s*$", "", label)) + " apmc", set())
        if d_id not in era14:
            item["decision"] = "UNRESOLVED:DISTRICT_NOT_IN_2014_ERA"
        elif not ids:
            item["decision"] = "UNRESOLVED:NO_EXACT_CANONICAL_NAME"
        else:
            norm = fold(re.sub(r"\s*\(AP\)\s*$", "", label)) + " apmc"
            if len(ids) > 1:
                # several markets share the name: only the one the APPROVED table scopes to the
                # reported district is meant; otherwise nothing is chosen
                ids = {i for i in ids if d_id in scopes_of[(norm, i)]}
                item["narrowed_by_scope"] = sorted(ids)
        if len(ids) != 1 and "decision" not in item:
            item["decision"] = "UNRESOLVED:NAME_MATCHES_SEVERAL_MARKETS"
            item["candidates"] = sorted(market_ids_by_fold.get(norm, ids))
        elif "decision" not in item:
            (mid,) = ids
            current = registry[mid]["current_district"]
            item["market_id"], item["current_district"] = mid, current
            place = market_place(market_alias_of[mid]).place
            near = [
                c for c in by_place.get(name_key(place), [])
                if district_key(c["district_name_english"]) == district_key(current.split(".")[-1].replace("-", " "))
            ]  # fmt: skip
            item["lgd"] = (
                {
                    "subdistrict": near[0]["subdistrict_name_english"],
                    "subdistrict_code": near[0]["subdistrict_code"],
                    "district": near[0]["district_name_english"],
                }
                if len(near) == 1
                else {"matches_in_current_district": len(near)}
            )
            if d_id != current:
                tier = "B_DISTRICT_CHANGED"
            else:
                tier = "A_UNCHANGED_LGD_CORROBORATED" if len(near) == 1 else "C_UNCORROBORATED"
            item["evidence_tier"] = tier
            window = None
            if d_id != current:
                end = (
                    MARKAPURAM_END
                    if current == "IN-AP.markapuram" and d_id == "IN-AP.prakasam"
                    else ERA_2014_END
                )
                window = {"start": ERA_2014_START.isoformat(), "end": end.isoformat()}
            row: dict[str, Any] = {
                "kind": "market", "alias": label, "canonical_id": mid, "scope": d_id,
                "status": "MAPPED",
                "note": f"historical label; {tier}; {n} stored rows {first}..{last}; see docs/reviews/IN-AP-historical-v3.md",
            }  # fmt: skip
            if window:
                row["market_dates"] = window
            if (d_id, fold(label)) in existing_market:
                item["decision"] = "ALREADY_PRESENT"
            else:
                new.append(row)
                existing_market.add((d_id, fold(label)))
                item["decision"] = "MAPPED"
        evidence["markets"].append(item)

    # ---- audit of all canonical markets against the LGD mandal list and the stored history ----
    mapped_pairs: dict[str, list[str]] = defaultdict(list)
    for it in evidence["markets"]:
        if it["decision"] in {"MAPPED", "ALREADY_PRESENT"}:
            mapped_pairs[it["market_id"]].append(f"{it['district']} / {it['market']}")
    district_name = {r["canonical_id"]: r["alias"] for r in v2 if r["kind"] == "district"}
    canonical: list[dict[str, Any]] = []
    for mid, reg in sorted(registry.items()):
        place = market_place(market_alias_of[mid]).place
        hits = by_place.get(name_key(place), [])
        cur = reg["current_district"]
        agree = [h for h in hits if district_key(h["district_name_english"]) == district_key(
            district_name.get(cur, cur.split(".")[-1].replace("-", " ")))]  # fmt: skip
        status = "AGREE" if agree else "DIFFER" if hits else "NO_LGD_MANDAL_WITH_THIS_NAME"
        canonical.append({
            "market_id": mid, "current_district": cur, "lgd_status": status,
            "lgd_districts": sorted({h["district_name_english"] for h in hits}),
            "historical_labels_mapped": sorted(mapped_pairs.get(mid, [])),
        })  # fmt: skip
    evidence["canonical_markets"] = canonical

    # ---- crops (by Agmarknet code) ----
    existing_crop = {
        fold(r["alias"]): r["canonical_id"] for r in [*base, *kept] if r["kind"] == "crop"
    }
    crop_of: dict[str, str] = dict(existing_crop)
    seen: dict[tuple[str, str], int] = Counter()
    for r in rows:
        seen[(r[HEADERS["commodity"]].strip(), r.get("Commodity_Code", "").strip())] += 1
    for (label, code), n in sorted(seen.items()):
        if fold(label) in crop_of:
            continue
        target = by_code.get(code)
        item = {"commodity": label, "code": code, "rows": n}
        if target is None:
            item["decision"] = "UNRESOLVED:CODE_NOT_IN_CROP_CATALOG"
            evidence["unresolved"].append(item)
            continue
        crop_of[fold(label)] = target
        new.append({
            "kind": "crop", "alias": label, "canonical_id": target, "scope": None, "status": "MAPPED",
            "note": f"Agmarknet commodity code {code} (crop catalog); {n} stored rows",
        })  # fmt: skip
        item["decision"], item["canonical_id"] = "MAPPED", target
        evidence["crops"].append(item)

    # ---- varieties and grades (approved-table convention: id = slug(label), scoped to crop) ----
    have = {(r["kind"], r["scope"], fold(r["alias"])) for r in [*base, *kept]}
    taken: dict[tuple[str, str], set[str]] = defaultdict(set)  # ids already in use per crop
    for r in [*base, *kept]:
        if r["kind"] in {"variety", "grade"}:
            taken[(r["kind"], r["scope"])].add(r["canonical_id"])
    wanted: dict[tuple[str, str], dict[str, tuple[str, int]]] = defaultdict(dict)
    for r in rows:
        crop = crop_of.get(fold(r[HEADERS["commodity"]]))
        if crop is None:
            continue
        for kind, col in (("variety", "variety"), ("grade", "grade")):
            label = " ".join(r.get(HEADERS[col], "").split())
            if label:
                fv = fold(label)
                prev = wanted[(kind, crop)].get(fv, (label, 0))
                wanted[(kind, crop)][fv] = (prev[0], prev[1] + 1)
    for (kind, crop), labels in sorted(wanted.items()):
        by_id: dict[str, list[str]] = defaultdict(list)
        for fv, (label, _n) in labels.items():
            if (kind, crop, fv) in have:
                continue
            cid = f"{crop}.{slug(label)}" if kind == "variety" else slug(label)
            by_id[cid].append(fv)
        for cid, fvs in sorted(by_id.items()):
            if len(fvs) > 1:  # two different labels, one id: merging them would be a guess
                evidence["unresolved"].append({
                    "kind": kind, "crop": crop, "labels": [labels[f][0] for f in fvs],
                    "decision": "UNRESOLVED:DISTINCT_LABELS_SHARE_ONE_ID",
                })  # fmt: skip
                continue
            label, n = labels[fvs[0]]
            if cid in taken[(kind, crop)]:  # that id already belongs to a differently spelled label
                evidence["unresolved"].append({
                    "kind": kind, "crop": crop, "labels": [label], "canonical_id": cid,
                    "decision": "UNRESOLVED:SLUG_EQUALS_AN_EXISTING_ID",
                })  # fmt: skip
                continue
            new.append({
                "kind": kind, "alias": label, "canonical_id": cid, "scope": crop, "status": "MAPPED",
                "note": f"label identity (approved-table convention); {n} stored rows",
            })  # fmt: skip
            evidence["varieties" if kind == "variety" else "grades"].append(
                {"crop": crop, "label": label, "canonical_id": cid, "rows": n}
            )

    # ---- the four Markapuram-era rows, window restated (see report: start is the era start) ----
    for r in v2:
        if r["kind"] == "market" and r.get("scope") == "IN-AP.prakasam" and r.get("market_dates"):
            fixed = dict(r)
            fixed["market_dates"] = {
                "start": ERA_2014_START.isoformat(),
                "end": MARKAPURAM_END.isoformat(),
            }
            fixed["note"] = (
                "Prakasam reported this market in the stored OGD rows from 2015-07-01 (labels without "
                "APMC); G.O.Ms.No.524 moves it to Markapuram from 2025-12-31. See docs/reviews/IN-AP-historical-v3.md."
            )
            new.append(fixed)
    return [*kept, *new], evidence


def main(argv: list[str] | None = None) -> int:
    argparse.ArgumentParser(description=__doc__).parse_args(argv)
    entries, evidence = build()
    table = {
        "schema_version": "1", "table_id": "IN-AP", "source_id": "ogd_market_prices",
        "approval": {
            "status": "PENDING",
            "ai_review": "Evidence-tiered historical candidate v3. See docs/reviews/IN-AP-historical-v3.md. Owner approval pending.",
            "approved_by": None, "approved_at": None, "entries_sha256": None,
        },
        "entries": entries,
    }  # fmt: skip
    OUT.write_text(yaml.safe_dump(table, sort_keys=False, allow_unicode=True, width=1000), "utf-8")
    parsed = AliasTable.model_validate(yaml.safe_load(OUT.read_text("utf-8")), strict=False)
    evidence["entries_sha256"] = parsed.entries_sha256
    evidence["entry_count"] = len(parsed.entries)
    EVIDENCE.parent.mkdir(parents=True, exist_ok=True)
    EVIDENCE.write_text(json.dumps(evidence, indent=1, ensure_ascii=False, sort_keys=True), "utf-8")
    print(json.dumps({"entries": len(parsed.entries), "entries_sha256": parsed.entries_sha256}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
