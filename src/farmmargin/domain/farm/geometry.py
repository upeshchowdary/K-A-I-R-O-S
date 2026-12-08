"""Field geometry validation, CRS/topology checks, and canonical ha area (F01-T02)."""

import math
from decimal import Decimal, localcontext
from typing import Any

from pydantic import Field, model_validator
from pyproj import Geod
from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.validation import explain_validity

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel
from farmmargin.core.units import NormalizedQuantity, normalize_quantity

_GEOD = Geod(ellps="WGS84")


def _ring_geodesic_area_m2(coords: list[tuple[float, float]]) -> float:
    """Exact WGS84 ellipsoidal area of a closed lon/lat ring (Karney 2013), orientation-free."""
    if len(coords) < 4:
        return 0.0
    lons = [c[0] for c in coords]
    lats = [c[1] for c in coords]
    area, _perimeter = _GEOD.polygon_area_perimeter(lons, lats)
    return abs(float(area))


def geodesic_area_ha(geojson: dict[str, Any]) -> Decimal:
    """Validate GeoJSON Polygon/MultiPolygon in WGS84 and return positive area in ha."""
    if not isinstance(geojson, dict) or geojson.get("type") not in ("Polygon", "MultiPolygon"):
        raise ValueError("GeoJSON geometry must be Polygon or MultiPolygon")
    geom = shape(geojson)
    if geom.is_empty:
        raise ValueError("Field polygon cannot be empty")
    if not geom.is_valid:
        raise ValueError(f"Invalid field polygon geometry: {explain_validity(geom)}")
    minx, miny, maxx, maxy = geom.bounds
    if not all(math.isfinite(v) for v in (minx, miny, maxx, maxy)):
        raise ValueError("Non-finite coordinates in field polygon")
    if minx < -180.0 or maxx > 180.0 or miny < -90.0 or maxy > 90.0:
        raise ValueError("Field polygon coordinates must be valid WGS84 lon/lat degrees")

    polys = (
        [geom]
        if isinstance(geom, Polygon)
        else list(geom.geoms)
        if isinstance(geom, MultiPolygon)
        else []
    )
    if not polys:
        raise ValueError("GeoJSON did not produce polygonal geometry")

    area_m2 = 0.0
    for poly in polys:
        ext = [(float(x), float(y)) for x, y in poly.exterior.coords]
        if ext[0] != ext[-1]:
            raise ValueError("Polygon exterior ring must be closed")
        ring_area = _ring_geodesic_area_m2(ext)
        for hole in poly.interiors:
            hole_coords = [(float(x), float(y)) for x, y in hole.coords]
            ring_area -= _ring_geodesic_area_m2(hole_coords)
        area_m2 += ring_area

    if area_m2 <= 0.0:
        raise ValueError("Field polygon geodesic area must be positive")
    with localcontext(WORK_CONTEXT):
        ha = (Decimal(str(area_m2)) / Decimal("10000")).quantize(Decimal("1e-8"))
    if ha <= 0:
        raise ValueError("Field polygon area is below supported precision")
    return ha


class FieldGeometryVersion(StrictModel):
    """Immutable geometry revision for a field; never silently edits earlier seasons."""

    field_id: NonEmpty
    version: int = Field(ge=1)
    valid_from: UTCInstant
    polygon_geojson: dict[str, Any] | None = None
    polygon_area_ha: Decimal | None = Field(default=None, gt=0)
    manual_area: NormalizedQuantity | None = None
    needs_review: bool = False
    review_reason: NonEmpty | None = None

    @model_validator(mode="after")
    def consistent(self) -> "FieldGeometryVersion":
        if self.polygon_geojson is None and self.manual_area is None:
            raise ValueError("Field geometry needs either a valid GeoJSON polygon or manual area")
        if self.polygon_geojson is not None:
            computed = geodesic_area_ha(self.polygon_geojson)
            if self.polygon_area_ha is not None and abs(self.polygon_area_ha - computed) > Decimal(
                "0.01"
            ):
                raise ValueError("Provided polygon_area_ha disagrees with polygon geometry")
        if self.manual_area is not None and self.manual_area.dimension != "area":
            raise ValueError("Manual area must carry an area dimension")
        return self

    @property
    def canonical_area_ha(self) -> Decimal:
        """Authoritative area for active computation: polygon area if present, else manual ha."""
        if self.polygon_area_ha is not None:
            return self.polygon_area_ha
        assert self.manual_area is not None
        return self.manual_area.value


def build_geometry_version(
    field_id: str,
    version: int,
    valid_from: UTCInstant,
    *,
    polygon_geojson: dict[str, Any] | None = None,
    manual_value: Decimal | None = None,
    manual_unit: str | None = None,
    discrepancy_threshold: Decimal = Decimal("0.10"),
) -> FieldGeometryVersion:
    """Create validated FieldGeometryVersion, flagging material manual vs polygon divergence."""
    manual_qty: NormalizedQuantity | None = None
    if manual_value is not None or manual_unit is not None:
        if manual_value is None or manual_unit is None:
            raise ValueError("Both manual_value and manual_unit are required")
        manual_qty = normalize_quantity(
            manual_value, manual_unit, expected_dimension="area", source="manual"
        )
        if manual_qty.value <= 0:
            raise ValueError("Field manual area must be positive")

    poly_ha: Decimal | None = None
    if polygon_geojson is not None:
        poly_ha = geodesic_area_ha(polygon_geojson)

    needs_review = False
    reason: str | None = None
    if poly_ha is not None and manual_qty is not None:
        with localcontext(WORK_CONTEXT):
            rel_diff = abs(poly_ha - manual_qty.value) / poly_ha
        if rel_diff > discrepancy_threshold:
            needs_review = True
            reason = (
                f"Manual area ({manual_qty.value} ha) differs materially from polygon area "
                f"({poly_ha} ha)"
            )

    return FieldGeometryVersion(
        field_id=field_id,
        version=version,
        valid_from=valid_from,
        polygon_geojson=polygon_geojson,
        polygon_area_ha=poly_ha,
        manual_area=manual_qty,
        needs_review=needs_review,
        review_reason=reason,
    )
