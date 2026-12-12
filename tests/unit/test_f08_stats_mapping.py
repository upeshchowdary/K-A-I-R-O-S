"""F08 input mapping rules. Crop rows here are SYNTHETIC names, not a DES pull."""

from pathlib import Path

import pytest

from farmmargin.domain.admin import load_admin_history
from farmmargin.domain.market.stats_mapping import (
    Quarantine,
    SeasonKind,
    basis_review_reason,
    candidate_crop_rows,
    crop_year_window,
    granularity_conflicts,
    resolve_region,
    season_of,
    source_crop_year,
)
from farmmargin.domain.sources.aliases import load_crop_catalog

pytestmark = pytest.mark.unit

REF = Path(__file__).parents[2] / "data" / "reference"
HISTORY = load_admin_history(REF / "admin" / "IN-AP-admin-history.yaml")


@pytest.mark.parametrize(
    ("raw", "ok"),
    [
        ("2014-15", True),
        ("2014-2015", True),
        ("1999-00", True),
        ("1999-1900", False),
        ("2014-16", False),
        ("2014", False),
        ("14-15", False),
    ],
)
def test_crop_year_is_july_to_june_and_strict(raw: str, ok: bool) -> None:
    assert (crop_year_window(raw) is not None) is ok


def test_first_crop_year_after_bifurcation_resolves_not_quarantined() -> None:
    # Era 2014 starts 2014-06-02, so a June-1 anchor would wrongly drop 2014-15.
    got = resolve_region(HISTORY, "Guntur", "2014-15")
    assert got.reason is None and got.region_id == "IN-AP.guntur@2014"


def test_spelling_variants_reach_one_territory() -> None:
    ids = {resolve_region(HISTORY, label, "2015-16").region_id
           for label in ("Cuddapah", "Kadapa", "Y.S.R. Kadapa", "YSR Kadapa")}  # fmt: skip
    assert len(ids) == 1 and None not in ids


@pytest.mark.parametrize(
    ("label", "year", "reason"),
    [
        ("Guntur", "2013-14", Quarantine.BEFORE_FIRST_ERA),  # undivided state
        ("Hyderabad", "2012-13", Quarantine.BEFORE_FIRST_ERA),
        ("Guntur", "2021-22", Quarantine.STRADDLES_ERA),  # 2022 reorganisation inside the year
        ("Guntur", "2025-26", Quarantine.STRADDLES_ERA),  # 2025 reorganisation inside the year
        ("Guntur", "2015", Quarantine.BAD_CROP_YEAR),
        ("Atlantis", "2016-17", Quarantine.UNKNOWN_DISTRICT_LABEL),
        ("Markapuram", "2016-17", Quarantine.DISTRICT_NOT_IN_ERA),  # formed in 2025
    ],
)
def test_quarantine_reasons(label: str, year: str, reason: Quarantine) -> None:
    got = resolve_region(HISTORY, label, year)
    assert got.region_id is None and got.reason is reason


def test_same_name_in_different_eras_is_a_different_region() -> None:
    old = resolve_region(HISTORY, "Visakhapatnam", "2016-17").region_id
    new = resolve_region(HISTORY, "Visakhapatnam", "2023-24").region_id
    assert old and new and old != new  # never pooled into one reference series


def test_seasons_fixed_vocabulary_and_no_double_count() -> None:
    assert season_of(" Whole  Year ") is SeasonKind.WHOLE_YEAR and season_of("Zaid") is None
    rows = [("r", "maize", "2016-17", SeasonKind.WHOLE_YEAR),
            ("r", "maize", "2016-17", SeasonKind.KHARIF),
            ("r", "ragi", "2016-17", SeasonKind.KHARIF),
            ("r", "ragi", "2016-17", SeasonKind.RABI)]  # fmt: skip
    assert granularity_conflicts(rows) == {("r", "maize", "2016-17")}


def test_basis_hazards_never_auto_map() -> None:
    for name in ("Rice", "Cotton(lint)", "Coconut", "Groundnut", "Jute", "Arecanut"):
        assert basis_review_reason(name), name
    assert basis_review_reason("Maize") is None and basis_review_reason("Riceland Beans") is None


def test_candidate_rows_map_only_exact_unambiguous_safe_names() -> None:
    catalog = load_crop_catalog(REF / "crops.yaml")
    maize = next(c for c in catalog.crops if c.name.casefold() == "maize")
    rows = {r.alias: r for r in candidate_crop_rows(
        {"Maize": 40, "Rice": 90, "Sesamum": 3}, catalog)}  # fmt: skip
    assert rows["Maize"].status == "MAPPED" and rows["Maize"].canonical_id == maize.crop_id
    assert rows["Rice"].status == "REVIEW" and "milling" in (rows["Rice"].note or "")
    assert rows["Sesamum"].status == "REVIEW"  # no exact catalog name: left for review


@pytest.mark.parametrize(
    ("raw", "convention", "expected"),
    [("1997", "start_year", "1997-98"), ("1999.0", "start_year", "1999-00"),
     ("2014-15", "start_year", "2014-15"), ("2014", None, "2014"), ("97", "start_year", "97")],
)  # fmt: skip
def test_bare_source_year_needs_reviewed_convention(
    raw: str, convention: str | None, expected: str
) -> None:
    assert source_crop_year(raw, convention) == expected  # type: ignore[arg-type]
    if convention is None:
        assert crop_year_window(source_crop_year(raw, convention)) is None
