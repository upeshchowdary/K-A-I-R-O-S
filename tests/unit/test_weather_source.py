"""Weather covariates: LST days, fill values, unit drift, accumulation and warning expiry."""

import hashlib
import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError
from tests.source_fixtures import HOST, T0, manifest

from farmmargin.domain.sources.batch import (
    ParsedTable,
    PartitionKey,
    RawPayload,
    SourceFetchError,
    evaluate_batch,
)
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.weather import (
    GridPoint,
    WeatherRiskAdvisory,
    WeatherVariable,
    accumulate,
    lst_day_start_utc,
)
from farmmargin.infrastructure.providers.nasa_power import (
    COLUMNS,
    NasaPowerAdapter,
    PowerRequestConfig,
)

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]
RAIN = WeatherVariable(source_name="PRECTOTCORR", source_unit="mm/day",
                       variable_id="precipitation", unit="mm/day", aggregation="DAILY_TOTAL")  # fmt: skip
TMAX = WeatherVariable(source_name="T2M_MAX", source_unit="C", variable_id="air_temperature_max",
                       unit="degC", aggregation="DAILY_MAX")  # fmt: skip
KEY = PartitionKey(source_id="synthetic_power", partition="2026-11.16.31_80.44",
                   requested_version="r1")  # fmt: skip


def power_manifest() -> Any:
    return manifest(
        source_id="synthetic_power", media_types=("application/json",),
        fields=tuple(dict(name=c, kind=k, required=r, **({"format": "iso"} if k == "date" else {}))
                     for c, k, r in zip(COLUMNS, ("date", "text", "decimal", "text", "decimal",
                                                  "decimal"), (True, True, False, True, True, True),
                                        strict=True)),
        natural_key=("latitude", "longitude", "parameter", "valid_date"), max_rejected_fraction="0",
    )  # fmt: skip


def adapter() -> NasaPowerAdapter:
    config = PowerRequestConfig(base_url=f"https://{HOST}/api/temporal/daily/point", community="AG",
                                time_standard="LST", fill_value=Decimal("-999.0"),
                                product_class="REANALYSIS")  # fmt: skip
    return NasaPowerAdapter(power_manifest(), config, (RAIN, TMAX))


def document(**header: Any) -> bytes:
    """Synthetic payload in the verified POWER response shape (values are invented, test-only)."""
    rain = {"20261101": 4.99, "20261102": 13.36, "20261103": -999.0}
    return json.dumps({
        "type": "Feature", "geometry": {"type": "Point", "coordinates": [80.44, 16.31, 45.43]},
        "properties": {"parameter": {"PRECTOTCORR": rain, "T2M_MAX": {"20261101": 31.33}}},
        "header": {"fill_value": -999.0, "time_standard": "LST", **header},
        "parameters": {"PRECTOTCORR": {"units": "mm/day"}, "T2M_MAX": {"units": "C"}},
        "messages": [],
    }).encode()  # fmt: skip


def payload(content: bytes) -> RawPayload:
    return RawPayload(outcome="CONTENT", content=content, sha256=hashlib.sha256(content).hexdigest(),
                      media_type="application/json", fetched_at=T0)  # fmt: skip


def test_request_is_one_month_at_one_point() -> None:
    url = adapter().request(KEY).url
    assert "start=20261101&end=20261130" in url and "time-standard=LST" in url
    assert "latitude=16.31&longitude=80.44" in url and "parameters=PRECTOTCORR%2CT2M_MAX" in url
    for bad in ("2026-13.16.31_80.44", "2026-11.16.3_80.44", "2026-11", "2026-11-01.16.31_80.44"):
        with pytest.raises(ValueError):
            adapter().request(KEY.model_copy(update={"partition": bad}))


def test_parse_is_exact_and_fill_becomes_missing() -> None:
    table = adapter().parse(payload(document()))
    plan = evaluate_batch(power_manifest(), table, adapter().normalizer(KEY), T0)
    assert plan.status == "PUBLISHABLE" and len(plan.records) == 4
    by_key = {r.natural_key: r for r in plan.records}
    rain = dict(by_key[("16.31_80.44", "precipitation", "2026-11-02")].values)
    assert (rain["value"], rain["unit"], rain["time_convention"]) == ("13.36", "mm/day", "LST")
    assert rain["product_class"] == "REANALYSIS"  # a covariate, never a station observation
    filled = by_key[("16.31_80.44", "precipitation", "2026-11-03")]
    assert dict(filled.values)["value"] is None and filled.missing == (("value", "NOT_REPORTED"),)
    # An LST day at 80.44°E starts 5 h 21 min 45.6 s before UTC midnight, not at IST midnight.
    assert filled.effective_at == datetime(2026, 11, 2, 18, 38, 14, 400000, tzinfo=UTC)


@pytest.mark.parametrize(
    ("header", "message"),
    [({"time_standard": "UTC"}, "Time standard"), ({"fill_value": -9999.0}, "Fill value")],
)
def test_changed_conventions_refuse_the_whole_payload(header: dict[str, Any], message: str) -> None:
    with pytest.raises(SourceFetchError, match=message):
        adapter().parse(payload(document(**header)))


def test_row_level_drift_and_partition_checks() -> None:
    normalize = adapter().normalizer(KEY)
    row = dict(valid_date="2026-11-01", parameter="T2M_MAX", value="31.33", unit="C",
               latitude="16.31", longitude="80.44")  # fmt: skip
    table = ParsedTable(columns=COLUMNS, rows=(
        tuple(row.values()),
        tuple({**row, "unit": "K"}.values()),                 # unit drift
        tuple({**row, "valid_date": "2026-12-01"}.values()),  # another month
        tuple({**row, "longitude": "80.45"}.values()),        # another point
        tuple({**row, "parameter": "WS2M"}.values()),          # unreviewed parameter
        tuple({**row, "value": "-300"}.values()),             # below absolute zero
    ))  # fmt: skip
    plan = evaluate_batch(power_manifest().model_copy(update={"max_rejected_fraction": Decimal(1)}),
                          table, normalize, T0)  # fmt: skip
    assert [r.reason for r in plan.rejections] == [
        "INVALID_VALUE", "OUT_OF_PARTITION", "OUT_OF_PARTITION", "UNMAPPED_ALIAS", "INVALID_VALUE",
    ]  # fmt: skip
    with pytest.raises(ValueError, match="two decimals"):
        GridPoint(lat=Decimal("16.3"), lon=Decimal("80.44"))
    with pytest.raises(ValidationError, match="per-day unit"):
        WeatherVariable(source_name="X", source_unit="mm", variable_id="rain", unit="mm/day",
                        aggregation="DAILY_MAX")  # fmt: skip


def test_rain_accumulates_only_over_complete_ranges() -> None:
    plan = evaluate_batch(power_manifest(), adapter().parse(payload(document())),
                          adapter().normalizer(KEY), T0)  # fmt: skip
    rain = [r for r in plan.records if r.natural_key[1] == "precipitation"]
    done = accumulate(rain, date(2026, 11, 1), date(2026, 11, 2))
    assert (done.total, done.unit, done.days_expected) == (Decimal("18.35"), "mm", 2)
    gap = accumulate(rain, date(2026, 11, 1), date(2026, 11, 4))  # day 3 filled, day 4 absent
    assert gap.total is None and gap.missing_days == (date(2026, 11, 3), date(2026, 11, 4))
    temps = [r for r in plan.records if r.natural_key[1] == "air_temperature_max"]
    with pytest.raises(ValueError, match="per-day totals"):
        accumulate(temps, date(2026, 11, 1), date(2026, 11, 1))
    with pytest.raises(ValueError, match="one point and one variable"):
        accumulate(plan.records, date(2026, 11, 1), date(2026, 11, 1))


def test_kairos_advisory_expires_and_never_claims_official_govt_warning() -> None:
    now = datetime(2026, 12, 6, 6, tzinfo=UTC)
    advisory = WeatherRiskAdvisory(
        district_id="IN-AP.guntur",
        hazard="heavy_rain",
        severity="HIGH",
        summary="Forecast heavy rain exceeding 70 mm/24h",
        sources=("ecmwf_ifs_0p25", "noaa_gfs_0p25"),
        issued_at=now - timedelta(hours=6),
        valid_from=now - timedelta(hours=3),
        valid_until=now,
    )
    assert advisory.status(now - timedelta(hours=1)) == "ACTIVE"
    assert advisory.status(now) == "EXPIRED"  # valid_until is exclusive
    assert advisory.status(now - timedelta(hours=4)) == "NOT_YET_VALID"
    assert advisory.issuer == "KAIROS"
    assert advisory.is_official_government_warning is False
    with pytest.raises(ValidationError):  # must never claim official government issuer
        WeatherRiskAdvisory.model_validate({**advisory.model_dump(), "issuer": "IMD"})
    with pytest.raises(ValidationError):
        WeatherRiskAdvisory.model_validate(
            {**advisory.model_dump(), "is_official_government_warning": True}
        )
    with pytest.raises(ValidationError):
        WeatherRiskAdvisory.model_validate({**advisory.model_dump(), "valid_from": now})


def test_lst_offset_is_exact_for_west_and_east() -> None:
    assert lst_day_start_utc(date(2026, 1, 1), Decimal("-75.00")) == datetime(
        2026, 1, 1, 5, tzinfo=UTC
    )
    assert lst_day_start_utc(date(2026, 1, 1), Decimal("82.50")) == datetime(
        2025, 12, 31, 18, 30, tzinfo=UTC
    )  # 82.5°E is the IST meridian: here LST and IST days coincide


def test_reviewed_manifest_is_enabled_only_with_boundary_checked_locations() -> None:
    reviewed = load_manifest(ROOT / "data" / "manifests" / "nasa_power_daily.yaml")
    assert (
        reviewed.status == "ENABLED"
        and not reviewed.blockers
        and "accepted" in reviewed.license_ref
    )
    checks = json.loads((ROOT / "data/reference/locations/IN-AP.boundary-checks.json")
                        .read_text("utf-8"))  # fmt: skip
    assert checks["notice"].startswith("Derived from OpenStreetMap") and not checks["overlaps_km2"]
    assert checks["counts"] == {"HELD": 27, "PASS": 189}
    assert tuple(f.name for f in reviewed.fields) == COLUMNS
