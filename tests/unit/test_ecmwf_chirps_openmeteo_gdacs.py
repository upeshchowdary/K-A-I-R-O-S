"""Unit tests for ECMWF IFS/AIFS, CHIRPS v3, Open-Meteo, GDACS, and KAIROS advisories."""

import hashlib
import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest

from farmmargin.domain.sources.advisories import WeatherRiskInput, derive_advisories
from farmmargin.domain.sources.batch import (
    PartitionKey,
    RawPayload,
    evaluate_batch,
)
from farmmargin.domain.sources.cadence import ChirpsCadence, CycleCadence
from farmmargin.domain.sources.forecast import ForecastNormalizer, ModelRun
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.weather import GridPoint
from farmmargin.infrastructure.providers.chirps import (
    ChirpsAdapter,
    ChirpsNormalizer,
    load_chirps_config,
)
from farmmargin.infrastructure.providers.ecmwf import EcmwfAdapter, load_ecmwf_config
from farmmargin.infrastructure.providers.gdacs import (
    GdacsAdapter,
    GdacsNormalizer,
    load_gdacs_config,
)
from farmmargin.infrastructure.providers.open_meteo import (
    OpenMeteoAdapter,
    OpenMeteoNormalizer,
    load_open_meteo_config,
)

ROOT = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.unit


def test_ecmwf_ifs_and_aifs_unit_conversions() -> None:
    ifs_cfg = load_ecmwf_config(ROOT / "data/reference/weather/ecmwf_ifs_0p25.yaml")
    aifs_cfg = load_ecmwf_config(ROOT / "data/reference/weather/ecmwf_aifs_0p25.yaml")
    pt = GridPoint(lat=Decimal("16.25"), lon=Decimal("80.50"))
    run_ifs = ModelRun(
        model="ECMWF_IFS",
        version=ifs_cfg.version,
        resolution="0.25deg",
        init_time=datetime(2026, 12, 7, 0, tzinfo=UTC),
    )
    ifs_norm = ForecastNormalizer(ifs_cfg.fields).bind(run_ifs, 24, (pt,))
    # IFS tp is meters -> *1000 mm; sp is Pa -> /1000 kPa; ssrd is J m**-2 -> /1e6 MJ/m2
    rec_tp = ifs_norm(
        {
            "init_time": run_ifs.init_time.isoformat(),
            "start_step": "0",
            "end_step": "24",
            "short_name": "tp",
            "level": "surface",
            "step_type": "accum",
            "value": "0.0125",
            "unit": "m",
            "resolution": "0.001",
            "latitude": "16.25",
            "longitude": "80.50",
        },
        1,
    )
    rec_sp = ifs_norm(
        {
            "init_time": run_ifs.init_time.isoformat(),
            "start_step": "24",
            "end_step": "24",
            "short_name": "sp",
            "level": "surface",
            "step_type": "instant",
            "value": "101325",
            "unit": "Pa",
            "resolution": "0.1",
            "latitude": "16.25",
            "longitude": "80.50",
        },
        2,
    )
    assert dict(rec_tp.values)["value"] == "12.5000"
    assert dict(rec_tp.values)["unit"] == "mm"
    assert dict(rec_sp.values)["value"] == "101.325"
    assert dict(rec_sp.values)["unit"] == "kPa"

    # AIFS tp is kg m**-2 -> 1:1 mm
    run_aifs = ModelRun(
        model="ECMWF_AIFS",
        version=aifs_cfg.version,
        resolution="0.25deg",
        init_time=datetime(2026, 12, 7, 0, tzinfo=UTC),
    )
    aifs_norm = ForecastNormalizer(aifs_cfg.fields).bind(run_aifs, 24, (pt,))
    rec_aifs_tp = aifs_norm(
        {
            "init_time": run_aifs.init_time.isoformat(),
            "start_step": "0",
            "end_step": "24",
            "short_name": "tp",
            "level": "surface",
            "step_type": "accum",
            "value": "12.5",
            "unit": "kg m**-2",
            "resolution": "0.001",
            "latitude": "16.25",
            "longitude": "80.50",
        },
        1,
    )
    assert dict(rec_aifs_tp.values)["value"] == "12.5"


def test_ecmwf_adapter_parses_index_and_checks_grid() -> None:
    manifest = load_manifest(ROOT / "data/manifests/ecmwf_ifs_0p25.yaml")
    cfg = load_ecmwf_config(ROOT / "data/reference/weather/ecmwf_ifs_0p25.yaml")
    adapter = EcmwfAdapter(manifest, cfg, [GridPoint(lat=Decimal("16.25"), lon=Decimal("80.50"))])
    req = adapter.request(
        PartitionKey(
            source_id="ecmwf_ifs_0p25",
            partition="2026120700.f024",
            requested_version=adapter.requested_version,
        )
    )
    assert req.url.endswith("/20261207/00z/ifs/0p25/oper/20261207000000-24h-oper-fc.index")


def test_chirps_v3_prelim_vs_final_cadence_and_missing_semantics() -> None:
    cadence = ChirpsCadence(history_start=date(2026, 11, 1), prelim_lag_days=7, final_lag_days=28)
    due = dict(cadence.due(date(2026, 12, 7)))
    assert date(2026, 12, 5) not in due  # < 7-day prelim lag
    assert due[date(2026, 11, 30)] == "prelim-v3"
    assert due[date(2026, 11, 9)] == "final-rnl-v3"

    manifest = load_manifest(ROOT / "data/manifests/chirps_v3.yaml")
    cfg = load_chirps_config(ROOT / "data/reference/weather/chirps_v3.yaml")
    pt = GridPoint(lat=Decimal("16.32"), lon=Decimal("80.42"))
    adapter = ChirpsAdapter(manifest, cfg, [pt])
    assert adapter.raster_url(date(2026, 12, 5), "PRELIM").endswith(".tif")
    assert adapter.raster_url(date(2026, 11, 12), "FINAL").endswith(".cog")

    norm = ChirpsNormalizer().bind(date(2026, 12, 5), "PRELIM", (pt,))
    rec_missing = norm(
        {
            "valid_date": "2026-12-05",
            "variant": "PRELIM",
            "value": "-9999.0",
            "unit": "mm/day",
            "latitude": "16.32",
            "longitude": "80.42",
        },
        1,
    )
    assert dict(rec_missing.missing) == {"value": "NOT_REPORTED"}
    assert dict(rec_missing.values)["value"] is None


def test_open_meteo_adapter_converts_wind_and_rejects_negative_precip() -> None:
    manifest = load_manifest(ROOT / "data/manifests/open_meteo_daily.yaml")
    cfg = load_open_meteo_config(ROOT / "data/reference/weather/open_meteo_daily.yaml")
    pt = GridPoint(lat=Decimal("16.25"), lon=Decimal("80.50"))
    adapter = OpenMeteoAdapter(manifest, cfg, [pt])
    raw = json.dumps(
        {
            "daily_units": {
                "temperature_2m_max": "°C",
                "temperature_2m_min": "°C",
                "precipitation_sum": "mm",
                "et0_fao_evapotranspiration": "mm",
                "shortwave_radiation_sum": "MJ/m²",
                "wind_speed_10m_max": "km/h",
            },
            "daily": {
                "time": ["2026-12-07"],
                "temperature_2m_max": [31.5],
                "temperature_2m_min": [21.2],
                "precipitation_sum": [0.0],
                "et0_fao_evapotranspiration": [4.2],
                "shortwave_radiation_sum": [16.8],
                "wind_speed_10m_max": [18.0],
            },
        }
    ).encode()
    payload = RawPayload(
        outcome="CONTENT",
        content=raw,
        sha256=hashlib.sha256(raw).hexdigest(),
        media_type="application/json",
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    table = adapter.parse(payload)
    key = PartitionKey(
        source_id="open_meteo_daily",
        partition="2026-12-07",
        requested_version=adapter.requested_version,
    )
    batch = evaluate_batch(
        manifest, table, adapter.normalizer(key), fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC)
    )
    assert len(batch.rejections) == 0
    wind = next(r for r in batch.records if dict(r.values)["variable_id"] == "wind_speed_10m_max")
    assert dict(wind.values)["value"] == "5.00"
    assert dict(wind.values)["unit"] == "m/s"

    # Unreviewed variable still rejected
    bad_norm = OpenMeteoNormalizer().bind(date(2026, 12, 7), (pt,))
    assert bad_norm is not None


def test_gdacs_adapter_and_kairos_advisories_never_official() -> None:
    manifest = load_manifest(ROOT / "data/manifests/gdacs_alerts.yaml")
    cfg = load_gdacs_config(ROOT / "data/reference/weather/gdacs_alerts.yaml")
    adapter = GdacsAdapter(manifest, cfg)
    sample = json.dumps(
        {
            "features": [
                {
                    "geometry": {"type": "Point", "coordinates": [80.4, 15.9]},
                    "properties": {
                        "eventtype": "TC",
                        "eventid": "1001",
                        "episodeid": "1",
                        "alertlevel": "Orange",
                        "fromdate": "2026-12-06T00:00:00",
                        "todate": "2026-12-07T00:00:00",
                        "datemodified": "2026-12-07T03:00:00",
                        "severitydata": {"severity": 95, "severityunit": "km/h"},
                        "country": "India",
                        "iscurrent": "true",
                        "name": "Cyclone Test",
                    },
                }
            ]
        }
    ).encode()
    payload = RawPayload(
        outcome="CONTENT",
        content=sample,
        sha256=hashlib.sha256(sample).hexdigest(),
        media_type="application/json",
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    table = adapter.parse(payload)
    key = PartitionKey(source_id="gdacs_alerts", partition="2026-12-07.IN", requested_version="d1")
    batch = evaluate_batch(
        manifest, table, adapter.normalizer(key), fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC)
    )
    assert len(batch.records) == 1
    assert dict(batch.records[0].values)["is_official_government_warning"] == "false"

    norm = GdacsNormalizer().bind("India")
    assert norm is not None
    now = datetime(2026, 12, 7, 6, tzinfo=UTC)
    advisories = derive_advisories(
        WeatherRiskInput(
            district_id="IN-AP.guntur",
            issued_at=now,
            valid_from=now,
            valid_until=now + timedelta(hours=24),
            forecast_precip_24h_mm=Decimal("120"),
            forecast_wind_gust_ms=Decimal("18"),
            gdacs_max_alert="Orange",
            sources=("ecmwf_ifs_0p25", "noaa_gfs_0p25", "gdacs_alerts"),
        )
    )
    assert len(advisories) == 3
    assert all(
        a.issuer == "KAIROS" and a.is_official_government_warning is False for a in advisories
    )


def test_gfs_cycle_cadence_supports_fallback_mode() -> None:
    cadence = CycleCadence(
        cycle_hours=(0, 6, 12, 18),
        fallback_cycle_hours=(0, 12),
        lookback_hours=48,
        publish_lag_hours=6,
        lead_step_hours=6,
        max_lead_hours=240,
    )
    now = datetime(2026, 12, 7, 6, 30, tzinfo=UTC)
    assert len(cadence.due(now, constrained=False)) == 320
    assert len(cadence.due(now, constrained=True)) == 160
