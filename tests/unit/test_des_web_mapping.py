"""DES web report mapping (F08). Labels and the HTML here are SYNTHETIC, not the real report."""

import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).parents[2]
sys.path.insert(0, str(ROOT))

from scripts.build_des_web_mappings import (  # noqa: E402
    Reason,
    build,
    classify,
    crop_block_reason,
    normalise_district,
    normalise_year,
    parse_report,
)

from farmmargin.domain.admin import load_admin_history  # noqa: E402

pytestmark = pytest.mark.unit

HISTORY = load_admin_history(ROOT / "data" / "reference" / "admin" / "IN-AP-admin-history.yaml")


def _resolve(label: str, year: str) -> tuple[str | None, Reason | None]:
    got = classify(HISTORY, label, normalise_year(year))
    return got.region_id, got.reason


def test_labels_and_years_normalise() -> None:
    assert normalise_district(" 13.  Krishna ") == "Krishna"
    assert normalise_district("20. Spsr nellore") == "Spsr nellore"
    assert normalise_year("2015 - 2016") == "2015-16"
    assert normalise_year("2015 - 2017") == "2015-17"  # rejected downstream, never repaired


def test_era_split_resolves_each_side_and_quarantines_the_straddling_year() -> None:
    assert _resolve("9. Guntur", "2020 - 2021") == ("IN-AP.guntur@2014", None)
    assert _resolve("9. Guntur", "2021 - 2022") == (None, Reason.STRADDLES_ERA)
    assert _resolve("9. Guntur", "2022 - 2023") == ("IN-AP.guntur@2022", None)


def test_district_formed_after_the_crop_year_started_is_pre_existence() -> None:
    # Formed 2022-04-04, so a 2021-22 row cannot describe it (straddle is secondary).
    assert _resolve("4. Annamayya", "2021 - 2022") == (None, Reason.PRE_EXISTENCE)
    assert _resolve("4. Annamayya", "2016 - 2017") == (None, Reason.PRE_EXISTENCE)
    assert _resolve("4. Annamayya", "2022 - 2023") == ("IN-AP.annamayya@2022", None)


def test_same_name_in_different_eras_is_a_different_region() -> None:
    old, _ = _resolve("13. Krishna", "2020 - 2021")
    new, _ = _resolve("13. Krishna", "2022 - 2023")
    assert old == "IN-AP.krishna@2014" and new == "IN-AP.krishna@2022"
    # Source spellings go through reviewed aliases only, still era-bound.
    assert _resolve("24. Visakhapatanam", "2022 - 2023") == ("IN-AP.visakhapatnam@2022", None)


@pytest.mark.parametrize("label", ["7. Atlantis", "Krishnaa", "Nellore North"])
def test_unknown_label_is_quarantined_not_guessed(label: str) -> None:
    assert _resolve(label, "2022 - 2023") == (None, Reason.UNKNOWN_DISTRICT_LABEL)


def test_bad_or_early_years_are_quarantined() -> None:
    assert _resolve("Guntur", "2015 - 2017") == (None, Reason.BAD_CROP_YEAR)
    assert _resolve("Guntur", "2010 - 2011") == (None, Reason.BEFORE_FIRST_ERA)


def test_never_auto_map_crops() -> None:
    assert crop_block_reason("Rice", "Tonnes")
    assert crop_block_reason("Fake fibre", "Bales")
    assert crop_block_reason("Oilseeds total", "Tonnes")
    assert crop_block_reason("Other Kharif pulses", "Tonnes")
    assert crop_block_reason("Maize", "Tonnes") is None


def _html() -> str:
    def crop_cells(*values: str) -> str:
        return "".join(f"<td>{v}</td>" for v in values)

    return f"""<!-- <tr><th>commented header</th></tr> -->
<table><thead>
<tr><th rowspan="3">State</th><th rowspan="3">District</th><th rowspan="3">Year</th>
<th colspan="6">Maize</th><th colspan="3">Coconut</th></tr>
<tr><th colspan="3">Kharif</th><th colspan="3">Rabi</th><th colspan="3">Whole Year</th></tr>
<tr><th>Area (Hectare)</th><th>Production (Tonnes)</th><th>Yield (Tonne/Hectare)</th>
<th>Area (Hectare)</th><th>Production (Tonnes)</th><th>Yield (Tonne/Hectare)</th>
<th>Area (Hectare)</th><th>Production (Nuts)</th><th>Yield (Nuts/Hectare)</th></tr>
<pre>Array ( [debug] => <td>noise</td> )</pre>
</thead><tbody>
<tr><td rowspan="4">1. Test State</td><td rowspan="1">4. Annamayya</td><td>2022 - 2023</td>
{crop_cells("1.00", "2.00", "2.00", "", "", "", "", "", "")}</tr>
<tr><td rowspan="3">13. Krishna</td><td>2020 - 2021</td>
{crop_cells("1.00", "3.00", "3.00", "", "", "", "5.00", "9.00", "1.80")}</tr>
<tr><td>2021 - 2022</td>{crop_cells("1.00", "3.00", "3.00", "", "", "", "", "", "")}</tr>
<tr><td>2022 - 2023</td>{crop_cells("", "", "", "1.00", "1.00", "1.00", "", "", "")}</tr>
</tbody></table>"""


def test_parser_reads_horizontal_layout_and_keeps_empty_as_missing() -> None:
    cells = parse_report(_html())
    assert len(cells) == 4 * 3  # 4 district-years x (Maize K, Maize R, Coconut WY)
    filled = {(c.district_label, c.year_label, c.crop, c.season) for c in cells if c.has_production}
    assert filled == {
        ("4. Annamayya", "2022 - 2023", "Maize", "Kharif"),
        ("13. Krishna", "2020 - 2021", "Maize", "Kharif"),
        ("13. Krishna", "2020 - 2021", "Coconut", "Whole Year"),
        ("13. Krishna", "2021 - 2022", "Maize", "Kharif"),
        ("13. Krishna", "2022 - 2023", "Maize", "Rabi"),
    }
    assert {c.production_unit for c in cells if c.crop == "Coconut"} == {"Nuts"}


def test_parser_fails_loud_when_rowspans_do_not_cover_the_body() -> None:
    with pytest.raises(ValueError):
        parse_report(_html().replace('<td rowspan="3">13. Krishna', '<td rowspan="2">13. Krishna'))


def test_build_writes_pending_outputs_only(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(ROOT)
    src = tmp_path / "report.html"
    src.write_text(_html(), "utf-8")
    summary = build(src, tmp_path / "out")
    assert summary["pairs_by_reason"] == {"RESOLVED": 3, "STRADDLES_ERA": 1}
    assert summary["pairs_by_era"] == {"2014": 1, "2022": 2}
    regions = yaml.safe_load((tmp_path / "out" / "region_candidates.pending.yaml").read_text())
    crops = yaml.safe_load((tmp_path / "out" / "crop_aliases.pending.yaml").read_text())
    assert regions["status"] == "PENDING" and crops["approval"]["status"] == "PENDING"
    assert all(row["status"] in ("PENDING", "QUARANTINED") for row in regions["rows"])
    coconut = next(e for e in crops["entries"] if e["alias"] == "Coconut")
    assert coconut["status"] == "REVIEW"
