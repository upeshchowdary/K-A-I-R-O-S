"""ISRIC SoilGrids 2.0 point properties (REST `properties/query`) (CD-P03-03, Phase A).

One partition is one location point (`<lat>_<lon>`, three decimals). One request asks for every
reviewed property, depth and statistic. Before rows are built the response is checked:
- the echoed point equals the request;
- the API's units and `d_factor` equal the reviewed ones (else the whole payload is refused);
- depths are the reviewed intervals.
JSON numbers are read exactly. The product is static: the requested version names the product
release (`v2.0`), so a new release is a reviewed version bump, never a silent refetch.
"""

import hashlib
import json
from collections.abc import Iterable
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlencode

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
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.domain.sources.soil import (
    COLUMNS,
    SoilNormalizer,
    SoilPoint,
    SoilProduct,
    SoilProperty,
)
from farmmargin.infrastructure.providers.http import (
    FetchPolicy,
    FetchRequest,
    Validators,
    check_egress,
    fetch,
)

_STATS = ("Q0.05", "Q0.5", "Q0.95", "mean", "uncertainty")


class SoilGridsConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    version: Annotated[str, Field(pattern=r"^v[0-9][0-9A-Za-z._-]{0,30}$")]
    product: SoilProduct
    depths: tuple[tuple[int, int], ...] = Field(min_length=1)
    properties: tuple[SoilProperty, ...] = Field(min_length=1)


def load_soilgrids_config(path: Path) -> SoilGridsConfig:
    raw = yaml.safe_load(path.read_text("utf-8"))
    raw["depths"] = tuple(tuple(d) for d in raw["depths"])
    raw["properties"] = tuple(raw["properties"])
    return SoilGridsConfig.model_validate(raw, strict=False)


def _int_or_none(value: Any) -> str:
    if value is None:
        return ""
    if (
        isinstance(value, bool)
        or not isinstance(value, Decimal)
        or value != value.to_integral_value()
    ):
        raise SourceFetchError("CONTENT_REJECTED", "SoilGrids mapped values must be integers")
    return str(int(value))


class SoilGridsAdapter:
    def __init__(self, manifest: SourceManifest, config: SoilGridsConfig) -> None:
        if "application/json" not in manifest.media_types:
            raise ValueError("SoilGrids adapter reads JSON only")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        if manifest.source_id != config.source_id:
            raise ValueError("Manifest and config name different sources")
        check_egress(manifest, config.base_url)
        self._manifest, self._config = manifest, config
        self._normalizer = SoilNormalizer(config.properties, config.product)

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def _point(self, key: PartitionKey) -> SoilPoint:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        if key.requested_version != self._config.version:
            raise ValueError("Partition was planned for another product version")
        return SoilPoint.parse(key.partition)

    def request(self, key: PartitionKey) -> FetchRequest:
        return self._request_props(self._point(key), self._config.properties)

    def _request_props(self, point: SoilPoint, props: Iterable[SoilProperty]) -> FetchRequest:
        params: list[tuple[str, str]] = [("lon", str(point.lon)), ("lat", str(point.lat))]
        params += [("property", p.name) for p in props]
        params += [("depth", f"{a}-{b}cm") for a, b in self._config.depths]
        params += [("value", s) for s in _STATS]
        return FetchRequest(
            url=f"{self._config.base_url}?{urlencode(params)}",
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
        """Query SoilGrids in bounded 2-property chunks to prevent ISRIC REST 45s read timeouts."""
        point = self._point(key)
        props = list(self._config.properties)
        all_layers: list[Any] = []
        base_geometry: dict[str, Any] | None = None
        for i in range(0, len(props), 2):
            chunk_req = self._request_props(point, props[i : i + 2])
            res = await fetch(client, self._manifest, chunk_req, clock=clock, policy=policy)
            if res.outcome != "CONTENT":
                return res
            doc = json.loads(res.content)
            base_geometry = doc["geometry"]
            all_layers.extend(doc["properties"]["layers"])
        merged = json.dumps(
            {"geometry": base_geometry, "properties": {"layers": all_layers}},
            ensure_ascii=False,
        ).encode("utf-8")
        return RawPayload(
            outcome="CONTENT",
            content=merged,
            sha256=hashlib.sha256(merged).hexdigest(),
            media_type="application/json",
            fetched_at=clock.now_utc(),
        )

    def parse(self, payload: RawPayload) -> ParsedTable:
        try:
            doc = json.loads(payload.content, parse_float=Decimal, parse_int=Decimal)
            lon, lat = doc["geometry"]["coordinates"][:2]
            layers = doc["properties"]["layers"]
        except (ValueError, KeyError, TypeError, IndexError) as exc:
            raise SourceFetchError(
                "CONTENT_REJECTED", "Unexpected SoilGrids document shape"
            ) from exc
        rows: list[tuple[str, ...]] = []
        for layer in layers:
            units = layer.get("unit_measure") or {}
            for depth in layer.get("depths", []):
                rng, vals = depth.get("range") or {}, depth.get("values") or {}
                if rng.get("unit_depth") != "cm":
                    raise SourceFetchError("CONTENT_REJECTED", "Depth unit is not cm")
                rows.append((
                    str(layer.get("name")), str(rng.get("top_depth")), str(rng.get("bottom_depth")),
                    *(_int_or_none(vals.get(s)) for s in _STATS),
                    str(units.get("mapped_units")), str(units.get("d_factor")),
                    str(units.get("target_units")), format(lat, "f"), format(lon, "f"),
                ))  # fmt: skip
        return ParsedTable(columns=COLUMNS, rows=tuple(rows))

    def normalizer(self, key: PartitionKey) -> Normalizer:
        return self._normalizer.bind(self._point(key), self._config.depths)


def points(locations: Iterable[Any]) -> tuple[SoilPoint, ...]:
    """Three-decimal points (about 110 m) of the given locations, deduplicated."""
    q = Decimal("0.001")
    return tuple(sorted({SoilPoint(lat=loc.lat.quantize(q), lon=loc.lon.quantize(q))
                         for loc in locations}, key=lambda p: p.point_id))  # fmt: skip
