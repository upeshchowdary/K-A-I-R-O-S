"""CD-P03-03/05: NASA POWER-shaped payloads through the real ingestion path on PostgreSQL.

Synthetic fixture only (a reserved .invalid host behind httpx.MockTransport, values invented): the
database, ledger, revisions, as-of reads and the restricted ingest login are real.
"""

import asyncio
import json
import os
import selectors
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import Connection, text
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from tests.db.test_source_ingestion import Clock
from tests.source_fixtures import HOST, T0, manifest

from farmmargin.application.dispatch import dispatch
from farmmargin.application.ingestion import RunSummary, run_partition
from farmmargin.application.source_report import daily_point_report
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.domain.sources.weather import WeatherVariable
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client
from farmmargin.infrastructure.providers.nasa_power import (
    COLUMNS,
    NasaPowerAdapter,
    PowerRequestConfig,
)
from farmmargin.infrastructure.providers.raw_store import RawStore

pytestmark = pytest.mark.db
SOURCE = "synthetic_power"
RAIN = WeatherVariable(source_name="PRECTOTCORR", source_unit="mm/day",
                       variable_id="precipitation", unit="mm/day", aggregation="DAILY_TOTAL")  # fmt: skip


def power_manifest(**overrides: Any) -> Any:
    kinds = ("date", "text", "decimal", "text", "decimal", "decimal")
    required = (True, True, False, True, True, True)
    return manifest(
        source_id=SOURCE, media_types=("application/json",), max_bytes=65536,
        fields=tuple(dict(name=c, kind=k, required=r, **({"format": "iso"} if k == "date" else {}))
                     for c, k, r in zip(COLUMNS, kinds, required, strict=True)),
        natural_key=("latitude", "longitude", "parameter", "valid_date"),
        max_rejected_fraction="0", requests_per_minute=60, stale_after_seconds=864000,
        **overrides,
    )  # fmt: skip


def body(rain: dict[str, float], fill: float = -999.0) -> httpx.Response:
    doc = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [80.62, 16.5, 20.0]},
           "properties": {"parameter": {"PRECTOTCORR": rain}},
           "header": {"fill_value": fill, "time_standard": "LST"},
           "parameters": {"PRECTOTCORR": {"units": "mm/day"}}, "messages": []}  # fmt: skip
    return httpx.Response(200, content=json.dumps(doc).encode(),
                          headers={"Content-Type": "application/json"})  # fmt: skip


def test_power_ingestion_lifecycle(tmp_path: Path) -> None:
    with asyncio.Runner(
        loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
    ) as r:
        r.run(_exercise(tmp_path))


async def _exercise(tmp_path: Path) -> None:
    raw = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Isolated PostgreSQL URL required")
    url = assert_safe_test_database_url(raw).replace("postgresql://", "postgresql+psycopg://")
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            outer = await conn.begin()
            try:
                await _scenario(conn, tmp_path)
            finally:
                await outer.rollback()
    finally:
        await engine.dispose()


async def _scenario(conn: AsyncConnection, tmp_path: Path) -> None:
    for sql in (
        "CREATE ROLE farmmargin_app NOLOGIN NOSUPERUSER NOBYPASSRLS",
        "CREATE ROLE farmmargin_owner NOLOGIN NOSUPERUSER NOBYPASSRLS",
        "CREATE ROLE farmmargin_ingest NOLOGIN NOSUPERUSER NOBYPASSRLS",
        "CREATE SCHEMA fm AUTHORIZATION farmmargin_owner",
        "SET LOCAL ROLE farmmargin_owner",
    ):
        await conn.exec_driver_sql(sql)

    def migrate(sync: Connection) -> None:
        upgrade(sync)

    await conn.run_sync(migrate)
    await conn.exec_driver_sql("RESET ROLE")
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_ingest")
    sessions = async_sessionmaker(bind=conn, join_transaction_mode="create_savepoint")
    clock, store, reviewed = Clock(), RawStore(tmp_path), power_manifest()
    config = PowerRequestConfig(base_url=f"https://{HOST}/api/temporal/daily/point", community="AG",
                                time_standard="LST", fill_value=Decimal("-999.0"),
                                product_class="REANALYSIS")  # fmt: skip
    adapter = NasaPowerAdapter(reviewed, config, (RAIN,))
    responses: dict[str, httpx.Response] = {}
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.params["start"])
        return responses[request.url.params["start"]]

    def key(version: str, month: str = "2026-11") -> PartitionKey:
        return PartitionKey(source_id=SOURCE, partition=f"{month}.16.50_80.62",
                            requested_version=version)  # fmt: skip

    async def run(k: PartitionKey) -> RunSummary:
        async with build_client(httpx.MockTransport(handler)) as client:
            return await run_partition(
                sessions, adapter, k, client=client, store=store, clock=clock,
                allow_synthetic=True, policy=FetchPolicy(max_attempts=2, backoff_base_seconds=0.01),
            )  # fmt: skip

    async def rows(sql: str, **args: Any) -> list[Any]:
        return list((await conn.execute(text(sql), args)).all())

    # Day 1: 1 Nov has a value, 2 Nov is still the fill value (provider latency).
    clock.now = T0 + timedelta(days=1)
    responses["20261101"] = body({"20261101": 4.5, "20261102": -999.0})
    first = await run(key("d20261207"))
    assert (first.status, first.inserted, first.data_version) == ("PUBLISHED", 2, 1)
    stored = await rows("SELECT natural_key, record FROM fm.source_records_as_of(:s, :t) "
                        "ORDER BY natural_key", s=SOURCE, t=clock.now)  # fmt: skip
    assert [r.record["values"]["value"] for r in stored] == ["4.5", None]
    assert stored[1].record["missing"] == {"value": "NOT_REPORTED"}  # a gap, never a zero
    assert stored[0].record["values"]["time_convention"] == "LST"
    day1 = clock.now

    # Same run key again: replayed from the ledger, no provider request.
    again = await run(key("d20261207"))
    assert again.replayed and len(calls) == 1

    # Next day: the late value arrives as revision 2; 1 Nov is unchanged.
    clock.now = T0 + timedelta(days=2)
    responses["20261101"] = body({"20261101": 4.5, "20261102": 12.25})
    second = await run(key("d20261208"))
    assert (second.status, second.inserted, second.revised, second.unchanged) == (
        "PUBLISHED", 0, 1, 1,
    )  # fmt: skip
    as_of_day1 = await rows("SELECT record FROM fm.source_records_as_of(:s, :t) "
                            "WHERE natural_key LIKE '%2026-11-02%'", s=SOURCE, t=day1)  # fmt: skip
    assert as_of_day1[0].record["values"]["value"] is None  # no leakage of the later value

    # A rate limit stops the dispatch and lists what was not started.
    responses["20261001"] = httpx.Response(429, headers={"Retry-After": "0"})
    plan = [key("d20261209", "2026-10"), key("d20261209", "2026-09")]
    report = await dispatch(reviewed, plan, run)
    assert report.stopped_by == "RATE_LIMITED" and report.runs[0].error_code == "RATE_LIMITED"
    assert report.not_started == (plan[1].run_key,)

    # The failed run key is re-claimed on the next cycle and completes.
    responses["20261001"] = body({"20261001": 0.0})
    retry = await run(plan[0])
    assert (retry.status, retry.attempt, retry.inserted) == ("PUBLISHED", 2, 1)

    # A changed fill value refuses the whole payload: quarantined, nothing published.
    responses["20261101"] = body({"20261101": 4.5, "20261102": -9999.0}, fill=-9999.0)
    changed = await run(key("d20261210"))
    assert changed.status == "QUARANTINED" and changed.inserted == changed.revised == 0

    async with sessions.begin() as db:
        health = await daily_point_report(db, SOURCE, clock.now, 864000)
    assert health.health.freshness == "FRESH" and health.health.failing == ()
    rain = {s.point_id: s for s in health.series if s.variable_id == "precipitation"}
    assert rain["16.50_80.62"].missing_days == 0 and rain["16.50_80.62"].days == 3
