"""Coordinate-based locations and provider grid-cell request planning (CD-P03-03).

Locations are data, not code: farms, field polygons, markets and labelled regional proxies all
go through one registry with stable IDs, so new ones need no source change. Each location keeps
every coordinate claim with its provenance and precision. A market location is VERIFIED only
when at least two independent sources agree within tolerance. Disagreement is a CONFLICT that
goes to review, never an average.

Gridded providers return one value per native cell. Locations that share a cell share one
request, and the result is labelled as a cell estimate, never a measurement at the location. A
point exactly on a cell edge is ambiguous, so it is never merged with others.
"""

import math
from collections import defaultdict
from collections.abc import Iterable
from decimal import ROUND_HALF_EVEN, Decimal
from typing import Annotated, Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel

LocationKind = Literal["FARM_POINT", "FIELD_POLYGON", "MARKET", "REGIONAL_PROXY"]
Verification = Literal["OWNER_PROVIDED", "VERIFIED", "UNVERIFIED", "CONFLICT"]
LocationId = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$")]
# What a claimed point actually is. These are different facts and never interchangeable: a post
# office or a village point stands for a town, not a market yard; a grid cell is a provider's.
CoordinateKind = Literal[
    "MARKET_EXACT",
    "POST_OFFICE",
    "SETTLEMENT_POINT",
    "ADMIN_CENTROID",
    "FARM_POINT",
]
# What a resolved location's coordinate represents.
Represents = Literal["MARKET_EXACT", "MARKET_TOWN", "FARM", "REGION"]
EARTH_RADIUS_M = 6_371_008.8  # IUGG mean radius; used only for agreement checks, not areas


class CoordinateClaim(StrictModel):
    """One source's claim about where a location is."""

    source: NonEmpty  # e.g. "dop_pincode_directory@2.2.0", "osm_nominatim", "farmer"
    reference: NonEmpty  # record or URL the claim came from
    kind: CoordinateKind
    lat: Decimal = Field(ge=-90, le=90)
    lon: Decimal = Field(ge=-180, le=180)
    precision_m: int = Field(gt=0)  # how far the claimed point may be from the real place
    retrieved_at: UTCInstant


class Location(StrictModel):
    location_id: LocationId
    kind: LocationKind
    name: NonEmpty
    admin_scope: NonEmpty  # e.g. "IN-AP.guntur"; for proxies, the region they stand in for
    claims: tuple[CoordinateClaim, ...] = Field(min_length=1)
    status: Verification
    represents: Represents
    lat: Decimal = Field(ge=-90, le=90)
    lon: Decimal = Field(ge=-180, le=180)
    precision_m: int = Field(gt=0)

    @model_validator(mode="after")
    def consistent(self) -> "Location":
        expected = {"FARM_POINT": ("FARM",), "FIELD_POLYGON": ("FARM",),
                    "MARKET": ("MARKET_EXACT", "MARKET_TOWN"), "REGIONAL_PROXY": ("REGION",)}  # fmt: skip
        if self.represents not in expected[self.kind]:
            raise ValueError("Location kind and what its coordinate represents disagree")
        if self.kind in ("FARM_POINT", "FIELD_POLYGON") and self.status == "VERIFIED":
            raise ValueError("Farm coordinates are owner-provided, not externally verified")
        if self.kind == "MARKET" and self.status == "OWNER_PROVIDED":
            raise ValueError("Market coordinates need external sources")
        if len({c.source for c in self.claims}) != len(self.claims):
            raise ValueError("One claim per source")
        return self

    @property
    def is_proxy(self) -> bool:
        """Weather at a proxy describes a region, never a specific farm."""
        return self.kind == "REGIONAL_PROXY"

    def market_routing_point(self) -> tuple[Decimal, Decimal]:
        """Only a verified market-yard point is usable for route-level transport costs."""
        if self.kind != "MARKET" or self.status != "VERIFIED" or self.represents != "MARKET_EXACT":
            raise ValueError("Routing requires verified market-yard coordinates")
        if not any(
            c.kind == "MARKET_EXACT" and (c.lat, c.lon) == (self.lat, self.lon) for c in self.claims
        ):
            raise ValueError("Routing point lacks a matching market-yard claim")
        return self.lat, self.lon


def distance_m(a_lat: Decimal, a_lon: Decimal, b_lat: Decimal, b_lon: Decimal) -> float:
    """Great-circle distance (haversine), for agreement checks only."""
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lon - a_lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(h)))


def resolve_market(
    location_id: str, name: str, admin_scope: str, claims: Iterable[CoordinateClaim],
    *, tolerance_m: int, min_sources: int = 2,
) -> Location:  # fmt: skip
    """VERIFIED needs `min_sources` independent claims that all agree within tolerance plus their
    precision. The coordinate used is the most precise claim, never an average."""
    if min_sources < 2 or tolerance_m < 0:
        raise ValueError("Market verification requires two sources and nonnegative tolerance")
    ordered = tuple(sorted(claims, key=lambda c: (c.precision_m, c.source)))
    if not ordered:
        raise ValueError("A location needs at least one coordinate claim")
    best = ordered[0]
    agree = all(
        distance_m(a.lat, a.lon, b.lat, b.lon) <= tolerance_m + a.precision_m + b.precision_m
        for i, a in enumerate(ordered) for b in ordered[i + 1:]
    )  # fmt: skip
    status: Verification = (
        "CONFLICT" if not agree else "VERIFIED" if len(ordered) >= min_sources else "UNVERIFIED"
    )
    # Only a yard-level claim makes the location the market itself; otherwise it is the town.
    represents: Represents = "MARKET_EXACT" if best.kind == "MARKET_EXACT" else "MARKET_TOWN"
    return Location(location_id=location_id, kind="MARKET", name=name, admin_scope=admin_scope,
                    claims=ordered, status=status, represents=represents, lat=best.lat,
                    lon=best.lon, precision_m=max(c.precision_m for c in ordered))  # fmt: skip


class GridSpec(StrictModel):
    """A provider's native grid: cell centres at origin + k * step (reviewed, with evidence)."""

    provider: NonEmpty
    lat_step: Decimal = Field(gt=0, le=10)
    lon_step: Decimal = Field(gt=0, le=10)
    lat_origin: Decimal = Field(ge=-90, le=90)
    lon_origin: Decimal = Field(ge=-180, le=180)
    evidence: NonEmpty

    def cell(self, lat: Decimal, lon: Decimal) -> tuple[int, int] | None:
        """Index of the cell whose centre is nearest; None on an exact edge (ambiguous)."""
        index: list[int] = []
        for value, origin, step in ((lat, self.lat_origin, self.lat_step),
                                    (lon, self.lon_origin, self.lon_step)):  # fmt: skip
            offset = (value - origin) / step
            low = offset.to_integral_value(rounding="ROUND_FLOOR")
            if offset - low == Decimal("0.5"):
                return None
            index.append(int(offset.to_integral_value(rounding=ROUND_HALF_EVEN)))
        return index[0], index[1]

    def request_point(self, cell: tuple[int, int]) -> tuple[Decimal, Decimal]:
        """A two-decimal point strictly inside the cell (its centre, rounded), used for the request."""
        q = Decimal("0.01")
        lat = (self.lat_origin + cell[0] * self.lat_step).quantize(q, ROUND_HALF_EVEN)
        lon = (self.lon_origin + cell[1] * self.lon_step).quantize(q, ROUND_HALF_EVEN)
        if min(self.lat_step, self.lon_step) <= Decimal("0.02"):
            raise ValueError("Grid too fine for two-decimal request points")
        return lat, lon


class RequestPlan(StrictModel):
    """One provider request point and the locations it serves."""

    lat: Decimal
    lon: Decimal
    cell: tuple[int, int] | None  # None: an edge location requested on its own
    location_ids: tuple[LocationId, ...] = Field(min_length=1)


def plan_requests(locations: Iterable[Location], grid: GridSpec) -> tuple[RequestPlan, ...]:
    """Deduplicate requests by native cell. Only usable locations are planned: VERIFIED markets,
    owner-provided farms and labelled proxies. UNVERIFIED and CONFLICT locations are skipped."""
    by_cell: dict[tuple[int, int], list[str]] = defaultdict(list)
    plans: list[RequestPlan] = []
    for loc in sorted(locations, key=lambda x: x.location_id):
        if loc.status in ("UNVERIFIED", "CONFLICT"):
            continue
        cell = grid.cell(loc.lat, loc.lon)
        if cell is None:
            two = Decimal("0.01")
            plans.append(RequestPlan(lat=loc.lat.quantize(two), lon=loc.lon.quantize(two),
                                     cell=None, location_ids=(loc.location_id,)))  # fmt: skip
        else:
            by_cell[cell].append(loc.location_id)
    for cell, ids in sorted(by_cell.items()):
        lat, lon = grid.request_point(cell)
        plans.append(RequestPlan(lat=lat, lon=lon, cell=cell, location_ids=tuple(ids)))
    return tuple(plans)
