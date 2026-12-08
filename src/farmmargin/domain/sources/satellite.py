"""Satellite Earth Observation scene metadata & bounded AOI spectral indices (CD-P03-04).

Covers Copernicus Sentinel-2 L2A & Sentinel-1 GRD (via CDSE authenticated OAuth2 + STAC) and
USGS Landsat Collection 2 Level-2 (via USGS LandsatLook STAC, Element84 Earth Search, and free
Microsoft Planetary Computer SAS COGs). Strictly blocks AWS Requester Pays URIs, keeps missing or
cloud-masked spectral indices as `NOT_REPORTED` (never 0), and records CRS/resolution provenance.
"""

import re
from collections.abc import Iterable, Mapping
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.numeric import StrictModel, exact_decimal
from farmmargin.domain.sources.batch import CanonicalRecord, Normalizer, RowError

SatelliteCollection = Literal["sentinel-2-l2a", "sentinel-1-grd", "landsat-c2-l2"]

COLUMNS = (
    "scene_id",
    "collection",
    "acquisition_time",
    "cloud_cover_pct",
    "clear_pixel_fraction",
    "ndvi_mean",
    "ndwi_mean",
    "evi_mean",
    "vh_vv_ratio_db",
    "crs",
    "resolution_m",
    "asset_uri",
    "provider",
    "bbox",
    "aoi_id",
)

_FORBIDDEN_ASSET_MARKERS = ("s3://usgs-landsat", "usgs-landsat.s3", "requester-pays")


def assert_not_requester_pays(url: str) -> None:
    """Refuse any AWS Requester Pays Landsat asset URL before touching network or rasterio."""
    low = url.casefold()
    if any(marker in low for marker in _FORBIDDEN_ASSET_MARKERS):
        raise ValueError(f"Prohibited AWS Requester Pays Landsat URI: {url!r}")


class AoiPoint(StrictModel):
    """Three-decimal AOI center (`<lat>_<lon>`) matching ~110 m field parcel lookup."""

    lat: Decimal = Field(ge=-90, le=90)
    lon: Decimal = Field(ge=-180, le=180)

    @model_validator(mode="after")
    def three_decimals(self) -> "AoiPoint":
        if any(v.as_tuple().exponent != -3 for v in (self.lat, self.lon)):
            raise ValueError("AOI point coordinates use exactly three decimals")
        return self

    @property
    def point_id(self) -> str:
        return f"{self.lat}_{self.lon}"

    @classmethod
    def parse(cls, text: str) -> "AoiPoint":
        m = re.fullmatch(r"(-?\d{1,2}\.\d{3})_(-?\d{1,3}\.\d{3})", text)
        if m is None:
            raise ValueError("AOI point IDs look like 16.310_80.440")
        return cls(lat=Decimal(m[1]), lon=Decimal(m[2]))


class SatelliteNormalizer:
    """Normalize scene-level AOI Earth Observation extracts with strict cloud/missing rules."""

    def __init__(self, allowed_collections: Iterable[SatelliteCollection]) -> None:
        self._allowed = set(allowed_collections)
        if not self._allowed:
            raise ValueError("At least one satellite collection is required")

    def bind(self, expected_aoi_id: str, expected_collection: SatelliteCollection) -> Normalizer:
        if expected_collection not in self._allowed:
            raise ValueError(f"Unconfigured satellite collection {expected_collection!r}")

        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            scene_id = (cells.get("scene_id") or "").strip()
            collection = (cells.get("collection") or "").strip()
            aoi_id = (cells.get("aoi_id") or "").strip()
            asset_uri = (cells.get("asset_uri") or "").strip()
            crs = (cells.get("crs") or "").strip()
            provider = (cells.get("provider") or "").strip()
            bbox = (cells.get("bbox") or "").strip()
            if not scene_id or not asset_uri or not crs or not provider or not bbox:
                raise RowError("INVALID_VALUE", "Empty required satellite provenance column")
            try:
                assert_not_requester_pays(asset_uri)
            except ValueError as exc:
                raise RowError("INVALID_VALUE", str(exc)) from None
            if collection != expected_collection or aoi_id != expected_aoi_id:
                raise RowError("OUT_OF_PARTITION", "Scene collection or AOI differs from partition")

            acq = datetime.fromisoformat(cells.get("acquisition_time") or "")
            if acq.tzinfo is None:
                raise RowError("INVALID_VALUE", "acquisition_time must include timezone")

            res_m = exact_decimal(cells.get("resolution_m") or "")
            if res_m <= 0:
                raise RowError("INVALID_VALUE", "resolution_m must be positive")

            missing: dict[str, str] = {}

            def _opt_dec(
                key: str, *, lo: Decimal | None = None, hi: Decimal | None = None
            ) -> str | None:
                raw = cells.get(key)
                if raw is None or raw == "":
                    missing[key] = "NOT_REPORTED"
                    return None
                val = exact_decimal(raw)
                if lo is not None and val < lo:
                    raise RowError("INVALID_VALUE", f"{key} below lower bound")
                if hi is not None and val > hi:
                    raise RowError("INVALID_VALUE", f"{key} exceeds upper bound")
                return format(val, "f")

            cloud_str = _opt_dec("cloud_cover_pct", lo=Decimal("0"), hi=Decimal("100"))
            clear_str = _opt_dec("clear_pixel_fraction", lo=Decimal("0"), hi=Decimal("1"))
            ndvi_str = _opt_dec("ndvi_mean", lo=Decimal("-1"), hi=Decimal("1"))
            ndwi_str = _opt_dec("ndwi_mean", lo=Decimal("-1"), hi=Decimal("1"))
            evi_str = _opt_dec("evi_mean", lo=Decimal("-1.5"), hi=Decimal("2.5"))
            vhvv_str = _opt_dec("vh_vv_ratio_db", lo=Decimal("-35"), hi=Decimal("15"))

            # Never emit optical indices when scene is 100% cloud/nodata
            if clear_str is not None and exact_decimal(clear_str) == 0:
                ndvi_str = ndwi_str = evi_str = None
                missing["ndvi_mean"] = "NOT_REPORTED"
                missing["ndwi_mean"] = "NOT_REPORTED"
                missing["evi_mean"] = "NOT_REPORTED"

            values: dict[str, str | None] = {
                "acquisition_time": acq.isoformat(),
                "aoi_id": aoi_id,
                "asset_uri": asset_uri,
                "bbox": bbox,
                "clear_pixel_fraction": clear_str,
                "cloud_cover_pct": cloud_str,
                "collection": collection,
                "crs": crs,
                "evi_mean": evi_str,
                "ndvi_mean": ndvi_str,
                "ndwi_mean": ndwi_str,
                "provider": provider,
                "resolution_m": format(res_m, "f"),
                "scene_id": scene_id,
                "vh_vv_ratio_db": vhvv_str,
            }
            return CanonicalRecord.model_validate(
                dict(
                    natural_key=(aoi_id, collection, scene_id),
                    values=tuple(sorted(values.items())),
                    missing=tuple(sorted(missing.items())),
                    effective_at=acq,
                )
            )

        return normalize
