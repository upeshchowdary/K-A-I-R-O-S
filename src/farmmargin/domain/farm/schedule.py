"""Deterministic personal crop stage & activity schedule derivation (F01-T04, F01-T05)."""

from datetime import date, timedelta
from typing import Literal

from farmmargin.core.contracts import Freshness, NonEmpty
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.agronomy.profiles import CropProfileRegistry
from farmmargin.domain.farm.twin import SeasonState
from farmmargin.domain.sources.aliases import CropCatalog

ScheduleStatus = Literal[
    "UPCOMING", "ACTIVE", "PAST_WINDOW", "BLOCKED_STALE_WEATHER", "REVIEW_REQUIRED"
]


class PersonalScheduleItem(StrictModel):
    """Derived personal schedule step; strictly non-executing, no invented dosage."""

    activity: NonEmpty
    stage_id: NonEmpty
    earliest: date
    latest: date
    evidence: NonEmpty
    prerequisites: tuple[NonEmpty, ...] = ()
    status: ScheduleStatus
    source_version: NonEmpty


class PersonalScheduleResult(StrictModel):
    season_id: NonEmpty
    crop_id: NonEmpty
    stage_status: Literal["OBSERVED", "ESTIMATED_FROM_CALENDAR", "UNKNOWN"]
    current_stage: NonEmpty | None = None
    expected_harvest_start: date | None = None
    expected_harvest_end: date | None = None
    items: tuple[PersonalScheduleItem, ...] = ()
    unsupported_reason: NonEmpty | None = None


def derive_personal_schedule(
    season: SeasonState,
    registry: CropProfileRegistry,
    catalog: CropCatalog,
    *,
    as_of_date: date,
    weather_freshness: Freshness = "FRESH",
    require_approved: bool = True,
    observed_stage: str | None = None,
) -> PersonalScheduleResult:
    """Derive field-specific stage and activity schedule without LLM arithmetic.

    The calendar stage is an estimate and is labelled as such; a reported stage observation
    (matching a reviewed stage id or name) takes precedence. A specific variety is never given
    a generic crop calendar: reviewed profiles carry no variety coverage, so it is UNKNOWN.
    """
    decision = registry.lookup(
        season.crop_id,
        season.region_id,
        season.season,
        catalog=catalog,
        require_approved=require_approved,
    )
    if not decision.supported or decision.profile is None:
        return PersonalScheduleResult(
            season_id=season.season_id,
            crop_id=season.crop_id,
            stage_status="UNKNOWN",
            unsupported_reason=f"Crop profile {decision.reason} ({decision.profile_status})",
        )

    profile = decision.profile
    if season.variety_id is not None:
        return PersonalScheduleResult(
            season_id=season.season_id,
            crop_id=season.crop_id,
            stage_status="UNKNOWN",
            unsupported_reason=(
                f"Variety {season.variety_id!r} is not covered by reviewed profile "
                f"{profile.profile_id}; generic maturity is not applied"
            ),
        )
    if not profile.stages:
        return PersonalScheduleResult(
            season_id=season.season_id,
            crop_id=season.crop_id,
            stage_status="UNKNOWN",
            unsupported_reason="Reviewed crop growth stages are MISSING",
        )

    days_since_sowing = (as_of_date - season.sowing_date).days
    current_stage_name: str | None = None
    items: list[PersonalScheduleItem] = []
    source_ver = f"{profile.profile_id}:{profile.profile_sha256[:12]}"

    for st in profile.stages:
        earliest = season.sowing_date + timedelta(days=st.start_day)
        latest = season.sowing_date + timedelta(days=st.end_day)
        if st.start_day <= days_since_sowing <= st.end_day:
            current_stage_name = st.name
        if weather_freshness != "FRESH":
            status: ScheduleStatus = "BLOCKED_STALE_WEATHER"
        elif as_of_date < earliest:
            status = "UPCOMING"
        elif as_of_date <= latest:
            status = "ACTIVE"
        else:
            status = "PAST_WINDOW"
        items.append(
            PersonalScheduleItem(
                activity=f"Field inspection & moisture check ({st.name})",
                stage_id=st.stage_id,
                earliest=earliest,
                latest=latest,
                evidence=f"{profile.citation.title} | sowing={season.sowing_date.isoformat()}",
                prerequisites=("Verify field observation; no automatic input application.",),
                status=status,
                source_version=source_ver,
            )
        )

    stage_status: Literal["OBSERVED", "ESTIMATED_FROM_CALENDAR"] = "ESTIMATED_FROM_CALENDAR"
    if observed_stage is not None:
        match = next(
            (st.name for st in profile.stages if observed_stage in (st.stage_id, st.name)), None
        )
        if match is not None:
            current_stage_name, stage_status = match, "OBSERVED"

    h_start = season.sowing_date + timedelta(days=profile.cycle_days_min)
    h_end = season.sowing_date + timedelta(days=profile.cycle_days_max)
    return PersonalScheduleResult(
        season_id=season.season_id,
        crop_id=season.crop_id,
        stage_status=stage_status,
        current_stage=current_stage_name,
        expected_harvest_start=h_start,
        expected_harvest_end=h_end,
        items=tuple(items),
    )
