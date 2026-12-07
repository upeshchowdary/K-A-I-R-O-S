"""NASA POWER daily point adapter: historical weather covariates (CD-P03-03).

One partition is one calendar month at one reviewed point: `YYYY-MM.<lat>_<lon>`, with two-decimal
coordinates. POWER days are local-solar-time days. A response whose time standard, fill value
or units differ from the reviewed ones is refused as a whole, never partly published. JSON
numbers are read as Decimal, never float. A fill value becomes a missing value, never a number.
The values are modelled reanalysis or satellite covariates for a coarse grid cell, not station
observations or field measurements.
"""

import calendar
import json
import re
from collections.abc import Iterable
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlencode

import yaml
from pydantic import Field

from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.batch import (
    Normalizer,
    ParsedTable,
    PartitionKey,
    RawPayload,
    SourceFetchError,
)
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.domain.sources.weather import (
    GridPoint,
    HistoricalClass,
    PointDailyNormalizer,
    WeatherVariable,
)
from farmmargin.infrastructure.providers.http import FetchRequest, check_egress

COLUMNS = ("valid_date", "parameter", "value", "unit", "latitude", "longitude")


class PowerRequestConfig(StrictModel):
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    community: Annotated[str, Field(pattern=r"^(AG|RE|SB)$")]
    time_standard: Annotated[str, Field(pattern=r"^LST$")]  # reviewed; UTC days would differ
    fill_value: Decimal
    product_class: HistoricalClass


def _decimal_text(value: Any) -> str:
    if isinstance(value, bool) or not isinstance(value, Decimal):
        raise SourceFetchError("CONTENT_REJECTED", "Non-numeric value in a numeric field")
    return format(value, "f")


class PowerConfig(StrictModel):
    """Reviewed request settings and parameter meanings (data/reference/weather/*.yaml)."""

    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    request: PowerRequestConfig
    variables: tuple[WeatherVariable, ...] = Field(min_length=1)


def load_power_config(path: Path) -> PowerConfig:
    """YAML is read with floats refused: the fill value must be quoted so it stays exact."""
    raw = yaml.safe_load(path.read_text("utf-8"))
    if not isinstance(raw, dict) or not isinstance(raw.get("request"), dict):
        raise ValueError("POWER config needs a request mapping")
    if isinstance(raw["request"].get("fill_value"), float):
        raise ValueError("Quote the fill value; floats are not exact")
    raw["request"]["fill_value"] = Decimal(str(raw["request"].get("fill_value")))
    raw["variables"] = tuple(raw.get("variables") or ())
    return PowerConfig.model_validate(raw)


class NasaPowerAdapter:
    def __init__(
        self,
        manifest: SourceManifest,
        config: PowerRequestConfig,
        variables: Iterable[WeatherVariable],
    ) -> None:
        if "application/json" not in manifest.media_types:
            raise ValueError("NASA POWER adapter reads JSON only")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        check_egress(manifest, config.base_url)
        self._manifest = manifest
        self._config = config
        self._normalizer = PointDailyNormalizer(variables, config.product_class)

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def _partition(self, key: PartitionKey) -> tuple[int, int, GridPoint]:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        match = re.fullmatch(r"(\d{4})-(\d{2})\.(.+)", key.partition)
        if match is None or not 1 <= int(match[2]) <= 12:
            raise ValueError("NASA POWER partitions are YYYY-MM.<lat>_<lon>")
        return int(match[1]), int(match[2]), GridPoint.parse(match[3])

    def request(self, key: PartitionKey) -> FetchRequest:
        year, month, point = self._partition(key)
        last = calendar.monthrange(year, month)[1]
        query = urlencode(
            {
                "parameters": ",".join(sorted(self._normalizer.variables)),
                "community": self._config.community,
                "latitude": str(point.lat),
                "longitude": str(point.lon),
                "start": f"{year:04d}{month:02d}01",
                "end": f"{year:04d}{month:02d}{last:02d}",
                "format": "JSON",
                "time-standard": self._config.time_standard,
            }
        )
        return FetchRequest(url=f"{self._config.base_url}?{query}")

    def parse(self, payload: RawPayload) -> ParsedTable:
        try:
            doc = json.loads(payload.content, parse_float=Decimal, parse_int=Decimal)
            header, units = doc["header"], doc["parameters"]
            series: dict[str, dict[str, Any]] = doc["properties"]["parameter"]
            lon, lat = doc["geometry"]["coordinates"][:2]
        except (ValueError, KeyError, TypeError, IndexError) as exc:
            raise SourceFetchError("CONTENT_REJECTED", "Unexpected POWER document shape") from exc
        if str(header.get("time_standard")) != self._config.time_standard:
            raise SourceFetchError(
                "CONTENT_REJECTED", "Time standard differs from the reviewed one"
            )
        if header.get("fill_value") != self._config.fill_value:
            raise SourceFetchError("CONTENT_REJECTED", "Fill value differs from the reviewed one")
        rows: list[tuple[str, ...]] = []
        for name, by_day in sorted(series.items()):
            unit = str((units.get(name) or {}).get("units", ""))
            for stamp, value in sorted(by_day.items()):
                if re.fullmatch(r"\d{8}", stamp) is None:
                    raise SourceFetchError("CONTENT_REJECTED", "Unexpected POWER date key")
                day = date(int(stamp[:4]), int(stamp[4:6]), int(stamp[6:]))
                filled = value is None or value == self._config.fill_value
                rows.append((day.isoformat(), name, "" if filled else _decimal_text(value), unit,
                             _decimal_text(lat), _decimal_text(lon)))  # fmt: skip
        return ParsedTable(columns=COLUMNS, rows=tuple(rows))

    def normalizer(self, key: PartitionKey) -> Normalizer:
        return self._normalizer.bind(*self._partition(key))
