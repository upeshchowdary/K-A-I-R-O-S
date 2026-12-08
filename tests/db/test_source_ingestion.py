"""CD-P03-01 ingestion on real PostgreSQL: idempotency, revisions, as-of, quarantine, leases.

Everything runs inside one outer transaction that is rolled back; savepoints stand in for the
use case's commits. No network: a MockTransport serves synthetic CSV bodies.
"""

import asyncio
import os
import selectors
from collections.abc import Callable
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import Connection, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from tests.source_fixtures import HOST, T0, manifest, normalize

from farmmargin.application.ingestion import RunSummary, run_partition
from farmmargin.domain.sources.batch import Normalizer, PartitionKey, RawPayload
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.providers.http import FetchPolicy, FetchRequest, build_client
from farmmargin.infrastructure.providers.raw_store import RawStore
from farmmargin.infrastructure.providers.tabular import parse_csv

pytestmark = pytest.mark.db
HEADER = b"market,date,modal,arrivals\n"


class Clock:
    def __init__(self) -> None:
        self.now = T0

    def now_utc(self) -> datetime:
        return self.now


class Adapter:
    def __init__(self, m: SourceManifest) -> None:
        self._m = m

    @property
    def manifest(self) -> SourceManifest:
        return self._m

    def request(self, key: PartitionKey) -> FetchRequest:
        return FetchRequest(url=f"https://{HOST}/{key.partition}/{key.requested_version}.csv")

    def parse(self, payload: RawPayload) -> Any:
        return parse_csv(payload)

    def normalizer(self, key: PartitionKey) -> Normalizer:
        return normalize


def csv(body: bytes, **headers: str) -> httpx.Response:
    return httpx.Response(200, content=body, headers={"Content-Type": "text/csv", **headers})


def test_ingestion_lifecycle(tmp_path: Path) -> None:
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
    clock, store, m = Clock(), RawStore(tmp_path), manifest()
    routes: dict[str, Callable[[httpx.Request], httpx.Response]] = {}
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        version = request.url.path.rsplit("/", 1)[-1].removesuffix(".csv")
        calls.append(version)
        return routes[version](request)

    async def run(version: str, at: timedelta, mf: SourceManifest = m, **kw: Any) -> RunSummary:
        clock.now = T0 + at
        key = PartitionKey(
            source_id="synthetic_market", partition="2026-12-05", requested_version=version
        )
        async with build_client(httpx.MockTransport(handler)) as client:
            return await run_partition(
                sessions, Adapter(mf), key, client=client, store=store, clock=clock,
                allow_synthetic=kw.pop("allow_synthetic", True),
                policy=FetchPolicy(max_attempts=2, backoff_base_seconds=0.01), **kw,
            )  # fmt: skip

    async def scalar(sql: str, **args: Any) -> Any:
        return (await conn.execute(text(sql), args)).scalar()

    body1 = HEADER + b"A,2026-12-05,2500,\nB,2026-12-05,2400,3\n"
    routes["v1"] = routes["v2"] = lambda r: csv(body1)
    first = await run("v1", timedelta(minutes=1))
    assert (first.status, first.inserted, first.data_version) == ("PUBLISHED", 2, 1)
    report = (await conn.execute(text("SELECT * FROM fm.source_quality_reports"))).one()
    assert (report.accepted, report.freshness, report.missing_by_field) == (
        2,
        "FRESH",
        {"arrivals_t": 1},
    )
    assert await scalar("SELECT count(*) FROM fm.source_events WHERE delivered_at IS NULL") == 1

    # Idempotent replay of the same run key: no fetch, same answer.
    replay = await run("v1", timedelta(minutes=2))
    assert replay.replayed and replay.status == "PUBLISHED" and replay.data_version == 1
    assert calls == ["v1"]
    # Same bytes under a new requested version: no new revisions or partition version.
    same = await run("v2", timedelta(minutes=3))
    assert (same.status, same.unchanged, same.data_version) == ("UNCHANGED", 2, None)
    assert await scalar("SELECT count(*) FROM fm.raw_source_artifacts") == 1

    # Source correction: new revision; the earlier as-of view is preserved.
    routes["v3"] = lambda r: csv(HEADER + b"A,2026-12-05,2500,\nB,2026-12-05,2450,3\n")
    corrected = await run("v3", timedelta(hours=2))
    assert (corrected.status, corrected.revised, corrected.unchanged, corrected.data_version) == (
        "PUBLISHED", 1, 1, 2,
    )  # fmt: skip

    async def as_of(delta: timedelta) -> dict[str, Any]:
        rows = await conn.execute(
            text(
                "SELECT natural_key, revision, record FROM fm.source_records_as_of('synthetic_market', :t)"
            ),
            {"t": T0 + delta},
        )
        return {row.natural_key: row for row in rows}

    assert await as_of(timedelta(0)) == {}  # nothing visible before publication
    before, after = await as_of(timedelta(hours=1)), await as_of(timedelta(hours=3))
    b_key = '["B","2026-12-05"]'
    assert before[b_key].record["values"]["modal_inr_per_kg"] == "24"
    assert (after[b_key].revision, after[b_key].record["values"]["modal_inr_per_kg"]) == (2, "24.5")
    a_rec = after['["A","2026-12-05"]'].record
    assert a_rec["values"]["arrivals_t"] is None and a_rec["missing"] == {
        "arrivals_t": "NOT_REPORTED"
    }

    # Partial body: FAILED, nothing published; the same key may then be retried.
    def partial(r: httpx.Request) -> httpx.Response:
        raise httpx.RemoteProtocolError("incomplete body")

    routes["v4"] = partial
    failed = await run("v4", timedelta(hours=3))
    assert (failed.status, failed.error_code) == ("FAILED", "UNAVAILABLE")
    assert await scalar("SELECT count(*) FROM fm.source_partitions") == 2
    routes["v4"] = lambda r: csv(body1)
    retried = await run("v4", timedelta(hours=4))
    assert (retried.status, retried.attempt, retried.revised) == ("PUBLISHED", 2, 1)

    # Schema drift and auth failures never publish.
    routes["v5"] = lambda r: csv(b"market,date,modal,arrivals,grade\nA,2026-12-05,1,,FAQ\n")
    drift = await run("v5", timedelta(hours=5))
    assert drift.status == "QUARANTINED"
    assert (
        await scalar(
            "SELECT reason FROM fm.source_quality_reports r JOIN fm.ingestion_runs i ON i.id=r.run_id WHERE i.requested_version='v5'"
        )
        == "SCHEMA_DRIFT"
    )
    routes["v6"] = lambda r: httpx.Response(401)
    assert (await run("v6", timedelta(hours=5))).error_code == "AUTH"
    routes["v7"] = lambda r: csv(
        HEADER + b"A,2026-12-05,2500,\nA,2026-12-05,2600,\nB,2026-12-05,x,1\n"
    )
    conflict = await run("v7", timedelta(hours=5))
    assert conflict.status == "QUARANTINED" and conflict.quarantined == 3
    assert await scalar("SELECT count(*) FROM fm.source_quarantine") == 3

    # Conditional GET: validators come from the last good fetch.
    routes["v8"] = lambda r: csv(HEADER + b"C,2026-12-05,2300,0\n", ETag='"e8"')
    assert (await run("v8", timedelta(hours=6))).status == "PUBLISHED"
    routes["v9"] = lambda r: (
        httpx.Response(304) if r.headers.get("If-None-Match") == '"e8"' else csv(b"")
    )
    assert (await run("v9", timedelta(hours=7))).status == "NOT_MODIFIED"

    # When conditional_get_across_versions is False (e.g. GFS node-set changes), old ETag is not sent.
    class ScopedAdapter(Adapter):
        def request(self, key: PartitionKey) -> FetchRequest:
            return FetchRequest(
                url=f"https://{HOST}/{key.partition}/{key.requested_version}.csv",
                conditional_get_across_versions=False,
            )

    seen_headers: list[dict[str, str]] = []

    def _v9b(r: httpx.Request) -> httpx.Response:
        seen_headers.append(dict(r.headers))
        return csv(HEADER + b"C,2026-12-05,2300,0\n")

    routes["v9b"] = _v9b
    clock.now = T0 + timedelta(hours=7, minutes=5)
    scoped_key = PartitionKey(
        source_id="synthetic_market", partition="2026-12-05", requested_version="v9b"
    )
    async with build_client(httpx.MockTransport(handler)) as client:
        scoped_res = await run_partition(
            sessions, ScopedAdapter(m), scoped_key, client=client, store=store, clock=clock,
            allow_synthetic=True, policy=FetchPolicy(max_attempts=1),
        )  # fmt: skip
    assert scoped_res.status == "UNCHANGED"
    assert "if-none-match" not in {k.lower() for k in seen_headers[0]}
    zero = await as_of(timedelta(hours=8))
    assert (
        zero['["C","2026-12-05"]'].record["values"]["arrivals_t"] == "0"
    )  # reported zero stays zero

    # Lease fencing: a fetch that outlives its lease cannot publish.
    def slow(r: httpx.Request) -> httpx.Response:
        clock.now += timedelta(hours=1)
        return csv(HEADER + b"D,2026-12-05,2000,1\n")

    routes["v10"] = slow
    lost = await run("v10", timedelta(hours=9), lease_seconds=120)
    assert lost.status == "LEASE_LOST" and '["D","2026-12-05"]' not in await as_of(
        timedelta(days=1)
    )
    routes["v10"] = lambda r: csv(HEADER + b"D,2026-12-05,2000,1\n")
    reclaimed = await run("v10", timedelta(hours=12))
    assert (reclaimed.status, reclaimed.attempt) == ("PUBLISHED", 2)

    # Manifest drift on a finished key and disabled sources are refused.
    changed = await run("v1", timedelta(hours=13), mf=manifest(stale_after_seconds=60))
    assert changed.status == "MANIFEST_CHANGED"
    runs = await scalar("SELECT count(*) FROM fm.ingestion_runs")
    assert (await run("v11", timedelta(hours=13), allow_synthetic=False)).status == "DISABLED"
    assert await scalar("SELECT count(*) FROM fm.ingestion_runs") == runs

    # Database invariants: append-only revisions and read-only API role.
    for sql, why in (
        ("UPDATE fm.source_record_revisions SET record='{}'", "permission denied"),
        ("DELETE FROM fm.source_record_revisions", "permission denied"),
        (
            """INSERT INTO fm.source_record_revisions(source_id,natural_key,revision,content_sha256,partition_id,
           effective_at,available_at,record) SELECT source_id,natural_key,revision+1,content_sha256,
           partition_id,effective_at,available_at,record FROM fm.source_record_revisions
           ORDER BY revision DESC LIMIT 1""",
            "Source revision must be",
        ),
        (
            "SET SESSION AUTHORIZATION DEFAULT; SET LOCAL ROLE farmmargin_app; "
            "INSERT INTO fm.source_events(source_id,partition_id,kind,created_at) "
            "SELECT source_id,id,'PARTITION_PUBLISHED',now() FROM fm.source_partitions LIMIT 1",
            "permission denied",
        ),
    ):
        with pytest.raises(DBAPIError, match=why):
            async with conn.begin_nested():
                await conn.exec_driver_sql(sql)
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    await conn.exec_driver_sql("SET LOCAL ROLE farmmargin_app")
    assert len(await as_of(timedelta(days=1))) == 4
    with pytest.raises(DBAPIError, match="permission denied"):
        async with conn.begin_nested():
            await conn.exec_driver_sql("SELECT * FROM fm.source_quarantine")
