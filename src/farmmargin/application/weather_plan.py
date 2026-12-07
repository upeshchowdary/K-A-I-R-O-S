"""Turn reviewed location claims into due provider partitions (CD-P03-03 / CD-P03-05).

Only usable locations are planned: VERIFIED markets, owner-provided farms and labelled proxies.
UNVERIFIED and CONFLICT locations stay in the registry, quarantined from requests. Locations in one
native grid cell share one request, and every partition keeps the IDs of the locations it serves,
so a value is always reported as a grid-cell estimate for those locations, never a measurement at
any of them.
"""

from collections.abc import Iterable
from datetime import date
from pathlib import Path

import yaml
from pydantic import Field

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.locations import (
    CoordinateClaim,
    GridSpec,
    Location,
    LocationId,
    plan_requests,
    resolve_market,
)
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.domain.sources.weather import GridPoint


class MarketClaims(StrictModel):
    location_id: LocationId
    name: NonEmpty
    admin_scope: NonEmpty
    claims: tuple[CoordinateClaim, ...] = Field(min_length=1)


class PlannedPartition(StrictModel):
    key: PartitionKey
    cell: tuple[int, int] | None
    location_ids: tuple[LocationId, ...]


class WeatherPlan(StrictModel):
    locations: tuple[Location, ...]
    partitions: tuple[PlannedPartition, ...]


def load_grid(path: Path) -> GridSpec:
    return GridSpec.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)


def resolve_claims(path: Path, tolerance_m: int) -> tuple[Location, ...]:
    """Read a claims JSONL file (one market per line) and resolve each market's status."""
    if tolerance_m < 0:
        raise ValueError("Tolerance must be nonnegative")
    locations: dict[str, Location] = {}
    for line in path.read_text("utf-8").splitlines():
        if not line.strip():
            continue
        item = MarketClaims.model_validate_json(line)
        if item.location_id in locations:
            raise ValueError("Duplicate market location ID")
        locations[item.location_id] = resolve_market(
            item.location_id, item.name, item.admin_scope, item.claims, tolerance_m=tolerance_m
        )
    return tuple(locations[k] for k in sorted(locations))


def plan(
    locations: Iterable[Location], grid: GridSpec, due: Iterable[tuple[date, str]]
) -> WeatherPlan:
    located = tuple(locations)
    cells = plan_requests(located, grid)
    partitions: list[PlannedPartition] = []
    for month, version in due:
        if month.day != 1:
            raise ValueError("Months are given by their first day")
        for request in cells:
            point = GridPoint(lat=request.lat, lon=request.lon)
            key = PartitionKey(source_id=grid.provider, partition=f"{month:%Y-%m}.{point.point_id}",
                               requested_version=version)  # fmt: skip
            partitions.append(PlannedPartition(key=key, cell=request.cell,
                                               location_ids=request.location_ids))  # fmt: skip
    return WeatherPlan(locations=located, partitions=tuple(partitions))


class PlannedCell(StrictModel):
    point: GridPoint  # two-decimal request point inside the cell (or the location itself)
    cell: tuple[int, int] | None  # None: a location exactly on a cell edge, requested alone
    location_ids: tuple[LocationId, ...]


def plan_cells(locations: Iterable[Location], grid: GridSpec) -> tuple[PlannedCell, ...]:
    """One request point per native cell, with the locations it serves."""
    return tuple(PlannedCell(point=GridPoint(lat=r.lat, lon=r.lon), cell=r.cell,
                             location_ids=r.location_ids)
                 for r in plan_requests(locations, grid))  # fmt: skip
