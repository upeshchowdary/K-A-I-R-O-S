"""Durable turn journal against real PostgreSQL (SYNTHETIC values only)."""

from __future__ import annotations

import asyncio
import os
import selectors
from collections.abc import Awaitable, Callable, Iterator
from datetime import UTC, datetime
from decimal import Decimal
from typing import TypeVar
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import ConnectionPoolEntry, NullPool

from farmmargin.infrastructure.checkpoint_store import CheckpointKeys
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.turn_journal import DbTurnJournal, TurnJournalError
from farmmargin.intelligence.graph.orchestrator import (
    Answer,
    AnswerOrigin,
    AnswerValue,
    Node,
    OutcomeKind,
    Reason,
    TurnOutcome,
    _Final,
)
from farmmargin.intelligence.graph.state import AgentState
from farmmargin.intelligence.mcp.facade import Envelope
from farmmargin.intelligence.providers.gateway import Attempt, Completion, Outcome, Status

pytestmark = [pytest.mark.db, pytest.mark.integration]
ROLES = ("farmmargin_app", "farmmargin_owner", "farmmargin_ingest")
K1 = CheckpointKeys("k1", {"k1": b"1" * 40})
K2 = CheckpointKeys("k2", {"k1": b"1" * 40, "k2": b"2" * 40})
T = TypeVar("T")
AT = datetime(2026, 12, 12, 6, 0, tzinfo=UTC)
SECRET = "SYNTHETIC-farmer-words-xyzzy"


class Env:
    def __init__(self, admin: Engine, url: str, a: UUID, b: UUID) -> None:
        self.admin, self.url, self.a, self.b = admin, url, a, b

    def run(self, work: Callable[[async_sessionmaker[AsyncSession]], Awaitable[T]]) -> T:
        async def go() -> T:
            engine = create_async_engine(self.url, poolclass=NullPool)

            @event.listens_for(engine.sync_engine, "connect")
            def restrict(dbapi: DBAPIConnection, entry: ConnectionPoolEntry) -> None:
                cur = dbapi.cursor()
                try:
                    cur.execute("SET SESSION AUTHORIZATION farmmargin_app")
                finally:
                    cur.close()
                dbapi.commit()

            try:
                return await work(async_sessionmaker(engine))
            finally:
                await engine.dispose()

        with asyncio.Runner(
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
        ) as runner:
            return runner.run(go())

    def journal(
        self, tenant: UUID, keys: CheckpointKeys = K1
    ) -> Callable[[async_sessionmaker[AsyncSession]], DbTurnJournal]:
        return lambda sessions: DbTurnJournal(sessions, tenant, keys)


@pytest.fixture(scope="module")
def env() -> Iterator[Env]:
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
    a, b = uuid4(), uuid4()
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
            for t in (a, b):
                c.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": t})
        created = True
        yield Env(admin, url, a, b)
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


def model_outcome() -> Outcome:
    return Outcome(
        Status.OK, Completion(SECRET, 10, 5), "m1", (Attempt("m1", "OK"),), (("r", 1),), "PERSONAL"
    )


def envelope() -> Envelope:
    return Envelope("OK", {"price": Decimal("12.50")}, ("ev-1",), AT, None, {}, (), "tr-1")


def final() -> _Final:
    state = AgentState(request_id="r-1", tenant_id="t-1", actor_id="a-1", trace_id="tr-1")
    answer = Answer(
        AnswerOrigin.SERVICE, "T", (AnswerValue("area", Decimal("1.50"), "acre"),), "en", ()
    )
    out = TurnOutcome(OutcomeKind.ANSWERED, Reason.OK_SERVICE, state, (Node.A00,), answer=answer)
    return _Final("fp", out)


def _rows(env: Env, tenant: UUID) -> int:
    with env.admin.connect() as c:
        n = c.execute(
            text("SELECT count(*) FROM fm.turn_journal WHERE tenant_id=:t"), {"t": tenant}
        ).scalar()
        c.rollback()
    assert isinstance(n, int)
    return n


def test_values_survive_a_restart_exactly_and_are_stored_sealed(env: Env) -> None:
    key = "model:th-" + "a" * 40 + ":turn-1:1"

    async def write(s: async_sessionmaker[AsyncSession]) -> None:
        j = DbTurnJournal(s, env.a, K1)
        await j.put(key, model_outcome())
        await j.put("tool:th-" + "a" * 40 + ":turn-1:x", envelope())
        await j.put("final:th-" + "a" * 40 + ":turn-1", final())

    env.run(write)

    async def read(s: async_sessionmaker[AsyncSession]) -> tuple[object, object, object]:
        j = DbTurnJournal(s, env.a, K1)  # a new instance, as after a process restart
        return (
            await j.get(key),
            await j.get("tool:th-" + "a" * 40 + ":turn-1:x"),
            await j.get("final:th-" + "a" * 40 + ":turn-1"),
        )

    got = env.run(read)
    assert got == (model_outcome(), envelope(), final())
    with env.admin.connect() as c:
        blob = b"".join(
            bytes(r[0]) for r in c.exec_driver_sql("SELECT ciphertext FROM fm.turn_journal")
        )
        c.rollback()
    assert SECRET.encode() not in blob and b"12.50" not in blob


def test_first_write_wins_and_a_missing_key_is_none(env: Env) -> None:
    async def go(s: async_sessionmaker[AsyncSession]) -> tuple[object, object]:
        j = DbTurnJournal(s, env.a, K1)
        await j.put("model:first:1", model_outcome())
        await j.put("model:first:1", Outcome(Status.UNAVAILABLE, None, None, (), (), "PERSONAL"))
        return await j.get("model:first:1"), await j.get("model:never:1")

    first, never = env.run(go)
    assert first == model_outcome() and never is None


def test_another_tenant_cannot_read_the_key(env: Env) -> None:
    async def go(s: async_sessionmaker[AsyncSession]) -> tuple[object, object]:
        await DbTurnJournal(s, env.a, K1).put("final:iso:1", final())
        return (
            await DbTurnJournal(s, env.b, K1).get("final:iso:1"),
            await DbTurnJournal(s, env.a, K1).get("final:iso:1"),
        )

    other, own = env.run(go)
    assert other is None and own == final()


def test_key_rotation_old_rows_open_new_rows_use_the_active_key(env: Env) -> None:
    async def go(s: async_sessionmaker[AsyncSession]) -> object:
        await DbTurnJournal(s, env.a, K1).put("final:rot:1", final())
        await DbTurnJournal(s, env.a, K2).put("final:rot:2", final())
        return await DbTurnJournal(s, env.a, K2).get("final:rot:1")

    assert env.run(go) == final()
    with env.admin.connect() as c:
        kids: dict[str, str] = dict(
            c.exec_driver_sql(
                "SELECT key, key_id FROM fm.turn_journal WHERE key LIKE 'final:rot:%%'"
            ).all()
        )
        c.rollback()
    assert kids == {"final:rot:1": "k1", "final:rot:2": "k2"}


def test_a_wrong_key_or_a_moved_ciphertext_is_corrupt_never_a_value(env: Env) -> None:
    async def write(s: async_sessionmaker[AsyncSession]) -> None:
        await DbTurnJournal(s, env.a, K1).put("final:mv:1", final())
        await DbTurnJournal(s, env.a, K1).put("final:mv:2", envelope())

    env.run(write)
    with env.admin.begin() as c:  # superuser moves row 1's bytes onto row 2
        c.exec_driver_sql("SET LOCAL session_replication_role = replica")
        c.exec_driver_sql(
            "UPDATE fm.turn_journal t SET nonce=s.nonce, ciphertext=s.ciphertext,"
            " saved_at=s.saved_at, expires_at=s.expires_at"
            " FROM fm.turn_journal s WHERE t.key='final:mv:2' AND s.key='final:mv:1'"
        )
    wrong = CheckpointKeys("k1", {"k1": b"9" * 40})

    async def read(s: async_sessionmaker[AsyncSession]) -> list[str]:
        codes = []
        for journal, key in (
            (DbTurnJournal(s, env.a, K1), "final:mv:2"),
            (DbTurnJournal(s, env.a, wrong), "final:mv:1"),
        ):
            with pytest.raises(TurnJournalError) as e:
                await journal.get(key)
            codes.append(e.value.code)
        return codes

    assert env.run(read) == ["CORRUPT", "CORRUPT"]


def test_expired_rows_are_not_returned_and_do_not_block_a_fresh_write(env: Env) -> None:
    with env.admin.begin() as c:
        c.execute(
            text("""INSERT INTO fm.turn_journal(tenant_id,key,saved_at,expires_at,key_id,nonce,
            ciphertext) SELECT :t,'final:exp:1',x,x+interval '24 hours','k1',
            decode(repeat('00',12),'hex'),decode(repeat('00',20),'hex')
            FROM (SELECT clock_timestamp()-interval '3 days' AS x) q"""),
            {"t": env.a},
        )

    async def go(s: async_sessionmaker[AsyncSession]) -> tuple[object, object]:
        j = DbTurnJournal(s, env.a, K1)
        before = await j.get("final:exp:1")
        await j.put("final:exp:1", final())
        return before, await j.get("final:exp:1")

    before, after = env.run(go)
    assert before is None and after == final()


def test_bad_keys_and_values_are_refused_and_nothing_is_stored(env: Env) -> None:
    async def go(s: async_sessionmaker[AsyncSession]) -> list[str]:
        j = DbTurnJournal(s, env.a, K1)
        codes = []
        for call in (
            j.get("bad key"),
            j.put("../x", final()),
            j.put("ok:key", Envelope("OK", {"x": 1.5}, (), None, None, {}, (), "t")),
            j.put("ok:key2", object()),
        ):
            with pytest.raises(TurnJournalError) as e:
                await call
            codes.append(e.value.code)
        return codes

    assert env.run(go) == ["BAD_KEY", "BAD_KEY", "ENCODE_FLOAT_REFUSED", "ENCODE_UNREGISTERED_TYPE"]


def test_table_is_append_only_and_live_rows_cannot_be_deleted(env: Env) -> None:
    env.run(lambda s: DbTurnJournal(s, env.a, K1).put("final:ro:1", final()))

    async def attempt(s: async_sessionmaker[AsyncSession]) -> list[str | None]:
        out: list[str | None] = []
        for sql in (
            "UPDATE fm.turn_journal SET key_id='k2'",
            "DELETE FROM fm.turn_journal WHERE key='final:ro:1'",
            "TRUNCATE fm.turn_journal",
        ):
            try:
                async with s() as db, db.begin():
                    await db.execute(
                        text("SELECT set_config('fm.tenant_id', :t, true)"), {"t": str(env.a)}
                    )
                    await db.execute(text(sql))
                out.append(None)
            except DBAPIError as e:
                out.append(getattr(e.orig, "sqlstate", None))
        return out

    # UPDATE and TRUNCATE are refused by the table (and by missing grants); a live row stays
    states = env.run(attempt)
    assert (
        states[0] in {"42501", "FM040"} and states[1] == "FM041" and states[2] in {"42501", "FM040"}
    )
    assert _rows(env, env.a) >= 1
