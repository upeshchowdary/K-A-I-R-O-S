"""Copernicus Data Space Ecosystem (CDSE) Sentinel-2 L2A & Sentinel-1 GRD adapter (CD-P03-04).

Searches the public STAC catalogue by area and date. Optional client credentials authenticate
restricted requests. Scene metadata alone cannot establish field-level pixel statistics.
"""

import hashlib
import json
import re
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any, Literal

import httpx
import yaml
from pydantic import Field, SecretStr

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
from farmmargin.domain.sources.satellite import (
    COLUMNS,
    AoiPoint,
    SatelliteCollection,
    SatelliteNormalizer,
)
from farmmargin.infrastructure.providers.http import (
    FetchPolicy,
    FetchRequest,
    Validators,
    check_egress,
)


class CdseConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    token_url: Annotated[str, Field(pattern=r"^https://[^?#]+$")] = (
        "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"
    )
    stac_url: Annotated[str, Field(pattern=r"^https://[^?#]+$")] = (
        "https://stac.dataspace.copernicus.eu/v1/search"
    )
    collection: Literal["sentinel-2-l2a", "sentinel-1-grd"]
    resolution_m: Decimal = Field(gt=0)
    lookback_days: int = Field(default=30, ge=1, le=90)
    max_cloud_cover: int = Field(default=80, ge=0, le=100)
    bbox_pad_deg: Decimal = Field(default=Decimal("0.015"), gt=0, le=Decimal("0.5"))
    max_scenes: int = Field(default=5, ge=1, le=20)


def load_cdse_config(path: Path) -> CdseConfig:
    return CdseConfig.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)


class CdseAdapter:
    """Authenticated Copernicus CDSE Sentinel-2 L2A & Sentinel-1 GRD STAC adapter."""

    conditional_get_across_versions = False

    def __init__(
        self,
        manifest: SourceManifest,
        config: CdseConfig,
        client_id: SecretStr | None = None,
        client_secret: SecretStr | None = None,
    ) -> None:
        if "application/json" not in manifest.media_types:
            raise ValueError("CDSE adapter stores STAC/AOI stats as application/json")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        check_egress(manifest, config.token_url)
        check_egress(manifest, config.stac_url)
        self._manifest = manifest
        self._config = config
        if (client_id is None) != (client_secret is None):
            raise ValueError("CDSE client credentials must be supplied together")
        self._client_id = client_id
        self._client_secret = client_secret
        allowed: tuple[SatelliteCollection, ...] = (config.collection,)
        self._normalizer = SatelliteNormalizer(allowed)

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def _partition(self, key: PartitionKey) -> tuple[date, AoiPoint]:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        m = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\.(-?\d{1,2}\.\d{3}_-?\d{1,3}\.\d{3})", key.partition)
        if m is None:
            raise ValueError("CDSE partition must be YYYY-MM-DD.<lat>_<lon>")
        return date.fromisoformat(m.group(1)), AoiPoint.parse(m.group(2))

    def request(self, key: PartitionKey) -> FetchRequest:
        self._partition(key)
        return FetchRequest(url=self._config.stac_url, conditional_get_across_versions=False)

    async def authenticate(self, client: httpx.AsyncClient) -> str:
        """Obtain a short-lived CDSE OAuth2 Bearer access token using client_credentials."""
        if self._client_id is None or self._client_secret is None:
            raise SourceFetchError("AUTH", "CDSE client credentials unavailable")
        check_egress(self._manifest, self._config.token_url)
        try:
            resp = await client.post(
                self._config.token_url,
                data={
                    "grant_type": "client_credentials",
                    "client_id": self._client_id.get_secret_value(),
                    "client_secret": self._client_secret.get_secret_value(),
                },
            )
        except httpx.TimeoutException:
            raise SourceFetchError(
                "TIMEOUT", "CDSE OAuth token request timed out", retryable=True
            ) from None
        except httpx.TransportError:
            raise SourceFetchError(
                "UNAVAILABLE", "CDSE OAuth transport error", retryable=True
            ) from None
        if resp.status_code in (401, 403):
            raise SourceFetchError("AUTH", f"CDSE refused OAuth2 credentials ({resp.status_code})")
        if resp.status_code != 200:
            raise SourceFetchError("UNAVAILABLE", f"CDSE token endpoint status {resp.status_code}")
        doc = resp.json()
        token = doc.get("access_token")
        if not isinstance(token, str) or not token:
            raise SourceFetchError("AUTH", "CDSE OAuth response omitted access_token")
        return token

    async def fetch_payload(
        self,
        client: httpx.AsyncClient,
        key: PartitionKey,
        *,
        clock: Clock,
        previous: Validators | None = None,
        policy: FetchPolicy | None = None,
    ) -> RawPayload:
        day, aoi = self._partition(key)
        token = await self.authenticate(client) if self._client_id is not None else None
        check_egress(self._manifest, self._config.stac_url)
        pad = self._config.bbox_pad_deg
        bbox = [
            float(aoi.lon - pad),
            float(aoi.lat - pad),
            float(aoi.lon + pad),
            float(aoi.lat + pad),
        ]
        end_dt = datetime.combine(day, datetime.max.time(), UTC)
        start_dt = end_dt - timedelta(days=self._config.lookback_days)
        stac_body: dict[str, Any] = {
            "collections": [self._config.collection],
            "bbox": bbox,
            "sortby": [{"field": "properties.datetime", "direction": "desc"}],
            "datetime": f"{start_dt:%Y-%m-%dT%H:%M:%SZ}/{end_dt:%Y-%m-%dT%H:%M:%SZ}",
            "limit": self._config.max_scenes,
        }
        try:
            resp = await client.post(
                self._config.stac_url,
                json=stac_body,
                headers={
                    **({"Authorization": f"Bearer {token}"} if token else {}),
                    "Accept": "application/geo+json,application/json",
                },
            )
        except httpx.TimeoutException:
            raise SourceFetchError(
                "TIMEOUT", "CDSE STAC search timed out", retryable=True
            ) from None
        except httpx.TransportError:
            raise SourceFetchError(
                "UNAVAILABLE", "CDSE STAC transport error", retryable=True
            ) from None
        if resp.status_code in (401, 403):
            raise SourceFetchError("AUTH", f"CDSE STAC refused bearer token ({resp.status_code})")
        if resp.status_code != 200:
            raise SourceFetchError("UNAVAILABLE", f"CDSE STAC status {resp.status_code}")

        stac = resp.json()
        features: list[dict[str, Any]] = stac.get("features") or []
        scenes: list[dict[str, Any]] = []
        for feat in features:
            props = feat.get("properties") or {}
            cloud = props.get("eo:cloud_cover")
            if (
                self._config.collection == "sentinel-2-l2a"
                and cloud is not None
                and float(cloud) > self._config.max_cloud_cover
            ):
                continue
            assets = feat.get("assets") or {}
            preferred_key = next(
                (
                    k
                    for k in ("PRODUCT", "data", "B04_10m", "B08_10m", "vv", "vh")
                    if isinstance(assets.get(k), dict) and assets[k].get("href")
                ),
                next((k for k, v in assets.items() if isinstance(v, dict) and v.get("href")), ""),
            )
            asset_uri = (
                assets[preferred_key]["href"] if preferred_key else f"cdse://stac/{feat.get('id')}"
            )
            crs_epsg = props.get("proj:epsg") or props.get("proj:code") or "EPSG:4326"
            crs_text = f"EPSG:{crs_epsg}" if str(crs_epsg).isdigit() else str(crs_epsg)
            scenes.append(
                {
                    "scene_id": str(feat.get("id") or ""),
                    "collection": self._config.collection,
                    "acquisition_time": str(props.get("datetime") or ""),
                    "cloud_cover_pct": None if cloud is None else str(cloud),
                    "clear_pixel_fraction": None,  # Requires a masked field polygon.
                    "ndvi_mean": None,  # CDSE SAFE granules require archive extract; kept NOT_REPORTED here
                    "ndwi_mean": None,
                    "evi_mean": None,
                    "vh_vv_ratio_db": None,
                    "crs": crs_text,
                    "resolution_m": str(self._config.resolution_m),
                    "asset_uri": str(asset_uri),
                    "provider": "CDSE",
                    "bbox": ",".join(str(x) for x in bbox),
                    "aoi_id": aoi.point_id,
                }
            )
        payload_bytes = json.dumps(
            {
                "collection": self._config.collection,
                "aoi": aoi.point_id,
                "auth_verified": token is not None,
                "scenes": scenes,
            },
            sort_keys=True,
        ).encode("utf-8")
        return RawPayload(
            outcome="CONTENT",
            content=payload_bytes,
            sha256=hashlib.sha256(payload_bytes).hexdigest(),
            media_type="application/json",
            fetched_at=clock.now_utc(),
        )

    def parse(self, payload: RawPayload) -> ParsedTable:
        try:
            doc = json.loads(payload.content)
            rows = tuple(
                tuple("" if s.get(col) is None else str(s[col]) for col in COLUMNS)
                for s in doc["scenes"]
            )
        except (ValueError, KeyError, TypeError) as exc:
            raise SourceFetchError("CONTENT_REJECTED", "Unexpected CDSE STAC payload") from exc
        return ParsedTable(columns=COLUMNS, rows=rows)

    def normalizer(self, key: PartitionKey) -> Normalizer:
        _, aoi = self._partition(key)
        return self._normalizer.bind(aoi.point_id, self._config.collection)
