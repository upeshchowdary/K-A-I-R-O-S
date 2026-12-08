"""Scheduled source ingestion for every configured source (CD-P03-05).

    python -m farmmargin.ingest_cli plan   --schedule PATH [--now ISO-8601]
    python -m farmmargin.ingest_cli run    --schedule PATH [--now ISO-8601] [--limit N]
    python -m farmmargin.ingest_cli report --schedule PATH

Schedules live in data/reference/schedules/ (NASA POWER, NOAA GFS, OGD mandi prices). States and
locations come from the national coverage registry (data/reference/coverage/). `plan` is offline.
`run` is one paced cycle for an external timer: it needs FARMMARGIN_INGEST_DATABASE_URL for the
restricted farmmargin_ingest login and an ENABLED manifest. A blocked manifest yields a DISABLED
run and exit code 3, never a pretend success. Concurrent cycles are safe because every partition
is leased in the run ledger. Output is JSON on stdout; secrets and URLs are never printed.
"""

import argparse
import asyncio
import json
import selectors
import sys
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from farmmargin.application.dispatch import DispatchReport, dispatch
from farmmargin.application.ingestion import RunSummary, ingest_transaction, run_partition
from farmmargin.application.schedules import (
    OgdSchedule,
    Plan,
    Schedule,
    plan_source,
)
from farmmargin.application.schedules import load_schedule as _load
from farmmargin.application.source_report import SourceReport, source_report
from farmmargin.core.clock import SystemClock
from farmmargin.core.config import Settings, load_settings
from farmmargin.domain.coverage import load_coverage
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.http import build_client
from farmmargin.infrastructure.providers.raw_store import RawStore

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SCHEDULE = ROOT / "data/reference/schedules/nasa_power_daily.yaml"
AnySchedule = Schedule


def load_schedule(path: Path) -> AnySchedule:
    return _load(path, ROOT)


class _OgdSecrets(BaseSettings):
    """Only what OGD planning needs; offline planning must not require database settings."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore",
                                      hide_input_in_errors=True)  # fmt: skip
    ogd_api_key: SecretStr | None = Field(default=None, validation_alias="OGD_API_KEY")
    ogd_resource_id: str | None = Field(default=None, validation_alias="OGD_RESOURCE_ID")


def build_plan(schedule: AnySchedule, now: datetime, *, constrained: bool = False) -> Plan:
    key = resource = None
    if isinstance(schedule, OgdSchedule):
        secrets = _OgdSecrets()
        key, resource = secrets.ogd_api_key, secrets.ogd_resource_id
    return plan_source(
        schedule,
        load_coverage(ROOT),
        now,
        ogd_key=key,
        ogd_resource=resource,
        constrained=constrained,
    )


def plan_summary(plan: Plan) -> dict[str, object]:
    keys = [k.run_key for _, k in plan.jobs]
    return {**plan.summary, "partitions": len(keys), "run_keys": keys}


def _engine(settings: Settings) -> AsyncEngine:
    if settings.ingest_database_url is None:
        raise ValueError("FARMMARGIN_INGEST_DATABASE_URL is not configured")
    url = make_url(settings.ingest_database_url.get_secret_value()).set(
        drivername="postgresql+psycopg"
    )
    return create_async_engine(url, hide_parameters=True, connect_args={"connect_timeout": 5})


async def run_cycle(
    schedule: AnySchedule, now: datetime, limit: int | None, *, constrained: bool = False
) -> DispatchReport:
    settings = load_settings()
    engine = _engine(settings)
    plan = build_plan(schedule, now, constrained=constrained)
    jobs = plan.jobs[:limit] if limit is not None else plan.jobs
    adapters = {key.run_key: adapter for adapter, key in jobs}
    sessions = async_sessionmaker(engine)
    store, clock = RawStore(settings.object_store_root / "sources"), SystemClock()
    try:
        async with ingest_transaction(sessions):  # fail fast on a wrong login, before any request
            pass
        async with build_client() as client:

            async def run(key: PartitionKey) -> RunSummary:
                return await run_partition(sessions, adapters[key.run_key], key, client=client,
                                           store=store, clock=clock, allow_synthetic=False)  # fmt: skip

            return await dispatch(plan.manifest, [k for _, k in jobs], run)
    finally:
        await engine.dispose()


async def report(schedule: AnySchedule) -> SourceReport:
    settings = load_settings()
    engine = _engine(settings)
    stale = load_manifest(schedule.manifest).stale_after_seconds
    try:
        async with ingest_transaction(async_sessionmaker(engine)) as db:
            return await source_report(db, schedule.source_id, SystemClock().now_utc(), stale)
    finally:
        await engine.dispose()


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="farmmargin.ingest_cli", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)  # fmt: skip
    parser.add_argument("command", choices=("plan", "run", "report"))
    parser.add_argument("--schedule", type=Path, default=DEFAULT_SCHEDULE)
    parser.add_argument("--now", type=datetime.fromisoformat, help="aware ISO time; default now")
    parser.add_argument("--limit", type=int, help="run at most N partitions this cycle")
    parser.add_argument(
        "--fallback-cycles", action="store_true", help="use fallback reduced synoptic cycles"
    )
    args = parser.parse_args(argv)
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be positive")
    now = args.now or SystemClock().now_utc()
    if now.tzinfo is None:
        parser.error("--now must include a UTC offset")
    try:
        schedule = load_schedule(args.schedule)
        if args.command == "plan":
            print(
                json.dumps(
                    plan_summary(
                        build_plan(schedule, now.astimezone(UTC), constrained=args.fallback_cycles)
                    )
                )
            )
            return 0
        with asyncio.Runner(
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
        ) as runner:
            if args.command == "report":
                print(runner.run(report(schedule)).model_dump_json())
                return 0
            result = runner.run(
                run_cycle(schedule, now, args.limit, constrained=args.fallback_cycles)
            )
    except (ValueError, PermissionError, OSError, SQLAlchemyError) as exc:
        print(f"Ingestion command failed ({type(exc).__name__}). Check configuration.",
              file=sys.stderr)  # fmt: skip
        return 1
    print(result.model_dump_json())
    failed = any(r.status in ("FAILED", "QUARANTINED", "LEASE_LOST") for r in result.runs)
    return 3 if result.stopped_by or failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
