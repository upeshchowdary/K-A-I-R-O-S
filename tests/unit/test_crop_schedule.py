"""F01 season schedule application rules. The APPROVED profile below is a test fixture copy of the
REVIEWED repository profile; nothing in the repository is approved by this test."""

from datetime import UTC, date, datetime

import pytest

from farmmargin.application.crop_schedule import (
    ScheduleRejected,
    reviewed_profiles,
    season_schedule,
)
from farmmargin.domain.agronomy import CropApproval, CropProfileRegistry
from farmmargin.domain.farm import SeasonState

pytestmark = pytest.mark.unit


def _approved() -> CropProfileRegistry:
    registry, _ = reviewed_profiles()
    paddy = next(p for p in registry.profiles if p.profile_id == "IN-AP.paddy-common.KHARIF")
    signed = paddy.model_copy(
        update={
            "approval": CropApproval(
                status="APPROVED",
                ai_review="test fixture",
                approved_by="fixture",
                approved_at=datetime(2026, 1, 1, tzinfo=UTC),
                profile_sha256=paddy.profile_sha256,
            )
        }
    )
    return CropProfileRegistry(schema_version="1", profiles=(signed,))


def _season(**over: object) -> SeasonState:
    base: dict[str, object] = dict(
        season_id="s-1",
        field_id="f-1",
        crop_id="paddy-common",
        region_id="IN-AP",
        season="KHARIF",
        sowing_date=date(2025, 7, 1),
        geometry_version=1,
    )
    return SeasonState.model_validate(base | over)


def test_repository_profiles_are_not_approved_so_the_schedule_is_unknown() -> None:
    registry, catalog = reviewed_profiles()
    out = season_schedule(_season(), registry, catalog, today=date(2025, 8, 10))
    assert out.schedule.stage_status == "UNKNOWN" and out.schedule.items == ()
    assert "UNAPPROVED_PROFILE" in (out.schedule.unsupported_reason or "")
    assert out.profile_region is None and out.weather_adjusted is False


def test_schedule_region_fallback_closed_late_sowing_and_stage_typos() -> None:
    catalog, reg = reviewed_profiles()[1], _approved()
    today = date(2025, 8, 10)

    district = season_schedule(_season(region_id="IN-AP.guntur"), reg, catalog, today=today)
    assert district.profile_region == "IN-AP" and district.schedule.season_id == "s-1"
    assert district.schedule.current_stage == "Vegetative Development"  # day 40
    assert [i.status for i in district.schedule.items] == [
        "PAST_WINDOW",
        "ACTIVE",
        "UPCOMING",
        "UPCOMING",
    ]
    assert district.warnings == ()

    other_state = season_schedule(_season(region_id="IN-TG"), reg, catalog, today=today)
    assert other_state.schedule.stage_status == "UNKNOWN"  # never another state's calendar

    closed = _season(status="CLOSED", closed_at=date(2025, 11, 20))
    shut = season_schedule(closed, reg, catalog, today=today)
    assert shut.schedule.items == () and "closed" in (shut.schedule.unsupported_reason or "")

    late = season_schedule(_season(sowing_date=date(2025, 9, 20)), reg, catalog, today=today)
    assert late.warnings == ("SOWING_OUTSIDE_REVIEWED_WINDOW", "SOWING_DATE_AHEAD")
    assert late.schedule.current_stage is None
    assert {i.status for i in late.schedule.items} == {"UPCOMING"}

    seen = season_schedule(_season(), reg, catalog, today=today, observed_stage="mid")
    assert seen.schedule.stage_status == "OBSERVED"
    assert seen.schedule.current_stage == "Flowering & Grain Fill"
    with pytest.raises(ScheduleRejected) as exc:
        season_schedule(_season(), reg, catalog, today=today, observed_stage="flowering")
    assert exc.value.code == "UNKNOWN_STAGE"
