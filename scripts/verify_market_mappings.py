"""Independent verification of a generated market mapping table (CD-P03-02).

Re-derives every check from the harvested source rows and authoritative references, and writes
evidence. It never approves anything: the approval gate stays with the project owner.

usage: uv run python -m scripts.verify_market_mappings <state harvest.csv> "<national day glob>" <state id>
"""

import csv
import glob
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import date
from itertools import combinations
from pathlib import Path
from typing import Any

import yaml

from farmmargin.domain.sources.aliases import AliasTable, fold, load_crop_catalog
from farmmargin.domain.sources.market import parse_market_date

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "data" / "reference"
REORG = date(2025, 12, 31)  # current district map in force (data/reference/admin)
HANDOVER_DAYS = 60  # a relabelled market's old name ends within this many days of the new one


def market_profiles(rows: list[dict[str, str]]) -> tuple[dict[str, dict[tuple[str, ...], tuple[str, ...]]], dict[str, list[date]]]:  # fmt: skip
    prices: dict[str, dict[tuple[str, ...], tuple[str, ...]]] = defaultdict(dict)
    days: dict[str, list[date]] = defaultdict(list)
    for r in rows:
        name = fold(r["Market"])
        key = (r["Arrival_Date"], r["Commodity"], r["Variety"], r["Grade"])
        prices[name][key] = (r["Min_Price"], r["Max_Price"], r["Modal_Price"])
        days[name].append(parse_market_date(r["Arrival_Date"], "dd/mm/yyyy"))
    return prices, days


def handover(a: str, b: str, prices: dict[str, Any], days: dict[str, list[date]]) -> str | None:
    """Evidence that `a` and `b` are one relabelled market, or None."""
    shared = set(prices[a]) & set(prices[b])
    if len(shared) < 2 or any(prices[a][k] != prices[b][k] for k in shared):
        return None
    old, new = sorted((a, b), key=lambda m: min(days[m]))
    gap = (max(days[old]) - min(days[new])).days
    if max(days[old]) > max(days[new]) or not 0 <= gap <= HANDOVER_DAYS:
        return None
    return (
        f"{old} -> {new}: {len(shared)}/{len(shared)} identical overlap rows, handover {gap} days"
    )


def _rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def main(harvest: Path, national: Path, state_id: str) -> int:
    table = AliasTable.model_validate(
        yaml.safe_load((REF / "market_aliases" / f"{state_id}.yaml").read_text(encoding="utf-8")),
        strict=False,
    )
    official = yaml.safe_load((REF / "admin" / f"{state_id}-districts.yaml").read_text("utf-8"))
    official_ids = {d["id"] for d in official["districts"]}
    catalog = load_crop_catalog(REF / "crops.yaml")
    rows = _rows(harvest)
    entries = table.entries
    lookup = {(e.kind, e.scope, fold(e.alias)): e for e in entries}
    checks: dict[str, Any] = {}
    errors: list[str] = []
    verified: set[int] = set()

    def ok(index: int) -> None:
        verified.add(index)

    # 1. Districts against the official list.
    districts = [(i, e) for i, e in enumerate(entries) if e.kind == "district"]
    bad = [e.alias for _, e in districts if e.canonical_id not in official_ids]
    errors += [f"district {a!r} maps outside the official list" for a in bad]
    for i, e in districts:
        if e.canonical_id in official_ids and e.status == "MAPPED":
            ok(i)
    covered = {e.canonical_id for _, e in districts}
    checks["districts"] = dict(
        aliases=len(districts), official=len(official_ids),
        official_with_data=len(covered & official_ids), outside_official=bad,
        official_without_data=sorted(official_ids - covered),
        legacy_aliases=sorted(e.alias for _, e in districts
                              if fold(e.alias) not in {fold(d["name"]) for d in official["districts"]}),
    )  # fmt: skip

    # 2. Markets: one ID per distinct name, current district official, temporal consistency.
    seen: dict[str, dict[str, list[date]]] = defaultdict(lambda: defaultdict(list))
    for r in rows:
        dist = lookup.get(("district", state_id, fold(r["District"])))
        if dist is None:
            continue
        market = lookup.get(("market", dist.canonical_id, fold(r["Market"])))
        if market is not None:
            day = parse_market_date(r["Arrival_Date"], "dd/mm/yyyy")
            seen[market.canonical_id][dist.canonical_id].append(day)
    names_per_id: dict[str, set[str]] = defaultdict(set)
    for e in entries:
        if e.kind == "market":
            names_per_id[e.canonical_id].add(fold(e.alias))
    merged = {k: sorted(v) for k, v in names_per_id.items() if len(v) > 1}
    prices, market_days = market_profiles(rows)
    merge_evidence: list[str] = []
    evidenced: set[str] = set()
    for market_id, merged_names in merged.items():
        found = [handover(a, b, prices, market_days) for a, b in combinations(merged_names, 2)]
        if all(found):
            merge_evidence += [f for f in found if f]
            evidenced.add(market_id)
        else:
            errors.append(f"market id {market_id} merges {merged_names} without handover evidence")
    same_id = {n: k for k, v in names_per_id.items() for n in v}
    shared_postings: list[str] = []
    for a, b in combinations(sorted(prices), 2):
        if same_id.get(a) == same_id.get(b):
            continue
        evidence = handover(a, b, prices, market_days)
        if evidence:
            errors.append(f"probable relabel not merged: {evidence}")
            continue
        shared = set(prices[a]) & set(prices[b])
        identical = sum(prices[a][k] == prices[b][k] for k in shared)
        if len(shared) >= 20 and identical >= 0.9 * len(shared):
            shared_postings.append(f"{a} ~ {b}: {identical}/{len(shared)} identical")
    registry: list[dict[str, Any]] = []
    moved: list[str] = []
    for market_id, per_district in sorted(seen.items()):
        recent = Counter({d: sum(x > REORG for x in days) for d, days in per_district.items()})
        current, recent_n = recent.most_common(1)[0]
        if recent_n == 0:  # not reported since the reorganisation: use latest district seen
            current = max(per_district, key=lambda d: max(per_district[d]))
        all_days = [x for days in per_district.values() for x in days]
        registry.append(dict(market_id=market_id, current_district=current,
                             first_seen=str(min(all_days)), last_seen=str(max(all_days)),
                             reported_under=[dict(district=d, first_seen=str(min(v)), last_seen=str(max(v)))
                                             for d, v in sorted(per_district.items())]))  # fmt: skip
        if current not in official_ids:
            errors.append(f"market {market_id} current district {current} is not official")
        if len(per_district) > 1:
            others = {d: str(max(v)) for d, v in per_district.items() if d != current}
            moved.append(f"{market_id}: current {current}; also reported under {others}")
    # 2b. Primary-source notifications: a market named after a notified mandal must sit in the
    # notified district. Matching is on the market name's first word (prefix either way, >= 6).
    eras = yaml.safe_load((REF / "admin" / f"{state_id}-district-eras.yaml").read_text("utf-8"))
    gazette_checked: list[str] = []
    for note in eras.get("notifications", []):
        if note.get("status") != "DOCUMENTED":  # reported-only notices are never enforced
            continue
        heads = {fold(m).split()[0] for m in note["mandals"]}
        for item in registry:
            head = item["market_id"].rsplit(".", 1)[-1].split("-")[0]
            if not any(min(len(m), len(head)) >= 6 and (m.startswith(head) or head.startswith(m))
                       for m in heads):  # fmt: skip
                continue
            gazette_checked.append(f"{item['market_id']} -> {note['district']} ({note['id']})")
            if item["current_district"] != note["district"]:
                errors.append(f"{item['market_id']} current {item['current_district']} "
                              f"contradicts {note['id']}")  # fmt: skip
    for i, e in enumerate(entries):
        if (
            e.kind == "market"
            and e.status == "MAPPED"
            and (e.canonical_id not in merged or e.canonical_id in evidenced)
        ):
            ok(i)
    checks["markets"] = dict(
        ids=len(names_per_id), multi_district=moved, merged_names=merged,
        merge_evidence=merge_evidence, shared_price_postings=shared_postings,
        gazette_checked=gazette_checked,
    )  # fmt: skip

    # 3. Commodities: code<->name one-to-one in-state and against an all-India day.
    national_rows = [r for path in sorted(glob.glob(str(national))) for r in _rows(Path(path))]
    nat_names: dict[str, set[str]] = defaultdict(set)
    for r in national_rows:
        nat_names[r["Commodity_Code"].strip()].add(r["Commodity"].strip())
    crops = {c.crop_id: c for c in catalog.crops}
    state_codes: dict[str, set[str]] = defaultdict(set)
    for r in rows:
        state_codes[fold(r["Commodity"])].add(r["Commodity_Code"].strip())
    crop_findings: list[str] = []
    national_variants: set[str] = set()  # same code, shared word: a naming variant, recorded
    for i, e in enumerate(entries):
        if e.kind != "crop":
            continue
        crop = crops.get(e.canonical_id)
        alias_codes = state_codes.get(fold(e.alias), set())
        if crop is None or not alias_codes or not alias_codes <= set(crop.agmarknet_codes):
            crop_findings.append(f"{e.alias}: codes {sorted(alias_codes)} not in catalog crop")
            continue
        # Independent check: the all-India day must not use this code for an unrelated name.
        group = {
            fold(x.alias) for x in entries if x.kind == "crop" and x.canonical_id == crop.crop_id
        }
        clash = [n for code in crop.agmarknet_codes for n in nat_names.get(code, set())
                 if fold(n) not in group]  # fmt: skip
        words = {w for x in group for w in re.findall(r"[a-z]{3,}", x)}
        variants = [n for n in clash if words & set(re.findall(r"[a-z]{3,}", fold(n)))]
        national_variants.update(
            f"code {crop.agmarknet_codes[0]}: {n!r} ~ {e.alias!r}" for n in variants
        )
        clash = [n for n in clash if n not in variants]
        if len(crop.agmarknet_codes) != 1 or clash:
            crop_findings.append(f"{e.alias}: codes {crop.agmarknet_codes}, national names {clash}")
        elif crop.category == "unclassified":
            crop_findings.append(f"{e.alias}: unclassified")
        elif e.status == "MAPPED":
            ok(i)
    errors += crop_findings
    in_national = sum(1 for c in catalog.crops if any(k in nat_names for k in c.agmarknet_codes))
    checks["commodities"] = dict(
        crops=len(catalog.crops), confirmed_on_national_days=in_national, findings=crop_findings,
        national_name_variants=sorted(national_variants),
        by_support=dict(Counter(c.support for c in catalog.crops)),
    )  # fmt: skip

    # 4. Varieties/grades: distinct source names must not collapse into one ID silently.
    collapse: list[str] = []
    accepted: list[str] = []
    for kind in ("variety", "grade", "crop"):  # markets are checked above (merged names)
        groups: dict[tuple[str | None, str], set[str]] = defaultdict(set)
        for e in entries:
            if e.kind == kind:
                groups[(e.scope, e.canonical_id)].add(fold(e.alias))
        for k, names in groups.items():
            if len(names) < 2:
                continue
            punctuation_only = len({re.sub(r"[^0-9a-z]", "", n) for n in names}) == 1
            same_code = kind == "crop" and len({c for n in names for c in state_codes[n]}) == 1
            if punctuation_only or same_code:
                accepted.append(f"{kind} {k[1]} <- {sorted(names)} "
                                f"({'punctuation variant' if punctuation_only else 'same AGMARKNET code'})")  # fmt: skip
            else:
                collapse.append(f"{kind} {k[1]} <- {sorted(names)}")
    for i, e in enumerate(entries):
        if e.kind in ("variety", "grade", "state") and e.status == "MAPPED":
            ok(i)
    checks["name_collapse"] = dict(rejected=collapse, accepted_with_evidence=accepted)
    errors += [f"collapse: {c}" for c in collapse]

    review = [e for e in entries if e.status == "REVIEW"]
    corrected = sum(1 for e in entries if "REVIEWER:" in (e.note or ""))
    summary = dict(
        table=state_id, total_mappings=len(entries), verified=len(verified),
        corrected_by_review=corrected, unresolved=len(review) + len(errors),
        unresolved_items=[f"REVIEW {e.kind} {e.alias}" for e in review] + errors,
        approval=table.approval.status, entries_sha256=table.entries_sha256, checks=checks,
    )  # fmt: skip
    (ROOT / "artifacts" / f"{state_id}_mapping_verification.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    registry_doc = dict(schema_version="1", state_id=state_id, rule=(
        f"current_district = most reported district after {REORG}; else latest seen. "
        "reported_under = source-reported district (as an ID) per observed date range; the raw "
        "labels are kept on every record as lineage. A district ID names a territory only within "
        f"the era it is used in (see admin/{state_id}-district-eras.yaml)."),
        markets=registry)  # fmt: skip
    path = REF / "markets" / f"{state_id}.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("# GENERATED by scripts/verify_market_mappings.py; reviewed with the table.\n"
                    + yaml.safe_dump(registry_doc, sort_keys=False, allow_unicode=True),
                    encoding="utf-8", newline="\n")  # fmt: skip
    print(json.dumps({k: v for k, v in summary.items() if k != "checks"}, indent=1))
    return 0 if not errors and not review else 1


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]))
