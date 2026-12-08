"""FAO-56 Penman-Monteith reference ET0, crop ETc, soil water balance, GDD, and stress (pure domain).

Implements Allen et al. (1998) FAO Irrigation and Drainage Paper No. 56 deterministically:
- Standardizes temperature (degC), precipitation (mm), surface pressure (kPa), solar radiation
  (MJ/m2/day), and wind speed at height z to standard 2 m (m/s) via Eq. 47.
- Computes reference evapotranspiration ET0 via Eq. 6 (daily time step, G = 0).
- Computes crop coefficient Kc and growth stage across L_ini / L_dev / L_mid / L_late, ETc = Kc * ET0,
  effective rainfall (USDA SCS method), climatic water balance (P - ET0), root-zone soil water
  balance (TAW, RAW, water stress factor Ks, deep percolation, estimated net irrigation requirement),
  and horizontal-cutoff Growing Degree Days (GDD).
- Pure physics/agronomy only; strictly separated from LLM explanation generation and never markets
  uncalibrated soil-bucket/water-balance outputs as farm-level yield predictions.
"""

import math
from collections.abc import Sequence
from datetime import date
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.numeric import StrictModel

GrowthStage = Literal["INITIAL", "DEVELOPMENT", "MID_SEASON", "LATE_SEASON"]
WaterStressLevel = Literal[
    "WATER_SURPLUS", "OPTIMAL", "MILD_STRESS", "MODERATE_STRESS", "SEVERE_STRESS"
]
ObservationRegime = Literal["HISTORICAL", "FORECAST"]

_ALBEDO = 0.23
_STEFAN_BOLTZMANN_MJ = 4.903e-9  # MJ K^-4 m^-2 day^-1
_GSC_MJ = 0.0820  # MJ m^-2 min^-1 (solar constant)


class CropKcProfile(StrictModel):
    """Documented FAO-56 Table 11/12 & ICAR crop coefficient profile."""

    crop_id: str
    kc_ini: float = Field(gt=0, le=2.0)
    kc_mid: float = Field(gt=0, le=2.0)
    kc_end: float = Field(gt=0, le=2.0)
    l_ini_days: int = Field(ge=1)
    l_dev_days: int = Field(ge=1)
    l_mid_days: int = Field(ge=1)
    l_late_days: int = Field(ge=1)
    depletion_fraction_p: float = Field(gt=0, le=0.9)
    root_depth_min_m: float = Field(gt=0, le=3.0)
    root_depth_max_m: float = Field(gt=0, le=5.0)
    t_base_c: float = Field(ge=-5, le=25)
    t_upper_c: float = Field(gt=10, le=50)
    provenance: str

    @model_validator(mode="after")
    def valid_ranges(self) -> "CropKcProfile":
        if self.root_depth_max_m < self.root_depth_min_m:
            raise ValueError("root_depth_max_m must be >= root_depth_min_m")
        if self.t_upper_c <= self.t_base_c:
            raise ValueError("t_upper_c must exceed t_base_c")
        return self


# Documented FAO-56 Table 11/12 parameters for key Andhra Pradesh pilot crops.
CROP_KC_PROFILES: dict[str, CropKcProfile] = {
    "paddy": CropKcProfile(
        crop_id="paddy",
        kc_ini=1.05,
        kc_mid=1.20,
        kc_end=0.90,
        l_ini_days=30,
        l_dev_days=30,
        l_mid_days=60,
        l_late_days=30,
        depletion_fraction_p=0.20,
        root_depth_min_m=0.20,
        root_depth_max_m=0.60,
        t_base_c=10.0,
        t_upper_c=35.0,
        provenance="FAO-56 Table 11/12 Rice (paddy) transplanted/ponded reference parameters",
    ),
    "cotton": CropKcProfile(
        crop_id="cotton",
        kc_ini=0.35,
        kc_mid=1.15,
        kc_end=0.70,
        l_ini_days=30,
        l_dev_days=50,
        l_mid_days=60,
        l_late_days=45,
        depletion_fraction_p=0.65,
        root_depth_min_m=0.25,
        root_depth_max_m=1.40,
        t_base_c=12.0,
        t_upper_c=38.0,
        provenance="FAO-56 Table 11/12 Cotton baseline seasonal parameters",
    ),
    "chillies": CropKcProfile(
        crop_id="chillies",
        kc_ini=0.60,
        kc_mid=1.05,
        kc_end=0.90,
        l_ini_days=30,
        l_dev_days=35,
        l_mid_days=40,
        l_late_days=20,
        depletion_fraction_p=0.30,
        root_depth_min_m=0.20,
        root_depth_max_m=0.80,
        t_base_c=10.0,
        t_upper_c=35.0,
        provenance="FAO-56 Table 11/12 Sweet/chilli pepper (Capsicum) baseline parameters",
    ),
    "maize": CropKcProfile(
        crop_id="maize",
        kc_ini=0.30,
        kc_mid=1.20,
        kc_end=0.35,
        l_ini_days=20,
        l_dev_days=35,
        l_mid_days=40,
        l_late_days=30,
        depletion_fraction_p=0.55,
        root_depth_min_m=0.20,
        root_depth_max_m=1.20,
        t_base_c=10.0,
        t_upper_c=34.0,
        provenance="FAO-56 Table 11/12 Grain maize baseline parameters",
    ),
    "groundnut": CropKcProfile(
        crop_id="groundnut",
        kc_ini=0.40,
        kc_mid=1.15,
        kc_end=0.60,
        l_ini_days=25,
        l_dev_days=35,
        l_mid_days=45,
        l_late_days=25,
        depletion_fraction_p=0.50,
        root_depth_min_m=0.20,
        root_depth_max_m=0.80,
        t_base_c=13.0,
        t_upper_c=36.0,
        provenance="FAO-56 Table 11/12 Groundnut (peanut) baseline parameters",
    ),
}


def wind_speed_to_2m(speed_ms: float, height_m: float = 2.0) -> float:
    """Adjust wind speed measured at height z >= 1.5 m to standard 2 m height (FAO-56 Eq. 47)."""
    if speed_ms < 0:
        raise ValueError("Wind speed cannot be negative")
    if height_m <= 1.0:
        raise ValueError("Anemometer height must exceed 1.0 m")
    if abs(height_m - 2.0) < 1e-9:
        return speed_ms
    return speed_ms * (4.87 / math.log(67.8 * height_m - 5.42))


def radiation_w_m2_to_mj_m2_day(w_m2: float) -> float:
    """Convert mean daily downward shortwave flux W/m2 into MJ/m2/day."""
    if w_m2 < 0:
        raise ValueError("Solar radiation cannot be negative")
    return w_m2 * 0.0864


def pressure_pa_to_kpa(pressure_pa: float) -> float:
    """Convert surface pressure from Pa to kPa."""
    if pressure_pa <= 0:
        raise ValueError("Atmospheric pressure must be positive")
    return pressure_pa / 1000.0


def pressure_from_elevation_kpa(elevation_m: float) -> float:
    """Estimate atmospheric pressure (kPa) from elevation (m) via FAO-56 Eq. 7."""
    return float(101.3 * ((293.0 - 0.0065 * elevation_m) / 293.0) ** 5.26)


def saturation_vapor_pressure(temp_c: float) -> float:
    """Saturation vapor pressure e0(T) in kPa (FAO-56 Eq. 11)."""
    return 0.6108 * math.exp((17.27 * temp_c) / (temp_c + 237.3))


def slope_vapor_pressure_curve(temp_mean_c: float) -> float:
    """Slope of saturation vapor pressure curve Delta in kPa/degC (FAO-56 Eq. 13)."""
    es = saturation_vapor_pressure(temp_mean_c)
    return 4098.0 * es / ((temp_mean_c + 237.3) ** 2)


def psychrometric_constant(pressure_kpa: float) -> float:
    """Psychrometric constant gamma in kPa/degC (FAO-56 Eq. 8)."""
    if pressure_kpa <= 0:
        raise ValueError("Surface pressure must be positive")
    return 0.000665 * pressure_kpa


def extraterrestrial_radiation_mj_m2_day(day: date, latitude_deg: float) -> float:
    """Daily extraterrestrial solar radiation Ra (MJ/m2/day, FAO-56 Eqs. 21-25)."""
    j = day.timetuple().tm_yday
    lat_rad = math.radians(latitude_deg)
    dr = 1.0 + 0.033 * math.cos(2.0 * math.pi * j / 365.0)
    decl = 0.409 * math.sin(2.0 * math.pi * j / 365.0 - 1.39)
    tan_prod = max(-0.999999, min(0.999999, -math.tan(lat_rad) * math.tan(decl)))
    ws = math.acos(tan_prod)
    return (
        (24.0 * 60.0 / math.pi)
        * _GSC_MJ
        * dr
        * (
            ws * math.sin(lat_rad) * math.sin(decl)
            + math.cos(lat_rad) * math.cos(decl) * math.sin(ws)
        )
    )


def effective_rainfall_usda_scs(precip_mm: float) -> float:
    """Estimate effective rainfall (mm) capturing storm interception and runoff losses."""
    if precip_mm < 0:
        raise ValueError("Precipitation cannot be negative")
    if precip_mm == 0:
        return 0.0
    if precip_mm <= 25.0:
        eff = precip_mm * (125.0 - 0.2 * precip_mm) / 125.0
    elif precip_mm <= 100.0:
        eff = precip_mm * (1.0 - 0.002 * precip_mm)
    else:
        eff = 80.0 + 0.55 * (precip_mm - 100.0)
    return max(0.0, min(precip_mm, eff))


def growing_degree_days(
    t_max_c: float, t_min_c: float, t_base_c: float, t_upper_c: float | None = None
) -> float:
    """Horizontal-cutoff Growing Degree Days (degC-days)."""
    if t_max_c < t_min_c:
        raise ValueError("t_max_c must be >= t_min_c")
    tmax_adj = min(t_max_c, t_upper_c) if t_upper_c is not None else t_max_c
    tmin_adj = max(t_min_c, t_base_c)
    tmax_adj = max(tmax_adj, t_base_c)
    return max(0.0, ((tmax_adj + tmin_adj) / 2.0) - t_base_c)


def stage_crop_coefficient(
    days_after_sowing: int, crop: CropKcProfile
) -> tuple[GrowthStage, float]:
    """Deterministic FAO-56 segmented single Kc curve and phenological stage indicator."""
    if days_after_sowing < 0:
        raise ValueError("days_after_sowing cannot be negative")
    d1 = crop.l_ini_days
    d2 = d1 + crop.l_dev_days
    d3 = d2 + crop.l_mid_days
    d4 = d3 + crop.l_late_days
    if days_after_sowing <= d1:
        return "INITIAL", crop.kc_ini
    if days_after_sowing <= d2:
        frac = (days_after_sowing - d1) / crop.l_dev_days
        return "DEVELOPMENT", crop.kc_ini + frac * (crop.kc_mid - crop.kc_ini)
    if days_after_sowing <= d3:
        return "MID_SEASON", crop.kc_mid
    if days_after_sowing <= d4:
        frac = (days_after_sowing - d3) / crop.l_late_days
        return "LATE_SEASON", crop.kc_mid + frac * (crop.kc_end - crop.kc_mid)
    return "LATE_SEASON", crop.kc_end


class DailyMetInputs(StrictModel):
    """Normalized meteorological inputs for a single daily FAO-56 computation."""

    valid_date: date
    regime: ObservationRegime = "HISTORICAL"
    latitude_deg: float = Field(ge=-66.5, le=66.5)
    elevation_m: float = Field(default=50.0, ge=-100.0, le=6000.0)
    t_max_c: float = Field(ge=-60.0, le=60.0)
    t_min_c: float = Field(ge=-60.0, le=60.0)
    solar_radiation_mj_m2_day: float = Field(ge=0.0, le=45.0)
    precip_mm: float = Field(default=0.0, ge=0.0, le=1500.0)
    wind_speed_ms: float = Field(ge=0.0, le=100.0)
    wind_height_m: float = Field(default=2.0, gt=1.0, le=100.0)
    rh_mean_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    rh_max_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    rh_min_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    t_dew_c: float | None = Field(default=None, ge=-60.0, le=60.0)
    surface_pressure_kpa: float | None = Field(default=None, gt=20.0, le=115.0)
    sources: tuple[str, ...] = ("nasa_power_daily",)

    @model_validator(mode="after")
    def check_temps_and_humidity(self) -> "DailyMetInputs":
        if self.t_max_c < self.t_min_c:
            raise ValueError("t_max_c must be >= t_min_c")
        has_humidity = (
            self.t_dew_c is not None
            or self.rh_mean_pct is not None
            or (self.rh_min_pct is not None and self.rh_max_pct is not None)
        )
        if not has_humidity:
            raise ValueError("Provide t_dew_c, rh_mean_pct, or both rh_min_pct and rh_max_pct")
        return self


class Fao56DailyResult(StrictModel):
    valid_date: date
    regime: ObservationRegime
    et0_mm_day: float
    wind_2m_ms: float
    es_kpa: float
    ea_kpa: float
    vpd_kpa: float
    ra_mj_m2_day: float
    rn_mj_m2_day: float
    effective_precip_mm: float
    climatic_water_balance_mm: float  # precip - ET0
    sources: tuple[str, ...]


def _actual_vapor_pressure(inp: DailyMetInputs) -> float:
    if inp.t_dew_c is not None:
        return saturation_vapor_pressure(inp.t_dew_c)
    e_tmin = saturation_vapor_pressure(inp.t_min_c)
    e_tmax = saturation_vapor_pressure(inp.t_max_c)
    if inp.rh_min_pct is not None and inp.rh_max_pct is not None:
        return (e_tmin * (inp.rh_max_pct / 100.0) + e_tmax * (inp.rh_min_pct / 100.0)) / 2.0
    assert inp.rh_mean_pct is not None
    es = (e_tmin + e_tmax) / 2.0
    return (inp.rh_mean_pct / 100.0) * es


def compute_fao56_daily(inp: DailyMetInputs) -> Fao56DailyResult:
    """Compute FAO-56 Penman-Monteith daily reference evapotranspiration ET0 (mm/day)."""
    t_mean = (inp.t_max_c + inp.t_min_c) / 2.0
    p_kpa = (
        inp.surface_pressure_kpa
        if inp.surface_pressure_kpa is not None
        else pressure_from_elevation_kpa(inp.elevation_m)
    )
    u2 = wind_speed_to_2m(inp.wind_speed_ms, inp.wind_height_m)
    es = (saturation_vapor_pressure(inp.t_max_c) + saturation_vapor_pressure(inp.t_min_c)) / 2.0
    ea = min(es, _actual_vapor_pressure(inp))
    delta = slope_vapor_pressure_curve(t_mean)
    gamma = psychrometric_constant(p_kpa)

    ra = extraterrestrial_radiation_mj_m2_day(inp.valid_date, inp.latitude_deg)
    rso = max(0.01, (0.75 + 2.0e-5 * inp.elevation_m) * ra)
    rs = (
        min(inp.solar_radiation_mj_m2_day, rso)
        if inp.solar_radiation_mj_m2_day > rso * 1.15
        else inp.solar_radiation_mj_m2_day
    )
    rns = (1.0 - _ALBEDO) * rs
    rs_rso = max(0.3, min(1.0, rs / rso))
    tmax_k4 = (inp.t_max_c + 273.16) ** 4
    tmin_k4 = (inp.t_min_c + 273.16) ** 4
    rnl = (
        _STEFAN_BOLTZMANN_MJ
        * ((tmax_k4 + tmin_k4) / 2.0)
        * (0.34 - 0.14 * math.sqrt(max(0.0, ea)))
        * (1.35 * rs_rso - 0.35)
    )
    rn = rns - rnl
    g_flux = 0.0  # FAO-56 Eq. 42: daily soil heat flux G ≈ 0

    num = 0.408 * delta * (rn - g_flux) + gamma * (900.0 / (t_mean + 273.0)) * u2 * (es - ea)
    den = delta + gamma * (1.0 + 0.34 * u2)
    et0 = max(0.0, num / den)
    p_eff = effective_rainfall_usda_scs(inp.precip_mm)

    return Fao56DailyResult(
        valid_date=inp.valid_date,
        regime=inp.regime,
        et0_mm_day=round(et0, 4),
        wind_2m_ms=round(u2, 4),
        es_kpa=round(es, 4),
        ea_kpa=round(ea, 4),
        vpd_kpa=round(max(0.0, es - ea), 4),
        ra_mj_m2_day=round(ra, 4),
        rn_mj_m2_day=round(rn, 4),
        effective_precip_mm=round(p_eff, 3),
        climatic_water_balance_mm=round(inp.precip_mm - et0, 4),
        sources=inp.sources,
    )


class SoilWaterParams(StrictModel):
    """Available water holding capacity parameters (mm water / m soil depth)."""

    fc_vol: float = Field(gt=0.05, le=0.70)  # field capacity m3/m3
    wp_vol: float = Field(ge=0.01, le=0.50)  # wilting point m3/m3
    initial_depletion_fraction: float = Field(default=0.25, ge=0.0, le=1.0)

    @model_validator(mode="after")
    def fc_above_wp(self) -> "SoilWaterParams":
        if self.fc_vol <= self.wp_vol:
            raise ValueError("Field capacity must exceed wilting point")
        return self


class WaterBalanceDay(StrictModel):
    valid_date: date
    regime: ObservationRegime
    days_after_sowing: int
    growth_stage: GrowthStage
    kc: float
    et0_mm: float
    etc_mm: float
    effective_precip_mm: float
    taw_mm: float
    raw_mm: float
    depletion_mm: float
    ks: float
    etc_adj_mm: float
    deep_percolation_mm: float
    estimated_irrigation_req_mm: float
    climatic_water_balance_mm: float
    gdd_daily: float
    gdd_cumulative: float
    stress_indicator: WaterStressLevel
    sources: tuple[str, ...]


def _stress_level(
    depletion: float, raw_mm: float, taw_mm: float, deep_perc: float
) -> WaterStressLevel:
    if deep_perc > 15.0:
        return "WATER_SURPLUS"
    if depletion <= raw_mm * 0.7:
        return "OPTIMAL"
    if depletion <= raw_mm:
        return "MILD_STRESS"
    if depletion <= raw_mm + 0.5 * (taw_mm - raw_mm):
        return "MODERATE_STRESS"
    return "SEVERE_STRESS"


def analyze_water_balance(
    days: Sequence[DailyMetInputs],
    sowing_date: date,
    crop: CropKcProfile,
    soil: SoilWaterParams,
    applied_irrigation_mm: Sequence[float] | None = None,
) -> tuple[WaterBalanceDay, ...]:
    """Run deterministic daily FAO-56 root-zone soil water balance over historical + forecast days.

    Outputs crop ETc, soil moisture depletion, water stress factor Ks, estimated net irrigation
    needed to restore root zone to RAW, GDD accumulation, and water stress state. Never reports
    uncalibrated soil-bucket results as yield predictions.
    """
    if applied_irrigation_mm is not None and len(applied_irrigation_mm) != len(days):
        raise ValueError("applied_irrigation_mm length must match days")

    awc_mm_per_m = 1000.0 * (soil.fc_vol - soil.wp_vol)
    taw_init = awc_mm_per_m * crop.root_depth_min_m
    dr = soil.initial_depletion_fraction * taw_init
    cum_gdd = 0.0
    out: list[WaterBalanceDay] = []

    for idx, met in enumerate(days):
        das = max(0, (met.valid_date - sowing_date).days)
        stage, kc = stage_crop_coefficient(das, crop)
        grow_span = crop.l_ini_days + crop.l_dev_days
        root_frac = min(1.0, das / max(1, grow_span))
        root_m = crop.root_depth_min_m + root_frac * (crop.root_depth_max_m - crop.root_depth_min_m)
        taw = awc_mm_per_m * root_m
        raw_lim = crop.depletion_fraction_p * taw
        dr = min(dr, taw)

        et0_res = compute_fao56_daily(met)
        etc = kc * et0_res.et0_mm_day
        ks = 1.0 if dr <= raw_lim else max(0.0, (taw - dr) / max(1e-6, taw - raw_lim))
        etc_adj = ks * etc
        irrig = applied_irrigation_mm[idx] if applied_irrigation_mm is not None else 0.0
        # Daily root-zone bucket infiltrates storm rain up to surface runoff threshold (never double-deducts DP)
        infiltration = min(
            met.precip_mm,
            et0_res.effective_precip_mm
            + 0.5 * max(0.0, met.precip_mm - et0_res.effective_precip_mm),
        )
        water_in = infiltration + irrig
        dr_end = dr - water_in + etc_adj
        dp = max(0.0, -dr_end)
        dr = max(0.0, min(taw, dr_end))
        irrig_need = max(0.0, dr - raw_lim)

        gdd_day = growing_degree_days(met.t_max_c, met.t_min_c, crop.t_base_c, crop.t_upper_c)
        cum_gdd += gdd_day
        out.append(
            WaterBalanceDay(
                valid_date=met.valid_date,
                regime=met.regime,
                days_after_sowing=das,
                growth_stage=stage,
                kc=round(kc, 3),
                et0_mm=et0_res.et0_mm_day,
                etc_mm=round(etc, 4),
                effective_precip_mm=et0_res.effective_precip_mm,
                taw_mm=round(taw, 2),
                raw_mm=round(raw_lim, 2),
                depletion_mm=round(dr, 2),
                ks=round(ks, 3),
                etc_adj_mm=round(etc_adj, 4),
                deep_percolation_mm=round(dp, 2),
                estimated_irrigation_req_mm=round(irrig_need, 2),
                climatic_water_balance_mm=et0_res.climatic_water_balance_mm,
                gdd_daily=round(gdd_day, 2),
                gdd_cumulative=round(cum_gdd, 2),
                stress_indicator=_stress_level(dr, raw_lim, taw, dp),
                sources=met.sources,
            )
        )
    return tuple(out)
