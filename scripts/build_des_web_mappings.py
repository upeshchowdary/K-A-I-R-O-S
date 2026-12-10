"""Effective-dated PENDING mapping candidate for the DES APY web report (F08, read-only analysis).

Input: one saved DES web "scrview" HTML report (git-ignored under `artifacts/des_apy_web/`;
redistribution rights are UNKNOWN, so no values are ever copied into the repo). The report is a
horizontal table: crops x seasons x (area, production, yield) columns, one row per district and
agricultural year, district cells like "13. Krishna" and year cells like "2015 - 2016".

Rules (same as `domain/market/stats_mapping.py`, no second mapping format):
- a (district label, agricultural year) resolves to `<district_id>@<era>` ONLY through AdminHistory;
  no name-only fallback across eras, so Krishna 2020-21 (krishna@2014) is not Krishna 2022-23
  (krishna@2022);
- one primary quarantine reason per pair, so the counts add up to the pair total;
- parent-district production is never assigned to child districts and children are never summed
  back into parents (no verified crosswalk exists in the repo);
- crops whose basis is not a plain tonnes match (rice/paddy, cotton, coconut, ...), whose production
  unit is not tonnes, or which are aggregates/residuals never auto-map.
Output (all PENDING, nothing approved): region candidates, crop candidates, quarantine counts and an
evidence-readiness table per district version, with the sha256 an approval must bind to.
"""

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from enum import StrEnum
from html.parser import HTMLParser
from pathlib import Path

import yaml

from farmmargin.domain.admin import AdminHistory, label_key, load_admin_history
from farmmargin.domain.market.harvest_pressure import MIN_REFERENCE_SEASONS
from farmmargin.domain.market.stats_mapping import (
    Quarantine,
    SeasonKind,
    basis_review_reason,
    candidate_crop_rows,
    crop_year_window,
    granularity_conflicts,
    resolve_region,
    season_of,
)
from farmmargin.domain.sources.aliases import (
    AliasRow,
    AliasTable,
    Approval,
    fold,
    load_crop_catalog,
)

REF = Path("data/reference")
SOURCE_ID = "des_apy_web"
_ORDINAL = re.compile(r"^\s*\d+\s*\.\s*")
_YEAR = re.compile(r"^\s*(\d{4})\s*-\s*(\d{4})\s*$")
_AGGREGATE = re.compile(r"\b(total|other|others|small millets)\b")


class Reason(StrEnum):
    """Primary quarantine reason for a (district label, agricultural year) pair."""

    BAD_CROP_YEAR = "BAD_CROP_YEAR"
    BEFORE_FIRST_ERA = "BEFORE_FIRST_ERA"
    UNKNOWN_DISTRICT_LABEL = "UNKNOWN_DISTRICT_LABEL"
    PRE_EXISTENCE = "PRE_EXISTENCE"  # district formed after the crop year started
    DISTRICT_NOT_IN_ERA = "DISTRICT_NOT_IN_ERA"  # known district, absent for other reasons
    STRADDLES_ERA = "STRADDLES_ERA"  # boundary changed inside the crop year


# ---------------------------------------------------------------- parsing (minimal, fail loud)


@dataclass(frozen=True)
class Column:
    crop: str
    season: str
    metric: str  # "area" | "production" | "yield"
    unit: str


@dataclass(frozen=True)
class Cell:
    district_label: str
    year_label: str
    crop: str
    season: str
    production_unit: str
    has_production: bool  # empty cell = missing, never zero


class _Table(HTMLParser):
    """Collects header rows (th text + colspan) and body rows (td text + rowspan)."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.head: list[list[tuple[str, int]]] = []
        self.body: list[list[tuple[str, int]]] = []
        self._section = ""
        self._row: list[tuple[str, int]] | None = None
        self._cell: list[str] | None = None
        self._span = 1
        self._skip = 0  # inside <pre> debug dumps

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "pre":
            self._skip += 1
        elif self._skip:
            return
        elif tag in ("thead", "tbody"):
            self._section = tag
        elif tag == "tr":
            self._row = []
        elif tag in ("th", "td") and self._row is not None:
            found = dict(attrs)
            span = found.get("colspan" if tag == "th" else "rowspan") or "1"
            self._cell, self._span = [], int(span)

    def handle_endtag(self, tag: str) -> None:
        if tag == "pre":
            self._skip = max(0, self._skip - 1)
        elif self._skip:
            return
        elif tag in ("th", "td") and self._cell is not None and self._row is not None:
            self._row.append((" ".join("".join(self._cell).split()), self._span))
            self._cell = None
        elif tag == "tr" and self._row is not None:
            if self._row:
                (self.head if self._section == "thead" else self.body).append(self._row)
            self._row = None

    def handle_data(self, data: str) -> None:
        if self._cell is not None and not self._skip:
            self._cell.append(data)


def _columns(head: list[list[tuple[str, int]]]) -> list[Column]:
    if len(head) != 3:
        raise ValueError(f"expected 3 header rows, got {len(head)}")
    crops = [(text, span) for text, span in head[0] if text not in ("State", "District", "Year")]
    seasons, metrics = iter(head[1]), iter(head[2])
    columns = []
    for crop, span in crops:
        if span % 3:
            raise ValueError(f"{crop}: colspan {span} is not a multiple of 3")
        for _ in range(span // 3):
            season, season_span = next(seasons)
            if season_span != 3:
                raise ValueError(f"{crop}/{season}: season colspan {season_span} != 3")
            for metric in ("area", "production", "yield"):
                label = next(metrics)[0]
                if not label.lower().startswith(metric):
                    raise ValueError(f"{crop}/{season}: expected {metric}, got {label!r}")
                unit = label[label.find("(") + 1 : label.rfind(")")] if "(" in label else ""
                columns.append(Column(crop, season, metric, unit))
    if next(seasons, None) is not None or next(metrics, None) is not None:
        raise ValueError("header rows do not line up")
    return columns


def parse_report(html: str) -> list[Cell]:
    """One Cell per (district row, crop, season); raises on any structural surprise."""
    table = _Table()
    table.feed(re.sub(r"<!--.*?-->", "", html, flags=re.S))
    columns = _columns(table.head)
    width = len(columns)
    cells: list[Cell] = []
    district, remaining, rowspans = "", 0, 0
    for row in table.body:
        values = [text for text, _ in row]
        if len(values) == width + 3:  # state cell opens the block
            values, row = values[1:], row[1:]
        if len(values) == width + 2:  # district cell opens a district block
            if remaining:
                raise ValueError(f"{district}: {remaining} rows short of its rowspan")
            district, remaining = values[0], row[0][1]
            rowspans += remaining
            values = values[1:]
        if len(values) != width + 1 or not remaining:
            raise ValueError(f"unexpected row width {len(values)} (columns {width})")
        remaining -= 1
        year, data = values[0], values[1:]
        for col, start in ((c, i) for i, c in enumerate(columns) if c.metric == "production"):
            cells.append(Cell(district, year, col.crop, col.season, col.unit, bool(data[start])))
    if remaining or rowspans != len(table.body):
        raise ValueError("district rowspans do not cover the body rows")
    return cells


# ---------------------------------------------------------------- normalisation and resolution


def normalise_district(label: str) -> str:
    """Drop the report's ordinal ("13. Krishna" -> "Krishna"); spelling is left to AdminHistory."""
    return " ".join(_ORDINAL.sub("", label).split())


def normalise_year(label: str) -> str:
    """ "2015 - 2016" -> "2015-16"; anything else is returned as-is and rejected downstream."""
    match = _YEAR.fullmatch(label)
    return f"{match.group(1)}-{match.group(2)[2:]}" if match else label.strip()


@dataclass(frozen=True)
class PairResolution:
    region_id: str | None
    reason: Reason | None


def _first_valid_from(history: AdminHistory, label: str) -> date | None:
    days = [era.valid_from for era in history.eras if history.resolve(label, era.valid_from)]
    return min(days) if days else None


def classify(history: AdminHistory, district_label: str, crop_year: str) -> PairResolution:
    """`id@era` only via AdminHistory; one primary reason otherwise (pre-existence before straddle)."""
    label = normalise_district(district_label)
    resolved = resolve_region(history, label, crop_year)
    if resolved.region_id is not None:
        return PairResolution(resolved.region_id, None)
    window = crop_year_window(crop_year)
    if resolved.reason in (Quarantine.BAD_CROP_YEAR, Quarantine.BEFORE_FIRST_ERA) or not window:
        return PairResolution(None, Reason(str(resolved.reason)))
    first = _first_valid_from(history, label)
    if first is None:
        return PairResolution(None, Reason.UNKNOWN_DISTRICT_LABEL)
    if first > window[0]:
        return PairResolution(None, Reason.PRE_EXISTENCE)
    if resolved.reason is Quarantine.STRADDLES_ERA:
        return PairResolution(None, Reason.STRADDLES_ERA)
    return PairResolution(None, Reason.DISTRICT_NOT_IN_ERA)


def crop_block_reason(crop: str, production_unit: str) -> str | None:
    """Why a DES crop can never auto-map to a mandi commodity (None = may be a candidate)."""
    if reason := basis_review_reason(crop):
        return f"NEVER_AUTO_MAP_BASIS: {reason}"
    if production_unit.lower() not in ("tonnes", "tonne"):
        return f"NEVER_AUTO_MAP_UNIT: production in {production_unit or 'unknown unit'}"
    if _AGGREGATE.search(fold(crop)):
        return "NEVER_AUTO_MAP_AGGREGATE: total/residual group would double count"
    return None


# ---------------------------------------------------------------- build


def canonical_sha256(rows: Iterable[dict[str, object]]) -> str:
    text = json.dumps(sorted(rows, key=lambda r: json.dumps(r, sort_keys=True)), sort_keys=True,
                      ensure_ascii=False, separators=(",", ":"))  # fmt: skip
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def build(html_path: Path, out_dir: Path) -> dict[str, object]:
    raw = html_path.read_bytes()
    cells = parse_report(raw.decode("utf-8", errors="strict"))
    history = load_admin_history(REF / "admin" / "IN-AP-admin-history.yaml")
    pairs = sorted({(c.district_label, c.year_label) for c in cells})
    resolution = {p: classify(history, p[0], normalise_year(p[1])) for p in pairs}

    filled = Counter((c.district_label, c.year_label) for c in cells if c.has_production)
    versions = {v.key: v for v in history.versions}
    region_rows: list[dict[str, object]] = []
    for label, year in pairs:
        r = resolution[(label, year)]
        name = normalise_district(label)
        region_rows.append(
            {
                "district_label": name,
                "label_key": label_key(name),
                "agri_year": normalise_year(year),
                "region_id": r.region_id,
                # LGD code of that exact district version; None (never guessed) where LGD lists none.
                "lgd_code": versions[r.region_id].lgd_code if r.region_id else None,
                "lgd_status": versions[r.region_id].lgd_status if r.region_id else None,
                "status": "PENDING" if r.region_id else "QUARANTINED",
                "reason": r.reason.value if r.reason else None,
                "production_cells": filled[(label, year)],
            }
        )
    region_sha = canonical_sha256(region_rows)

    # Crops: candidate aliases over production cells in resolved pairs only.
    units = {c.crop: c.production_unit for c in cells}
    usable = [
        c
        for c in cells
        if c.has_production and resolution[(c.district_label, c.year_label)].region_id
    ]
    seasons: list[tuple[str, str, str, SeasonKind]] = []
    for c in usable:
        kind = season_of(c.season)
        rid = resolution[(c.district_label, c.year_label)].region_id
        if kind is not None and rid is not None:
            seasons.append((rid, c.crop, normalise_year(c.year_label), kind))
    mixed = granularity_conflicts(seasons)
    crop_counts = Counter(c.crop for c in usable)
    crop_blocks = {crop: crop_block_reason(crop, units[crop]) for crop in units}
    allowed = {crop: n for crop, n in crop_counts.items() if crop_blocks[crop] is None}
    entries = list(candidate_crop_rows(allowed, load_crop_catalog(REF / "crops.yaml")))
    for crop in sorted(set(units) - set(allowed)):
        why = crop_blocks[crop] or "no production cell in a resolved district-year"
        note = f"{crop_counts.get(crop, 0)} cells; {why}"
        entries.append(
            AliasRow(kind="crop", alias=crop, canonical_id="UNMAPPED", status="REVIEW", note=note)
        )
    table = AliasTable(
        schema_version="1",
        table_id="IN-AP-DES-WEB-CROPS",
        source_id=SOURCE_ID,
        approval=Approval(status="PENDING", ai_review="Generated candidate; awaiting review"),
        entries=tuple(sorted(entries, key=lambda e: e.alias)),
    )

    cell_reasons: Counter[str] = Counter()
    for c in cells:
        r = resolution[(c.district_label, c.year_label)]
        if not c.has_production:
            cell_reasons["EMPTY_PRODUCTION_CELL (missing, not zero)"] += 1
        elif r.reason is not None:
            cell_reasons[f"REGION_{r.reason.value}"] += 1
        elif season_of(c.season) is None:
            cell_reasons[Quarantine.UNKNOWN_SEASON.value] += 1
        elif crop_blocks[c.crop]:
            cell_reasons[str(crop_blocks[c.crop]).split(":")[0]] += 1
        elif (r.region_id, c.crop, normalise_year(c.year_label)) in mixed:
            cell_reasons[Quarantine.MIXED_GRANULARITY.value] += 1
        else:
            cell_reasons["CANDIDATE"] += 1

    readiness = _readiness(history, region_rows)
    summary: dict[str, object] = {
        "source_id": SOURCE_ID,
        "raw_sha256": hashlib.sha256(raw).hexdigest(),
        "region_table_sha256": region_sha,
        "crop_table_entries_sha256": table.entries_sha256,
        "pairs": len(pairs),
        "pairs_by_reason": dict(Counter(str(r["reason"] or "RESOLVED") for r in region_rows)),
        "pairs_by_era": dict(
            Counter(str(r["region_id"]).split("@")[1] for r in region_rows if r["region_id"])
        ),
        "production_cells": dict(sorted(cell_reasons.items())),
        "crops": len(units),
        "crops_blocked": sorted(crop for crop, why in crop_blocks.items() if why),
        "crop_candidates_mapped": sum(e.status == "MAPPED" for e in table.entries),
        "crosswalk": "NONE: no area/production crosswalk between district versions in the repo",
        "min_reference_seasons": MIN_REFERENCE_SEASONS,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    regions = {"status": "PENDING", "source_id": SOURCE_ID, "rows_sha256": region_sha}
    (out_dir / "region_candidates.pending.yaml").write_text(
        yaml.safe_dump({**regions, "rows": region_rows}, sort_keys=False, allow_unicode=True),
        "utf-8",
    )
    (out_dir / "crop_aliases.pending.yaml").write_text(
        yaml.safe_dump(table.model_dump(mode="json"), sort_keys=False, allow_unicode=True), "utf-8"
    )
    (out_dir / "readiness.json").write_text(json.dumps(readiness, indent=1), "utf-8")
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=1), "utf-8")
    return summary


def _market_history() -> dict[str, list[tuple[str, str]]]:
    """Registry reporting ranges per district id (price evidence only; no arrival quantities)."""
    registry = yaml.safe_load((REF / "markets" / "IN-AP.yaml").read_text("utf-8"))
    ranges: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for market in registry["markets"]:
        for r in market["reported_under"]:
            ranges[r["district"]].append((str(r["first_seen"]), str(r["last_seen"])))
    return ranges


def _readiness(
    history: AdminHistory, region_rows: list[dict[str, object]]
) -> list[dict[str, object]]:
    seasons: dict[str, set[str]] = defaultdict(set)
    for r in region_rows:
        if r["region_id"] and int(str(r["production_cells"])) > 0:
            seasons[str(r["region_id"])].add(str(r["agri_year"]))
    markets = _market_history()
    eras = {e.era: e for e in history.eras}
    out = []
    for v in sorted(history.versions, key=lambda v: (v.era, v.district_id)):
        if v.era == "2014":
            continue
        era = eras[v.era]
        own = sorted(seasons.get(v.key, ()))
        same_id_2014 = sorted(seasons.get(f"{v.district_id}@2014", ()))
        in_era = [
            (a, b) for a, b in markets.get(v.district_id, [])
            if date.fromisoformat(b) >= era.valid_from
            and (era.valid_to is None or date.fromisoformat(a) <= era.valid_to)
        ]  # fmt: skip
        out.append({
            "region_id": v.key, "des_seasons_this_version": own, "usable_seasons": len(own),
            "same_id_2014_seasons_not_transferable": len(same_id_2014),
            "registry_markets_reporting_in_era": len(in_era),
            "price_history_from": min((a for a, _ in in_era), default=None),
            "arrival_quantity_history": "NONE (no source in the repo maps arrival_quantity)",
            "status": "INSUFFICIENT_EVIDENCE" if len(own) < MIN_REFERENCE_SEASONS else "SEASONS_OK_PENDING_ARRIVALS",
        })  # fmt: skip
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path)
    parser.add_argument("--out", type=Path, default=Path("artifacts/des_apy_web/mapping"))
    args = parser.parse_args()
    print(json.dumps(build(args.html, args.out), indent=1))
