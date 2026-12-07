"""Point-in-district checks against versioned boundary polygons (owner decisions 2026-12-07).

Polygons come from OpenStreetMap (ODbL 1.0, "(c) OpenStreetMap contributors") for the current
era. Each boundary set records its source, licence, data timestamp and era, and only answers
questions about that era.

A containment check only says whether a point lies in a district. It never verifies a
coordinate, because a district spans several weather grid cells. It is a strict extra filter:
- INSIDE / OUTSIDE need the point to be at least its own precision away from the border;
- NEAR_BORDER is inconclusive, never a failure;
- OUTSIDE_STATE means the point is in no district of the set.
Distances use a local equirectangular approximation (error well below 1% at these scales), used
only against the precision margin.
"""

import math
from collections.abc import Iterable, Mapping
from decimal import Decimal
from typing import Any, Literal

from pydantic import PrivateAttr
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import polygonize, unary_union

from farmmargin.core.numeric import StrictModel

Verdict = Literal["INSIDE", "OUTSIDE", "NEAR_BORDER", "OUTSIDE_STATE"]
_M_PER_DEG = 111_195.0  # mean metres per degree of latitude (R = 6371.0088 km)


def relation_polygon(relation: Mapping[str, Any]) -> MultiPolygon:
    """Assemble an OSM boundary relation (Overpass `out geom`) into a valid (multi)polygon."""
    outer: list[LineString] = []
    inner: list[LineString] = []
    for member in relation.get("members", []):
        if member.get("type") != "way" or not member.get("geometry"):
            continue
        line = LineString([(p["lon"], p["lat"]) for p in member["geometry"]])
        (inner if member.get("role") == "inner" else outer).append(line)
    shells = list(polygonize(outer))
    holes = list(polygonize(inner))
    if not shells:
        raise ValueError(f"Relation {relation.get('id')} has no closed outer ring")
    shape = unary_union(shells)
    if holes:
        shape = shape.difference(unary_union(holes))
    if shape.is_empty or not shape.is_valid or shape.area <= 0:
        raise ValueError(f"Relation {relation.get('id')} does not form a valid area")
    if isinstance(shape, MultiPolygon):
        return shape
    if isinstance(shape, Polygon):
        return MultiPolygon([shape])
    raise ValueError(f"Relation {relation.get('id')} assembled into a non-areal shape")


class BoundarySet(StrictModel):
    source: str  # e.g. "openstreetmap"
    licence: str
    era: str  # the admin era the polygons describe
    data_timestamp: str  # provider's data time, e.g. Overpass timestamp_osm_base
    _shapes: dict[str, MultiPolygon] = PrivateAttr(default_factory=dict)

    def add(self, district_id: str, shape: MultiPolygon) -> None:
        if district_id in self._shapes:
            raise ValueError("One polygon per district")
        self._shapes[district_id] = shape

    @property
    def districts(self) -> tuple[str, ...]:
        return tuple(sorted(self._shapes))

    def overlaps(self, tolerance_km2: float = 1.0) -> tuple[tuple[str, str, float], ...]:
        """District pairs that overlap by more than the tolerance (should be none)."""
        out = []
        ids = self.districts
        for i, a in enumerate(ids):
            for b in ids[i + 1 :]:
                inter = self._shapes[a].intersection(self._shapes[b])
                km2 = _area_km2(inter)
                if km2 > tolerance_km2:
                    out.append((a, b, km2))
        return tuple(out)

    def check(self, lat: Decimal, lon: Decimal, district_id: str, precision_m: int) -> Verdict:
        """Where the point is relative to `district_id`, with the precision as a border margin."""
        if district_id not in self._shapes:
            raise ValueError("No polygon for that district in this boundary set")
        point = Point(float(lon), float(lat))
        margin = _degrees(precision_m, float(lat))
        target = self._shapes[district_id]
        if target.contains(point):
            return "INSIDE" if target.boundary.distance(point) >= margin else "NEAR_BORDER"
        if target.distance(point) < margin:
            return "NEAR_BORDER"
        if not any(s.distance(point) < margin or s.contains(point) for s in self._shapes.values()):
            return "OUTSIDE_STATE"
        return "OUTSIDE"


def _degrees(metres: int, lat: float) -> float:
    """A conservative degree margin: the smaller per-degree scale (longitude) gives more degrees."""
    return metres / (_M_PER_DEG * max(math.cos(math.radians(lat)), 1e-6))


def _area_km2(shape: Any) -> float:
    if shape.is_empty:
        return 0.0
    lat = shape.centroid.y
    return float(shape.area) * (_M_PER_DEG**2) * math.cos(math.radians(lat)) / 1e6


def boundary_set(
    relations: Iterable[Mapping[str, Any]], names: Mapping[str, str], **meta: str
) -> BoundarySet:
    """Build a set from relations; `names` maps each relation's name tag to a district ID."""
    result = BoundarySet(**meta)
    for relation in relations:
        name = relation.get("tags", {}).get("name", "")
        if name not in names:
            raise ValueError(f"Unreviewed boundary name: {name!r}")
        result.add(names[name], relation_polygon(relation))
    return result


def relation_from_full(osm: Mapping[str, Any]) -> dict[str, Any]:
    """Turn an OSM API `relation/<id>/full.json` document into a relation with member geometry."""
    nodes = {e["id"]: (e["lat"], e["lon"]) for e in osm["elements"] if e["type"] == "node"}
    ways = {e["id"]: e["nodes"] for e in osm["elements"] if e["type"] == "way"}
    (relation,) = [e for e in osm["elements"] if e["type"] == "relation"]
    members = []
    for m in relation["members"]:
        if m["type"] != "way":
            continue
        if m["ref"] not in ways or any(n not in nodes for n in ways[m["ref"]]):
            raise ValueError(f"Relation {relation['id']}: incomplete way {m['ref']}")
        geometry = [{"lat": nodes[n][0], "lon": nodes[n][1]} for n in ways[m["ref"]]]
        members.append({"type": "way", "role": m.get("role", ""), "geometry": geometry})
    return {"id": relation["id"], "tags": relation.get("tags", {}), "members": members}
