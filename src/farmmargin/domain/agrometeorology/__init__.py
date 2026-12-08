"""Deterministic agrometeorological calculations (FAO-56 ET0, crop water balance, GDD)."""

from farmmargin.domain.agrometeorology.fao56 import (
    CROP_KC_PROFILES,
    CropKcProfile,
    DailyMetInputs,
    Fao56DailyResult,
    SoilWaterParams,
    WaterBalanceDay,
    analyze_water_balance,
    compute_fao56_daily,
    effective_rainfall_usda_scs,
    growing_degree_days,
    stage_crop_coefficient,
    wind_speed_to_2m,
)

__all__ = [
    "CROP_KC_PROFILES",
    "CropKcProfile",
    "DailyMetInputs",
    "Fao56DailyResult",
    "SoilWaterParams",
    "WaterBalanceDay",
    "analyze_water_balance",
    "compute_fao56_daily",
    "effective_rainfall_usda_scs",
    "growing_degree_days",
    "stage_crop_coefficient",
    "wind_speed_to_2m",
]
