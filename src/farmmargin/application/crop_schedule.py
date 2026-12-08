"""F01 personal crop schedule for one season, from reviewed crop profiles (calendar only).

- Only human-APPROVED, hash-intact profiles drive a schedule. Anything else is UNKNOWN with the
  reason, never a generic paddy calendar.
- A season registered for a district (`IN-AP.guntur`) with no district profile uses the reviewed
  state profile (`IN-AP`); `profile_region` says which one was used. Another state never applies.
- Windows count from the season's sowing date. Weather is not read: `weather_adjusted` is false.
- "Today" is the India calendar date. A closed season has no schedule.
- A sowing date outside the profile's reviewed sowing window is flagged, since late sowing shifts
  real stage lengths.
- A stage the farmer reports must name one of the profile's stages; a typo is refused rather than
  silently ignored.
"""

from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Literal

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.agronomy import CropProfileRegistry, CropSupportDecision, load_crop_profiles
from farmmargin.domain.farm import PersonalScheduleResult, SeasonState, derive_personal_schedule
from farmmargin.domain.sources.aliases import CropCatalog

ROOT = Path(__file__).resolve().parents[3]
ScheduleWarning = Literal["SOWING_OUTSIDE_REVIEWED_WINDOW", "SOWING_DATE_AHEAD"]


class ScheduleRejected(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class SeasonSchedule(StrictModel):
    season_id: NonEmpty
    as_of_date: date  # India calendar date the statuses are relative to
    basis: Literal["CALENDAR_FROM_SOWING_DATE"] = "CALENDAR_FROM_SOWING_DATE"
    weather_adjusted: Literal[False] = False
    profile_region: NonEmpty | None
    warnings: tuple[ScheduleWarning, ...]
    schedule: PersonalScheduleResult


@lru_cache(maxsize=1)
def reviewed_profiles() -> tuple[CropProfileRegistry, CropCatalog]:
    return load_crop_profiles(
        ROOT / "data/reference/agronomy/crop_profiles.yaml", ROOT / "data/reference/crops.yaml"
    )


def season_schedule(
    season: SeasonState,
    registry: CropProfileRegistry,
    catalog: CropCatalog,
    *,
    today: date,
    observed_stage: str | None = None,
) -> SeasonSchedule:
    if season.status == "CLOSED":
        closed = PersonalScheduleResult(
            season_id=season.season_id,
            crop_id=season.crop_id,
            stage_status="UNKNOWN",
            unsupported_reason=f"Season closed on {season.closed_at}; no schedule",
        )
        return SeasonSchedule(
            season_id=season.season_id,
            as_of_date=today,
            profile_region=None,
            warnings=(),
            schedule=closed,
        )

    def lookup(s: SeasonState) -> CropSupportDecision:
        return registry.lookup(s.crop_id, s.region_id, s.season, catalog=catalog)

    used, decision = season, lookup(season)
    state = season.region_id.split(".", 1)[0]
    if decision.reason == "WRONG_REGION" and state != season.region_id:
        used = season.model_copy(update={"region_id": state})
        decision = lookup(used)

    profile = decision.profile if decision.supported else None
    if observed_stage is not None and profile is not None:
        known = {st.stage_id for st in profile.stages} | {st.name for st in profile.stages}
        if observed_stage not in known:
            ids = ", ".join(st.stage_id for st in profile.stages)
            raise ScheduleRejected("UNKNOWN_STAGE", f"Stage must be one of: {ids}")

    warnings: list[ScheduleWarning] = []
    if profile is not None:
        if not profile.sowing_window.contains(season.sowing_date):
            warnings.append("SOWING_OUTSIDE_REVIEWED_WINDOW")
        if season.sowing_date > today:
            warnings.append("SOWING_DATE_AHEAD")
    result = derive_personal_schedule(
        used, registry, catalog, as_of_date=today, observed_stage=observed_stage
    )
    return SeasonSchedule(
        season_id=season.season_id,
        as_of_date=today,
        profile_region=profile.region_id if profile else None,
        warnings=tuple(warnings),
        schedule=result.model_copy(update={"season_id": season.season_id}),
    )
