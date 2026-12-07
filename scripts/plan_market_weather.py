"""Review market coordinate claims and plan one month of NASA POWER partitions offline."""

import argparse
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

ROOT = Path(__file__).resolve().parents[1]


class MarketClaims(StrictModel):
    location_id: LocationId
    name: NonEmpty
    admin_scope: NonEmpty
    claims: tuple[CoordinateClaim, ...] = Field(min_length=1)


class MarketPartition(StrictModel):
    key: PartitionKey
    cell: tuple[int, int] | None
    location_ids: tuple[LocationId, ...]


class MarketWeatherPlan(StrictModel):
    locations: tuple[Location, ...]
    partitions: tuple[MarketPartition, ...]


def review_and_plan(path: Path, month: date, version: str, tolerance_m: int) -> MarketWeatherPlan:
    if month.day != 1 or tolerance_m < 0:
        raise ValueError("Use the first day of the target month and nonnegative tolerance")
    grid = GridSpec.model_validate(
        yaml.safe_load(
            (ROOT / "data/reference/grids/nasa_power_meteorology.yaml").read_text("utf-8")
        ),
        strict=False,
    )
    locations = {}
    with path.open(encoding="utf-8") as stream:
        for line in stream:
            if not line.strip():
                continue
            item = MarketClaims.model_validate_json(line)
            if item.location_id in locations:
                raise ValueError("Duplicate market location ID")
            locations[item.location_id] = resolve_market(
                item.location_id, item.name, item.admin_scope, item.claims, tolerance_m=tolerance_m
            )
    partitions = []
    for plan in plan_requests(locations.values(), grid):
        point = GridPoint(lat=plan.lat, lon=plan.lon)
        key = PartitionKey(
            source_id=grid.provider,
            partition=f"{month:%Y-%m}.{point.point_id}",
            requested_version=version,
        )
        partitions.append(MarketPartition(key=key, cell=plan.cell, location_ids=plan.location_ids))
    return MarketWeatherPlan(
        locations=tuple(locations[k] for k in sorted(locations)), partitions=tuple(partitions)
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "claims", type=Path, help="UTF-8 JSONL, one market and its source claims per line"
    )
    parser.add_argument("--month", required=True, help="YYYY-MM")
    parser.add_argument("--version", required=True)
    parser.add_argument("--tolerance-m", required=True, type=int)
    args = parser.parse_args()
    try:
        result = review_and_plan(
            args.claims, date.fromisoformat(args.month + "-01"), args.version, args.tolerance_m
        )
    except (OSError, ValueError) as exc:
        parser.exit(2, f"Market request plan rejected ({type(exc).__name__}).\n")
    print(result.model_dump_json())


if __name__ == "__main__":
    main()
