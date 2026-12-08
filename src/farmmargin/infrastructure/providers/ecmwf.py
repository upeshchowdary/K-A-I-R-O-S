"""ECMWF Open Data 0.25-degree forecasts (IFS primary + AIFS complementary, CC BY 4.0).

Uses the official `.index` JSON-lines file at `data.ecmwf.int/forecasts/` to fetch ONLY the
reviewed surface/soil parameters via bounded HTTP `Range` requests, concatenating those valid
GRIB2 messages into one content-addressed snapshot and decoding exact grid nodes with ecCodes.
Never interpolates between grid nodes and never mislabels outputs as official IMD warnings.
"""

import hashlib
import json
from collections.abc import Iterable
from datetime import UTC, datetime
from decimal import ROUND_HALF_EVEN, Decimal
from pathlib import Path
from typing import Annotated, Literal

import eccodes
import httpx
import yaml
from pydantic import Field

from farmmargin.core.clock import Clock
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
from farmmargin.infrastructure.providers.http import (
    FetchPolicy,
    FetchRequest,
    Validators,
    check_egress,
    fetch,
)

STEP = Decimal("0.25")
_NI, _NJ = 1440, 721


class EcmwfParamSpec(StrictModel):
    param: str
    levtype: Literal["sfc", "sol"] = "sfc"
    levelist: str | None = None


class EcmwfConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    model: Literal["ECMWF_IFS", "ECMWF_AIFS"]
    model_path: Literal["ifs", "aifs-single"]
    version: str
    version_evidence: str
    resolution: str
    centre: Literal["ecmf"] = "ecmf"
    params: tuple[EcmwfParamSpec, ...] = Field(min_length=1)
    fields: tuple[ForecastField, ...] = Field(min_length=1)
    max_lead_hours: int = Field(gt=0, le=360)


def load_ecmwf_config(path: Path) -> EcmwfConfig:
    raw = yaml.safe_load(path.read_text("utf-8"))
    for key in ("params", "fields"):
        raw[key] = tuple(raw.get(key) or ())
    return EcmwfConfig.model_validate(raw, strict=False)


def _messages(content: bytes) -> list[bytes]:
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
    places = max(0, decimal_scale) + max(0, -binary_scale)
    return format(Decimal(repr(value)).quantize(Decimal(1).scaleb(-places), ROUND_HALF_EVEN), "f")


def _resolution(decimal_scale: int, binary_scale: int) -> str:
    return format((Decimal(2) ** binary_scale).scaleb(-decimal_scale).normalize(), "f")


class EcmwfAdapter:
    conditional_get_across_versions = False

    def __init__(self, manifest: SourceManifest, config: EcmwfConfig, points: Iterable[GridPoint]):
        if not any(
            m in manifest.media_types
            for m in ("application/octet-stream", "application/grib", "application/x-grib")
        ):
            raise ValueError("ECMWF adapter reads GRIB2 only")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        if manifest.source_id != config.source_id:
            raise ValueError("Manifest and config name different sources")
        check_egress(manifest, config.base_url)
        nodes = tuple(sorted({(p.lat, p.lon) for p in points}))
        for lat, lon in nodes:
            if lat % STEP or lon % STEP:
                raise ValueError("ECMWF 0.25-deg points must sit on exact 0.25-degree grid nodes")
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
            raise ValueError("ECMWF partitions are YYYYMMDDHH.fNNN")
        hours = int(lead)
        if not 0 < hours <= self._config.max_lead_hours:
            raise ValueError("Lead time outside the reviewed range")
        init = datetime.strptime(cycle, "%Y%m%d%H").replace(tzinfo=UTC)
        run = ModelRun(
            model=self._config.model,
            version=self._config.version,
            resolution=self._config.resolution,
            init_time=init,
        )
        return run, hours

    def _base_prefix(self, run: ModelRun, lead: int) -> str:
        t = run.init_time
        return (
            f"{self._config.base_url}/{t:%Y%m%d}/{t:%H}z/{self._config.model_path}/0p25/oper/"
            f"{t:%Y%m%d%H}0000-{lead}h-oper-fc"
        )

    def request(self, key: PartitionKey) -> FetchRequest:
        run, lead = self._partition(key)
        return FetchRequest(
            url=f"{self._base_prefix(run, lead)}.index",
            conditional_get_across_versions=False,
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
        """Fetch `.index` metadata, select only configured fields, then Range-fetch those GRIB2 bytes."""
        run, lead = self._partition(key)
        prefix = self._base_prefix(run, lead)
        index_url = f"{prefix}.index"
        grib_url = f"{prefix}.grib2"
        check_egress(self._manifest, index_url)
        check_egress(self._manifest, grib_url)
        idx_manifest = self._manifest.model_copy(update={"media_types": ("application/json",)})
        idx_payload = await fetch(
            client,
            idx_manifest,
            FetchRequest(url=index_url, conditional_get_across_versions=False),
            clock=clock,
            previous=previous,
            policy=policy,
        )
        if idx_payload.outcome != "CONTENT":
            return idx_payload
        entries = [
            json.loads(line)
            for line in idx_payload.content.decode("utf-8").splitlines()
            if line.strip()
        ]
        wanted = {(p.param, p.levtype, p.levelist) for p in self._config.params}
        ranges = [
            (int(e["_offset"]), int(e["_length"]))
            for e in entries
            if (e.get("param"), e.get("levtype"), e.get("levelist")) in wanted
        ]
        if not ranges:
            raise SourceFetchError("CONTENT_REJECTED", "No configured ECMWF parameters in index")
        chunks: list[bytes] = []
        total = 0
        for offset, length in ranges:
            if length <= 0 or total + length > self._manifest.max_bytes:
                raise SourceFetchError("CONTENT_REJECTED", "ECMWF GRIB selection exceeds bound")
            msg_payload = await fetch(
                client,
                self._manifest,
                FetchRequest(
                    url=grib_url,
                    headers=(("Range", f"bytes={offset}-{offset + length - 1}"),),
                    conditional_get_across_versions=False,
                ),
                clock=clock,
                previous=None,
                policy=policy,
            )
            if msg_payload.outcome != "CONTENT":
                raise SourceFetchError("UNAVAILABLE", "Partial ECMWF range fetch")
            chunks.append(msg_payload.content)
            total += len(msg_payload.content)
        body = b"".join(chunks)
        return RawPayload(
            outcome="CONTENT",
            content=body,
            sha256=hashlib.sha256(body).hexdigest(),
            media_type="application/octet-stream",
            fetched_at=clock.now_utc(),
            etag=idx_payload.etag,
            last_modified=idx_payload.last_modified,
        )

    def parse(self, payload: RawPayload) -> ParsedTable:
        rows: list[tuple[str, ...]] = []
        for message in _messages(payload.content):
            handle = eccodes.codes_new_from_message(message)
            try:
                rows.extend(self._rows(handle))
            except (eccodes.CodesInternalError, KeyError, ValueError) as exc:
                raise SourceFetchError(
                    "CONTENT_REJECTED", "ECMWF GRIB2 message failed checks"
                ) from exc
            finally:
                eccodes.codes_release(handle)
        return ParsedTable(columns=COLUMNS, rows=tuple(rows))

    def _rows(self, h: object) -> list[tuple[str, ...]]:
        def get(k: str) -> object:
            return eccodes.codes_get(h, k)

        if (
            get("gridType") != "regular_ll"
            or get("centre") != self._config.centre
            or int(str(get("Ni"))) != _NI
            or int(str(get("Nj"))) != _NJ
            or int(str(get("iScansNegatively"))) != 0
            or int(str(get("jScansPositively"))) != 0
        ):
            raise ValueError("Unexpected ECMWF grid layout or producer")
        lats = eccodes.codes_get_array(h, "distinctLatitudes")
        lons = eccodes.codes_get_array(h, "distinctLongitudes")
        if (
            float(lats[0]) != 90.0
            or float(lats[-1]) != -90.0
            or float(lons[0]) != -180.0
            or float(lons[-1]) != 179.75
        ):
            raise ValueError("Unexpected ECMWF coordinate bounds")
        init = datetime.strptime(
            f"{int(str(get('dataDate'))):08d}{int(str(get('dataTime'))):04d}", "%Y%m%d%H%M"
        )
        values = eccodes.codes_get_values(h)
        bitmap, missing = int(str(get("bitmapPresent"))), float(str(get("missingValue")))
        d, e = int(str(get("decimalScaleFactor"))), int(str(get("binaryScaleFactor")))
        out: list[tuple[str, ...]] = []
        for point in self._points:
            j = int((Decimal("90") - point.lat) / STEP)
            i = int((point.lon + Decimal("180")) / STEP)
            value = float(values[j * _NI + i])
            text = "" if bitmap and value == missing else _value_text(value, d, e)
            out.append(
                (
                    init.replace(tzinfo=UTC).isoformat(),
                    str(get("startStep")),
                    str(get("endStep")),
                    str(get("shortName")),
                    str(get("typeOfLevel")),
                    str(get("stepType")),
                    text,
                    str(get("units")),
                    _resolution(d, e),
                    str(point.lat),
                    str(point.lon),
                )
            )
        return out

    def normalizer(self, key: PartitionKey) -> Normalizer:
        run, lead = self._partition(key)
        return self._normalizer.bind(run, lead, self._points)
