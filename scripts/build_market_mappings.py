"""Generate a reviewable OGD market mapping table, crop catalog and review report (CD-P03-02).

Deterministic and offline: the input is a harvested variety-wise CSV (public OGD data, kept in
artifacts/). The output is evidence for review. Its approval status is always PENDING and only
the project owner may change it. Review decisions live in a separate overrides file, so
regeneration is reproducible.

usage: uv run python -m scripts.build_market_mappings <harvest.csv> <state name> <state id>
"""

import csv
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Any

import yaml

from farmmargin.domain.sources.aliases import (
    AliasTable,
    CropCatalog,
    fold,
    load_alias_table,
    slug,
)
from farmmargin.domain.sources.batch import ParsedTable, evaluate_batch
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.market import IST, MarketNormalizer, parse_market_date

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "data" / "reference"
REVIEW = REF / "mapping_review"
AI_REVIEW = (
    "Claude Code AI review: auto-flags plus reviewer decisions in data/reference/mapping_review/; "
    "findings in docs/reviews/"
)


def _dump(path: Path, data: Any, header: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    body = yaml.safe_dump(data, sort_keys=False, allow_unicode=True, width=120)
    path.write_text(header + body, encoding="utf-8", newline="\n")


def _load(path: Path) -> Any:
    return yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None


def main(harvest: Path, state_name: str, state_id: str) -> int:
    reader = csv.DictReader(harvest.open(encoding="utf-8", newline=""))
    rows = list(reader)
    columns = tuple(reader.fieldnames or ())
    rows = [r for r in rows if fold(r["State"]) == fold(state_name)]
    days = sorted({parse_market_date(r["Arrival_Date"], "dd/mm/yyyy") for r in rows})
    # Case/spacing variants resolve identically (aliases are folded), so collapse them to the most
    # frequent spelling and keep a note, instead of emitting competing entries.
    variants: dict[str, list[str]] = {}
    for col in ("District", "Market", "Commodity", "Variety", "Grade"):
        spellings: dict[str, Counter[str]] = defaultdict(Counter)
        for r in rows:
            spellings[fold(r[col])][r[col].strip()] += 1
        chosen = {k: counts.most_common(1)[0][0] for k, counts in spellings.items()}
        for k, counts in spellings.items():
            if len(counts) > 1:
                variants[chosen[k]] = sorted(counts)
        for r in rows:
            r[col] = chosen[fold(r[col])]
    districts: Counter[str] = Counter(r["District"].strip() for r in rows)
    markets: dict[str, Counter[str]] = defaultdict(Counter)  # market -> district counts
    codes: dict[str, Counter[str]] = defaultdict(Counter)  # commodity -> code counts
    names_by_code: dict[str, set[str]] = defaultdict(set)
    last_seen: dict[str, date] = {}
    varieties: dict[str, Counter[str]] = defaultdict(Counter)
    grades: dict[str, Counter[str]] = defaultdict(Counter)
    for r in rows:
        commodity = r["Commodity"].strip()
        markets[r["Market"].strip()][r["District"].strip()] += 1
        codes[commodity][r["Commodity_Code"].strip()] += 1
        day = parse_market_date(r["Arrival_Date"], "dd/mm/yyyy")
        last_seen[commodity] = max(day, last_seen.get(commodity, day))
        names_by_code[r["Commodity_Code"].strip()].add(commodity)
        if r["Variety"].strip():
            varieties[commodity][r["Variety"].strip()] += 1
        if r["Grade"].strip():
            grades[commodity][r["Grade"].strip()] += 1

    overrides = {
        (o["kind"], o.get("scope"), fold(o["alias"])): o
        for o in (_load(REVIEW / f"{state_id}.overrides.yaml") or {}).get("decisions", [])
    }
    categories: dict[str, dict[str, str]] = _load(REVIEW / "crop_categories.yaml") or {}
    entries: list[dict[str, Any]] = []
    emitted: dict[tuple[str, str | None, str], int] = {}
    flags: list[str] = []

    def add(kind: str, alias: str, target: str, scope: str | None, rows_n: int,
            flag: str | None = None) -> None:  # fmt: skip
        key = (kind, scope, fold(alias))
        if key in emitted:  # e.g. a variety seen under a commodity's old and new names
            prior = entries[emitted[key]]
            count, rest = prior["note"].split(" rows", 1)
            prior["note"] = f"{int(count) + rows_n} rows{rest}"
            return
        emitted[key] = len(entries)
        entry: dict[str, Any] = dict(kind=kind, alias=alias, canonical_id=target, scope=scope,
                                     status="REVIEW" if flag else "MAPPED")  # fmt: skip
        notes = [f"{rows_n} rows"]
        if alias in variants:
            notes.append(f"source spellings {variants[alias]}")
        if flag:
            notes.append(f"AUTO-FLAG: {flag}")
        # scope "*" records one decision for every district a market is reported under.
        decision = overrides.get((kind, scope, fold(alias))) or overrides.get(
            (kind, "*", fold(alias))
        )
        if decision is not None:
            entry["canonical_id"] = decision.get("canonical_id", target)
            entry["status"] = decision["status"]
            notes.append(f"REVIEWER: {decision['note']}")
        if entry["status"] == "REVIEW":
            flags.append(f"| {kind} | {alias} | {scope or ''} | {entry['canonical_id']} | "
                         f"{'; '.join(notes[1:])} |")  # fmt: skip
        entry["note"] = "; ".join(notes)
        entries.append(entry)

    add("state", state_name, state_id, None, len(rows))
    district_ids = {
        d: overrides.get(("district", state_id, fold(d)), {}).get(
            "canonical_id", f"{state_id}.{slug(d)}"
        )
        for d in districts
    }
    by_slug: dict[str, list[str]] = defaultdict(list)
    for d in districts:
        by_slug[slug(d)].append(d)
    for d, n in sorted(districts.items()):
        clash = len(by_slug[slug(d)]) > 1
        add("district", d, district_ids[d], state_id, n,
            "spelling variants share one ID" if clash else None)  # fmt: skip
    for m, per_district in sorted(markets.items()):
        target = f"{state_id}.mkt.{slug(m)}"
        # District spellings that share one canonical ID are one scope, so one entry.
        per_scope: Counter[str] = Counter()
        for d, n in per_district.items():
            per_scope[district_ids[d]] += n
        many = len(per_scope) > 1
        for scope, n in sorted(per_scope.items()):
            add("market", m, target, scope, n,
                f"same name under {len(per_scope)} districts ({', '.join(sorted(per_scope))})"
                if many else None)  # fmt: skip
    # The AGMARKNET commodity code is the stable identity: names renamed under one code share the
    # crop ID of the code's most recent name. A name under several codes stays REVIEW.
    current_name: dict[str, str] = {}
    for c, per_code in codes.items():
        for code in per_code:
            if code not in current_name or last_seen[c] > last_seen[current_name[code]]:
                current_name[code] = c
    crop_rows: list[dict[str, Any]] = []
    catalogued: set[str] = set()
    for c, per_code in sorted(codes.items()):
        code = per_code.most_common(1)[0][0]
        crop_id = slug(current_name[code])
        n = sum(per_code.values())
        renamed = current_name[code] != c
        add(
            "crop",
            c,
            crop_id,
            None,
            n,
            "one name under several codes" if len(per_code) > 1 else None,
        )
        if renamed:
            entries[-1]["note"] += f"; AGMARKNET rename (code {code}) -> {current_name[code]!r}"
        for v, vn in sorted(varieties[c].items()):
            add("variety", v, f"{crop_id}.{slug(v)}", crop_id, vn)
        for g, gn in sorted(grades[c].items()):
            add("grade", g, slug(g), crop_id, gn)
        if crop_id in catalogued:
            continue
        catalogued.add(crop_id)
        name = current_name[code]
        crop_codes = sorted(k for k, names in names_by_code.items() if name in names)
        cat = categories.get(name, {})
        category = cat.get("category", "unclassified")
        support = {"unclassified": "REVIEW"}.get(category) or (
            "NON_CROP_MARKET_PRICES"
            if category in {"livestock_product", "fishery", "forest_product", "processed"}
            else "MARKET_PRICES"
        )
        crop: dict[str, Any] = dict(crop_id=crop_id, name=name, category=category,
                                    agmarknet_codes=crop_codes, support=support,
                                    profile_status="MISSING")  # fmt: skip
        if cat.get("note"):
            crop["note"] = cat["note"]
        crop_rows.append(crop)

    table = dict(
        schema_version="1", table_id=state_id, source_id="ogd_market_prices",
        approval=dict(status="PENDING", ai_review=AI_REVIEW), entries=entries,
    )  # fmt: skip
    AliasTable.model_validate(table, strict=False)
    catalog = dict(schema_version="1", crops=crop_rows)
    CropCatalog.model_validate(catalog, strict=False)
    window = f"{days[0]}..{days[-1]} ({len(days)} market days, {len(rows)} rows)"
    note = (
        f"# GENERATED by scripts/build_market_mappings.py from the OGD variety-wise resource,\n"
        f"# {state_name} {window}. Approval stays PENDING until the project owner approves.\n"
    )
    table_path = REF / "market_aliases" / f"{state_id}.yaml"
    _dump(table_path, table, note)
    _dump(
        REF / "crops.yaml", catalog, note.replace(state_name, "commodities seen in " + state_name)
    )

    # Dry run: how much of the harvest resolves with MAPPED entries only (pending approval).
    aliases = load_alias_table(table_path, require_approved=False)
    resolved = 0
    for r in rows:
        try:
            st = aliases.resolve("state", r["State"])
            dist = aliases.resolve("district", r["District"], st)
            aliases.resolve("market", r["Market"], dist)
            crop_id = aliases.resolve("crop", r["Commodity"])
            if r["Variety"].strip():
                aliases.resolve("variety", r["Variety"], crop_id)
            if r["Grade"].strip():
                aliases.resolve("grade", r["Grade"], crop_id)
            resolved += 1
        except ValueError:
            pass
    # Full dry run: every harvested day through the real normalizer and batch gates.
    manifest = load_manifest(ROOT / "data" / "manifests" / "ogd_market_prices.yaml")
    normalizer = MarketNormalizer(manifest, aliases, ())
    by_day: dict[date, list[tuple[str, ...]]] = defaultdict(list)
    for r in rows:
        by_day[parse_market_date(r["Arrival_Date"], "dd/mm/yyyy")].append(
            tuple(r[c] for c in columns)
        )
    reasons: Counter[str] = Counter()
    held: list[str] = []
    for day, day_rows in sorted(by_day.items()):
        fetched = datetime.combine(day + timedelta(days=1), time(12), IST)
        plan = evaluate_batch(
            manifest, ParsedTable(columns=columns, rows=tuple(day_rows)),
            normalizer.bind(day, state_id), fetched,
        )  # fmt: skip
        reasons.update(r.reason for r in plan.rejections)
        if plan.status != "PUBLISHABLE":
            held.append(f"{day} {plan.status} {plan.reason}")
    kinds = Counter(e["kind"] for e in entries)
    review = sum(e["status"] == "REVIEW" for e in entries)
    unsupported = [c for c in crop_rows if c["support"] != "MARKET_PRICES"]
    report = [
        f"# {state_name} market mapping review ({state_id})", "",
        f"Generated {date.today()} from {window}. Approval: **PENDING**. Live ingestion stays "
        "disabled until the project owner approves this table.", "",
        "| kind | entries |", "|---|---|",
        *[f"| {k} | {kinds[k]} |" for k in ("state", "district", "market", "crop", "variety", "grade")],
        "", f"Entries needing review: **{review}**. Rows resolvable with MAPPED entries only: "
        f"**{resolved}/{len(rows)} ({resolved / max(len(rows), 1):.1%})**.", "",
        "## Dry run through the real normalizer and quality gates", "",
        f"Days that would be held back: **{len(held)}** of {len(by_day)}"
        + (f" ({', '.join(held[:20])})" if held else "") + ". Row rejections by reason: "
        + (", ".join(f"{k} {v}" for k, v in reasons.most_common()) or "none") + ".", "",
        "## Flagged for review", "", "| kind | alias | scope | proposed id | reason |",
        "|---|---|---|---|---|", *(flags or ["| — | none | | | |"]), "",
        "## Unsupported or unclassified commodities (stored, not used by crop features)", "",
        "| commodity | category | support |", "|---|---|---|",
        *[f"| {c['name']} | {c['category']} | {c['support']} |" for c in unsupported], "",
        f"All {len(crop_rows)} crops have `profile_status: MISSING` (no reviewed cultivation cycle, "
        "cost, yield or unit profile yet), so crop-specific features report them as unsupported "
        "until profiles are reviewed.", "",
    ]  # fmt: skip
    out = ROOT / "docs" / "reviews" / f"{state_id}-market-mapping.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(report), encoding="utf-8", newline="\n")
    print(f"entries={len(entries)} review={review} resolved={resolved}/{len(rows)} "
          f"held_days={len(held)} rejections={dict(reasons)} -> {out}")  # fmt: skip
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1]), sys.argv[2], sys.argv[3]))
