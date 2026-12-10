"""P08 session checkpoint store against real PostgreSQL RLS (SYNTHETIC agent state only).

Sequential behaviour runs in one rolled-back sandbox as the restricted `farmmargin_app` role. The
concurrent-save test needs two real connections, which cannot see an uncommitted sandbox, so it
commits a throwaway schema and roles, fails if any of them already exist (never skips silently), and always drops them.
"""

import asyncio
import os
import selectors
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, create_engine, event, text
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import ConnectionPoolEntry, NullPool

from farmmargin.infrastructure import checkpoint_store as store
from farmmargin.infrastructure.checkpoint_store import (
    CheckpointCorrupt,
    CheckpointKeys,
    CheckpointStoreError,
    SaveStatus,
)
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.tenant_session import tenant_transaction
from farmmargin.intelligence.graph import state as st
from farmmargin.intelligence.graph.state import AgentState, Checkpoint, ResumeContext, ResumeStatus

pytestmark = [pytest.mark.db, pytest.mark.integration]
HMAC_KEY = b"h" * 32
KEYS = CheckpointKeys("k1", {"k1": b"a" * 32})
ROLES = ("farmmargin_app", "farmmargin_owner", "farmmargin_ingest")
HOUR = timedelta(hours=1)


def _runner() -> asyncio.Runner:
    return asyncio.Runner(
        loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
    )


def _url() -> str:
    raw = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Isolated PostgreSQL URL required")
    return assert_safe_test_database_url(raw).replace("postgresql://", "postgresql+psycopg://")


def _state(tenant: UUID, request: str = "req-1") -> AgentState:
    return AgentState(
        request_id=request,
        tenant_id=str(tenant),
        actor_id="actor-1",
        trace_id="trace-0001",
        farm_id="farm-1",
        snapshot_id="snap-1",
        snapshot_revision=3,
        calls_used=2,
    )


def _cp(tenant: UUID, seq: int, at: datetime, request: str = "req-1") -> Checkpoint:
    return st.save(_state(tenant, request), HMAC_KEY, seq, at)


def _ctx(tenant: UUID, now: datetime) -> ResumeContext:
    return ResumeContext(
        tenant_id=str(tenant),
        actor_id="actor-1",
        authorized=True,
        consents_ok=True,
        snapshot_revision=3,
        source_versions={},
        now=now,
    )


async def _refused(db: AsyncSession, sql: str, sqlstate: str, **args: Any) -> None:
    with pytest.raises(DBAPIError) as e:
        async with db.begin_nested():
            await db.execute(text(sql), args)
    assert getattr(e.value.orig, "sqlstate", None) == sqlstate


def test_checkpoint_store_sequential_behaviour_and_rls() -> None:
    with _runner() as runner:
        runner.run(_sandbox(_url()))


async def _sandbox(url: str) -> None:
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            outer = await conn.begin()
            try:
                await _provision(conn)
                a, b = uuid4(), uuid4()
                for t in (a, b):
                    await conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": t})
                now = await conn.scalar(text("SELECT clock_timestamp()"))
                assert isinstance(now, datetime)
                await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
                sessions = async_sessionmaker(bind=conn, join_transaction_mode="create_savepoint")
                await _migration_conventions()
                await _round_trip_and_replay(sessions, a, now)
                await _cross_tenant(sessions, a, b, now)
                await _append_only_and_grants(sessions, conn, a, now)
                await _expiry_purge_and_erasure(sessions, conn, a, now)
                await _tamper_and_keys(sessions, conn, a, now)
            finally:
                await outer.rollback()
    finally:
        await engine.dispose()


async def _provision(conn: AsyncConnection) -> None:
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


async def _migration_conventions() -> None:
    cfg = Config()
    cfg.set_main_option("script_location", str(Path(store.__file__).with_name("alembic")))
    script = ScriptDirectory.from_config(cfg).get_revision("025_agent_checkpoints")
    assert script is not None and script.down_revision == "024_scenario_runs"
    module = script.module
    with pytest.raises(RuntimeError):  # like every sibling: restore the backup, never downgrade
        module.downgrade()


async def _round_trip_and_replay(
    sessions: async_sessionmaker[AsyncSession], tenant: UUID, now: datetime
) -> None:
    c1 = _cp(tenant, 1, now - 10 * HOUR / 60)
    async with tenant_transaction(sessions, tenant) as db:
        assert await store.save(db, KEYS, tenant, c1) is SaveStatus.SAVED
        got = await store.load_latest(db, KEYS, tenant, c1.thread_id, now)
        assert got == c1 and got.saved_at.tzinfo is not None  # exact round trip, tz-aware
        res = st.resume(got, HMAC_KEY, _ctx(tenant, now))
        assert res.status is ResumeStatus.RESUMED and res.state == _state(tenant)
        row = (
            await db.execute(text("SELECT ciphertext,key_id,expires_at FROM fm.agent_checkpoints"))
        ).one()
        assert c1.payload.encode() not in bytes(row.ciphertext) and row.key_id == "k1"
        assert row.expires_at == c1.saved_at + timedelta(hours=24)

        c2 = _cp(tenant, 2, now - 5 * HOUR / 60)
        assert await store.save(db, KEYS, tenant, c2) is SaveStatus.SAVED
        # Duplicate, older, and older-clock saves are refused and never overwrite.
        assert await store.save(db, KEYS, tenant, c2) is SaveStatus.STALE
        assert await store.save(db, KEYS, tenant, c1) is SaveStatus.STALE
        assert await store.save(db, KEYS, tenant, _cp(tenant, 0, now - 4 * HOUR / 60)) is (
            SaveStatus.STALE
        )
        regress = _cp(tenant, 3, c2.saved_at - timedelta(seconds=1))
        assert await store.save(db, KEYS, tenant, regress) is SaveStatus.STALE
        # A rival copy at the same seq with another MAC cannot replace the first.
        forged = Checkpoint(c2.thread_id, 2, c2.saved_at, c2.payload, "f" * 64)
        assert await store.save(db, KEYS, tenant, forged) is SaveStatus.STALE
        assert await store.load_latest(db, KEYS, tenant, c1.thread_id, now) == c2
        count = await db.scalar(text("SELECT count(*) FROM fm.agent_checkpoints"))
        assert count == 2  # the session is still usable after each refusal
        # Never dated in the future, and the state must be this tenant's and this thread's.
        late = _cp(tenant, 1, now + HOUR, request="req-future")
        assert await store.save(db, KEYS, tenant, late) is SaveStatus.FUTURE_DATED
        other_tenant_state = _cp(uuid4(), 1, now - HOUR / 60, request="req-x")
        assert await store.save(db, KEYS, tenant, other_tenant_state) is (
            SaveStatus.TENANT_MISMATCH
        )
        unknown = _cp(tenant, 5, now - HOUR / 60, request="req-other")
        mismatched = Checkpoint(c1.thread_id, 5, unknown.saved_at, unknown.payload, unknown.mac)
        assert await store.save(db, KEYS, tenant, mismatched) is SaveStatus.THREAD_MISMATCH


async def _cross_tenant(
    sessions: async_sessionmaker[AsyncSession], a: UUID, b: UUID, now: datetime
) -> None:
    c = _cp(a, 1, now - HOUR / 60)  # tenant A's thread already holds seq 1 and 2
    async with tenant_transaction(sessions, b) as db:
        assert await store.load_latest(db, KEYS, b, c.thread_id, now) is None
        # Even naming tenant A, tenant B's scope sees nothing (RLS), same as not found.
        assert await store.load_latest(db, KEYS, a, c.thread_id, now) is None
        # B cannot write into A, nor save A's state as its own.
        with pytest.raises(CheckpointStoreError) as e:
            await store.save(db, KEYS, a, _cp(a, 7, now - HOUR / 60 / 2))
        assert e.value.code == "TENANT_SCOPE"
        assert await store.save(db, KEYS, b, c) is SaveStatus.TENANT_MISMATCH
        assert await store.delete_thread(db, b, c.thread_id) == 0
        assert await store.delete_thread(db, a, c.thread_id) == 0
        assert await db.scalar(text("SELECT count(*) FROM fm.agent_checkpoints")) == 0
        # B's own checkpoints are its own, whatever A holds.
        own = _cp(b, 1, now - HOUR / 60)
        assert await store.save(db, KEYS, b, own) is SaveStatus.SAVED
        assert await store.load_latest(db, KEYS, b, own.thread_id, now) == own
    async with tenant_transaction(sessions, a) as db:
        assert await store.load_latest(db, KEYS, a, own.thread_id, now) is None
        latest = await store.load_latest(db, KEYS, a, c.thread_id, now)
        assert latest is not None and latest.seq == 2  # A's rows untouched by B


async def _append_only_and_grants(
    sessions: async_sessionmaker[AsyncSession], conn: AsyncConnection, a: UUID, now: datetime
) -> None:
    async with tenant_transaction(sessions, a) as db:
        await _refused(db, "UPDATE fm.agent_checkpoints SET mac=mac", "42501")
        await _refused(db, "UPDATE fm.agent_checkpoints SET ciphertext=ciphertext", "42501")
        await _refused(db, "TRUNCATE fm.agent_checkpoints", "42501")
        await _refused(db, "SELECT * FROM fm.agent_checkpoint_heads", "42501")
        await _refused(
            db,
            "INSERT INTO fm.agent_checkpoint_heads VALUES (:t,'th-'||repeat('0',40),1,now())",
            "42501",
            t=a,
        )
        await _refused(db, "SELECT fm.agent_checkpoint_head()", "42501")
        # DELETE is granted, but a live row is refused unless its thread is being erased.
        await _refused(db, "DELETE FROM fm.agent_checkpoints", "FM004")
        # Shape checks the application cannot bypass.
        base = dict(t=a, n=b"\x00" * 12, c=b"\x01" * 32, m="a" * 64)
        ins = """INSERT INTO fm.agent_checkpoints(tenant_id,thread_id,seq,saved_at,expires_at,mac,
            key_id,nonce,ciphertext) VALUES (:t,:th,:s,:at,:ex,:m,:k,:n,:c)"""
        ok = dict(base, th="th-" + "1" * 40, s=1, at=now, ex=now + timedelta(hours=24), k="k1")
        for bad in (
            dict(ex=now + timedelta(hours=25)),  # retention cannot be stretched
            dict(th="th-xyz"),
            dict(s=-1),
            dict(m="A" * 64),
            dict(k="k 1"),
            dict(n=b"\x00" * 11),
            dict(c=b""),
            dict(c=b"\x01" * 65_553),
        ):
            await _refused(db, ins, "23514", **{**ok, **bad})
    # Even the superuser path cannot update or truncate: the triggers refuse first.
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    for sql in ("UPDATE fm.agent_checkpoints SET mac=mac", "TRUNCATE fm.agent_checkpoints"):
        with pytest.raises(DBAPIError) as e:
            async with conn.begin_nested():
                await conn.exec_driver_sql(sql)
        assert getattr(e.value.orig, "sqlstate", None) == "FM005"
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")


async def _expiry_purge_and_erasure(
    sessions: async_sessionmaker[AsyncSession], conn: AsyncConnection, a: UUID, now: datetime
) -> None:
    old = _cp(a, 1, now - 25 * HOUR, request="req-old")
    mixed_old = _cp(a, 1, now - 25 * HOUR, request="req-mixed")
    mixed_new = _cp(a, 2, now - HOUR, request="req-mixed")
    erased1 = _cp(a, 1, now - HOUR / 60, request="req-erase")
    erased2 = _cp(a, 2, now - HOUR / 120, request="req-erase")
    async with tenant_transaction(sessions, a) as db:
        for c in (old, mixed_old, mixed_new, erased1, erased2):
            assert await store.save(db, KEYS, a, c) is SaveStatus.SAVED
        # An expired newest row is not returned, and nothing older stands in for it.
        assert await store.load_latest(db, KEYS, a, old.thread_id, now) is None
        assert await store.load_latest(db, KEYS, a, mixed_old.thread_id, now) == mixed_new
        edge = old.saved_at + timedelta(hours=24)
        assert await store.load_latest(db, KEYS, a, old.thread_id, edge - timedelta(seconds=1))
        assert await store.load_latest(db, KEYS, a, old.thread_id, edge) is None  # age <= 24 h
        with pytest.raises(CheckpointStoreError):
            await store.load_latest(db, KEYS, a, old.thread_id, datetime(2026, 12, 10))

        # Purge removes exactly the expired rows (old, mixed_old); live rows stay.
        assert await store.purge_expired(db, a, now) == 2
        assert await db.scalar(text("SELECT count(*) FROM fm.agent_checkpoints")) == 5
        assert await store.load_latest(db, KEYS, a, mixed_old.thread_id, now) == mixed_new
        # A caller clock far ahead cannot delete live rows (capped at the database clock).
        assert await store.purge_expired(db, a, now + 400 * HOUR) == 0
        # A purged older checkpoint cannot be replayed in front of the newer one still stored.
        assert await store.save(db, KEYS, a, mixed_old) is SaveStatus.STALE

        # Erasure removes every row of the thread, nothing else.
        assert await store.delete_thread(db, a, erased1.thread_id) == 2
        assert await store.load_latest(db, KEYS, a, erased1.thread_id, now) is None
        assert await store.load_latest(db, KEYS, a, mixed_new.thread_id, now) == mixed_new
        # ... and a captured copy cannot bring the erased thread back while it could be resumed.
        assert await store.save(db, KEYS, a, erased2) is SaveStatus.STALE
        assert await store.save(db, KEYS, a, erased1) is SaveStatus.STALE
        assert await db.scalar(text("SELECT count(*) FROM fm.agent_checkpoints")) == 3
        assert await db.scalar(text("SELECT current_setting('fm.checkpoint_erase',true)")) == ""
        # The erased thread continues with a newer checkpoint, if the caller keeps going.
        resumed = _cp(a, 3, now - HOUR / 240, request="req-erase")
        assert await store.save(db, KEYS, a, resumed) is SaveStatus.SAVED
        assert await db.scalar(text("SELECT count(*) FROM fm.agent_checkpoints")) == 4

    # Replay heads: dropped for the thread that could no longer be resumed (purged above), kept
    # for the live thread and for the erased one (no payload, just the high-water mark).
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    heads = "SELECT count(*) FROM fm.agent_checkpoint_heads WHERE thread_id=:th"
    assert await conn.scalar(text(heads), {"th": old.thread_id}) == 0
    assert await conn.scalar(text(heads), {"th": mixed_new.thread_id}) == 1
    assert await conn.scalar(text(heads), {"th": erased1.thread_id}) == 1
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")


async def _tamper_and_keys(
    sessions: async_sessionmaker[AsyncSession], conn: AsyncConnection, a: UUID, now: datetime
) -> None:
    c1 = _cp(a, 1, now - 3 * HOUR / 60, request="req-tamper")
    async with tenant_transaction(sessions, a) as db:
        assert await store.save(db, KEYS, a, c1) is SaveStatus.SAVED
        # Wrong key and unknown key id: an error, never a guess or a fallback.
        wrong = CheckpointKeys("k1", {"k1": b"b" * 32})
        with pytest.raises(CheckpointCorrupt):
            await store.load_latest(db, wrong, a, c1.thread_id, now)
        lost = CheckpointKeys("k2", {"k2": b"a" * 32})
        with pytest.raises(CheckpointStoreError) as e:
            await store.load_latest(db, lost, a, c1.thread_id, now)
        assert e.value.code == "UNKNOWN_KEY"
        # Rotation: new rows use the new key, the older row still opens with it in the ring.
        ring = CheckpointKeys("k2", {"k1": b"a" * 32, "k2": b"c" * 32})
        c2 = _cp(a, 2, now - 2 * HOUR / 60, request="req-tamper")
        assert await store.save(db, ring, a, c2) is SaveStatus.SAVED
        assert await store.load_latest(db, ring, a, c1.thread_id, now) == c2
        kids = await db.execute(
            text("SELECT key_id FROM fm.agent_checkpoints WHERE thread_id=:th ORDER BY seq"),
            {"th": c1.thread_id},
        )
        assert [r.key_id for r in kids] == ["k1", "k2"]

    # Row tampering done outside the application path (as the database owner of the test login).
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    moved = """INSERT INTO fm.agent_checkpoints(tenant_id,thread_id,seq,saved_at,expires_at,mac,
        key_id,nonce,ciphertext) SELECT tenant_id,thread_id,3,saved_at+interval '1 second',
        expires_at+interval '1 second',mac,key_id,nonce,ciphertext FROM fm.agent_checkpoints
        WHERE thread_id=:th AND seq=2"""
    await conn.execute(text(moved), {"th": c1.thread_id})
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
    async with tenant_transaction(sessions, a) as db:
        # The newest row is a ciphertext moved from another seq: corrupt, and seq 2 is not used.
        with pytest.raises(CheckpointCorrupt):
            await store.load_latest(db, ring, a, c1.thread_id, now)


# ---- real concurrency: two connections, one committed throwaway schema --------------------------
def test_concurrent_saves_of_one_seq_exactly_one_wins() -> None:
    url = _url()
    probe = create_engine(url)
    try:
        with probe.connect() as c:
            taken = c.exec_driver_sql(
                "SELECT (SELECT count(*) FROM pg_roles WHERE rolname = ANY(%s))"
                " + (SELECT count(*) FROM pg_namespace WHERE nspname='fm')",
                (list(ROLES),),
            ).scalar()
            c.rollback()
    finally:
        probe.dispose()
    if taken:
        # a leftover must fail loudly: a silent skip would hide the only proof of one winner
        pytest.fail("farmmargin roles or schema fm already exist; refusing to touch them")
    with _runner() as runner:
        runner.run(_concurrent(url))


async def _concurrent(url: str) -> None:
    admin = create_engine(url)
    tenant = uuid4()
    created = False
    pool: Any = None
    try:
        with admin.begin() as c:
            for sql in (
                "CREATE ROLE farmmargin_app NOLOGIN NOSUPERUSER NOBYPASSRLS",
                "CREATE ROLE farmmargin_owner NOLOGIN NOSUPERUSER NOBYPASSRLS",
                "CREATE ROLE farmmargin_ingest NOLOGIN NOSUPERUSER NOBYPASSRLS",
                "CREATE SCHEMA fm AUTHORIZATION farmmargin_owner",
                "SET LOCAL ROLE farmmargin_owner",
            ):
                c.exec_driver_sql(sql)
            upgrade(c)
            c.exec_driver_sql("RESET ROLE")
            c.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": tenant})
        created = True
        pool = create_async_engine(url, poolclass=NullPool)

        @event.listens_for(pool.sync_engine, "connect")
        def restrict(dbapi: DBAPIConnection, entry: ConnectionPoolEntry) -> None:
            cur = dbapi.cursor()
            try:
                cur.execute("SET SESSION AUTHORIZATION farmmargin_app")
            finally:
                cur.close()
            dbapi.commit()

        sessions = async_sessionmaker(pool)
        with admin.connect() as c:
            now = c.exec_driver_sql("SELECT clock_timestamp()").scalar()
            c.rollback()
        assert isinstance(now, datetime)
        await _race(sessions, tenant, now, rolls_back=False)
        await _race(sessions, tenant, now, rolls_back=True)
        await _later_seq_waits_then_wins(sessions, tenant, now)
    finally:
        if pool is not None:
            await pool.dispose()
        if created:
            with admin.begin() as c:
                c.exec_driver_sql("DROP SCHEMA IF EXISTS fm CASCADE")
                c.exec_driver_sql(
                    "DROP OWNED BY farmmargin_app, farmmargin_owner, farmmargin_ingest"
                )
                for role in ROLES:
                    c.exec_driver_sql(f"DROP ROLE IF EXISTS {role}")
        admin.dispose()


async def _contend(
    sessions: async_sessionmaker[AsyncSession],
    tenant: UUID,
    first: Checkpoint,
    second: Checkpoint,
    *,
    rolls_back: bool,
) -> tuple[SaveStatus | None, SaveStatus]:
    """First inserts and holds its transaction open; second must block on it, then resolve."""
    inserted, release = asyncio.Event(), asyncio.Event()

    async def one() -> SaveStatus | None:
        try:
            async with tenant_transaction(sessions, tenant) as db:
                status = await store.save(db, KEYS, tenant, first)
                inserted.set()
                await release.wait()
                if rolls_back:
                    raise ArithmeticError("synthetic rollback")
                return status
        except ArithmeticError:
            return None  # rolled back: it stored nothing

    async def two() -> SaveStatus:
        await inserted.wait()
        async with tenant_transaction(sessions, tenant) as db:
            await db.execute(text("SET LOCAL lock_timeout='20s'"))
            return await store.save(db, KEYS, tenant, second)

    t1, t2 = asyncio.create_task(one()), asyncio.create_task(two())
    await inserted.wait()
    await asyncio.sleep(1.0)
    assert not t2.done()  # blocked on the first writer's row lock: saves are serialized
    release.set()
    return await asyncio.wait_for(t1, 30), await asyncio.wait_for(t2, 30)


async def _race(
    sessions: async_sessionmaker[AsyncSession], tenant: UUID, now: datetime, *, rolls_back: bool
) -> None:
    request = "req-race-rb" if rolls_back else "req-race"
    cp1 = _cp(tenant, 4, now - HOUR / 60, request=request)
    cp2 = Checkpoint(cp1.thread_id, 4, cp1.saved_at, cp1.payload, "f" * 64)  # same seq, rival copy
    a, b = await _contend(sessions, tenant, cp1, cp2, rolls_back=rolls_back)
    async with tenant_transaction(sessions, tenant) as db:
        stored = await store.load_latest(db, KEYS, tenant, cp1.thread_id, now)
    if rolls_back:
        # The holder never committed: the rival takes the seq and exactly one row exists.
        assert a is None and b is SaveStatus.SAVED and stored == cp2
    else:
        assert (a, b) == (SaveStatus.SAVED, SaveStatus.STALE) and stored == cp1
    async with tenant_transaction(sessions, tenant) as db:
        n = await db.scalar(
            text("SELECT count(*) FROM fm.agent_checkpoints WHERE thread_id=:t"),
            {"t": cp1.thread_id},
        )
    assert n == 1


async def _later_seq_waits_then_wins(
    sessions: async_sessionmaker[AsyncSession], tenant: UUID, now: datetime
) -> None:
    cp1 = _cp(tenant, 1, now - 2 * HOUR / 60, request="req-order")
    cp2 = _cp(tenant, 2, now - HOUR / 60, request="req-order")
    a, b = await _contend(sessions, tenant, cp1, cp2, rolls_back=False)
    assert (a, b) == (SaveStatus.SAVED, SaveStatus.SAVED)
    # Reverse order: the older one arriving second is refused.
    cp4 = _cp(tenant, 4, now - HOUR / 120, request="req-order")
    cp3 = _cp(tenant, 3, now - HOUR / 90, request="req-order")
    a, b = await _contend(sessions, tenant, cp4, cp3, rolls_back=False)
    assert (a, b) == (SaveStatus.SAVED, SaveStatus.STALE)
    async with tenant_transaction(sessions, tenant) as db:
        latest = await store.load_latest(db, KEYS, tenant, cp1.thread_id, now)
    assert latest == cp4
