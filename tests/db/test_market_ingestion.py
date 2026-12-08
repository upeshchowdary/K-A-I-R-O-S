"""CD-P03-02 market adapter through the real ingestion path and typed as-of projections.

Synthetic fixture only: a reserved .invalid host behind httpx.MockTransport, so no network.
"""

import asyncio
import os
import selectors
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import Connection, text
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from tests.db.test_source_ingestion import Clock, csv
from tests.source_fixtures import CLOSURES, HOST, MANDI_COLUMNS, T0, market_aliases, market_manifest

from farmmargin.application.ingestion import RunSummary, run_partition
from farmmargin.application.source_report import source_report
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.market_series import load_history
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client
from farmmargin.infrastructure.providers.ogd import OgdMarketAdapter, OgdRequestConfig
from farmmargin.infrastructure.providers.raw_store import RawStore
from farmmargin.intelligence.ml.forecast import SeriesKey

pytestmark = pytest.mark.db
HEADER = ",".join(MANDI_COLUMNS).encode() + b"\n"
AP = b"Andhra Pradesh,Guntur,"


def test_market_ingestion_and_projection(tmp_path: Path) -> None:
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
    clock, store, m = Clock(), RawStore(tmp_path), market_manifest()
    adapter = OgdMarketAdapter(
        m,
        OgdRequestConfig(base_url=f"https://{HOST}/resource",
                         resource_id="00000000-0000-4000-8000-000000000000",
                         date_filter_field="arrival_date", page_limit=50),
        SecretStr("FixtureKey0001"), market_aliases(), CLOSURES,
    )  # fmt: skip
    served: dict[str, bytes] = {}
    seen: list[httpx.URL] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url)
        return csv(served[request.url.params["filters[arrival_date]"]])

    async def run(day: str, version: str, at: timedelta) -> RunSummary:
        clock.now = T0 + at
        key = PartitionKey(source_id=m.source_id, partition=day, requested_version=version)
        async with build_client(httpx.MockTransport(handler)) as client:
            return await run_partition(
                sessions, adapter, key, client=client, store=store, clock=clock,
                allow_synthetic=True, policy=FetchPolicy(max_attempts=1),
            )  # fmt: skip

    async def prices(at: timedelta) -> dict[tuple[str, str], Any]:
        rows = await conn.execute(
            text("SELECT * FROM fm.market_prices_as_of(:s, :t)"), dict(s=m.source_id, t=T0 + at)
        )
        return {(r.market_id, str(r.market_date)): r for r in rows}

    tenali = AP + b"Tenali,Paddy(Dhan)(Common),Common,"
    served["05/12/2026"] = HEADER + (
        tenali + b"05/12/2026,2200,2500,2350,12.5\n"
        + AP + b"Rythu Bazar,Paddy(Dhan)(Common),,05/12/2026,,,2100,\n"
    )  # fmt: skip
    first = await run("2026-12-05", "v1", timedelta(minutes=1))
    assert (first.status, first.inserted, first.quarantined) == ("PUBLISHED", 2, 0)
    assert "api-key" in seen[-1].params and seen[-1].host == HOST

    # Documented closure day; a row for another date is rejected, never filed under this partition.
    served["04/12/2026"] = HEADER + (
        tenali + b"04/12/2026,,,,\n" + AP + b"Rythu Bazar,Paddy(Dhan)(Common),,05/12/2026,,,9,\n"
    )
    closed = await run("2026-12-04", "v1", timedelta(minutes=2))
    assert (closed.status, closed.inserted, closed.quarantined) == ("PUBLISHED", 1, 1)
    assert await conn.scalar(text("SELECT reason FROM fm.source_quarantine")) == "OUT_OF_PARTITION"

    # Correction: Tenali modal revised; Rythu Bazar re-sent with different formatting is unchanged.
    served["05/12/2026"] = HEADER + (
        tenali + b"05/12/2026,2200,2500,2400,12.5\n"
        + AP + b"Rythu Bazar,Paddy(Dhan)(Common),,05/12/2026,,,2100.00,\n"
    )  # fmt: skip
    fixed = await run("2026-12-05", "v2", timedelta(hours=1))
    assert (fixed.status, fixed.revised, fixed.unchanged) == ("PUBLISHED", 1, 1)
    replay = await run("2026-12-05", "v1", timedelta(hours=2))
    assert replay.replayed and len(seen) == 3  # finished key: no refetch

    before, after = await prices(timedelta(minutes=30)), await prices(timedelta(hours=2))
    assert await prices(timedelta(0)) == {}  # nothing was available before the first publish
    t0, t1 = before[("MKT-TENALI", "2026-12-05")], after[("MKT-TENALI", "2026-12-05")]
    assert (t0.modal_inr_per_kg, t0.revision, t1.modal_inr_per_kg, t1.revision) == (
        Decimal("23.5"), 1, Decimal("24"), 2,
    )  # fmt: skip
    assert t1.source_reported == [["district", "Guntur"], ["market", "Tenali"]]  # lineage
    assert (t1.min_inr_per_kg, t1.max_inr_per_kg, t1.price_status) == (
        Decimal("22"), Decimal("25"), "REPORTED",
    )  # fmt: skip
    assert (t1.crop_id, t1.variety_id, t1.grade_id, t1.source_price_unit) == (
        "paddy", "paddy-common", None, "INR/quintal",
    )  # fmt: skip
    rb = after[("MKT-RB-GNT", "2026-12-05")]
    assert (rb.revision, rb.min_inr_per_kg, rb.modal_inr_per_kg) == (1, None, Decimal("21"))
    shut = after[("MKT-TENALI", "2026-12-04")]
    assert (shut.price_status, shut.modal_inr_per_kg) == ("SOURCE_CLOSED", None)

    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    await conn.exec_driver_sql("SET LOCAL ROLE farmmargin_app")  # API role reads projections
    arrivals = {
        (r.market_id, str(r.market_date)): (r.arrival_kg, r.arrival_status)
        for r in await conn.execute(
            text("SELECT * FROM fm.market_arrivals_as_of(:s, :t)"),
            dict(s=m.source_id, t=T0 + timedelta(hours=2)),
        )
    }
    assert arrivals == {
        ("MKT-TENALI", "2026-12-05"): (Decimal("12500"), "REPORTED"),
        ("MKT-RB-GNT", "2026-12-05"): (None, "NOT_REPORTED"),
        ("MKT-TENALI", "2026-12-04"): (None, "SOURCE_CLOSED"),
    }
    assert len(await prices(timedelta(hours=2))) == 3

    # A historical trading day first observed today must be absent from yesterday's snapshot.
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_ingest")
    served["01/07/2019"] = HEADER + tenali + b"01/07/2019,2200,2500,2350,12.5\n"
    late = await run("2019-07-01", "late", timedelta(hours=3))
    assert late.inserted == 1
    assert ("MKT-TENALI", "2019-07-01") not in await prices(timedelta(hours=2))
    assert ("MKT-TENALI", "2019-07-01") in await prices(timedelta(hours=3))
    timeline = (
        await conn.execute(
            text(
                "SELECT * FROM fm.source_revision_timeline WHERE record->'values'->>'market_date'='2019-07-01'"
            )
        )
    ).one()
    assert timeline.first_observed_at == timeline.ingested_at == timeline.available_at
    assert timeline.available_at_evidence == "OBSERVED_INGESTION"
    assert timeline.source_updated_at is None and timeline.raw_artifact_id is not None

    async with sessions.begin() as db:
        report = await source_report(
            db,
            m.source_id,
            T0 + timedelta(hours=2),
            m.stale_after_seconds,
            closed_days=(date(2026, 12, 4),),
        )
    assert report.health.freshness == "FRESH"
    assert len(report.markets) == 1 and report.markets[0].closed_records == 1
    assert report.markets[0].markets == 2 and report.markets[0].latest_market_date is not None

    # M01 replays history from every revision; it must agree with the as-of projection.
    key = SeriesKey(
        market_id="MKT-TENALI", crop_id="paddy", variety_id="paddy-common", grade_id="UNSPECIFIED"
    )
    history = await load_history(conn, m.source_id, key)
    for at in (timedelta(0), timedelta(minutes=30), timedelta(hours=2), timedelta(hours=3)):
        projected = {
            d: (r.price_status, r.modal_inr_per_kg, r.revision)
            for (market, d), r in (await prices(at)).items()
            if market == "MKT-TENALI"
        }
        replayed = {
            str(d): (o.status, o.modal, o.revision)
            for d in history.dates_between(date(2019, 1, 1), date(2026, 12, 31))
            if (o := history.at(d, T0 + at)) is not None
        }
        assert replayed == projected, at
    assert len(projected) == 3  # 2019-07-01, 2026-12-04 (closed), 2026-12-05 (revised)
    other = key.model_copy(update=dict(grade_id="FAQ"))  # a named grade is another series
    assert (await load_history(conn, m.source_id, other)).dates_between(date.min, date.max) == []
