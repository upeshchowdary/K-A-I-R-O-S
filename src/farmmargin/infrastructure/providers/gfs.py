"""NOAA GFS 0.25-degree forecasts through the NOMADS GRIB filter (CD-P03-03).

One partition is one model run and one lead time, `YYYYMMDDHH.fNNN`. One request returns a small
GRIB2 file cut server-side to the reviewed box, with the reviewed fields only. Messages are
decoded with ECMWF ecCodes. Before any value is used the adapter checks:
- the grid (regular lat/lon, 0.25 degree, the reviewed box and scanning order);
- that every message belongs to the partition's run and lead time;
- the generating process (pinned: a model upgrade must be reviewed, not silently relabelled).
Values are read at exact grid nodes, never interpolated. A message failing any check refuses the
whole payload.

The requested version is a hash of the requested node set, so adding locations creates a new run
for still-available cycles instead of silently missing the new points.
"""

import hashlib
from collections.abc import Iterable
from datetime import UTC, datetime
from decimal import ROUND_HALF_EVEN, Decimal
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import urlencode

import eccodes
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
from farmmargin.domain.sources.forecast import (
    COLUMNS,
    ForecastField,
    ForecastNormalizer,
    ModelRun,
)
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.domain.sources.weather import GridPoint
from farmmargin.infrastructure.providers.http import FetchRequest, check_egress

STEP = Decimal("0.25")


class Box(StrictModel):
    south: Decimal
    west: Decimal
    north: Decimal
    east: Decimal


class GfsConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    model: Literal["GFS"]
    version: str
    version_evidence: str
    resolution: str
    generating_process: int  # GRIB generatingProcessIdentifier observed for this version
    box: Box
    variables: tuple[str, ...] = Field(min_length=1)  # filter var_ names, e.g. APCP
    levels: tuple[str, ...] = Field(min_length=1)  # filter lev_ names, e.g. surface
    fields: tuple[ForecastField, ...] = Field(min_length=1)
    max_lead_hours: int = Field(gt=0, le=384)


def _messages(content: bytes) -> list[bytes]:
    """Split a GRIB2 byte stream by each message's own length field."""
    out, i = [], 0
    while i < len(content):
        if content[i : i + 4] != b"GRIB" or content[i + 7] != 2:
            raise SourceFetchError("CONTENT_REJECTED", "Not a GRIB2 message stream")
        length = int.from_bytes(content[i + 8 : i + 16], "big")
        if (
            length < 16
            or i + length > len(content)
            or content[i + length - 4 : i + length] != b"7777"
        ):
            raise SourceFetchError("CONTENT_REJECTED", "Truncated GRIB2 message")
        out.append(content[i : i + length])
        i += length
    if not out:
        raise SourceFetchError("CONTENT_REJECTED", "Empty GRIB2 stream")
    return out


def _value_text(value: float, decimal_scale: int, binary_scale: int) -> str:
    """Decoded float to text at the precision the packing actually carries."""
    places = max(0, decimal_scale) + max(0, -binary_scale)
    return format(Decimal(repr(value)).quantize(Decimal(1).scaleb(-places), ROUND_HALF_EVEN), "f")


def _resolution(decimal_scale: int, binary_scale: int) -> str:
    return format((Decimal(2) ** binary_scale).scaleb(-decimal_scale).normalize(), "f")


class GfsAdapter:
    def __init__(self, manifest: SourceManifest, config: GfsConfig, points: Iterable[GridPoint]):
        if "application/octet-stream" not in manifest.media_types:
            raise ValueError("GFS adapter reads GRIB2 (application/octet-stream) only")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        if manifest.source_id != config.source_id:
            raise ValueError("Manifest and config name different sources")
        check_egress(manifest, config.base_url)
        nodes = tuple(sorted({(p.lat, p.lon) for p in points}))
        for lat, lon in nodes:
            if lat % STEP or lon % STEP:
                raise ValueError("GFS points must be 0.25-degree grid nodes")
            b = config.box
            if not (b.south <= lat <= b.north and b.west <= lon <= b.east):
                raise ValueError("Point outside the reviewed GFS box")
        if not nodes:
            raise ValueError("At least one grid node is needed")
        self._manifest, self._config = manifest, config
        self._points = tuple(GridPoint(lat=a, lon=o) for a, o in nodes)
        self._normalizer = ForecastNormalizer(config.fields)
        digest = hashlib.sha256(",".join(p.point_id for p in self._points).encode()).hexdigest()
        self.requested_version = f"pts-{digest[:12]}"

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    @property
    def points(self) -> tuple[GridPoint, ...]:
        return self._points

    def _partition(self, key: PartitionKey) -> tuple[ModelRun, int]:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        if key.requested_version != self.requested_version:
            raise ValueError("Partition was planned for another point set")
        cycle, _, lead = key.partition.partition(".f")
        if len(cycle) != 10 or not cycle.isdigit() or len(lead) != 3 or not lead.isdigit():
            raise ValueError("GFS partitions are YYYYMMDDHH.fNNN")
        hours = int(lead)
        if not 0 < hours <= self._config.max_lead_hours:
            raise ValueError("Lead time outside the reviewed range")
        init = datetime.strptime(cycle, "%Y%m%d%H").replace(tzinfo=UTC)
        run = ModelRun(model=self._config.model, version=self._config.version,
                       resolution=self._config.resolution, init_time=init)  # fmt: skip
        return run, hours

    def request(self, key: PartitionKey) -> FetchRequest:
        run, lead = self._partition(key)
        t, b = run.init_time, self._config.box
        query: dict[str, str] = {
            "dir": f"/gfs.{t:%Y%m%d}/{t:%H}/atmos", "file": f"gfs.t{t:%H}z.pgrb2.0p25.f{lead:03d}",
            **{f"var_{v}": "on" for v in self._config.variables},
            **{f"lev_{v}": "on" for v in self._config.levels},
            "subregion": "", "toplat": str(b.north), "leftlon": str(b.west),
            "rightlon": str(b.east), "bottomlat": str(b.south),
        }  # fmt: skip
        return FetchRequest(
            url=f"{self._config.base_url}?{urlencode(query)}",
            conditional_get_across_versions=False,
        )

    def parse(self, payload: RawPayload) -> ParsedTable:
        rows: list[tuple[str, ...]] = []
        for message in _messages(payload.content):
            handle = eccodes.codes_new_from_message(message)
            try:
                rows.extend(self._rows(handle))
            except (eccodes.CodesInternalError, KeyError, ValueError) as exc:
                raise SourceFetchError("CONTENT_REJECTED", "GRIB2 message failed checks") from exc
            finally:
                eccodes.codes_release(handle)
        return ParsedTable(columns=COLUMNS, rows=tuple(rows))

    def _rows(self, h: Any) -> list[tuple[str, ...]]:
        def get(k: str) -> Any:
            return eccodes.codes_get(h, k)

        b = self._config.box
        expected = {"gridType": "regular_ll", "iScansNegatively": 0, "jScansPositively": 1,
                    "jPointsAreConsecutive": 0, "centre": "kwbc",
                    "generatingProcessIdentifier": self._config.generating_process}  # fmt: skip
        if any(get(k) != v for k, v in expected.items()):
            raise ValueError("Unexpected grid layout or producer")
        if str(get("typeOfLevel")) == "depthBelowLandLayer" and int(get("topLevel")) != 0:
            return []  # ignore deeper soil layers if any appear; only top 0-0.1 m is reviewed
        first = (Decimal(str(get("latitudeOfFirstGridPointInDegrees"))),
                 Decimal(str(get("longitudeOfFirstGridPointInDegrees"))))  # fmt: skip
        steps = (Decimal(str(get("jDirectionIncrementInDegrees"))),
                 Decimal(str(get("iDirectionIncrementInDegrees"))))  # fmt: skip
        if first != (b.south, b.west) or steps != (STEP, STEP):
            raise ValueError("Grid does not match the reviewed box")
        ni, nj = int(get("Ni")), int(get("Nj"))
        if (ni, nj) != (int((b.east - b.west) / STEP) + 1, int((b.north - b.south) / STEP) + 1):
            raise ValueError("Grid size does not match the reviewed box")
        init = datetime.strptime(f"{get('dataDate'):08d}{get('dataTime'):04d}", "%Y%m%d%H%M")
        values = eccodes.codes_get_values(h)
        bitmap, missing = int(get("bitmapPresent")), float(get("missingValue"))
        d, e = int(get("decimalScaleFactor")), int(get("binaryScaleFactor"))
        out: list[tuple[str, ...]] = []
        for point in self._points:
            j, i = int((point.lat - b.south) / STEP), int((point.lon - b.west) / STEP)
            value = float(values[j * ni + i])
            text = "" if bitmap and value == missing else _value_text(value, d, e)
            out.append((init.replace(tzinfo=UTC).isoformat(), str(get("startStep")),
                        str(get("endStep")), str(get("shortName")), str(get("typeOfLevel")),
                        str(get("stepType")), text, str(get("units")), _resolution(d, e),
                        str(point.lat), str(point.lon)))  # fmt: skip
        return out

    def normalizer(self, key: PartitionKey) -> Normalizer:
        run, lead = self._partition(key)
        return self._normalizer.bind(run, lead, self._points)


def load_gfs_config(path: Path) -> GfsConfig:
    """Box coordinates must be quoted strings so they stay exact."""
    raw = yaml.safe_load(path.read_text("utf-8"))
    box = raw.get("box") if isinstance(raw, dict) else None
    if not isinstance(box, dict) or any(not isinstance(v, str) for v in box.values()):
        raise ValueError("GFS config needs a box of quoted coordinates")
    raw["box"] = {k: Decimal(v) for k, v in box.items()}
    for name in ("variables", "levels", "fields"):
        raw[name] = tuple(raw.get(name) or ())
    return GfsConfig.model_validate(raw)
