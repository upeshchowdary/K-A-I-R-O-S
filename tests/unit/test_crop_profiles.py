"""Unit and property tests for CD-P04-01a crop cultivation profiles & crop_support gating."""

from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from farmmargin.domain.agronomy import (
    CitedSource,
    CostRange,
    CropApproval,
    CropCultivationProfile,
    CropProfileRegistry,
    MonthDay,
    SeasonWindow,
    YieldRange,
    load_crop_profiles,
)
from farmmargin.domain.sources.aliases import load_crop_catalog

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]
CROPS_YAML = ROOT / "data/reference/crops.yaml"
PROFILES_YAML = ROOT / "data/reference/agronomy/crop_profiles.yaml"

CITATION = CitedSource(
    source_id="des_crop_statistics",
    title="DES AP Cost & Yield Benchmark",
    reference="data/manifests/des_crop_statistics.yaml",
    published_year=2025,
)


def _sample_profile(
    *,
    profile_id: str = "IN-AP.paddy-common.RABI",
    crop_id: str = "paddy-common",
    region_id: str = "IN-AP",
    season: str = "RABI",
    status: str = "REVIEWED",
    approved_by: str | None = None,
    approved_at: datetime | None = None,
    profile_sha256: str | None = None,
    expected_yield: YieldRange | None = None,
    cultivation_cost: CostRange | None = None,
) -> CropCultivationProfile:
    payload: dict[str, Any] = {
        "profile_id": profile_id,
        "crop_id": crop_id,
        "region_id": region_id,
        "season": season,
        "sowing_window": {
            "start": {"month": 11, "day": 15},
            "end": {"month": 1, "day": 15},
        },
        "harvest_window": {
            "start": {"month": 3, "day": 1},
            "end": {"month": 5, "day": 15},
        },
        "cycle_days_min": 115,
        "cycle_days_max": 145,
        "expected_yield": expected_yield,
        "cultivation_cost": cultivation_cost,
        "farm_measurement_unit": "acre",
        "market_sale_unit": "quintal",
        "citation": CITATION,
        "approval": {
            "status": status,
            "ai_review": "Reviewed test fixture",
            "approved_by": approved_by,
            "approved_at": approved_at,
            "profile_sha256": profile_sha256,
        },
    }
    return CropCultivationProfile.model_validate(payload, strict=False)


def _approve(profile: CropCultivationProfile) -> CropCultivationProfile:
    sig = CropApproval(
        status="APPROVED",
        ai_review="Reviewed test fixture",
        approved_by="owner",
        approved_at=datetime(2026, 12, 8, 2, 0, tzinfo=UTC),
        profile_sha256=profile.profile_sha256,
    )
    return profile.model_copy(update={"approval": sig})


def test_missing_unapproved_and_cross_region_fail_closed() -> None:
    catalog = load_crop_catalog(CROPS_YAML)
    reviewed = _sample_profile(status="REVIEWED")
    registry = CropProfileRegistry(schema_version="1", profiles=(reviewed,))
    registry.validate_against_catalog(catalog)

    # Failure mode 1: Unapproved DRAFT/REVIEWED profile stays blocked under require_approved=True
    res_unapp = registry.lookup("paddy-common", "IN-AP", "RABI", catalog=catalog)
    assert not res_unapp.supported and res_unapp.reason == "UNAPPROVED_PROFILE"
    assert res_unapp.profile is None

    # Unknown or unprofiled crops report UNSUPPORTED cleanly (never default to paddy)
    res_unk = registry.lookup("unknown-grain", "IN-AP", "KHARIF", catalog=catalog)
    assert not res_unk.supported and res_unk.reason == "UNKNOWN_CROP"
    res_miss = registry.lookup("cotton", "IN-AP", "KHARIF", catalog=catalog)
    assert not res_miss.supported and res_miss.reason == "MISSING_PROFILE"

    # Failure mode 4: Cross-region isolation — IN-AP profile cannot be reused for IN-KA or subregion
    approved = _approve(reviewed)
    reg_app = CropProfileRegistry(schema_version="1", profiles=(approved,))
    assert reg_app.lookup("paddy-common", "IN-AP", "RABI", catalog=catalog).supported
    for wrong_reg in ("IN-KA", "IN-TS", "IN-AP.guntur"):
        res_reg = reg_app.lookup("paddy-common", wrong_reg, "RABI", catalog=catalog)
        assert not res_reg.supported and res_reg.reason == "WRONG_REGION"

    res_season = reg_app.lookup("paddy-common", "IN-AP", "ZAID", catalog=catalog)
    assert not res_season.supported and res_season.reason == "WRONG_SEASON"

    # Tampering invalidates hash-pinned APPROVED profile
    tampered = approved.model_copy(update={"cycle_days_max": 160})
    reg_tampered = CropProfileRegistry(schema_version="1", profiles=(tampered,))
    res_tampered = reg_tampered.lookup("paddy-common", "IN-AP", "RABI", catalog=catalog)
    assert not res_tampered.supported and res_tampered.reason == "UNAPPROVED_PROFILE"


def test_units_missing_metrics_and_cross_year_season_window() -> None:
    # Failure mode 2: Exact quintal/acre -> kg/ha & INR/acre -> paise/ha conversion, bad units rejected
    y = YieldRange(
        low=Decimal("20"),
        high=Decimal("25"),
        unit="quintal/acre",
        year="2024-25",
        uncertainty="±15% regional variation",
        citation=CITATION,
    )
    low_kg, high_kg = y.canonical_kg_per_ha() or (Decimal(0), Decimal(0))
    # 20 quintal/acre = 2000 / 0.40468564224 = 4942.107621... kg/ha
    assert Decimal("4942.10") < low_kg < Decimal("4942.11")
    assert Decimal("6177.63") < high_kg < Decimal("6177.64")

    c = CostRange(
        low=Decimal("25000"),
        high=Decimal("32000"),
        unit="INR/acre",
        year="2024-25",
        uncertainty="DES A2+FL dispersion",
        citation=CITATION,
    )
    assert c.canonical_paise_per_ha() == (6177635, 7907372)

    with pytest.raises(ValidationError):
        YieldRange(
            low=Decimal("10"),
            high=Decimal("12"),
            unit="bags/bigha",  # type: ignore[arg-type]
            year="2024",
            uncertainty="invalid unit",
            citation=CITATION,
        )
    with pytest.raises(ValidationError):
        CropCultivationProfile.model_validate(
            {
                **_sample_profile().model_dump(mode="python"),
                "cycle_days_max": 100,
                "cycle_days_min": 120,
            },
            strict=False,
        )

    # Failure mode 3: Cross-year Rabi window Nov-15 .. Jan-15 across Dec->Jan year boundary
    prof = _sample_profile(expected_yield=y, cultivation_cost=c)
    assert prof.sowing_window.crosses_year_boundary
    assert prof.sowing_window.contains(date(2025, 11, 15))
    assert prof.sowing_window.contains(date(2025, 12, 31))
    assert prof.sowing_window.contains(date(2026, 1, 15))
    assert not prof.sowing_window.contains(date(2026, 2, 1))
    h_min, h_max = prof.expected_harvest_range(date(2025, 12, 10))
    assert h_min == date(2026, 4, 4) and h_max == date(2026, 5, 4)
    with pytest.raises(ValueError, match="outside RABI sowing window"):
        prof.expected_harvest_range(date(2025, 7, 1))


@given(
    month=st.integers(min_value=1, max_value=12),
    day=st.integers(min_value=1, max_value=28),
)
def test_season_window_wrap_property(month: int, day: int) -> None:
    win = SeasonWindow(start=MonthDay(month=11, day=1), end=MonthDay(month=2, day=15))
    d = date(2025, month, day)
    expected = month >= 11 or month < 2 or (month == 2 and day <= 15)
    assert win.contains(d) is expected


def test_checked_in_crop_profiles_yaml_stays_unapproved_with_missing_costs() -> None:
    registry, catalog = load_crop_profiles(PROFILES_YAML, CROPS_YAML)
    assert len(registry.profiles) == 3
    for p in registry.profiles:
        dec_req = registry.lookup(p.crop_id, p.region_id, p.season, catalog=catalog)
        assert not dec_req.supported and dec_req.reason == "UNAPPROVED_PROFILE"
        dec_dry = registry.lookup(
            p.crop_id, p.region_id, p.season, catalog=catalog, require_approved=False
        )
        assert dec_dry.supported
        assert "expected_yield" in dec_dry.missing_metrics
        assert "cultivation_cost" in dec_dry.missing_metrics
