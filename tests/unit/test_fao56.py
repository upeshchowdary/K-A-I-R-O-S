"""Unit and property tests for deterministic FAO-56 ET0 and root-zone water balance."""

from datetime import date, timedelta

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from farmmargin.domain.agrometeorology.fao56 import (
    CROP_KC_PROFILES,
    DailyMetInputs,
    SoilWaterParams,
    analyze_water_balance,
    compute_fao56_daily,
    effective_rainfall_usda_scs,
    growing_degree_days,
    pressure_pa_to_kpa,
    radiation_w_m2_to_mj_m2_day,
    stage_crop_coefficient,
    wind_speed_to_2m,
)


@pytest.mark.unit
def test_fao56_unit_conversions_and_wind_height() -> None:
    assert radiation_w_m2_to_mj_m2_day(200.0) == pytest.approx(17.28)
    assert pressure_pa_to_kpa(101325.0) == pytest.approx(101.325)
    # 10m wind converted to 2m should scale by ~0.748
    u2 = wind_speed_to_2m(4.0, height_m=10.0)
    assert u2 == pytest.approx(4.0 * 0.74787, rel=1e-3)
    assert wind_speed_to_2m(3.2, height_m=2.0) == pytest.approx(3.2)
    with pytest.raises(ValueError):
        wind_speed_to_2m(-1.0, height_m=2.0)


@pytest.mark.unit
def test_fao56_daily_reference_et0_worked_magnitude() -> None:
    # FAO-56 Example 18 / typical humid coastal Andhra rabi day:
    inp = DailyMetInputs(
        valid_date=date(2026, 2, 15),
        regime="HISTORICAL",
        latitude_deg=16.31,
        elevation_m=30.0,
        t_max_c=31.5,
        t_min_c=20.0,
        solar_radiation_mj_m2_day=18.5,
        precip_mm=0.0,
        wind_speed_ms=2.2,
        wind_height_m=2.0,
        rh_mean_pct=65.0,
        surface_pressure_kpa=101.0,
        sources=("nasa_power_daily",),
    )
    res = compute_fao56_daily(inp)
    assert 3.5 <= res.et0_mm_day <= 5.5
    assert res.vpd_kpa > 0
    assert res.effective_precip_mm == 0.0
    assert res.climatic_water_balance_mm == pytest.approx(-res.et0_mm_day, abs=1e-4)


@pytest.mark.unit
def test_crop_kc_stages_gdd_and_soil_water_balance() -> None:
    paddy = CROP_KC_PROFILES["paddy"]
    assert stage_crop_coefficient(10, paddy) == ("INITIAL", paddy.kc_ini)
    stage_dev, kc_dev = stage_crop_coefficient(45, paddy)
    assert stage_dev == "DEVELOPMENT" and paddy.kc_ini < kc_dev < paddy.kc_mid
    assert stage_crop_coefficient(70, paddy) == ("MID_SEASON", paddy.kc_mid)
    assert stage_crop_coefficient(160, paddy) == ("LATE_SEASON", paddy.kc_end)

    # GDD horizontal cutoff caps Tmax at t_upper_c
    g1 = growing_degree_days(42.0, 24.0, t_base_c=10.0, t_upper_c=35.0)
    g2 = growing_degree_days(35.0, 24.0, t_base_c=10.0, t_upper_c=35.0)
    assert g1 == pytest.approx(g2)

    sowing = date(2026, 7, 1)
    # 10 dry days (5 historical + 5 forecast) followed by heavy rain event
    days = []
    for i in range(11):
        d = sowing + timedelta(days=35 + i)
        days.append(
            DailyMetInputs(
                valid_date=d,
                regime="HISTORICAL" if i < 5 else "FORECAST",
                latitude_deg=16.31,
                t_max_c=34.0,
                t_min_c=25.0,
                solar_radiation_mj_m2_day=20.0,
                precip_mm=0.0 if i < 10 else 120.0,
                wind_speed_ms=2.8,
                wind_height_m=10.0,
                rh_mean_pct=55.0,
                sources=("nasa_power_daily",) if i < 5 else ("ecmwf_ifs_0p25",),
            )
        )
    wb = analyze_water_balance(
        days,
        sowing_date=sowing,
        crop=paddy,
        soil=SoilWaterParams(fc_vol=0.38, wp_vol=0.18, initial_depletion_fraction=0.5),
    )
    assert len(wb) == 11
    assert wb[0].regime == "HISTORICAL" and wb[6].regime == "FORECAST"
    assert wb[9].estimated_irrigation_req_mm > 0
    assert wb[9].ks < 1.0  # depleted beyond RAW for paddy (p=0.20)
    assert wb[10].deep_percolation_mm > 0
    assert wb[10].gdd_cumulative > wb[9].gdd_cumulative


@pytest.mark.property
@given(
    tmax=st.floats(min_value=15.0, max_value=48.0, allow_nan=False, allow_infinity=False),
    trange=st.floats(min_value=1.0, max_value=20.0, allow_nan=False, allow_infinity=False),
    rs=st.floats(min_value=1.0, max_value=32.0, allow_nan=False, allow_infinity=False),
    rh=st.floats(min_value=10.0, max_value=99.0, allow_nan=False, allow_infinity=False),
    wind=st.floats(min_value=0.0, max_value=15.0, allow_nan=False, allow_infinity=False),
    precip=st.floats(min_value=0.0, max_value=250.0, allow_nan=False, allow_infinity=False),
)
@settings(max_examples=50)
def test_fao56_invariants(
    tmax: float, trange: float, rs: float, rh: float, wind: float, precip: float
) -> None:
    inp = DailyMetInputs(
        valid_date=date(2026, 8, 10),
        latitude_deg=16.3,
        t_max_c=tmax,
        t_min_c=tmax - trange,
        solar_radiation_mj_m2_day=rs,
        precip_mm=precip,
        wind_speed_ms=wind,
        wind_height_m=10.0,
        rh_mean_pct=rh,
    )
    res = compute_fao56_daily(inp)
    pe = effective_rainfall_usda_scs(precip)
    assert res.et0_mm_day >= 0.0
    assert res.vpd_kpa >= 0.0
    assert 0.0 <= pe <= precip + 1e-9
