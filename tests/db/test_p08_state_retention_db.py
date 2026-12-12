"""Scheduled state retention against real PostgreSQL (SYNTHETIC ids only).

Seeds expired and live checkpoints, approval keys and preference events for two tenants, runs one
pass as the restricted application login, and proves exactly the expired rows went, nothing of the
other tenant's live data, and that a failing tenant does not stop the pass.
"""

from __future__ import annotations

import asyncio
import selectors
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import ConnectionPoolEntry, NullPool

from farmmargin.application.state_retention import run_pass
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade

pytestmark = [pytest.mark.db, pytest.mark.integration]
ROLES = ("farmmargin_app", "farmmargin_owner", "farmmargin_ingest")


class Env:
    def __init__(self, admin: Engine, url: str, a: UUID, b: UUID, fa: UUID, fb: UUID) -> None:
        self.admin, self.url, self.a, self.b, self.fa, self.fb = admin, url, a, b, fa, fb

    def count(self, table: str, tenant: UUID) -> int:
        with self.admin.connect() as c:
            n = c.execute(
                text(f"SELECT count(*) FROM fm.{table} WHERE tenant_id=:t"), {"t": tenant}
            ).scalar()
            c.rollback()
        assert isinstance(n, int)
        return n


def _runner() -> asyncio.Runner:
    return asyncio.Runner(
        loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
    )


@pytest.fixture(scope="module")
def env() -> Iterator[Env]:
    import os

    raw = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Isolated PostgreSQL URL required")
    url = assert_safe_test_database_url(raw).replace("postgresql://", "postgresql+psycopg://")
    admin = create_engine(url, poolclass=NullPool)
    with admin.connect() as c:
        taken = c.exec_driver_sql(
            "SELECT (SELECT count(*) FROM pg_roles WHERE rolname = ANY(%s))"
            " + (SELECT count(*) FROM pg_namespace WHERE nspname='fm')",
            (list(ROLES),),
        ).scalar()
        c.rollback()
    if taken:
        admin.dispose()
        pytest.fail("farmmargin roles or schema fm already exist; refusing to touch them")
    a, b, fa, fb = uuid4(), uuid4(), uuid4(), uuid4()
    created = False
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
            for t, f in ((a, fa), (b, fb)):
                c.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": t})
                c.execute(
                    text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
                    {"f": f, "t": t},
                )
        created = True
        yield Env(admin, url, a, b, fa, fb)
    finally:
        if created:
            with admin.begin() as c:
                c.exec_driver_sql("DROP SCHEMA IF EXISTS fm CASCADE")
                c.exec_driver_sql(
                    "DROP OWNED BY farmmargin_app, farmmargin_owner, farmmargin_ingest"
                )
                for role in ROLES:
                    c.exec_driver_sql(f"DROP ROLE IF EXISTS {role}")
        admin.dispose()


def _seed(env: Env, tenant: UUID, farm: UUID) -> None:
    with env.admin.begin() as c:
        for i, age in enumerate(("3 days", "0 seconds")):  # expired, live
            c.execute(
                text(f"""INSERT INTO fm.agent_checkpoints(tenant_id,thread_id,seq,saved_at,
                expires_at,mac,key_id,nonce,ciphertext) SELECT :t,'th-'||repeat('a',40),:s,
                x, x + interval '24 hours', repeat('c',64), 'k1', decode(repeat('00',12),'hex'),
                decode(repeat('00',20),'hex') FROM (SELECT clock_timestamp() - interval '{age}'
                AS x) q"""),
                {"t": tenant, "s": i},
            )
        for k, age in (("final:old", "3 days"), ("final:new", "0 seconds")):
            c.execute(
                text(f"""INSERT INTO fm.turn_journal(tenant_id,key,saved_at,expires_at,key_id,
                nonce,ciphertext) SELECT :t,:k,x,x + interval '24 hours','k1',
                decode(repeat('00',12),'hex'),decode(repeat('00',20),'hex')
                FROM (SELECT clock_timestamp() - interval '{age}' AS x) q"""),
                {"t": tenant, "k": k},
            )
        # the insert trigger forbids backdating past retention; a restored old row is what this is
        c.exec_driver_sql("SET LOCAL session_replication_role = replica")
        for h, age in ((uuid4().hex * 2, "3 days"), (uuid4().hex * 2, "-1 hour")):
            c.execute(
                text(f"""INSERT INTO fm.approval_consumed(tenant_id,key_hash,kind,expires_at)
                VALUES (:t,:h,'NONCE', clock_timestamp() - interval '{age}')"""),
                {"t": tenant, "h": h},
            )
        c.exec_driver_sql("SET LOCAL session_replication_role = origin")
        # an unconfirmed OBSERVED proposal past its 90 days, and a fresh farmer-stated one
        for eid, src, role, age in (
            ("old-obs", "OBSERVED", "SYSTEM", "200 days"),
            ("new-fs", "FARMER_STATED", "FARMER", "1 day"),
        ):
            c.execute(
                text(f"""INSERT INTO fm.farm_preference_events(tenant_id,farm_id,event_id,kind,
                pref_key,recorded_at,actor_id,actor_role,actor_authorized,value_token,source,
                evidence_id) VALUES (:t,:f,:e,'PROPOSED',
                CASE WHEN :e='old-obs' THEN 'response_language' ELSE 'channel' END,
                clock_timestamp() - interval '{age}', 'u-1', :role, true,
                CASE WHEN :e='old-obs' THEN 'en' ELSE 'voice' END, :src, 'ev-1')"""),
                {"t": tenant, "f": farm, "e": eid, "role": role, "src": src},
            )


def test_one_pass_removes_expired_state_of_every_tenant_and_nothing_live(env: Env) -> None:
    for t, f in ((env.a, env.fa), (env.b, env.fb)):
        _seed(env, t, f)
    before = {
        t: (
            env.count("agent_checkpoints", t),
            env.count("approval_consumed", t),
            env.count("farm_preference_events", t),
        )
        for t in (env.a, env.b)
    }
    assert set(before.values()) == {(2, 2, 2)}

    async def go() -> Any:
        engine = create_async_engine(env.url, poolclass=NullPool)

        @event.listens_for(engine.sync_engine, "connect")
        def restrict(dbapi: DBAPIConnection, entry: ConnectionPoolEntry) -> None:
            cur = dbapi.cursor()
            try:
                cur.execute("SET SESSION AUTHORIZATION farmmargin_app")
            finally:
                cur.close()
            dbapi.commit()

        try:
            return await run_pass(
                async_sessionmaker(engine), [env.a, env.b, env.a], datetime.now(UTC)
            )
        finally:
            await engine.dispose()

    with _runner() as runner:
        report = runner.run(go())
    assert report.failures == {}
    assert (report.tenants, report.farms) == (2, 2)
    assert report.checkpoints_deleted == 2
    assert report.approval_keys_deleted == 2
    assert report.journal_rows_deleted == 2
    assert report.preference_events_deleted == 2
    for t in (env.a, env.b):  # one expired and one live of each kind remains
        assert env.count("agent_checkpoints", t) == 1
        assert env.count("approval_consumed", t) == 1
        assert env.count("turn_journal", t) == 1
        assert env.count("farm_preference_events", t) == 1
    with env.admin.connect() as c:
        left = c.exec_driver_sql("SELECT event_id FROM fm.farm_preference_events").all()
        c.rollback()
    assert {r[0] for r in left} == {"new-fs"}


def test_a_failing_login_is_counted_by_code_and_never_raises(env: Env) -> None:
    async def go() -> Any:
        engine = create_async_engine(env.url, poolclass=NullPool)  # superuser: not restricted
        try:
            return await run_pass(async_sessionmaker(engine), [env.a, env.b], datetime.now(UTC))
        finally:
            await engine.dispose()

    with _runner() as runner:
        report = runner.run(go())
    assert report.failures and set(report.failures) <= {
        "TENANT_PURGE_FAILED",
        "FARM_LIST_FAILED",
    }
    assert report.checkpoints_deleted == report.approval_keys_deleted == 0
    assert "farm" not in str(report.failures).lower().replace("farm_list", "")
