"""Approval-token nonce ledger against real PostgreSQL (SYNTHETIC ids only).

The race tests need real, separately committing connections, so this module commits a throwaway
`fm` schema and roles, FAILS (never skips) if any of them already exist, and always drops them.
All ledger work runs as the restricted `farmmargin_app` login; the owner and superuser are used
only to prove that triggers bind every role and to seed.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import AbstractContextManager, contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, Engine, create_engine, event, text
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.exc import DBAPIError
from sqlalchemy.pool import ConnectionPoolEntry, NullPool

from farmmargin.infrastructure import nonce_ledger as nl
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.nonce_ledger import (
    DbNonceLedger,
    NonceLedgerError,
    tenant_connection,
)
from farmmargin.intelligence.mcp.approval import (
    ActionView,
    ApprovalVerifier,
    KeyRing,
    Reason,
    VerifiedCaller,
    mint_approval_token,
)
from farmmargin.intelligence.roles import ActorRole

pytestmark = [pytest.mark.db, pytest.mark.integration]
ROLES = ("farmmargin_app", "farmmargin_owner", "farmmargin_ingest")
RETENTION = timedelta(seconds=15 * 60 + 60 + 60 * 60)
HASH = "c" * 64
KEYS = KeyRing({"k1": b"k1-" + b"A" * 40}, "k1")
Scope = Callable[[], AbstractContextManager[Connection]]


class Env:
    def __init__(self, admin: Engine, app: Engine, a: UUID, b: UUID) -> None:
        self.admin, self.app, self.a, self.b = admin, app, a, b

    def scope(self, tenant: UUID) -> Scope:
        return tenant_connection(self.app, tenant)

    def ledger(self, tenant: UUID) -> DbNonceLedger:
        return DbNonceLedger(self.scope(tenant))

    def now(self) -> datetime:
        with self.admin.connect() as c:
            value = c.exec_driver_sql("SELECT clock_timestamp()").scalar()
            c.rollback()
        assert isinstance(value, datetime)
        return value

    def rows(self, tenant: UUID | None = None) -> int:
        sql = "SELECT count(*) FROM fm.approval_consumed"
        with self.admin.connect() as c:
            if tenant is None:
                n = c.exec_driver_sql(sql).scalar()
            else:
                n = c.execute(text(sql + " WHERE tenant_id=:t"), {"t": tenant}).scalar()
            c.rollback()
        assert isinstance(n, int)
        return n


def _nonce_key(tenant: UUID, nonce: str | None = None) -> str:
    return f"nonce:{tenant}:{nonce or uuid4().hex}"


def _url() -> str:
    import os

    raw = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Isolated PostgreSQL URL required")
    return assert_safe_test_database_url(raw).replace("postgresql://", "postgresql+psycopg://")


@pytest.fixture(scope="module")
def env() -> Iterator[Env]:
    url = _url()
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
        # a leftover must fail loudly: a silent skip would hide the only proof of one winner
        pytest.fail("farmmargin roles or schema fm already exist; refusing to touch them")
    a, b = uuid4(), uuid4()
    created = False
    app = create_engine(url, poolclass=NullPool)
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

        @event.listens_for(app, "connect")
        def restrict(dbapi: DBAPIConnection, entry: ConnectionPoolEntry) -> None:
            cur = dbapi.cursor()
            try:
                cur.execute("SET SESSION AUTHORIZATION farmmargin_app")
            finally:
                cur.close()
            dbapi.commit()

        yield Env(admin, app, a, b)
    finally:
        app.dispose()
        if created:
            with admin.begin() as c:
                c.exec_driver_sql("DROP SCHEMA IF EXISTS fm CASCADE")
                c.exec_driver_sql(
                    "DROP OWNED BY farmmargin_app, farmmargin_owner, farmmargin_ingest"
                )
                for role in ROLES:
                    c.exec_driver_sql(f"DROP ROLE IF EXISTS {role}")
        admin.dispose()


def _sqlstate(e: pytest.ExceptionInfo[DBAPIError]) -> str | None:
    return getattr(e.value.orig, "sqlstate", None)


def _refused(
    engine: Engine,
    sql: str,
    sqlstate: str,
    *,
    tenant: UUID | None = None,
    role: str | None = None,
    **params: Any,
) -> None:
    """Run one statement in its own transaction and demand this SQLSTATE; nothing is kept."""
    with engine.connect() as c, pytest.raises(DBAPIError) as e:
        if role:
            c.exec_driver_sql(f"SET LOCAL ROLE {role}")
        if tenant:
            c.execute(text("SELECT set_config('fm.tenant_id', :t, true)"), {"t": str(tenant)})
        c.execute(text(sql), params)
    assert _sqlstate(e) == sqlstate


def _seed(env: Env, tenant: UUID, expires: datetime, key_hash: str | None = None) -> str:
    """Seed as superuser (RLS bypassed); the table's own triggers still apply."""
    h = key_hash or uuid4().hex + uuid4().hex
    with env.admin.begin() as c:
        c.execute(
            text(
                "INSERT INTO fm.approval_consumed(tenant_id,key_hash,kind,expires_at)"
                " VALUES (:t,:h,'NONCE',:e)"
            ),
            {"t": tenant, "h": h, "e": expires},
        )
    return h


def test_migration_follows_the_chain_and_never_downgrades() -> None:
    cfg = Config()
    cfg.set_main_option("script_location", str(Path(nl.__file__).with_name("alembic")))
    script = ScriptDirectory.from_config(cfg).get_revision("027_approval_nonces")
    assert script is not None and script.down_revision == "026_farm_preferences"
    with pytest.raises(RuntimeError):
        script.module.downgrade()


def test_table_is_typed_columns_only_and_functions_are_pinned(env: Env) -> None:
    with env.admin.connect() as c:
        cols = {
            r[0]: r[1]
            for r in c.exec_driver_sql(
                "SELECT column_name, data_type FROM information_schema.columns"
                " WHERE table_schema='fm' AND table_name='approval_consumed'"
            )
        }
        assert cols == {
            "tenant_id": "uuid",
            "key_hash": "text",
            "kind": "text",
            "action_id": "text",
            "expires_at": "timestamp with time zone",
            "consumed_at": "timestamp with time zone",
        }
        funcs = {
            r[0]: (r[1], r[2])
            for r in c.exec_driver_sql(
                "SELECT proname, prosecdef, proconfig FROM pg_proc p JOIN pg_namespace n"
                " ON n.oid=p.pronamespace WHERE n.nspname='fm' AND proname IN"
                " ('purge_approval_consumed','consume_approval_key','approval_retention')"
            )
        }
        c.rollback()
    assert funcs["purge_approval_consumed"] == (True, ["search_path=pg_catalog"])
    assert funcs["consume_approval_key"] == (False, ["search_path=pg_catalog"])
    assert funcs["approval_retention"][1] == ["search_path=pg_catalog"]
    with env.admin.connect() as c:
        seconds = c.exec_driver_sql("SELECT extract(epoch FROM fm.approval_retention())").scalar()
        c.rollback()
    assert seconds == RETENTION.total_seconds()


def test_first_use_then_replay_and_a_stored_row_holds_only_hashes(env: Env) -> None:
    led = env.ledger(env.a)
    nonce = "Sup3r-secret-nonce-value"
    exp = env.now() + timedelta(minutes=16)
    assert led.consume(_nonce_key(env.a, nonce), exp) is True
    assert led.consume(_nonce_key(env.a, nonce), exp) is False
    assert led.consume(f"action:{env.a}:act-1:{HASH}", exp) is True
    assert led.consume(f"action:{env.a}:act-1:{HASH}", exp) is False
    with env.admin.connect() as c:
        dump = repr(c.exec_driver_sql("SELECT * FROM fm.approval_consumed").all())
        c.rollback()
    assert nonce not in dump and HASH not in dump and "fm1." not in dump
    assert "act-1" in dump  # the action id is a typed column, as designed


def test_a_database_window_violation_is_refused_and_fails_closed(env: Env) -> None:
    led = env.ledger(env.a)
    now = env.now()
    for exp in (now - RETENTION - timedelta(minutes=1), now + RETENTION + timedelta(minutes=1)):
        with pytest.raises(NonceLedgerError) as e:
            led.consume(_nonce_key(env.a), exp)
        assert e.value.code == "EXPIRY_WINDOW"


# ---- real concurrency ------------------------------------------------------------------------
def test_racing_connections_on_many_keys_give_exactly_one_winner_each(env: Env) -> None:
    workers, keys = 8, [_nonce_key(env.a) for _ in range(6)]
    exp = env.now() + timedelta(minutes=16)
    barrier = threading.Barrier(workers)

    def worker(_: int) -> list[bool]:
        led = env.ledger(env.a)  # each worker has its own ledger and its own connections
        out = []
        for key in keys:
            barrier.wait(30)
            out.append(led.consume(key, exp))
        return out

    with ThreadPoolExecutor(workers) as pool:
        results = list(pool.map(worker, range(workers)))
    for i in range(len(keys)):
        assert [r[i] for r in results].count(True) == 1
    assert sum(r.count(True) for r in results) == len(keys)


def _held(
    env: Env, tenant: UUID, started: threading.Event, release: threading.Event, fail: bool
) -> DbNonceLedger:
    """A ledger whose transaction stays open after the statement ran, until released."""
    base = env.scope(tenant)

    @contextmanager
    def scope() -> Iterator[Connection]:
        with base() as conn:
            yield conn
            started.set()
            assert release.wait(30)
            if fail:
                raise ArithmeticError("synthetic rollback")

    return DbNonceLedger(scope)


@pytest.mark.parametrize("first_commits", [True, False])
def test_a_second_connection_waits_for_the_first_and_loses_or_wins_by_its_fate(
    env: Env, first_commits: bool
) -> None:
    key, exp = _nonce_key(env.a), env.now() + timedelta(minutes=16)
    started, release = threading.Event(), threading.Event()
    first = _held(env, env.a, started, release, fail=not first_commits)
    with ThreadPoolExecutor(2) as pool:
        f1 = pool.submit(first.consume, key, exp)
        assert started.wait(30)  # the first statement ran; its row is uncommitted
        f2 = pool.submit(env.ledger(env.a).consume, key, exp)
        time.sleep(1.5)
        assert not f2.done()  # blocked on the uncommitted unique entry, not racing past it
        release.set()
        if first_commits:
            assert f1.result(30) is True and f2.result(30) is False
        else:
            with pytest.raises(NonceLedgerError):  # the first one failed closed ...
                f1.result(30)
            assert f2.result(30) is True  # ... and spent nothing, so the second may be first
    with env.admin.connect() as c:
        n = c.execute(
            text("SELECT count(*) FROM fm.approval_consumed WHERE key_hash=:h"),
            {"h": nl.parse_key(key).key_hash},
        ).scalar()
        c.rollback()
    assert n == 1  # one row, whichever connection stored it


def test_the_real_verifier_denies_a_replay_across_two_workers(env: Env) -> None:
    caller = VerifiedCaller(str(env.a), "farmer-1", ActorRole.FARMER, True)
    now = env.now()
    token = mint_approval_token(
        KEYS,
        caller,
        action_id="act-77",
        preview_hash=HASH,
        issued_at=now,
        expires_at=now + timedelta(minutes=10),
        nonce="n" * 22,
    )
    view = ActionView("act-77", HASH, now + timedelta(hours=1), "PREVIEWED")

    def run(_: int) -> Any:
        v = ApprovalVerifier(KEYS, env.ledger(env.a), lambda: datetime.now(UTC))
        return v.verify(token, caller, "act-77", view)

    with ThreadPoolExecutor(4) as pool:
        decisions = list(pool.map(run, range(4)))
    assert sum(d.allowed for d in decisions) == 1
    assert all(d.reason in (Reason.OK, Reason.REPLAY) for d in decisions)
    assert all(d.public_code in ("OK", "DENIED") for d in decisions)
    # A second token (new nonce) for the same preview hash is also refused by the action key.
    again = mint_approval_token(
        KEYS,
        caller,
        action_id="act-77",
        preview_hash=HASH,
        issued_at=now,
        expires_at=now + timedelta(minutes=10),
        nonce="m" * 22,
    )
    v = ApprovalVerifier(KEYS, env.ledger(env.a), lambda: datetime.now(UTC))
    d = v.verify(again, caller, "act-77", view)
    assert not d.allowed and d.reason is Reason.REPLAY


def test_a_database_failure_makes_the_real_verifier_deny(env: Env) -> None:
    caller = VerifiedCaller(str(env.a), "farmmargin-farmer", ActorRole.FARMER, True)
    now = env.now()
    token = mint_approval_token(
        KEYS,
        caller,
        action_id="act-88",
        preview_hash=HASH,
        issued_at=now,
        expires_at=now + timedelta(minutes=10),
    )
    dead = create_engine(
        "postgresql+psycopg://nobody@127.0.0.1:1/none",
        poolclass=NullPool,
        connect_args={"connect_timeout": 2},
    )
    v = ApprovalVerifier(
        KEYS, DbNonceLedger(tenant_connection(dead, env.a)), lambda: datetime.now(UTC)
    )
    d = v.verify(
        token, caller, "act-88", ActionView("act-88", HASH, now + timedelta(hours=1), "PREVIEWED")
    )
    assert not d.allowed and d.reason is Reason.LEDGER_ERROR
    dead.dispose()


# ---- tenant isolation -----------------------------------------------------------------------
def test_tenants_cannot_see_or_consume_each_others_keys(env: Env) -> None:
    exp = env.now() + timedelta(minutes=16)
    nonce = "shared-looking-nonce-0001"
    assert env.ledger(env.a).consume(_nonce_key(env.a, nonce), exp) is True
    # The same nonce text under tenant B is B's own, independent key.
    assert env.ledger(env.b).consume(_nonce_key(env.b, nonce), exp) is True
    assert env.ledger(env.b).consume(_nonce_key(env.b, nonce), exp) is False
    # A's session cannot consume (or probe) a key that names tenant B: refused, nothing stored.
    before = env.rows(env.b)
    with pytest.raises(NonceLedgerError) as e:
        env.ledger(env.a).consume(_nonce_key(env.b, "only-b-ever-sees-this-1"), exp)
    assert e.value.code == "TENANT_SCOPE"
    assert env.rows(env.b) == before
    with env.scope(env.a)() as conn:
        mine = conn.execute(text("SELECT DISTINCT tenant_id FROM fm.approval_consumed")).all()
    assert [r[0] for r in mine] == [env.a]  # A's session reads A's rows only
    with env.scope(env.b)() as conn:
        assert (
            conn.scalar(
                text("SELECT count(*) FROM fm.approval_consumed WHERE tenant_id=:t"), {"t": env.a}
            )
            == 0
        )
    # Writing a row for another tenant by hand is refused by RLS, and so is writing with none.
    exp_sql = "now() + interval '10 minutes'"
    ins = f"INSERT INTO fm.approval_consumed(tenant_id,key_hash,kind,expires_at) VALUES (:o,:h,'NONCE',{exp_sql})"
    _refused(env.app, ins, "42501", tenant=env.a, o=env.b, h="d" * 64)
    _refused(env.app, ins, "42501", o=env.a, h="d" * 64)
    ins_default = (
        f"INSERT INTO fm.approval_consumed(key_hash,kind,expires_at) VALUES (:h,'NONCE',{exp_sql})"
    )
    _refused(env.app, ins_default, "42501", h="d" * 64)  # no tenant scope: no tenant, no row
    _refused(
        env.app,
        "SELECT fm.consume_approval_key(:t,'NONCE',:h,NULL,now())",
        "FM034",
        t=env.a,
        h="e" * 64,
    )
    with env.app.connect() as c:  # without a tenant scope the application reads nothing
        assert c.exec_driver_sql("SELECT count(*) FROM fm.approval_consumed").scalar() == 0
        c.rollback()


def test_an_unknown_tenant_cannot_consume(env: Env) -> None:
    ghost = uuid4()
    with pytest.raises(NonceLedgerError) as e:
        env.ledger(ghost).consume(_nonce_key(ghost), env.now() + timedelta(minutes=16))
    assert e.value.code == "UNKNOWN_TENANT"


# ---- append-only and typed ------------------------------------------------------------------
def test_the_app_role_cannot_update_delete_or_truncate(env: Env) -> None:
    env.ledger(env.a).consume(_nonce_key(env.a), env.now() + timedelta(minutes=16))
    for sql in (
        "UPDATE fm.approval_consumed SET expires_at = now() - interval '9 days'",
        "UPDATE fm.approval_consumed SET key_hash = repeat('f',64)",
        "DELETE FROM fm.approval_consumed",
        "TRUNCATE fm.approval_consumed",
    ):
        _refused(env.app, sql, "42501", tenant=env.a)
        _refused(env.app, sql, "42501")


def test_triggers_bind_every_role_even_those_that_may_write(env: Env) -> None:
    fresh = _seed(env, env.a, env.now() + timedelta(minutes=16))
    for role in (None, "farmmargin_owner"):
        _refused(env.admin, "UPDATE fm.approval_consumed SET kind='NONCE'", "FM033", role=role)
        _refused(env.admin, "TRUNCATE fm.approval_consumed", "FM033", role=role)
        # A live key cannot be deleted by anyone, including by hand as the owner or a superuser.
        _refused(
            env.admin,
            "DELETE FROM fm.approval_consumed WHERE key_hash=:h",
            "FM032",
            role=role,
            tenant=env.a,
            h=fresh,
        )
    with env.admin.connect() as c:
        assert (
            c.execute(
                text("SELECT count(*) FROM fm.approval_consumed WHERE key_hash=:h"), {"h": fresh}
            ).scalar()
            == 1
        )
        c.rollback()


def test_shape_checks_refuse_untyped_rows(env: Env) -> None:
    base = "INSERT INTO fm.approval_consumed(key_hash,kind,action_id,expires_at) VALUES "
    soon = "now() + interval '10 minutes'"
    for values in (
        f"('not-a-hash','NONCE',NULL,{soon})",
        f"(repeat('a',64),'OTHER',NULL,{soon})",
        f"(repeat('a',64),'ACTION',NULL,{soon})",  # an action key names its action
        f"(repeat('a',64),'NONCE','act-1',{soon})",  # a nonce names none
        f"(repeat('a',64),'ACTION','bad id with spaces',{soon})",
    ):
        _refused(env.app, base + values, "23514", tenant=env.a)


# ---- purge: only past retention, by the database clock ----------------------------------------
def test_purge_never_frees_a_key_inside_its_window_and_frees_it_after(env: Env) -> None:
    near_edge = env.now() - RETENTION + timedelta(seconds=4)  # expires "retention" ago in 4 s
    key = f"nonce:{env.a}:edge-nonce-purge-0001"
    edge_hash = _seed(env, env.a, near_edge, nl.parse_key(key).key_hash)
    inside = _seed(env, env.a, env.now() - timedelta(minutes=30))  # expired, still inside window
    live = _seed(env, env.a, env.now() + timedelta(minutes=10))
    other = _seed(env, env.b, env.now() - RETENTION + timedelta(seconds=4))
    led = env.ledger(env.a)
    exp = near_edge

    # Too early: nothing leaves, whoever asks, and the key still reads as already used.
    assert led.purge_expired() == 0
    _refused(env.admin, "DELETE FROM fm.approval_consumed WHERE key_hash=:h", "FM032", h=edge_hash)
    assert led.consume(key, exp) is False

    time.sleep(5)  # the DATABASE clock now passes the edge
    assert led.purge_expired() == 1  # exactly the edge row; this tenant only
    with env.admin.connect() as c:
        left = {r[0] for r in c.exec_driver_sql("SELECT key_hash FROM fm.approval_consumed").all()}
        c.rollback()
    assert edge_hash not in left and {inside, live, other} <= left
    # A purged key cannot be recorded again as "first use": it is past the window, so refused.
    with pytest.raises(NonceLedgerError) as e:
        led.consume(key, exp)
    assert e.value.code == "EXPIRY_WINDOW"
    # Tenant B's own aged row is B's to purge.
    assert env.ledger(env.b).purge_expired() == 1
    assert env.ledger(env.b).purge_expired() == 0


def test_purge_function_needs_a_tenant_and_a_sane_limit(env: Env) -> None:
    _refused(env.app, "SELECT fm.purge_approval_consumed()", "FM035")  # no tenant scope
    for bad in (0, -1, 100_001):
        _refused(env.app, "SELECT fm.purge_approval_consumed(:n)", "FM035", tenant=env.a, n=bad)
    with env.scope(env.a)() as conn:
        assert conn.scalar(text("SELECT fm.purge_approval_consumed(1)")) == 0
