"""CD-F08-SRC-02: DES APY web report parser, quality profile and adapter guards.

Every HTML page here is SYNTHETIC: hand-written to reproduce the real report's structure (commented
PHP print_r dump, rowspan/colspan header, "N. " serial prefixes, comma numbers, blank cells,
malformed `</tr></tr>`). The numbers are invented test values, not DES statistics.
"""

from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from tests.source_fixtures import manifest as synthetic_manifest

from farmmargin.domain.admin import load_admin_history
from farmmargin.domain.sources.batch import SourceFetchError
from farmmargin.infrastructure.providers.des_apy_web import (
    DesApyParseError,
    DesApyRequest,
    DesApyWebAdapter,
    ParseResult,
    Provenance,
    cross_validate,
    extract_token,
    parse_number,
    parse_report,
    profile_quality,
    quarantine_reasons,
    split_serial,
    yield_check,
)

pytestmark = pytest.mark.unit

ROOT = Path(__file__).resolve().parents[2]
HISTORY = load_admin_history(ROOT / "data/reference/admin/IN-AP-admin-history.yaml")
PROV = Provenance(
    source_id="des_apy_web", state_code=28, start_year=2015, end_year=2022,
    raw_sha256="0" * 64, fetched_at=datetime(2026, 12, 10, tzinfo=UTC),
)  # fmt: skip

# SYNTHETIC. Crop header colspans are honest here; seasons/measures carry the real header shape.
HEAD = """
<table border="2px" id="apyreport" class="table">
 <thead>
  <!--tr><th rowspan="3">S.No.</th>
   <pre>Array ( [14] => Array ( [crop_name] => Arhar/Tur [session] => Array ( [K] => Kharif ) ) )</pre>
   <th colspan="4" class="text-center">Arhar/Tur</th><tr><th colspan="3">Kharif</th>
  </tr -->
  <tr>
   <th rowspan="3">State</th><th rowspan="3">District</th><th rowspan="3">Year</th>
   <th colspan="6">Arhar/Tur</th><th colspan="3">Coconut</th><th colspan="3">Cotton(lint)</th>
  </tr>
  <tr><th colspan="3">Kharif</th><th colspan="3">Rabi</th><th colspan="3">Whole Year</th>
      <th colspan="3">Kharif</th></tr>
  <tr>
   <th count="1">Area (Hectare)</th><th count="1">Production (Tonnes)</th>
   <th count="1">Yield (Tonne/Hectare)</th>
   <th count="2">Area (Hectare)</th><th count="2">Production (Tonnes)</th>
   <th count="2">Yield (Tonne/Hectare)</th>
   <th count="1">Area (Hectare)</th><th count="1">Production (Nuts)</th>
   <th count="1">Yield (Nuts/Hectare)</th>
   <th count="1">Area (Hectare)</th><th count="1">Production (Bales)</th>
   <th count="1">Yield (Bales/Hectare)</th>
  </tr>
 </thead>
"""
# Columns per body row after State/District/Year: ArharK(A,P,Y) ArharR(A,P,Y) Coconut Cotton.
BODY = """
 <tbody>
  <tr>
   <!-- td rowspan="5">1</td -->
   <td rowspan="5">1. Andhra Pradesh</td>
   <td rowspan="2">3. Anantapur</td>
   <td>2015 - 2016</td>
   <td>1,250.00</td><td>2,500.00</td><td> 2.00 </td>
   <td></td><td></td><td> </td>
   <td>23.00</td><td>421,000.00</td><td> 18,304.35 </td>
   <td>100.00</td><td>350.00</td><td> 3.50 </td>
  </tr></tr>
  <tr>
   <td>2016 - 2017</td>
   <td>985.00</td><td>262.00</td><td> 0.27 </td>
   <td>77.00</td><td></td><td> 0.00 </td>
   <td></td><td></td><td> </td>
   <td></td><td></td><td> </td>
  </tr>
  <tr>
   <td rowspan="2">4. Annamayya</td>
   <td>2021 - 2022</td>
   <td>10.00</td><td>20.00</td><td> 2.00 </td>
   <td></td><td></td><td> </td><td></td><td></td><td> </td><td></td><td></td><td> </td>
  </tr>
  <tr>
   <td>2022 - 2023</td>
   <td>12.00</td><td>30.00</td><td> 2.50 </td>
   <td></td><td></td><td> </td><td></td><td></td><td> </td><td></td><td></td><td> </td>
  </tr>
  <tr>
   <td rowspan="1">20. Spsr nellore</td>
   <td>2022 - 2023</td>
   <td>9.00</td><td>0.00</td><td> 0.00 </td>
   <td></td><td></td><td> </td><td></td><td></td><td> </td><td></td><td></td><td> </td>
  </tr>
 </tbody>
</table>
"""
PAGE = (
    "<html><body><!--div>Results</div--><pre>Array ( [debug] => 1 )</pre>"
    + HEAD + BODY + "<footer>SYNTHETIC</footer></body></html>"
)  # fmt: skip


def _parse(page: str = PAGE) -> ParseResult:
    return parse_report(page, PROV)


def _row(result: ParseResult, district: str, year: str, crop: str, season: str):  # type: ignore[no-untyped-def]
    (row,) = [
        r for r in result.rows
        if (r.district_label, r.agri_year, r.crop_label, r.season_label)
        == (district, year, crop, season)
    ]  # fmt: skip
    return row


def test_header_keys_rowspans_units_and_numbers() -> None:
    result = _parse()
    assert result.rejections == ()
    assert result.column_groups == 4
    assert len(result.rows) == 8  # all-blank (district, year, crop, season) groups make no row
    arhar = _row(result, "Anantapur", "2015-16", "Arhar/Tur", "Kharif")
    assert (arhar.area_ha, arhar.production, arhar.yield_value) == (
        Decimal("1250.00"), Decimal("2500.00"), Decimal("2.00"),
    )  # fmt: skip
    assert arhar.state_label == "1. Andhra Pradesh"  # state cell carried by rowspan
    assert (arhar.district_label_raw, arhar.district_serial) == ("3. Anantapur", 3)
    assert arhar.estimate_type == "UNKNOWN"
    assert arhar.provenance == PROV
    coconut = _row(result, "Anantapur", "2015-16", "Coconut", "Whole Year")
    assert (coconut.production, coconut.production_unit) == (Decimal("421000.00"), "Nuts")
    assert coconut.yield_unit == "Nuts/Hectare"
    cotton = _row(result, "Anantapur", "2015-16", "Cotton(lint)", "Kharif")
    assert (cotton.production_unit, cotton.yield_unit) == ("Bales", "Bales/Hectare")
    # District rowspan=2 carries Anantapur into its second year row.
    assert _row(result, "Anantapur", "2016-17", "Arhar/Tur", "Kharif").area_ha == Decimal("985")


def test_blank_is_missing_and_printed_zero_yield_without_production_is_not_a_yield() -> None:
    rabi = _row(_parse(), "Anantapur", "2016-17", "Arhar/Tur", "Rabi")
    assert rabi.area_ha == Decimal("77.00")
    assert rabi.production is None and rabi.yield_value is None
    assert rabi.yield_note == "PRINTED_ZERO_WITHOUT_PRODUCTION"
    # A printed zero production is a real zero, kept as such.
    zero = _row(_parse(), "Spsr nellore", "2022-23", "Arhar/Tur", "Kharif")
    assert zero.production == Decimal("0") and zero.yield_note is None


def test_columns_follow_header_not_position() -> None:
    swapped = PAGE.replace(
        '<th colspan="3">Coconut</th><th colspan="3">Cotton(lint)</th>',
        '<th colspan="3">Cotton(lint)</th><th colspan="3">Coconut</th>',
    )
    row = _row(_parse(swapped), "Anantapur", "2015-16", "Cotton(lint)", "Whole Year")
    assert row.production == Decimal("421000.00") and row.production_unit == "Nuts"


def test_debug_dump_outside_comments_is_skipped() -> None:
    page = PAGE.replace("<thead>", "<thead><pre>[crop_name] => Bajra <th>Area (Hectare)</th></pre>")
    assert len(_parse(page).rows) == 8


@pytest.mark.parametrize(
    ("page", "reason"),
    [
        ("<html><table id='other'><tr><td>1</td></tr></table></html>", "NO_REPORT_TABLE"),
        (PAGE.replace("Yield (Bales/Hectare)", "Value (Bales)"), "UNKNOWN_MEASURE"),
        (PAGE.replace("Yield (Bales/Hectare)", "Area (Hectare)"), "DUPLICATE_HEADER_GROUP"),
        (PAGE.replace('<th rowspan="3">Year</th>', '<th rowspan="3">Yr</th>'), "UNKNOWN_MEASURE"),
        (PAGE.replace('rowspan="3">State', 'rowspan="x">State'), "BAD_SPAN"),
        (HEAD + "<tbody></tbody></table>", "EMPTY_BODY"),
        (PAGE + HEAD + BODY, "MULTIPLE_REPORT_TABLES"),
    ],
)
def test_structural_problems_reject_the_whole_page(page: str, reason: str) -> None:
    with pytest.raises(DesApyParseError) as exc:
        _parse(page)
    assert exc.value.reason == reason


@pytest.mark.parametrize(
    ("old", "new", "reason"),
    [
        ("<td>1,250.00</td>", "<td>1,25O.00</td>", "BAD_NUMBER"),
        ("<td>1,250.00</td>", "<td>-1,250.00</td>", "NEGATIVE_VALUE"),
        ("<td>2015 - 2016</td>", "<td>2015 - 2017</td>", "BAD_YEAR_LABEL"),
        ("<td>100.00</td><td>350.00</td><td> 3.50 </td>", "<td>100.00</td>", "ROW_WIDTH_MISMATCH"),
        ("Production (Bales)", "Production (Tonnes)", "UNIT_MISMATCH"),
        ("<th count=\"1\">Area (Hectare)</th><th count=\"1\">Production (Nuts)",
         "<th count=\"1\">Area (Acre)</th><th count=\"1\">Production (Nuts)", "UNEXPECTED_AREA_UNIT"),
        ("1. Andhra Pradesh", "1. Telangana", "STATE_MISMATCH"),
        ("3. Anantapur", "Total", "AGGREGATE_ROW"),
    ],
)  # fmt: skip
def test_row_problems_are_typed_rejections(old: str, new: str, reason: str) -> None:
    result = _parse(PAGE.replace(old, new, 1))
    assert reason in {r.reason for r in result.rejections}
    assert all(r.reason == reason for r in result.rejections)


def test_number_and_serial_helpers() -> None:
    assert parse_number(" 18,304.35 ") == Decimal("18304.35")
    assert parse_number("\xa0") is None
    assert parse_number("") is None
    assert split_serial("20. Spsr nellore") == (20, "Spsr nellore")
    assert split_serial("Kurnool") == (None, "Kurnool")


def test_yield_check_tolerates_only_printed_rounding() -> None:
    result = _parse()
    ok = _row(result, "Anantapur", "2016-17", "Arhar/Tur", "Kharif")  # 262/985 = 0.266 -> 0.27
    assert yield_check(ok) == "CONSISTENT"
    off = ok.model_copy(update={"yield_value": Decimal("0.28")})
    assert yield_check(off) == "INCONSISTENT"
    missing = _row(result, "Anantapur", "2016-17", "Arhar/Tur", "Rabi")
    assert yield_check(missing) == "UNDEFINED"


def test_new_district_before_formation_is_quarantined_never_reassigned() -> None:
    result = _parse()
    early = _row(result, "Annamayya", "2021-22", "Arhar/Tur", "Kharif")
    assert quarantine_reasons(HISTORY, early) == ("DISTRICT_NOT_YET_FORMED", "STRADDLES_ERA")
    assert quarantine_reasons(HISTORY, _row(result, "Annamayya", "2022-23", "Arhar/Tur", "Kharif")) == ()  # fmt: skip
    assert quarantine_reasons(HISTORY, _row(result, "Anantapur", "2015-16", "Arhar/Tur", "Kharif")) == ()  # fmt: skip
    assert quarantine_reasons(None, early) == ("NO_ADMIN_HISTORY",)
    profile, quarantined = profile_quality(result, HISTORY)
    assert profile["quarantine"]["district_not_yet_formed"] == ["Annamayya 2021-22"]
    assert [q.district_label for q in quarantined] == ["Annamayya"]


def test_quality_profile_counts_duplicates_conflicts_and_units() -> None:
    dup_row = """<tr><td>1. Andhra Pradesh</td><td rowspan="1">3. Anantapur</td><td>2015 - 2016</td>
      <td>1,250.00</td><td>2,500.00</td><td> 2.00 </td><td></td><td></td><td> </td>
      <td></td><td></td><td> </td><td></td><td></td><td> </td></tr>"""
    conflict_row = dup_row.replace("2,500.00", "2,600.00").replace(" 2.00 ", " 2.08 ")
    page = PAGE.replace("</tbody>", dup_row + dup_row + conflict_row + "</tbody>")
    profile, _ = profile_quality(_parse(page), HISTORY)
    assert profile["exact_duplicates"] == 0  # the conflicting copy makes the key a conflict
    assert profile["conflicting_keys"] == 1
    profile, _ = profile_quality(_parse(PAGE.replace("</tbody>", dup_row + "</tbody>")), HISTORY)
    assert (profile["exact_duplicates"], profile["conflicting_keys"]) == (1, 0)
    assert profile["missing_by_field"] == {"area_ha": 0, "production": 1, "yield_value": 1}
    assert profile["production_units_by_crop"] == {
        "Coconut": {"Nuts": 1}, "Cotton(lint)": {"Bales": 1},
    }  # fmt: skip
    assert "Coconut" in profile["basis_review_crops"]
    assert profile["districts_per_year"]["2022-23"] == 2


def test_cross_validation_measures_the_ogd_year_convention() -> None:
    rows = _parse().rows
    ogd = [  # SYNTHETIC OGD-shaped rows
        {"district_name": "ANANTAPUR", "crop_year": "2015", "season": "Kharif     ",
         "crop": "Arhar/Tur", "area_ha": "1250", "production_tonnes": "2500"},
        {"district_name": "ANANTAPUR", "crop_year": "2016", "season": "Kharif",
         "crop": "Arhar/Tur", "area_ha": "985", "production_tonnes": "999"},
    ]  # fmt: skip
    out = cross_validate(rows, ogd)
    assert out["start_year"]["match"]["count"] == 1
    assert out["start_year"]["production_mismatch"]["count"] == 1
    assert out["end_year"].get("match", {"count": 0})["count"] == 0
    # Only years both channels hold are compared: web 2022-23 rows never count as "only_web".
    assert out["start_year"]["years_compared"] == ["2015-16", "2016-17"]
    only_web = out["start_year"]["only_web"]
    assert only_web["count"] == 3  # Anantapur's other 2015-16/2016-17 crops; no 2022-23 row
    assert not any("2022-23" in key for key in only_web["examples"])
    assert out["end_year"]["years_compared"] == ["2015-16"]  # OGD 2016 -> 2015-16 only
    collide = cross_validate(rows, [*ogd, dict(ogd[0], production_tonnes="1")])
    assert collide["start_year"]["ogd_key_collisions"] == 1


def test_adapter_refuses_a_manifest_without_html() -> None:
    with pytest.raises(ValueError, match="text/html"):
        DesApyWebAdapter(synthetic_manifest())


def test_token_extraction_and_request_bounds() -> None:
    token = "AbCdEf0123456789AbCdEf0123456789AbCdEf01"
    assert extract_token(f'<input type="hidden" id="hdnrltoken" value="{token}">') == token
    with pytest.raises(SourceFetchError):
        extract_token("<input id='other' value='x'>")
    with pytest.raises(SourceFetchError):
        extract_token('<input id="hdnrltoken" value="a"><input id="hdnrltoken" value="b">')
    req = DesApyRequest(state_code=28, start_year=2015, end_year=2022)
    assert req.state_id == "IN-AP"
    assert "_token" not in req.public_params()
    assert req.public_params()["fltrstates[]"] == ["28"]
    for bad in ({"start_year": 2016, "end_year": 2015}, {"start_year": 2015, "end_year": 2023}):
        with pytest.raises(ValueError):
            DesApyRequest(state_code=28, **bad)
