"""Scheduled source ingestion for daily point weather (CD-P03-05).

    python -m farmmargin.ingest_cli plan   [--schedule PATH] [--today YYYY-MM-DD]
    python -m farmmargin.ingest_cli run    [--schedule PATH] [--today YYYY-MM-DD] [--limit N]
    python -m farmmargin.ingest_cli report [--schedule PATH]

`plan` is offline: no network, no database. `run` is one paced cycle for an external timer (cron,
Task Scheduler, a container job): it needs FARMMARGIN_INGEST_DATABASE_URL for the restricted
farmmargin_ingest login, and a manifest whose status allows live runs. A blocked manifest yields a
DISABLED run and exit code 3, never a pretend success. Concurrent cycles are safe: every partition
is leased in the run ledger. Output is JSON on stdout; secrets and URLs are never printed.
"""

import argparse
import asyncio
import json
import selectors
import sys
from collections.abc import Sequence
from datetime import date
from pathlib import Path

import yaml
from pydantic import Field
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from farmmargin.application.dispatch import DispatchReport, dispatch
from farmmargin.application.ingestion import RunSummary, ingest_transaction, run_partition
from farmmargin.application.source_report import SourceReport, daily_point_report
from farmmargin.application.weather_plan import WeatherPlan, load_grid, plan, resolve_claims
from farmmargin.core.clock import SystemClock
from farmmargin.core.config import load_settings
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.locations import Location
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.domain.sources.cadence import MonthlyCadence
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.http import build_client
from farmmargin.infrastructure.providers.nasa_power import NasaPowerAdapter, load_power_config
from farmmargin.infrastructure.providers.raw_store import RawStore

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SCHEDULE = ROOT / "data/reference/schedules/nasa_power_daily.yaml"


class Registry(StrictModel):
    claims: Path
    rules: Path
    boundary_checks: Path


class Schedule(StrictModel):
    source_id: str
    cadence: MonthlyCadence
    grid: Path
    request_config: Path
    manifest: Path
    registries: tuple[Registry, ...] = Field(min_length=1)


def load_schedule(path: Path) -> Schedule:
    """Paths inside a schedule are relative to the repository root."""
    schedule = Schedule.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)
    return schedule.model_copy(update={
        "grid": ROOT / schedule.grid, "request_config": ROOT / schedule.request_config,
        "manifest": ROOT / schedule.manifest,
        "registries": tuple(Registry(claims=ROOT / r.claims, rules=ROOT / r.rules,
                                     boundary_checks=ROOT / r.boundary_checks)
                            for r in schedule.registries),
    })  # fmt: skip


def locations(schedule: Schedule) -> tuple[Location, ...]:
    found: dict[str, Location] = {}
    for registry in schedule.registries:
        rules = yaml.safe_load(registry.rules.read_text("utf-8"))
        checks = json.loads(registry.boundary_checks.read_text("utf-8"))["markets"]
        for location in resolve_claims(registry.claims, int(rules["tolerance_m"])):
            if location.location_id in found:
                raise ValueError("A location ID appears in two registries")
            check = checks.get(location.location_id, {})
            if location.status == "VERIFIED" and check.get("decision") != "PASS":
                # Fail closed: no boundary check, or a failed one, keeps the market out of requests.
                location = location.model_copy(update={"status": "CONFLICT"})
            found[location.location_id] = location
    return tuple(found[k] for k in sorted(found))


def build_plan(schedule: Schedule, today: date) -> WeatherPlan:
    grid = load_grid(schedule.grid)
    if grid.provider != schedule.source_id:
        raise ValueError("Grid belongs to another source")
    newest_first = tuple(reversed(schedule.cadence.due(today)))  # fresh data lands first
    return plan(locations(schedule), grid, newest_first)


def plan_summary(result: WeatherPlan) -> dict[str, object]:
    status: dict[str, int] = {}
    for location in result.locations:
        status[location.status] = status.get(location.status, 0) + 1
    return {"locations": dict(sorted(status.items())), "partitions": len(result.partitions),
            "requests_cells": len({p.key.partition.split(".", 1)[1] for p in result.partitions}),
            "run_keys": [p.key.run_key for p in result.partitions]}  # fmt: skip


async def run_cycle(schedule: Schedule, today: date, limit: int | None) -> DispatchReport:
    settings = load_settings()
    if settings.ingest_database_url is None:
        raise ValueError("FARMMARGIN_INGEST_DATABASE_URL is not configured")
    manifest = load_manifest(schedule.manifest)
    config = load_power_config(schedule.request_config)
    if not manifest.source_id == config.source_id == schedule.source_id:
        raise ValueError("Schedule, manifest and request config name different sources")
    adapter = NasaPowerAdapter(manifest, config.request, config.variables)
    keys: Sequence[PartitionKey] = [p.key for p in build_plan(schedule, today).partitions]
    keys = keys[:limit] if limit is not None else keys
    url = make_url(settings.ingest_database_url.get_secret_value()).set(
        drivername="postgresql+psycopg"
    )
    engine = create_async_engine(url, hide_parameters=True, connect_args={"connect_timeout": 5})
    sessions = async_sessionmaker(engine)
    store, clock = RawStore(settings.object_store_root / "sources"), SystemClock()
    try:
        async with ingest_transaction(sessions):  # fail fast on a wrong login, before any request
            pass
        async with build_client() as client:

            async def run(key: PartitionKey) -> RunSummary:
                return await run_partition(sessions, adapter, key, client=client, store=store,
                                           clock=clock, allow_synthetic=False)  # fmt: skip

            return await dispatch(manifest, keys, run)
    finally:
        await engine.dispose()


async def report(schedule: Schedule) -> SourceReport:
    settings = load_settings()
    if settings.ingest_database_url is None:
        raise ValueError("FARMMARGIN_INGEST_DATABASE_URL is not configured")
    manifest = load_manifest(schedule.manifest)
    url = make_url(settings.ingest_database_url.get_secret_value()).set(
        drivername="postgresql+psycopg"
    )
    engine = create_async_engine(url, hide_parameters=True, connect_args={"connect_timeout": 5})
    try:
        async with ingest_transaction(async_sessionmaker(engine)) as db:
            return await daily_point_report(db, schedule.source_id, SystemClock().now_utc(),
                                            manifest.stale_after_seconds)  # fmt: skip
    finally:
        await engine.dispose()


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="farmmargin.ingest_cli", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)  # fmt: skip
    parser.add_argument("command", choices=("plan", "run", "report"))
    parser.add_argument("--schedule", type=Path, default=DEFAULT_SCHEDULE)
    parser.add_argument("--today", type=date.fromisoformat, help="UTC date; default: now")
    parser.add_argument("--limit", type=int, help="run at most N partitions this cycle")
    args = parser.parse_args(argv)
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be positive")
    today = args.today or SystemClock().now_utc().date()
    try:
        schedule = load_schedule(args.schedule)
        if args.command == "plan":
            print(json.dumps(plan_summary(build_plan(schedule, today))))
            return 0
        with asyncio.Runner(
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
        ) as runner:
            if args.command == "report":
                print(runner.run(report(schedule)).model_dump_json())
                return 0
            result = runner.run(run_cycle(schedule, today, args.limit))
    except (ValueError, PermissionError, OSError, SQLAlchemyError) as exc:
        print(f"Ingestion command failed ({type(exc).__name__}). Check configuration.",
              file=sys.stderr)  # fmt: skip
        return 1
    print(result.model_dump_json())
    failed = any(r.status in ("FAILED", "QUARANTINED", "LEASE_LOST") for r in result.runs)
    return 3 if result.stopped_by or failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
