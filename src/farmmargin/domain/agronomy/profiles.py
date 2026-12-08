"""Reviewed crop cultivation profiles, season windows & crop_support gating (CD-P04-01a, F01).

Pure domain logic with fail-closed validation:
- Market identities come from `data/reference/crops.yaml`; unknown crops are UNSUPPORTED.
- Every agronomic quantity requires explicit units, region, season, year, uncertainty, and citation.
- Missing metrics stay MISSING (`None`), never filled with national averages or paddy defaults.
- Cross-region reuse is forbidden: a profile for region A never satisfies region B.
- Profiles follow DRAFT -> REVIEWED -> APPROVED; only human-APPROVED hash-pinned profiles unlock
  crop-specific features under `require_approved=True`. Never edits market alias tables.
"""

from datetime import date, timedelta
from decimal import Decimal, localcontext
from pathlib import Path
from typing import Annotated, Literal

import yaml
from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel
from farmmargin.core.units import FACTORS
from farmmargin.domain.sources.aliases import CanonicalId, CropCatalog, load_crop_catalog

SeasonId = Literal["KHARIF", "RABI", "ZAID", "PERENNIAL"]
ProfileStatus = Literal["DRAFT", "REVIEWED", "APPROVED"]
SupportReason = Literal[
    "OK",
    "UNKNOWN_CROP",
    "MISSING_PROFILE",
    "WRONG_REGION",
    "WRONG_SEASON",
    "UNAPPROVED_PROFILE",
]
YieldUnit = Literal["kg/ha", "quintal/ha", "tonne/ha", "kg/acre", "quintal/acre"]
CostUnit = Literal["INR/ha", "INR/acre"]
FarmUnit = Literal["acre", "ha", "kg", "quintal", "tonne", "bag"]
SaleUnit = Literal["kg", "quintal", "tonne"]
RegionId = Annotated[str, Field(pattern=r"^IN-[A-Z]{2}(?:\.[a-z0-9-]+)?$")]

_MONTH_MAX_DAYS = {
    1: 31, 2: 29, 3: 31, 4: 30, 5: 31, 6: 30,
    7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31,
}  # fmt: skip


class MonthDay(StrictModel):
    """Calendar month and day independent of year, supporting cross-year Rabi windows."""

    month: int = Field(ge=1, le=12)
    day: int = Field(ge=1, le=31)

    @model_validator(mode="after")
    def valid_calendar_day(self) -> "MonthDay":
        if self.day > _MONTH_MAX_DAYS[self.month]:
            raise ValueError(f"Day {self.day} is invalid for month {self.month}")
        return self

    def on_year(self, year: int) -> date:
        if self.month == 2 and self.day == 29:
            try:
                return date(year, 2, 29)
            except ValueError:
                return date(year, 2, 28)
        return date(year, self.month, self.day)


class SeasonWindow(StrictModel):
    """Calendar window [start, end] that may wrap across December -> January."""

    start: MonthDay
    end: MonthDay

    @property
    def crosses_year_boundary(self) -> bool:
        return (self.end.month, self.end.day) < (self.start.month, self.start.day)

    def resolve_for_start_year(self, start_year: int) -> tuple[date, date]:
        s = self.start.on_year(start_year)
        end_year = start_year + 1 if self.crosses_year_boundary else start_year
        e = self.end.on_year(end_year)
        return s, e

    def contains(self, candidate: date) -> bool:
        if not self.crosses_year_boundary:
            return (
                self.start.on_year(candidate.year) <= candidate <= self.end.on_year(candidate.year)
            )
        # Either late-year tail (>= start in same year) or early-year head (<= end in same year).
        return candidate >= self.start.on_year(candidate.year) or candidate <= self.end.on_year(
            candidate.year
        )


class CitedSource(StrictModel):
    """Rights-cleared primary literature or statistical citation."""

    source_id: NonEmpty
    title: NonEmpty
    reference: NonEmpty
    published_year: int = Field(ge=1990, le=2030)


class YieldRange(StrictModel):
    """Reviewed expected yield bounds; None means explicitly MISSING (never defaulted)."""

    low: Decimal | None = Field(default=None, ge=0)
    high: Decimal | None = Field(default=None, ge=0)
    unit: YieldUnit
    year: NonEmpty
    uncertainty: NonEmpty
    citation: CitedSource

    @model_validator(mode="after")
    def ordered(self) -> "YieldRange":
        if (self.low is None) != (self.high is None):
            raise ValueError("Yield bounds require both low and high, or neither when MISSING")
        if self.low is not None and self.high is not None and self.high < self.low:
            raise ValueError("Yield high must be >= low")
        return self

    def canonical_kg_per_ha(self) -> tuple[Decimal, Decimal] | None:
        if self.low is None or self.high is None:
            return None
        mass_unit, area_unit = self.unit.split("/", 1)
        mass_factor = FACTORS[mass_unit][2]
        area_factor = FACTORS[area_unit][2]
        with localcontext(WORK_CONTEXT):
            return (
                (self.low * mass_factor) / area_factor,
                (self.high * mass_factor) / area_factor,
            )


class CostRange(StrictModel):
    """Reviewed cultivation cost bounds; None means explicitly MISSING."""

    low: Decimal | None = Field(default=None, ge=0)
    high: Decimal | None = Field(default=None, ge=0)
    unit: CostUnit
    year: NonEmpty
    uncertainty: NonEmpty
    citation: CitedSource

    @model_validator(mode="after")
    def ordered(self) -> "CostRange":
        if (self.low is None) != (self.high is None):
            raise ValueError("Cost bounds require both low and high, or neither when MISSING")
        if self.low is not None and self.high is not None and self.high < self.low:
            raise ValueError("Cost high must be >= low")
        return self

    def canonical_paise_per_ha(self) -> tuple[int, int] | None:
        if self.low is None or self.high is None:
            return None
        area_unit = self.unit.split("/", 1)[1]
        area_factor = FACTORS[area_unit][2]
        with localcontext(WORK_CONTEXT):
            low_paise = int(((self.low * Decimal("100")) / area_factor).to_integral_value())
            high_paise = int(((self.high * Decimal("100")) / area_factor).to_integral_value())
            return low_paise, high_paise


class GrowthStage(StrictModel):
    """Phenological stage relative to sowing/transplanting day 0."""

    stage_id: NonEmpty
    name: NonEmpty
    start_day: int = Field(ge=0)
    end_day: int = Field(ge=0)
    kc: Decimal | None = Field(default=None, ge=0, le=Decimal("2.5"))

    @model_validator(mode="after")
    def ordered(self) -> "GrowthStage":
        if self.end_day < self.start_day:
            raise ValueError("GrowthStage end_day must be >= start_day")
        return self


class CropApproval(StrictModel):
    """Fail-closed DRAFT -> REVIEWED -> APPROVED governance gate."""

    status: ProfileStatus
    ai_review: NonEmpty
    approved_by: NonEmpty | None = None
    approved_at: UTCInstant | None = None
    profile_sha256: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")] | None = None

    @model_validator(mode="after")
    def consistent(self) -> "CropApproval":
        has_sig = (
            self.approved_by is not None
            and self.approved_at is not None
            and self.profile_sha256 is not None
        )
        if self.status == "APPROVED" and not has_sig:
            raise ValueError(
                "APPROVED profile requires approved_by, approved_at, and profile_sha256"
            )
        if self.status != "APPROVED" and (
            self.approved_by is not None
            or self.approved_at is not None
            or self.profile_sha256 is not None
        ):
            raise ValueError("DRAFT/REVIEWED profiles must not carry approval signature fields")
        return self


class CropCultivationProfile(StrictModel):
    """Region- and season-bound cultivation profile for one canonical crop."""

    profile_id: CanonicalId
    crop_id: CanonicalId
    region_id: RegionId
    season: SeasonId
    sowing_window: SeasonWindow
    harvest_window: SeasonWindow
    cycle_days_min: int = Field(gt=0, le=3650)
    cycle_days_max: int = Field(gt=0, le=3650)
    stages: tuple[GrowthStage, ...] = ()
    expected_yield: YieldRange | None = None
    cultivation_cost: CostRange | None = None
    farm_measurement_unit: FarmUnit
    market_sale_unit: SaleUnit
    citation: CitedSource
    approval: CropApproval
    note: NonEmpty | None = None

    @model_validator(mode="after")
    def validate_profile(self) -> "CropCultivationProfile":
        if self.cycle_days_max < self.cycle_days_min:
            raise ValueError("cycle_days_max must be >= cycle_days_min")
        prev_end = -1
        for st in self.stages:
            if st.start_day <= prev_end:
                raise ValueError("Growth stages must be strictly non-overlapping and sorted")
            if st.end_day > self.cycle_days_max:
                raise ValueError("Growth stage end_day exceeds cycle_days_max")
            prev_end = st.end_day
        return self

    @property
    def profile_sha256(self) -> str:
        payload = self.model_dump(mode="json", exclude={"approval"})
        return canonical_hash(payload)

    def is_approved_intact(self) -> bool:
        return (
            self.approval.status == "APPROVED"
            and self.approval.profile_sha256 == self.profile_sha256
        )

    def missing_metrics(self) -> tuple[str, ...]:
        missing: list[str] = []
        if not self.stages:
            missing.append("stages")
        if self.expected_yield is None or self.expected_yield.low is None:
            missing.append("expected_yield")
        if self.cultivation_cost is None or self.cultivation_cost.low is None:
            missing.append("cultivation_cost")
        return tuple(missing)

    def expected_harvest_range(self, sowing_date: date) -> tuple[date, date]:
        if not self.sowing_window.contains(sowing_date):
            raise ValueError(
                f"Sowing date {sowing_date} lies outside {self.season} sowing window for {self.profile_id}"
            )
        return (
            sowing_date + timedelta(days=self.cycle_days_min),
            sowing_date + timedelta(days=self.cycle_days_max),
        )


class CropSupportDecision(StrictModel):
    """Typed answer from crop_support queries; never falls back across regions or defaults."""

    crop_id: CanonicalId
    region_id: RegionId
    season: SeasonId
    supported: bool
    reason: SupportReason
    profile_status: ProfileStatus | Literal["MISSING"]
    missing_metrics: tuple[str, ...] = ()
    profile: CropCultivationProfile | None = None


class CropProfileRegistry(StrictModel):
    """Reviewed catalog of crop cultivation profiles validated against crops.yaml."""

    schema_version: Literal["1"]
    profiles: tuple[CropCultivationProfile, ...] = ()

    @model_validator(mode="after")
    def unique_profiles(self) -> "CropProfileRegistry":
        ids = [p.profile_id for p in self.profiles]
        keys = [(p.crop_id, p.region_id, p.season) for p in self.profiles]
        if len(set(ids)) != len(ids) or len(set(keys)) != len(keys):
            raise ValueError("Duplicate profile_id or (crop_id, region_id, season) tuple")
        return self

    def validate_against_catalog(self, catalog: CropCatalog) -> None:
        known = {c.crop_id for c in catalog.crops}
        unknown = [p.crop_id for p in self.profiles if p.crop_id not in known]
        if unknown:
            raise ValueError(f"Profiles reference unknown crops not in crops.yaml: {unknown}")

    def lookup(
        self,
        crop_id: str,
        region_id: str,
        season: SeasonId,
        *,
        catalog: CropCatalog,
        require_approved: bool = True,
    ) -> CropSupportDecision:
        if crop_id not in {c.crop_id for c in catalog.crops}:
            return CropSupportDecision(
                crop_id=crop_id,
                region_id=region_id,
                season=season,
                supported=False,
                reason="UNKNOWN_CROP",
                profile_status="MISSING",
            )
        by_crop = [p for p in self.profiles if p.crop_id == crop_id]
        if not by_crop:
            return CropSupportDecision(
                crop_id=crop_id,
                region_id=region_id,
                season=season,
                supported=False,
                reason="MISSING_PROFILE",
                profile_status="MISSING",
            )
        by_region = [p for p in by_crop if p.region_id == region_id]
        if not by_region:
            return CropSupportDecision(
                crop_id=crop_id,
                region_id=region_id,
                season=season,
                supported=False,
                reason="WRONG_REGION",
                profile_status="MISSING",
            )
        match = next((p for p in by_region if p.season == season), None)
        if match is None:
            return CropSupportDecision(
                crop_id=crop_id,
                region_id=region_id,
                season=season,
                supported=False,
                reason="WRONG_SEASON",
                profile_status="MISSING",
            )
        if require_approved and not match.is_approved_intact():
            return CropSupportDecision(
                crop_id=crop_id,
                region_id=region_id,
                season=season,
                supported=False,
                reason="UNAPPROVED_PROFILE",
                profile_status=match.approval.status,
                missing_metrics=match.missing_metrics(),
                profile=None,
            )
        return CropSupportDecision(
            crop_id=crop_id,
            region_id=region_id,
            season=season,
            supported=True,
            reason="OK",
            profile_status=match.approval.status,
            missing_metrics=match.missing_metrics(),
            profile=match,
        )


def load_crop_profiles(
    profiles_path: Path,
    crops_catalog_path: Path,
) -> tuple[CropProfileRegistry, CropCatalog]:
    catalog = load_crop_catalog(crops_catalog_path)
    raw = yaml.safe_load(profiles_path.read_text(encoding="utf-8"))
    registry = CropProfileRegistry.model_validate(raw, strict=False)
    registry.validate_against_catalog(catalog)
    return registry, catalog
