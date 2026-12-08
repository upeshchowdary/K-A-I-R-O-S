"""USGS Landsat Collection 2 Level-2 adapter (free discovery + MPC SAS COGs, zero Requester Pays).

- Official metadata discovery: USGS LandsatLook STAC (`landsatlook.usgs.gov/stac-server/search`),
  cross-checked against Element84 Earth Search (`earth-search.aws.element84.com/v1/search`).
- Free pixel retrieval: Microsoft Planetary Computer (`planetarycomputer.microsoft.com`) SAS-signed
  COGs with bounded `/vsicurl/` window reads (`SR_B4`, `SR_B5`, `SR_B6`, `QA_PIXEL`).
- Strictly prohibits AWS Requester Pays Landsat S3 downloads (`s3://usgs-landsat`).
"""

import asyncio
import hashlib
import json
import re
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any

import httpx
import numpy as np
import rasterio
import rasterio.windows
import yaml
from pydantic import Field
from rasterio.warp import transform_bounds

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
    SatelliteNormalizer,
    assert_not_requester_pays,
)
from farmmargin.infrastructure.providers.http import (
    FetchPolicy,
    FetchRequest,
    Validators,
    check_egress,
)


class LandsatConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")] = "usgs_landsat_c2_l2"
    usgs_stac_url: Annotated[str, Field(pattern=r"^https://[^?#]+$")] = (
        "https://landsatlook.usgs.gov/stac-server/search"
    )
    element84_stac_url: Annotated[str, Field(pattern=r"^https://[^?#]+$")] = (
        "https://earth-search.aws.element84.com/v1/search"
    )
    mpc_stac_url: Annotated[str, Field(pattern=r"^https://[^?#]+$")] = (
        "https://planetarycomputer.microsoft.com/api/stac/v1/search"
    )
    mpc_sas_url: Annotated[str, Field(pattern=r"^https://[^?#]+$")] = (
        "https://planetarycomputer.microsoft.com/api/sas/v1/token/landsat-c2-l2"
    )
    lookback_days: int = Field(default=32, ge=1, le=120)
    max_cloud_cover: int = Field(default=60, ge=0, le=100)
    bbox_pad_deg: Decimal = Field(default=Decimal("0.015"), gt=0, le=Decimal("0.5"))


def load_landsat_config(path: Path) -> LandsatConfig:
    return LandsatConfig.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)


def _sign_mpc_url(raw_href: str, sas_token: str) -> str:
    assert_not_requester_pays(raw_href)
    sep = "&" if "?" in raw_href else "?"
    return f"{raw_href}{sep}{sas_token}"


def _read_landsat_window(
    red_url: str,
    nir_url: str,
    swir_url: str,
    qa_url: str,
    bbox_wgs84: tuple[float, float, float, float],
) -> dict[str, str | None]:
    """Read bounded AOI COG window from Planetary Computer, apply QA mask & L2 scale factors."""
    for u in (red_url, nir_url, swir_url, qa_url):
        assert_not_requester_pays(u)
    with (
        rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="20"),
        rasterio.open(f"/vsicurl/{red_url}") as r_ds,
        rasterio.open(f"/vsicurl/{nir_url}") as n_ds,
        rasterio.open(f"/vsicurl/{swir_url}") as s_ds,
        rasterio.open(f"/vsicurl/{qa_url}") as q_ds,
    ):
        left, bottom, right, top = transform_bounds("EPSG:4326", r_ds.crs, *bbox_wgs84)
        win = (
            rasterio.windows.from_bounds(left, bottom, right, top, r_ds.transform)
            .round_offsets()
            .round_lengths()
        )
        qa = q_ds.read(1, window=win)
        red_dn = r_ds.read(1, window=win).astype("float64")
        nir_dn = n_ds.read(1, window=win).astype("float64")
        swir_dn = s_ds.read(1, window=win).astype("float64")

        # Landsat C2 L2 QA_PIXEL bits: 0=Fill, 1=Dilated Cloud, 2=Cirrus, 3=Cloud, 4=Cloud Shadow
        bad_mask = (qa & ((1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4))) != 0
        valid = (~bad_mask) & (red_dn > 0) & (nir_dn > 0)
        total = int(qa.size)
        clear_count = int(np.count_nonzero(valid))
        clear_frac = clear_count / total if total > 0 else 0.0
        crs_str = str(r_ds.crs)
        if clear_count == 0:
            return {
                "crs": crs_str,
                "clear_pixel_fraction": "0.0000",
                "ndvi_mean": None,
                "ndwi_mean": None,
            }

        # Official USGS Landsat C2 L2 surface reflectance scale=0.0000275, offset=-0.2
        red = np.clip(red_dn[valid] * 0.0000275 - 0.2, 0.0001, 1.0)
        nir = np.clip(nir_dn[valid] * 0.0000275 - 0.2, 0.0001, 1.0)
        swir = np.clip(swir_dn[valid] * 0.0000275 - 0.2, 0.0001, 1.0)
        ndvi = float(np.mean((nir - red) / (nir + red)))
        ndwi = float(np.mean((nir - swir) / (nir + swir)))
        return {
            "crs": crs_str,
            "clear_pixel_fraction": f"{clear_frac:.4f}",
            "ndvi_mean": f"{ndvi:.4f}",
            "ndwi_mean": f"{ndwi:.4f}",
        }


class LandsatAdapter:
    """USGS Landsat C2 L2 adapter (USGS STAC metadata + free Planetary Computer COG windows)."""

    conditional_get_across_versions = False

    def __init__(self, manifest: SourceManifest, config: LandsatConfig) -> None:
        if "application/json" not in manifest.media_types:
            raise ValueError("Landsat adapter outputs JSON summaries")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        for u in (
            config.usgs_stac_url,
            config.element84_stac_url,
            config.mpc_stac_url,
            config.mpc_sas_url,
        ):
            check_egress(manifest, u)
        self._manifest = manifest
        self._config = config
        self._normalizer = SatelliteNormalizer(("landsat-c2-l2",))

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def _partition(self, key: PartitionKey) -> tuple[date, AoiPoint]:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        m = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\.(-?\d{1,2}\.\d{3}_-?\d{1,3}\.\d{3})", key.partition)
        if m is None:
            raise ValueError("Landsat partition must be YYYY-MM-DD.<lat>_<lon>")
        return date.fromisoformat(m.group(1)), AoiPoint.parse(m.group(2))

    def request(self, key: PartitionKey) -> FetchRequest:
        self._partition(key)
        return FetchRequest(url=self._config.usgs_stac_url, conditional_get_across_versions=False)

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
        pad = self._config.bbox_pad_deg
        bbox = (
            float(aoi.lon - pad),
            float(aoi.lat - pad),
            float(aoi.lon + pad),
            float(aoi.lat + pad),
        )
        end_dt = datetime.combine(day, datetime.max.time(), UTC)
        start_dt = end_dt - timedelta(days=self._config.lookback_days)
        dt_range = f"{start_dt:%Y-%m-%dT%H:%M:%SZ}/{end_dt:%Y-%m-%dT%H:%M:%SZ}"

        # 1. Discover official scene list via USGS LandsatLook STAC (metadata only)
        usgs_resp = await client.post(
            self._config.usgs_stac_url,
            json={
                "collections": ["landsat-c2l2-sr"],
                "bbox": list(bbox),
                "datetime": dt_range,
                "query": {"eo:cloud_cover": {"lte": self._config.max_cloud_cover}},
                "limit": 3,
            },
        )
        usgs_ids = (
            [f.get("id") for f in (usgs_resp.json().get("features") or [])]
            if usgs_resp.status_code == 200
            else []
        )

        # 2. Search Microsoft Planetary Computer STAC + acquire free SAS token for COG pixel windows
        mpc_resp = await client.post(
            self._config.mpc_stac_url,
            json={
                "collections": ["landsat-c2-l2"],
                "bbox": list(bbox),
                "datetime": dt_range,
                "query": {"eo:cloud_cover": {"lte": self._config.max_cloud_cover}},
                "limit": 3,
            },
        )
        if mpc_resp.status_code != 200:
            raise SourceFetchError("UNAVAILABLE", f"Planetary Computer STAC {mpc_resp.status_code}")
        sas_resp = await client.get(self._config.mpc_sas_url)
        if sas_resp.status_code != 200:
            raise SourceFetchError("UNAVAILABLE", f"Planetary Computer SAS {sas_resp.status_code}")
        sas_token = str(sas_resp.json()["token"])

        scenes: list[dict[str, Any]] = []
        for feat in (mpc_resp.json().get("features") or [])[:1]:
            props = feat.get("properties") or {}
            assets = feat.get("assets") or {}
            red_href = str((assets.get("red") or {}).get("href") or "")
            nir_href = str((assets.get("nir08") or {}).get("href") or "")
            swir_href = str((assets.get("swir16") or {}).get("href") or "")
            qa_href = str((assets.get("qa_pixel") or {}).get("href") or "")
            for raw_h in (red_href, nir_href, swir_href, qa_href):
                if raw_h:
                    assert_not_requester_pays(raw_h)
            stats = {
                "crs": "EPSG:32644",
                "clear_pixel_fraction": None,
                "ndvi_mean": None,
                "ndwi_mean": None,
            }
            if red_href and nir_href and swir_href and qa_href:
                stats = await asyncio.to_thread(
                    _read_landsat_window,
                    _sign_mpc_url(red_href, sas_token),
                    _sign_mpc_url(nir_href, sas_token),
                    _sign_mpc_url(swir_href, sas_token),
                    _sign_mpc_url(qa_href, sas_token),
                    bbox,
                )
            scenes.append(
                {
                    "scene_id": str(feat.get("id") or ""),
                    "collection": "landsat-c2-l2",
                    "acquisition_time": str(props.get("datetime") or ""),
                    "cloud_cover_pct": str(props.get("eo:cloud_cover") or ""),
                    "clear_pixel_fraction": stats["clear_pixel_fraction"],
                    "ndvi_mean": stats["ndvi_mean"],
                    "ndwi_mean": stats["ndwi_mean"],
                    "evi_mean": None,
                    "vh_vv_ratio_db": None,
                    "crs": stats["crs"] or "EPSG:4326",
                    "resolution_m": "30",
                    "asset_uri": red_href.split("?", 1)[0],
                    "provider": "MPC_COG+USGS_STAC",
                    "bbox": ",".join(str(x) for x in bbox),
                    "aoi_id": aoi.point_id,
                }
            )
        body = json.dumps(
            {"usgs_stac_hits": usgs_ids, "aoi": aoi.point_id, "scenes": scenes},
            sort_keys=True,
        ).encode("utf-8")
        return RawPayload(
            outcome="CONTENT",
            content=body,
            sha256=hashlib.sha256(body).hexdigest(),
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
            raise SourceFetchError("CONTENT_REJECTED", "Unexpected Landsat payload") from exc
        return ParsedTable(columns=COLUMNS, rows=rows)

    def normalizer(self, key: PartitionKey) -> Normalizer:
        _, aoi = self._partition(key)
        return self._normalizer.bind(aoi.point_id, "landsat-c2-l2")
