"""DES APY web report adapter (data.desagri.gov.in, "Horizontal Crop and Vertical Year" report).

The OGD/data.gov.in DES API stops at 2014; the DES web report carries district area, production and
yield (APY) for later agricultural years. It is a server-rendered HTML table, reached with a session
cookie and a CSRF token from the form page, then one POST per (state, year range).

Rights are UNKNOWN (the page footer reserves all rights): raw pages and rows stay in git-ignored
`artifacts/`. Nothing here maps, approves or publishes a row.

Parser rules (fail closed):
- column keys are rebuilt from the three header rows (crop x season x measure) through a full
  rowspan/colspan grid, never from fixed positions; comments and `<pre>` debug dumps are skipped;
- units are read per column from the header (`Production (Nuts)`, `Yield (Bales/Hectare)`), never
  assumed to be tonnes;
- numbers are exact Decimals with comma separators removed; a blank cell is missing (None), never 0;
- district/state cells keep the raw label (with its "N. " serial); a normalised label is separate;
- the page has no final/provisional marker, so every row's estimate type is UNKNOWN.
"""

import asyncio
import hashlib
import re
from collections import Counter, defaultdict
from collections.abc import Awaitable, Callable, Iterable, Mapping, Sequence
from datetime import date, datetime
from decimal import Decimal
from html.parser import HTMLParser
from typing import Any, Literal, NamedTuple, cast

import httpx
from pydantic import Field, model_validator

from farmmargin.core.clock import Clock
from farmmargin.core.contracts import UTCInstant
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel, exact_decimal
from farmmargin.domain.admin import AdminHistory, label_key
from farmmargin.domain.market.stats_mapping import (
    basis_review_reason,
    crop_year_window,
    resolve_region,
    season_of,
)
from farmmargin.domain.sources.aliases import fold
from farmmargin.domain.sources.batch import SourceFetchError
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.infrastructure.providers.http import FetchPolicy, check_egress

BASE_URL = "https://data.desagri.gov.in"
FORM_PATH = "/website/crops-apy-report-web"
REPORT_FORMAT = "horizontal_crop_vertical_year"
REPORT_PATH = f"/report/crop/{REPORT_FORMAT}"
HTML = "text/html"
# Latest agricultural start year the report offered when probed (2026-12-10).
MAX_START_YEAR = 2022
# DES state codes (LGD state codes) -> (ISO 3166-2 id, name as the report prints it). Extend per state.
STATES: Mapping[int, tuple[str, str]] = {28: ("IN-AP", "Andhra Pradesh")}

RejectReason = Literal[
    "ROW_WIDTH_MISMATCH",  # body row does not span exactly the rebuilt header columns
    "ROW_HOLES",  # rowspan/colspan left a gap in the row
    "MISSING_DISTRICT",
    "AGGREGATE_ROW",  # a "Total" style row, not a district
    "STATE_MISMATCH",  # state cell is not the requested state
    "BAD_YEAR_LABEL",  # not "YYYY - YYYY+1"
    "BAD_NUMBER",  # neither blank nor a plain (comma-grouped) decimal
    "NEGATIVE_VALUE",
    "UNEXPECTED_AREA_UNIT",  # area header not in hectares
    "UNIT_MISMATCH",  # yield unit numerator differs from the production unit
]
StructuralReason = Literal[
    "NO_REPORT_TABLE",
    "MULTIPLE_REPORT_TABLES",
    "BAD_SPAN",
    "HEADER_SHAPE",
    "MISSING_LEADING_COLUMN",
    "UNKNOWN_MEASURE",
    "HEADER_GROUP_INCOMPLETE",
    "DUPLICATE_HEADER_GROUP",
    "EMPTY_BODY",
]
QuarantineReason = Literal[
    "DISTRICT_NOT_YET_FORMED",  # the district did not exist on the crop year's first day
    "BAD_CROP_YEAR",
    "BEFORE_FIRST_ERA",
    "STRADDLES_ERA",
    "UNKNOWN_DISTRICT_LABEL",
    "DISTRICT_NOT_IN_ERA",
    "NO_ADMIN_HISTORY",
]


class DesApyParseError(ValueError):
    """The page as a whole cannot be read safely; no row from it is used."""

    def __init__(self, reason: StructuralReason, detail: str) -> None:
        super().__init__(f"{reason}: {detail}")
        self.reason: StructuralReason = reason


class DesApyRequest(StrictModel):
    state_code: int = Field(ge=1, le=99)
    start_year: int = Field(ge=1950, le=MAX_START_YEAR)
    end_year: int = Field(ge=1950, le=MAX_START_YEAR)

    @model_validator(mode="after")
    def ordered(self) -> "DesApyRequest":
        if self.end_year < self.start_year:
            raise ValueError("end_year precedes start_year")
        return self

    @property
    def state_id(self) -> str:
        return (
            STATES[self.state_code][0] if self.state_code in STATES else f"S{self.state_code:02d}"
        )

    def public_params(self) -> dict[str, str | list[str]]:
        """The POST form without the CSRF token: safe to store next to the raw page."""
        return {
            "reportformat": REPORT_FORMAT,
            "fltrstates[]": [str(self.state_code)],
            "fltrstartyear": str(self.start_year),
            "fltrendyear": str(self.end_year),
            "fltrrptformat": "scrview",
        }


class DesApyCapture(StrictModel):
    request: DesApyRequest
    content: bytes
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    # None only for an offline reparse of a capture whose fetch time was not recorded.
    fetched_at: UTCInstant | None

    @model_validator(mode="after")
    def hashed(self) -> "DesApyCapture":
        if hashlib.sha256(self.content).hexdigest() != self.sha256:
            raise ValueError("Capture sha256 does not match its content")
        return self


class Provenance(StrictModel):
    source_id: str
    report_format: Literal["horizontal_crop_vertical_year"] = "horizontal_crop_vertical_year"
    state_code: int
    start_year: int
    end_year: int
    raw_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    fetched_at: UTCInstant | None


class ApyRow(StrictModel):
    state_label: str  # raw cell, e.g. "1. Andhra Pradesh"
    district_label_raw: str  # raw cell, e.g. "20. Spsr nellore"
    district_label: str  # serial prefix stripped, case kept
    district_serial: int | None
    crop_label: str  # raw header text
    season_label: str  # raw header text
    agri_year: str  # "2022-23" (1 Jul 2022 .. 30 Jun 2023)
    agri_year_start: int
    area_ha: ExactDecimal | None
    production: ExactDecimal | None
    production_unit: str  # from the column header: "Tonnes", "Nuts", "Bales", ...
    yield_value: ExactDecimal | None
    yield_unit: str  # from the column header: "Tonne/Hectare", ...
    # The page prints yield 0.00 where production is blank (a derived artefact, not a zero yield):
    # such yields are stored as None and marked here.
    yield_note: Literal["PRINTED_ZERO_WITHOUT_PRODUCTION"] | None = None
    estimate_type: Literal["UNKNOWN"] = "UNKNOWN"
    provenance: Provenance

    def natural_key(self) -> tuple[str, str, str, str]:
        return (label_key(self.district_label), self.agri_year, fold(self.crop_label),
                fold(self.season_label))  # fmt: skip


class Rejection(StrictModel):
    reason: RejectReason
    detail: str
    body_row: int  # 0-based index of the expanded body row
    district_label_raw: str | None = None
    year_label: str | None = None
    crop_label: str | None = None
    season_label: str | None = None


class ParseResult(StrictModel):
    rows: tuple[ApyRow, ...]
    rejections: tuple[Rejection, ...]
    column_groups: int
    blank_groups: int  # (district, year, crop, season) cells with A, P and Y all blank: no row


# ------------------------------------------------------------------------------------------ HTML


class _Cell(NamedTuple):
    text: str
    rowspan: int
    colspan: int


class _ReportTableParser(HTMLParser):
    """Collect thead/tbody rows of `table#apyreport`; comments and <pre>/<script> are ignored."""

    _SKIP = frozenset({"pre", "script", "style"})

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables = 0
        self.head: list[list[_Cell]] = []
        self.body: list[list[_Cell]] = []
        self._depth = 0  # nesting depth inside the report table
        self._skip = 0
        self._section: str | None = None
        self._row: list[_Cell] | None = None
        self._cell: tuple[int, int, list[str]] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self._SKIP:
            self._skip += 1
            return
        if self._skip:
            return
        if tag == "table":
            if self._depth:
                self._depth += 1
            elif dict(attrs).get("id") == "apyreport":
                self.tables += 1
                self._depth = 1
            return
        if self._depth != 1:
            return
        if tag in ("thead", "tbody"):
            self._close_row()
            self._section = tag
        elif tag == "tr":
            self._close_row()
            self._row = []
        elif tag in ("td", "th"):
            self._close_cell()
            if self._row is None:
                self._row = []
            a = dict(attrs)
            self._cell = (_span(a.get("rowspan")), _span(a.get("colspan")), [])

    def handle_endtag(self, tag: str) -> None:
        if tag in self._SKIP:
            self._skip = max(0, self._skip - 1)
            return
        if self._skip or not self._depth:
            return
        if tag == "table":
            if self._depth == 1:
                self._close_row()
            self._depth -= 1
        elif self._depth != 1:
            return
        elif tag in ("td", "th"):
            self._close_cell()
        elif tag == "tr":
            self._close_row()
        elif tag in ("thead", "tbody"):
            self._close_row()
            self._section = None

    def handle_data(self, data: str) -> None:
        if self._cell is not None and not self._skip and self._depth == 1:
            self._cell[2].append(data)

    def _close_cell(self) -> None:
        if self._cell is not None and self._row is not None:
            rowspan, colspan, parts = self._cell
            self._row.append(_Cell(" ".join("".join(parts).split()), rowspan, colspan))
        self._cell = None

    def _close_row(self) -> None:
        self._close_cell()
        if self._row:
            (self.head if self._section == "thead" else self.body).append(self._row)
        self._row = None


def _span(value: str | None) -> int:
    if value is None or not value.strip():
        return 1
    if not value.strip().isdigit() or not 1 <= int(value) <= 5000:
        raise DesApyParseError("BAD_SPAN", "rowspan/colspan is not a small positive integer")
    return int(value)


def _expand(rows: Sequence[Sequence[_Cell]]) -> list[list[str | None]]:
    """Place every cell on a rectangular grid honouring rowspan and colspan (HTML table model)."""
    grid: list[list[str | None]] = []
    pending: dict[int, tuple[int, str]] = {}  # column -> (rows still covered, text)
    for row in rows:
        placed: dict[int, str] = {col: text for col, (_, text) in pending.items()}
        pending = {col: (n - 1, text) for col, (n, text) in pending.items() if n > 1}
        col = 0
        for cell in row:
            while col in placed:
                col += 1
            for k in range(cell.colspan):
                placed[col + k] = cell.text
                if cell.rowspan > 1:
                    pending[col + k] = (cell.rowspan - 1, cell.text)
            col += cell.colspan
        width = max(placed) + 1 if placed else 0
        grid.append([placed.get(i) for i in range(width)])
    return grid


# ---------------------------------------------------------------------------------------- header

_MEASURE = re.compile(r"(?i)^(area|production|yield)\s*\(\s*([^()]+?)\s*\)$")
_LEADING = {"state": "state", "district": "district", "year": "year", "s.no.": "serial"}


class _Group(NamedTuple):
    crop: str
    season: str
    area_col: int
    production_col: int
    yield_col: int
    production_unit: str
    yield_unit: str
    invalid: RejectReason | None


def _singular(unit: str) -> str:
    u = fold(unit)
    return u[:-1] if u.endswith("s") else u


def _header(head: Sequence[Sequence[_Cell]]) -> tuple[dict[str, int], list[_Group], int]:
    grid = _expand(head)
    if len(grid) != 3 or len({len(r) for r in grid}) != 1 or any(None in r for r in grid):
        raise DesApyParseError("HEADER_SHAPE", "expected three complete header rows")
    width = len(grid[0])
    leading: dict[str, int] = {}
    measures: dict[tuple[str, str], dict[str, tuple[int, str]]] = {}
    order: list[tuple[str, str]] = []
    for col in range(width):
        crop, season, measure = (str(grid[r][col]) for r in range(3))
        if crop == season == measure and fold(crop) in _LEADING:
            leading[_LEADING[fold(crop)]] = col
            continue
        m = _MEASURE.fullmatch(measure)
        if m is None:
            raise DesApyParseError("UNKNOWN_MEASURE", f"column {col} measure header unreadable")
        key = (crop, season)
        if key not in measures:
            measures[key] = {}
            order.append(key)
        kind = m.group(1).lower()
        if kind in measures[key]:
            raise DesApyParseError("DUPLICATE_HEADER_GROUP", f"{crop} / {season} repeats {kind}")
        measures[key][kind] = (col, m.group(2))
    for name in ("state", "district", "year"):
        if name not in leading:
            raise DesApyParseError("MISSING_LEADING_COLUMN", f"no {name} column")
    groups: list[_Group] = []
    for crop, season in order:
        got = measures[(crop, season)]
        if set(got) != {"area", "production", "yield"}:
            raise DesApyParseError("HEADER_GROUP_INCOMPLETE", f"{crop} / {season}: {sorted(got)}")
        (a_col, a_unit), (p_col, p_unit), (y_col, y_unit) = (
            got["area"], got["production"], got["yield"],
        )  # fmt: skip
        invalid: RejectReason | None = None
        y_num, _, y_den = y_unit.partition("/")
        if _singular(a_unit) != "hectare":
            invalid = "UNEXPECTED_AREA_UNIT"
        elif _singular(y_den) != "hectare" or _singular(y_num) != _singular(p_unit):
            invalid = "UNIT_MISMATCH"
        groups.append(_Group(crop, season, a_col, p_col, y_col, p_unit, y_unit, invalid))
    return leading, groups, width


# ------------------------------------------------------------------------------------------ body

_SERIAL = re.compile(r"^\s*(\d{1,4})\s*\.\s*(.+?)\s*$")
_YEAR = re.compile(r"^(\d{4})\s*-\s*(\d{4})$")
_NUMBER = re.compile(r"^\d+(?:,\d+)*(?:\.\d+)?$")


def split_serial(label: str) -> tuple[int | None, str]:
    """`"20. Spsr nellore"` -> (20, "Spsr nellore"); labels without a serial are kept whole."""
    m = _SERIAL.fullmatch(label)
    return (int(m.group(1)), m.group(2)) if m else (None, label.strip())


class _BadNumber(ValueError):
    def __init__(self, reason: RejectReason) -> None:
        super().__init__(reason)
        self.reason: RejectReason = reason


def parse_number(text: str) -> Decimal | None:
    """Blank -> None (missing, never zero); `1,234.50` -> Decimal('1234.50'); anything else fails."""
    s = text.replace("\xa0", " ").strip()
    if not s:
        return None
    if s.startswith("-") and _NUMBER.fullmatch(s[1:]):
        raise _BadNumber("NEGATIVE_VALUE")
    if not _NUMBER.fullmatch(s):
        raise _BadNumber("BAD_NUMBER")
    try:
        return exact_decimal(s.replace(",", ""))
    except ValueError:
        raise _BadNumber("BAD_NUMBER") from None


def parse_report(html: str, provenance: Provenance) -> ParseResult:
    """Pure parser: HTML of one report page -> typed rows and typed row rejections."""
    parser = _ReportTableParser()
    parser.feed(html)
    parser.close()
    if parser.tables == 0:
        raise DesApyParseError("NO_REPORT_TABLE", "no table#apyreport")
    if parser.tables > 1:
        raise DesApyParseError("MULTIPLE_REPORT_TABLES", "more than one table#apyreport")
    leading, groups, width = _header(parser.head)
    body = _expand(parser.body)
    if not body:
        raise DesApyParseError("EMPTY_BODY", "report table has no body rows")
    expected_state = STATES.get(provenance.state_code, (None, None))[1]
    rows: list[ApyRow] = []
    rejections: list[Rejection] = []
    blank = 0
    for i, cells in enumerate(body):
        district_raw = cells[leading["district"]] if len(cells) > leading["district"] else None
        year_raw = cells[leading["year"]] if len(cells) > leading["year"] else None

        def reject(
            reason: RejectReason, detail: str, group: _Group | None = None, *, at: int = i,
            district: str | None = district_raw, year: str | None = year_raw,
        ) -> None:  # fmt: skip
            rejections.append(Rejection(
                reason=reason, detail=detail, body_row=at, district_label_raw=district,
                year_label=year, crop_label=group.crop if group else None,
                season_label=group.season if group else None,
            ))  # fmt: skip

        if len(cells) != width:
            reject("ROW_WIDTH_MISMATCH", f"{len(cells)} cells, header has {width}")
            continue
        if None in cells:
            reject("ROW_HOLES", "rowspan/colspan left an empty grid position")
            continue
        state_raw = str(cells[leading["state"]])
        serial, district = split_serial(str(district_raw))
        if not district:
            reject("MISSING_DISTRICT", "blank district cell")
            continue
        if fold(district) in ("total", "grand total", "state total"):
            reject("AGGREGATE_ROW", "aggregate row is not a district")
            continue
        if expected_state is not None and fold(split_serial(state_raw)[1]) != fold(expected_state):
            reject("STATE_MISMATCH", "state cell differs from the requested state")
            continue
        ym = _YEAR.fullmatch(str(year_raw).strip())
        if ym is None or int(ym.group(2)) != int(ym.group(1)) + 1:
            reject("BAD_YEAR_LABEL", "year is not 'YYYY - YYYY+1'")
            continue
        start = int(ym.group(1))
        for g in groups:
            texts = (str(cells[g.area_col]), str(cells[g.production_col]), str(cells[g.yield_col]))
            if not any(t.replace("\xa0", " ").strip() for t in texts):
                blank += 1
                continue
            if g.invalid is not None:
                reject(g.invalid, "column header units are inconsistent", g)
                continue
            try:
                area, prod, yld = (parse_number(t) for t in texts)
            except _BadNumber as exc:
                reject(exc.reason, "cell is not a plain non-negative decimal", g)
                continue
            note: Literal["PRINTED_ZERO_WITHOUT_PRODUCTION"] | None = None
            if prod is None and yld is not None and yld == 0:
                yld, note = None, "PRINTED_ZERO_WITHOUT_PRODUCTION"
            rows.append(ApyRow(
                state_label=state_raw, district_label_raw=str(district_raw),
                district_label=district, district_serial=serial, crop_label=g.crop,
                season_label=g.season, agri_year=f"{start}-{(start + 1) % 100:02d}",
                agri_year_start=start, area_ha=area, production=prod,
                production_unit=g.production_unit, yield_value=yld, yield_unit=g.yield_unit,
                yield_note=note, provenance=provenance,
            ))  # fmt: skip
    return ParseResult(
        rows=tuple(rows), rejections=tuple(rejections), column_groups=len(groups),
        blank_groups=blank,
    )  # fmt: skip


# --------------------------------------------------------------------------------------- quality


def _half_ulp(value: Decimal) -> Decimal:
    exponent = value.as_tuple().exponent
    assert isinstance(exponent, int)
    return Decimal(5).scaleb(exponent - 1)


YieldCheck = Literal["CONSISTENT", "INCONSISTENT", "UNDEFINED"]


def yield_check(row: ApyRow) -> YieldCheck:
    """Is the printed yield explainable by rounding of the printed area and production?

    Each printed value v with d decimals stands for some true value in [v - h, v + h], h = 0.5e-d.
    The row is INCONSISTENT only when no such true area/production gives a ratio inside the printed
    yield's own rounding interval, so rounding noise is never flagged. Zero/missing area: UNDEFINED.
    """
    a, p, y = row.area_ha, row.production, row.yield_value
    if a is None or p is None or y is None:
        return "UNDEFINED"
    ha, hp, hy = _half_ulp(a), _half_ulp(p), _half_ulp(y)
    if a - ha <= 0:
        return "UNDEFINED"
    lo = WORK_CONTEXT.divide(max(p - hp, Decimal(0)), a + ha)
    hi = WORK_CONTEXT.divide(p + hp, a - ha)
    return "CONSISTENT" if y + hy >= lo and y - hy <= hi else "INCONSISTENT"


class QuarantinedRow(StrictModel):
    key: tuple[str, str, str, str]
    district_label: str
    agri_year: str
    reasons: tuple[QuarantineReason, ...]


def _first_existence(history: AdminHistory, label: str) -> date | None:
    days = [e.valid_from for e in history.eras if history.resolve(label, e.valid_from) is not None]
    return min(days) if days else None


def quarantine_reasons(history: AdminHistory | None, row: ApyRow) -> tuple[QuarantineReason, ...]:
    """Region checks: the district must be one territory for the whole crop year, and exist."""
    if history is None:
        return ("NO_ADMIN_HISTORY",)
    reasons: list[QuarantineReason] = []
    window = crop_year_window(row.agri_year)
    if window is not None and history.resolve(row.district_label, window[0]) is None:
        first = _first_existence(history, row.district_label)
        if first is not None and first > window[0]:
            reasons.append("DISTRICT_NOT_YET_FORMED")
    mapped = resolve_region(history, row.district_label, row.agri_year)
    if mapped.reason is not None:
        reasons.append(cast(QuarantineReason, mapped.reason.value))
    return tuple(reasons)


def profile_quality(
    result: ParseResult, history: AdminHistory | None, *, examples: int = 8
) -> tuple[dict[str, Any], tuple[QuarantinedRow, ...]]:
    rows = result.rows
    by_key: dict[tuple[str, str, str, str], list[ApyRow]] = defaultdict(list)
    for r in rows:
        by_key[r.natural_key()].append(r)
    duplicates = conflicts = 0
    conflict_examples: list[str] = []
    for key, group in by_key.items():
        values = {(r.area_ha, r.production, r.yield_value, r.production_unit) for r in group}
        if len(values) == 1:
            duplicates += len(group) - 1
        else:
            conflicts += 1
            if len(conflict_examples) < examples:
                conflict_examples.append(" | ".join(key))
    checks = Counter(yield_check(r) for r in rows)
    bad = [r for r in rows if yield_check(r) == "INCONSISTENT"]

    def rel(r: ApyRow) -> Decimal:
        assert r.area_ha and r.production is not None and r.yield_value is not None
        ratio = WORK_CONTEXT.divide(r.production, r.area_ha)
        return abs(r.yield_value - ratio) / ratio if ratio else Decimal("Infinity")

    quarantined: list[QuarantinedRow] = []
    q_reasons: Counter[str] = Counter()
    for r in rows:
        reasons = quarantine_reasons(history, r)
        if reasons:
            quarantined.append(QuarantinedRow(key=r.natural_key(), district_label=r.district_label,
                                              agri_year=r.agri_year, reasons=reasons))  # fmt: skip
            q_reasons.update(reasons)
    nyf = sorted({(q.district_label, q.agri_year) for q in quarantined
                  if "DISTRICT_NOT_YET_FORMED" in q.reasons})  # fmt: skip
    units: dict[str, Counter[str]] = defaultdict(Counter)
    for r in rows:
        units[r.crop_label][r.production_unit] += 1
    profile: dict[str, Any] = {
        "rows": len(rows),
        "estimate_type": dict(Counter(r.estimate_type for r in rows)),
        "rejections": dict(Counter(j.reason for j in result.rejections)),
        "column_groups": result.column_groups,
        "blank_groups_skipped": result.blank_groups,
        "exact_duplicates": duplicates,
        "conflicting_keys": conflicts,
        "conflicting_key_examples": conflict_examples,
        "missing_by_field": {
            "area_ha": sum(r.area_ha is None for r in rows),
            "production": sum(r.production is None for r in rows),
            "yield_value": sum(r.yield_value is None for r in rows),
        },
        "yield_printed_zero_without_production": sum(r.yield_note is not None for r in rows),
        "zero_by_field": {
            "area_ha": sum(r.area_ha == 0 for r in rows if r.area_ha is not None),
            "production": sum(r.production == 0 for r in rows if r.production is not None),
        },
        "yield_check": {
            "rule": "INCONSISTENT iff no area/production within their printed half-unit rounding "
            "gives a ratio within the printed yield's half-unit (0.005 at 2 decimals)",
            "counts": dict(checks),
            "inconsistent_over_1pct": sum(rel(r) > Decimal("0.01") for r in bad),
            "inconsistent_over_10pct": sum(rel(r) > Decimal("0.1") for r in bad),
            "examples": [
                f"{r.district_label} | {r.agri_year} | {r.crop_label} | {r.season_label}: "
                f"A={r.area_ha} P={r.production} Y={r.yield_value}"
                for r in sorted(bad, key=rel, reverse=True)[:examples]
            ],
        },
        "agri_years": dict(sorted(Counter(r.agri_year for r in rows).items())),
        "districts": dict(sorted(Counter(r.district_label for r in rows).items())),
        "districts_per_year": {
            y: len({r.district_label for r in rows if r.agri_year == y})
            for y in sorted({r.agri_year for r in rows})
        },
        "seasons": dict(sorted(Counter(r.season_label for r in rows).items())),
        "unknown_seasons": sorted(
            {r.season_label for r in rows if season_of(r.season_label) is None}
        ),
        "rows_per_year_district_season": {
            " | ".join(k): v
            for k, v in sorted(
                Counter((r.agri_year, r.district_label, r.season_label) for r in rows).items()
            )
        },
        "crops": len({r.crop_label for r in rows}),
        "production_units_by_crop": {
            c: dict(u) for c, u in sorted(units.items()) if set(u) != {"Tonnes"}
        },
        "basis_review_crops": sorted(
            {r.crop_label for r in rows if basis_review_reason(r.crop_label) is not None}
        ),
        "quarantine": {
            "rows": len(quarantined),
            "reasons": dict(q_reasons),
            "district_not_yet_formed": [f"{d} {y}" for d, y in nyf],
        },
    }
    return profile, tuple(quarantined)


# ------------------------------------------------------------------------------ cross-validation


def cross_validate(
    web_rows: Iterable[ApyRow], ogd_rows: Iterable[Mapping[str, str]], *, examples: int = 5
) -> dict[str, Any]:
    """Compare web rows with OGD/data.gov.in rows under both meanings of OGD's bare `crop_year`.

    Same agency (DES), different channel. Keys: district label_key, folded crop and season (with
    whitespace collapsed); values compared as Decimals by value. Nothing is merged.
    """
    web = {r.natural_key(): r for r in web_rows}
    years = {r.agri_year_start for r in web.values()}
    ogd = list(ogd_rows)
    out: dict[str, Any] = {}
    for convention, shift in (("start_year", 0), ("end_year", 1)):
        theirs: dict[tuple[str, str, str, str], Mapping[str, str]] = {}
        collisions = 0  # OGD rows sharing a key: compared as a conflict, never one picked silently
        for o in ogd:
            if not o.get("crop_year", "").strip().isdigit():
                continue
            start = int(o["crop_year"]) - shift
            if start not in years:
                continue
            key = (label_key(o["district_name"]), f"{start}-{(start + 1) % 100:02d}",
                   fold(o["crop"]), fold(o["season"]))  # fmt: skip
            if key in theirs:
                collisions += 1
            theirs[key] = o
        covered = {k[1] for k in theirs}  # only agri years both channels can hold are compared
        mine = {k for k in web if k[1] in covered}
        buckets: dict[str, list[str]] = defaultdict(list)
        for key in sorted(mine | set(theirs)):
            w, t = web.get(key), theirs.get(key)
            if w is None:
                buckets["only_ogd"].append(" | ".join(key))
                continue
            if t is None:
                buckets["only_web"].append(" | ".join(key))
                continue
            a = _ogd_dec(t.get("area_ha", ""))
            p = _ogd_dec(t.get("production_tonnes", ""))
            same_a, same_p = a == w.area_ha, p == w.production
            bucket = (
                "match" if same_a and same_p
                else "area_mismatch" if same_p
                else "production_mismatch" if same_a
                else "both_mismatch"
            )  # fmt: skip
            buckets[bucket].append(
                f"{' | '.join(key)}: web A={w.area_ha} P={w.production}; ogd A={a} P={p}"
            )
        out[convention] = {
            "years_compared": sorted(covered),
            "ogd_key_collisions": collisions,
            **{
                name: {"count": len(items), "examples": items[:examples]}
                for name, items in sorted(buckets.items())
            },
        }
    return out


def _ogd_dec(text: str) -> Decimal | None:
    s = text.strip()
    return exact_decimal(s) if s else None


# ------------------------------------------------------------------------------------------- HTTP


class _TokenParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tokens: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = dict(attrs)
        if tag == "input" and a.get("id") == "hdnrltoken" and a.get("value"):
            self.tokens.append(str(a["value"]))


_TOKEN = re.compile(r"^[A-Za-z0-9_+/=.:-]{16,256}$")


def extract_token(html: str) -> str:
    parser = _TokenParser()
    parser.feed(html)
    parser.close()
    if len(set(parser.tokens)) != 1 or not _TOKEN.fullmatch(parser.tokens[0]):
        raise SourceFetchError("INVALID_SCHEMA", "Form page has no single well-formed CSRF token")
    return parser.tokens[0]


class DesApyWebAdapter:
    """Session-bound reader: one GET for the CSRF token, then one POST per request.

    Single attempt per request (a POST bound to a CSRF session is never retried automatically);
    egress allowlist, size bound and content type come from the reviewed manifest, and requests are
    spaced by the manifest's rate limit.
    """

    def __init__(self, manifest: SourceManifest) -> None:
        media: tuple[str, ...] = tuple(manifest.media_types)
        if HTML not in media:
            raise ValueError("DES APY web manifest must declare text/html")
        if not manifest.requests_per_minute:
            raise ValueError("DES APY web manifest must declare a rate limit")
        check_egress(manifest, f"{BASE_URL}{FORM_PATH}")
        check_egress(manifest, f"{BASE_URL}{REPORT_PATH}")
        self._manifest = manifest
        self.min_interval_seconds = 60.0 / manifest.requests_per_minute

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def provenance(self, capture: DesApyCapture) -> Provenance:
        r = capture.request
        return Provenance(
            source_id=self._manifest.source_id, state_code=r.state_code, start_year=r.start_year,
            end_year=r.end_year, raw_sha256=capture.sha256, fetched_at=capture.fetched_at,
        )  # fmt: skip

    def parse(self, capture: DesApyCapture) -> ParseResult:
        try:
            html = capture.content.decode("utf-8")
        except UnicodeDecodeError:
            raise DesApyParseError("NO_REPORT_TABLE", "page is not UTF-8") from None
        return parse_report(html, self.provenance(capture))

    async def _send(
        self,
        client: httpx.AsyncClient,
        method: Literal["GET", "POST"],
        path: str,
        policy: FetchPolicy,
        data: Mapping[str, str | list[str]] | None = None,
    ) -> bytes:
        url = check_egress(self._manifest, f"{BASE_URL}{path}")
        try:
            async with (
                asyncio.timeout(policy.total_deadline_seconds),
                client.stream(method, url, data=data, headers={"Accept": HTML}) as response,
            ):
                status = response.status_code
                if status in (301, 302, 303, 307, 308, 419):
                    raise SourceFetchError("AUTH", f"Session or CSRF token refused ({status})")
                if status in (401, 403):
                    raise SourceFetchError("AUTH", f"Provider refused the request ({status})")
                if status == 429:
                    raise SourceFetchError("RATE_LIMITED", "Provider rate limit (429)")
                if status != 200:
                    raise SourceFetchError("UNAVAILABLE", f"Provider status {status}")
                media = response.headers.get("Content-Type", "").split(";")[0].strip().lower()
                if media != HTML:
                    raise SourceFetchError("CONTENT_REJECTED", "Content type is not text/html")
                chunks: list[bytes] = []
                size = 0
                async for chunk in response.aiter_bytes():
                    size += len(chunk)
                    if size > self._manifest.max_bytes:
                        raise SourceFetchError("CONTENT_REJECTED", "Body exceeds manifest bound")
                    chunks.append(chunk)
        except (TimeoutError, httpx.TimeoutException):
            raise SourceFetchError("TIMEOUT", "Provider read timed out") from None
        except httpx.DecodingError:
            raise SourceFetchError("CONTENT_REJECTED", "Undecodable content encoding") from None
        except httpx.TransportError:
            raise SourceFetchError("UNAVAILABLE", "Transport failure or partial body") from None
        body = b"".join(chunks)
        try:
            text_ok = b"\x00" not in body and body.decode("utf-8").lstrip()[:1] == "<"
        except UnicodeDecodeError:
            text_ok = False
        if not text_ok:
            raise SourceFetchError("CONTENT_REJECTED", "Body is not UTF-8 HTML")
        return body

    async def fetch_reports(
        self,
        client: httpx.AsyncClient,
        requests: Sequence[DesApyRequest],
        *,
        clock: Clock,
        policy: FetchPolicy | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> tuple[DesApyCapture, ...]:
        """1 + len(requests) HTTP requests on one cookie session, spaced by the rate limit."""
        if not requests:
            return ()
        policy = policy or FetchPolicy()
        form = await self._send(client, "GET", FORM_PATH, policy)
        token = extract_token(form.decode("utf-8"))
        captures: list[DesApyCapture] = []
        for request in requests:
            await sleep(self.min_interval_seconds)
            data = {**request.public_params(), "_token": token}
            body = await self._send(client, "POST", REPORT_PATH, policy, data)
            fetched_at: datetime = clock.now_utc()
            captures.append(DesApyCapture(
                request=request, content=body, sha256=hashlib.sha256(body).hexdigest(),
                fetched_at=fetched_at,
            ))  # fmt: skip
        return tuple(captures)
