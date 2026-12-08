"""CHIRPS v3 daily 0.05-degree rainfall adapter (preliminary SAT and final RNL COGs).

Supports both `prelim` (sat GeoTIFF, ~2-day latency) and `final` (rnl COG, ~3-week latency),
reading ONLY a bounded India/regional pixel window via rasterio HTTP Range reads without downloading
the global raster. Negative nodata values become missing (`NOT_REPORTED`), never zero.
"""

import asyncio
import hashlib
import json
import re
from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, time
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Literal

import httpx
import rasterio
import yaml
from pydantic import Field

from farmmargin.core.clock import Clock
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
from farmmargin.infrastructure.providers.http import (
    FetchPolicy,
    FetchRequest,
    Validators,
    check_egress,
)

COLUMNS = ("valid_date", "variant", "value", "unit", "latitude", "longitude")


class ChirpsConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    version: Literal["v3.0"] = "v3.0"
    resolution: Literal["0.05deg"] = "0.05deg"


def load_chirps_config(path: Path) -> ChirpsConfig:
    return ChirpsConfig.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)


class ChirpsNormalizer:
    def bind(
        self, day: date, variant: Literal["PRELIM", "FINAL"], points: Iterable[GridPoint]
    ) -> Normalizer:
        allowed = {(p.lat, p.lon): p for p in points}

        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            row_day = date.fromisoformat(cells.get("valid_date") or "")
            if row_day != day or cells.get("variant") != variant:
                raise RowError("OUT_OF_PARTITION", "row date or variant mismatch")
            if cells.get("unit") != "mm/day":
                raise RowError("INVALID_VALUE", "CHIRPS unit must be mm/day")
            lat = exact_decimal(cells.get("latitude") or "")
            lon = exact_decimal(cells.get("longitude") or "")
            point = allowed.get((lat, lon))
            if point is None:
                raise RowError("OUT_OF_PARTITION", "unrequested CHIRPS grid cell")
            val_text = cells.get("value")
            missing: dict[str, str] = {}
            out_val: str | None = None
            if val_text is None:
                missing["value"] = "NOT_REPORTED"
            else:
                val = exact_decimal(val_text)
                if val < 0:
                    missing["value"] = "NOT_REPORTED"
                else:
                    out_val = format(val.quantize(Decimal("0.01")), "f")
            values: dict[str, str | None] = {
                "aggregation": "DAILY_TOTAL",
                "point_id": point.point_id,
                "product_class": "SATELLITE_ESTIMATE",
                "product_variant": variant,
                "resolution": "0.05deg",
                "time_convention": "UTC",
                "unit": "mm/day",
                "valid_date": day.isoformat(),
                "variable_id": "precipitation",
                "value": out_val,
            }
            return CanonicalRecord.model_validate(
                dict(
                    natural_key=(point.point_id, "precipitation", day.isoformat()),
                    values=tuple(sorted(values.items())),
                    missing=tuple(sorted(missing.items())),
                    effective_at=datetime.combine(day, time(), UTC),
                )
            )

        return normalize


class ChirpsAdapter:
    conditional_get_across_versions = False

    def __init__(
        self, manifest: SourceManifest, config: ChirpsConfig, points: Iterable[GridPoint]
    ) -> None:
        if "application/json" not in manifest.media_types:
            raise ValueError("CHIRPS adapter serializes windowed samples as application/json")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        check_egress(manifest, config.base_url)
        self._manifest = manifest
        self._config = config
        self._points = tuple(
            sorted({(p.lat, p.lon): p for p in points}.values(), key=lambda x: x.point_id)
        )
        if not self._points:
            raise ValueError("CHIRPS requires at least one grid cell point")
        self._normalizer = ChirpsNormalizer()

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def _partition(self, key: PartitionKey) -> tuple[date, Literal["PRELIM", "FINAL"]]:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", key.partition) is None:
            raise ValueError("CHIRPS partition must be YYYY-MM-DD")
        day = date.fromisoformat(key.partition)
        if key.requested_version.startswith("prelim"):
            variant: Literal["PRELIM", "FINAL"] = "PRELIM"
        elif key.requested_version.startswith("final"):
            variant = "FINAL"
        else:
            raise ValueError("CHIRPS requested_version must start with 'prelim' or 'final'")
        return day, variant

    def raster_url(self, day: date, variant: Literal["PRELIM", "FINAL"]) -> str:
        if variant == "FINAL":
            return (
                f"{self._config.base_url}/daily/final/rnl/cogs/{day:%Y}/"
                f"chirps-v3.0.rnl.{day:%Y.%m.%d}.cog"
            )
        return (
            f"{self._config.base_url}/daily/prelim/sat/{day:%Y}/"
            f"chirps-v3.0.prelim.{day:%Y.%m.%d}.tif"
        )

    def request(self, key: PartitionKey) -> FetchRequest:
        day, variant = self._partition(key)
        return FetchRequest(
            url=self.raster_url(day, variant), conditional_get_across_versions=False
        )

    async def fetch_payload(
        self,
        client: httpx.AsyncClient,
        key: PartitionKey,
        *,
        clock: Clock,
        previous: Validators | None = None,
        policy: FetchPolicy | None = None,
    ) -> RawPayload:
        """Read ONLY the bounding window covering configured points via GDAL /vsicurl/."""
        day, variant = self._partition(key)
        url = self.raster_url(day, variant)
        check_egress(self._manifest, url)
        # First probe HEAD via httpx to honor allowlist and fail cleanly on 404 before GDAL open.
        try:
            head = await client.head(url)
        except httpx.TimeoutException:
            raise SourceFetchError("TIMEOUT", "CHIRPS HEAD timed out", retryable=True) from None
        except httpx.TransportError:
            raise SourceFetchError(
                "UNAVAILABLE", "CHIRPS transport error", retryable=True
            ) from None
        if head.status_code == 404:
            raise SourceFetchError("UNAVAILABLE", "CHIRPS file not published yet (404)")
        if head.status_code != 200:
            raise SourceFetchError("UNAVAILABLE", f"CHIRPS HEAD status {head.status_code}")

        vsi = f"/vsicurl/{url}"

        def _read_window() -> list[dict[str, str | None]]:
            out: list[dict[str, str | None]] = []
            with (
                rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="20"),
                rasterio.open(vsi) as ds,
            ):
                min_lon = float(min(p.lon for p in self._points))
                max_lon = float(max(p.lon for p in self._points))
                min_lat = float(min(p.lat for p in self._points))
                max_lat = float(max(p.lat for p in self._points))
                win = (
                    rasterio.windows.from_bounds(
                        min_lon - 0.1, min_lat - 0.1, max_lon + 0.1, max_lat + 0.1, ds.transform
                    )
                    .round_offsets()
                    .round_lengths()
                )
                arr = ds.read(1, window=win)
                nodata = ds.nodata
                for p in self._points:
                    r, c = ds.index(float(p.lon), float(p.lat))
                    lr, lc = r - int(win.row_off), c - int(win.col_off)
                    val = float(arr[lr, lc])
                    is_missing = val < 0 or (nodata is not None and val == float(nodata))
                    out.append(
                        {
                            "valid_date": day.isoformat(),
                            "variant": variant,
                            "value": None if is_missing else f"{val:.4f}",
                            "unit": "mm/day",
                            "latitude": str(p.lat),
                            "longitude": str(p.lon),
                        }
                    )
            return out

        try:
            samples = await asyncio.to_thread(_read_window)
        except rasterio.errors.RasterioIOError as exc:
            raise SourceFetchError("UNAVAILABLE", f"CHIRPS raster read error: {exc}") from None

        body = json.dumps(
            {"source_url": url, "variant": variant, "valid_date": day.isoformat(), "rows": samples},
            sort_keys=True,
        ).encode("utf-8")
        return RawPayload(
            outcome="CONTENT",
            content=body,
            sha256=hashlib.sha256(body).hexdigest(),
            media_type="application/json",
            fetched_at=clock.now_utc(),
            etag=head.headers.get("ETag"),
            last_modified=head.headers.get("Last-Modified"),
        )

    def parse(self, payload: RawPayload) -> ParsedTable:
        try:
            doc = json.loads(payload.content)
            rows = tuple(
                (
                    str(r["valid_date"]),
                    str(r["variant"]),
                    "" if r["value"] is None else str(r["value"]),
                    str(r["unit"]),
                    str(r["latitude"]),
                    str(r["longitude"]),
                )
                for r in doc["rows"]
            )
        except (ValueError, KeyError, TypeError) as exc:
            raise SourceFetchError("CONTENT_REJECTED", "Unexpected CHIRPS payload") from exc
        return ParsedTable(columns=COLUMNS, rows=rows)

    def normalizer(self, key: PartitionKey) -> Normalizer:
        day, variant = self._partition(key)
        return self._normalizer.bind(day, variant, self._points)
