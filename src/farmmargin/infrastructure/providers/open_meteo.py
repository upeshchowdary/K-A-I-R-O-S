"""Open-Meteo lightweight agricultural weather forecast adapter (ADR-0006, personal free tier).

Data licence: CC BY 4.0. Hosted free API is for non-commercial / personal use only (commercial
deployment requires self-hosting under AGPL-3.0 or a commercial license). Partitioned by batch
request date + point-set tag; outputs carry `model="OPEN_METEO"` and are never labelled official
government warnings.
"""

import hashlib
import json
import re
from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlencode

import yaml
from pydantic import Field

from farmmargin.core.numeric import StrictModel, exact_decimal
from farmmargin.domain.sources.batch import (
    CanonicalRecord,
    Normalizer,
    ParsedTable,
    PartitionKey,
    RawPayload,
    RowError,
    SourceFetchError,
)
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.domain.sources.weather import GridPoint
from farmmargin.infrastructure.providers.http import FetchRequest, check_egress

IST = timezone(timedelta(hours=5, minutes=30))

COLUMNS = ("valid_date", "variable_id", "value", "unit", "latitude", "longitude")
_DAILY_VARS = (
    "temperature_2m_max",
    "temperature_2m_min",
    "precipitation_sum",
    "et0_fao_evapotranspiration",
    "shortwave_radiation_sum",
    "wind_speed_10m_max",
)
_UNIT_MAP = {
    "temperature_2m_max": ("°C", "degC"),
    "temperature_2m_min": ("°C", "degC"),
    "precipitation_sum": ("mm", "mm"),
    "et0_fao_evapotranspiration": ("mm", "mm"),
    "shortwave_radiation_sum": ("MJ/m²", "MJ/m2"),
    "wind_speed_10m_max": ("km/h", "m/s"),
}


class OpenMeteoConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    forecast_days: int = Field(default=7, ge=1, le=16)


def load_open_meteo_config(path: Path) -> OpenMeteoConfig:
    return OpenMeteoConfig.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)


class OpenMeteoNormalizer:
    def bind(self, issue_date: date, points: Iterable[GridPoint]) -> Normalizer:
        allowed = {(p.lat, p.lon): p for p in points}
        issued_at = datetime.combine(issue_date, datetime.min.time(), IST).astimezone(UTC)

        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            day = date.fromisoformat(cells.get("valid_date") or "")
            var = cells.get("variable_id") or ""
            if var not in _UNIT_MAP:
                raise RowError("UNMAPPED_ALIAS", f"Unreviewed Open-Meteo variable {var!r}")
            expected_src_unit, canon_unit = _UNIT_MAP[var]
            if cells.get("unit") != expected_src_unit:
                raise RowError("INVALID_VALUE", "Open-Meteo unit mismatch")
            lat = exact_decimal(cells.get("latitude") or "")
            lon = exact_decimal(cells.get("longitude") or "")
            point = allowed.get((lat, lon))
            if point is None:
                raise RowError("OUT_OF_PARTITION", "Point outside requested batch")
            raw_val = cells.get("value")
            missing: dict[str, str] = {}
            out_val: str | None = None
            if raw_val is None:
                missing["value"] = "NOT_REPORTED"
            else:
                v = exact_decimal(raw_val)
                if var == "wind_speed_10m_max":
                    v = (v / Decimal("3.6")).quantize(Decimal("0.01"))
                if (
                    var
                    in (
                        "precipitation_sum",
                        "et0_fao_evapotranspiration",
                        "shortwave_radiation_sum",
                        "wind_speed_10m_max",
                    )
                    and v < 0
                ):
                    raise RowError("INVALID_VALUE", "Negative physical forecast value")
                out_val = format(v, "f")
            valid_start = datetime.combine(day, datetime.min.time(), IST).astimezone(UTC)
            valid_end = valid_start + timedelta(days=1)
            values: dict[str, str | None] = {
                "init_time": issued_at.isoformat(),
                "model": "OPEN_METEO",
                "point_id": point.point_id,
                "product_class": "FORECAST",
                "unit": canon_unit,
                "valid_date": day.isoformat(),
                "valid_end": valid_end.isoformat(),
                "valid_start": valid_start.isoformat(),
                "variable_id": var,
                "value": out_val,
            }
            return CanonicalRecord.model_validate(
                dict(
                    natural_key=(point.point_id, var, day.isoformat(), issued_at.isoformat()),
                    values=tuple(sorted(values.items())),
                    missing=tuple(sorted(missing.items())),
                    effective_at=issued_at,
                )
            )

        return normalize


class OpenMeteoAdapter:
    conditional_get_across_versions = False

    def __init__(
        self, manifest: SourceManifest, config: OpenMeteoConfig, points: Iterable[GridPoint]
    ) -> None:
        if "application/json" not in manifest.media_types:
            raise ValueError("Open-Meteo adapter reads JSON only")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        check_egress(manifest, config.base_url)
        self._manifest = manifest
        self._config = config
        self._points = tuple(
            sorted({(p.lat, p.lon): p for p in points}.values(), key=lambda x: x.point_id)
        )
        if not self._points:
            raise ValueError("Open-Meteo requires at least one grid point")
        digest = hashlib.sha256(",".join(p.point_id for p in self._points).encode()).hexdigest()
        self.requested_version = f"pts-{digest[:12]}"
        self._normalizer = OpenMeteoNormalizer()

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def _day(self, key: PartitionKey) -> date:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        if key.requested_version != self.requested_version:
            raise ValueError("Partition planned for another point set")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", key.partition) is None:
            raise ValueError("Open-Meteo partition must be YYYY-MM-DD")
        return date.fromisoformat(key.partition)

    def request(self, key: PartitionKey) -> FetchRequest:
        self._day(key)
        query = urlencode(
            {
                "latitude": ",".join(str(p.lat) for p in self._points),
                "longitude": ",".join(str(p.lon) for p in self._points),
                "daily": ",".join(_DAILY_VARS),
                "timezone": "Asia/Kolkata",
                "forecast_days": str(self._config.forecast_days),
            }
        )
        return FetchRequest(
            url=f"{self._config.base_url}?{query}",
            conditional_get_across_versions=False,
        )

    def parse(self, payload: RawPayload) -> ParsedTable:
        try:
            doc = json.loads(payload.content, parse_float=Decimal, parse_int=Decimal)
            items: list[dict[str, Any]] = doc if isinstance(doc, list) else [doc]
            if len(items) != len(self._points):
                raise ValueError("Response location count differs from request")
            rows: list[tuple[str, ...]] = []
            for point, item in zip(self._points, items, strict=True):
                daily = item["daily"]
                units = item["daily_units"]
                dates = daily["time"]
                for var in _DAILY_VARS:
                    series = daily[var]
                    unit = str(units[var])
                    for day_str, val in zip(dates, series, strict=True):
                        rows.append(
                            (
                                str(day_str),
                                var,
                                "" if val is None else format(val, "f"),
                                unit,
                                str(point.lat),
                                str(point.lon),
                            )
                        )
        except (ValueError, KeyError, TypeError) as exc:
            raise SourceFetchError("CONTENT_REJECTED", "Unexpected Open-Meteo response") from exc
        return ParsedTable(columns=COLUMNS, rows=tuple(rows))

    def normalizer(self, key: PartitionKey) -> Normalizer:
        return self._normalizer.bind(self._day(key), self._points)
