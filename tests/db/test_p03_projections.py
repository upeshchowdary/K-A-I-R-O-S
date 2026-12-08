"""Real PostgreSQL/PostGIS/Valkey DB tests for v009 P03 projections, events, and role boundaries."""

import asyncio
import json
import os
import selectors
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import Connection, text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from tests.db.test_source_ingestion import Clock
from tests.source_fixtures import HOST, T0, manifest

from farmmargin.application.ingestion import run_partition
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.infrastructure.analytics import consume_source_events
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.providers.gdacs import COLUMNS, GdacsAdapter, GdacsConfig
from farmmargin.infrastructure.providers.http import build_client
from farmmargin.infrastructure.providers.raw_store import RawStore

pytestmark = pytest.mark.db


def test_v009_projections_events_and_role_permissions(tmp_path: Path) -> None:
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

    # 1. Verify farmmargin_ingest can ingest a GDACS batch & produce source_events
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_ingest")
    sessions = async_sessionmaker(bind=conn, join_transaction_mode="create_savepoint")
    clock, store = Clock(), RawStore(tmp_path)
    kinds = (
        "text",
        "text",
        "text",
        "text",
        "text",
        "text",
        "text",
        "decimal",
        "text",
        "text",
        "text",
        "decimal",
        "decimal",
        "text",
    )
    reqs = (True, True, True, True, True, True, True, False, False, True, True, False, False, True)
    m = manifest(
        source_id="gdacs_alerts",
        media_types=("application/json",),
        max_bytes=65536,
        fields=tuple(
            {"name": c, "kind": k, "required": r}
            for c, k, r in zip(COLUMNS, kinds, reqs, strict=True)
        ),
        natural_key=("event_type", "event_id", "episode_id", "modified_at"),
        max_rejected_fraction="0",
        requests_per_minute=10,
        stale_after_seconds=86400,
        allows_future_effective=True,
        status="SYNTHETIC_FIXTURE",
        last_verified_at=T0,
    )
    adapter = GdacsAdapter(
        m,
        GdacsConfig(source_id="gdacs_alerts", base_url=f"https://{HOST}/gdacs"),
    )
    sample_doc = {
        "features": [
            {
                "geometry": {"type": "Point", "coordinates": [80.44, 16.31]},
                "properties": {
                    "eventtype": "FL",
                    "eventid": "99",
                    "episodeid": "1",
                    "alertlevel": "Orange",
                    "fromdate": "2026-12-04T00:00:00+00:00",
                    "todate": "2026-12-06T00:00:00+00:00",
                    "datemodified": "2026-12-05T00:00:00+00:00",
                    "severitydata": {"severity": 300, "severityunit": "km2"},
                    "country": "India",
                    "iscurrent": "true",
                    "name": "Krishna Flood Test",
                },
            }
        ]
    }
    transport = httpx.MockTransport(
        lambda _req: httpx.Response(
            200,
            content=json.dumps(sample_doc).encode(),
            headers={"Content-Type": "application/json"},
        )
    )
    key = PartitionKey(source_id="gdacs_alerts", partition="2026-12-05.IN", requested_version="d1")
    async with build_client(transport=transport) as client:
        s1 = await run_partition(
            sessions, adapter, key, client=client, store=store, clock=clock, allow_synthetic=True
        )
        assert s1.status == "PUBLISHED"
        # Idempotency check: re-running same finished key replays cleanly without error
        s2 = await run_partition(
            sessions, adapter, key, client=client, store=store, clock=clock, allow_synthetic=True
        )
        assert s2.status == "PUBLISHED" and s2.replayed is True

    # Consume source_events cleanly under farmmargin_ingest
    events_seen: list[tuple[str, str]] = []
    async with sessions() as db:

        async def _hook(src: str, part: str) -> None:
            events_seen.append((src, part))

        delivered = await consume_source_events(db, on_event=_hook)
        assert len(delivered) == 1
        assert events_seen == [("gdacs_alerts", "2026-12-05.IN")]

    # 2. Switch to restricted farmmargin_app role: verify read access to v009 projections & blocked writes
    await conn.exec_driver_sql("RESET ROLE")
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
    async with sessions() as db:
        rows = (
            await db.execute(
                text(
                    "SELECT event_id, is_official_government_warning FROM fm.disaster_events_as_of(:s, :t)"
                ),
                {"s": "gdacs_alerts", "t": T0 + timedelta(minutes=1)},
            )
        ).fetchall()
        assert rows == [("99", False)]
        # Before available_at -> 0 rows (temporal leakage protection)
        empty = (
            await db.execute(
                text("SELECT event_id FROM fm.disaster_events_as_of(:s, :t)"),
                {"s": "gdacs_alerts", "t": T0 - timedelta(minutes=1)},
            )
        ).fetchall()
        assert empty == []
        # All 5 other v009 projections execute cleanly under farmmargin_app
        for fn in (
            "weather_observations_as_of",
            "weather_forecasts_as_of",
            "soil_priors_as_of",
            "regional_crop_stats_as_of",
            "satellite_scenes_as_of",
        ):
            res = (
                await db.execute(
                    text(f"SELECT count(*) FROM fm.{fn}(:s, :t)"), {"s": "none", "t": T0}
                )
            ).scalar_one()
            assert res == 0

        # Spatial PostGIS sanity on same real DB connection
        inside = (
            await db.execute(
                text(
                    "SELECT public.ST_DWithin(public.ST_MakePoint(80.44, 16.31)::public.geography, public.ST_MakePoint(80.45, 16.31)::public.geography, 2000)"
                )
            )
        ).scalar_one()
        assert inside is True

        # Restricted role must NEVER be allowed to write ingestion_runs directly
        with pytest.raises(ProgrammingError):
            await db.execute(text("DELETE FROM fm.ingestion_runs"))
