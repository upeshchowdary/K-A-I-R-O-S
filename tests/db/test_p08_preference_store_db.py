"""P08 preference store against real PostgreSQL RLS (SYNTHETIC ids and preferences only).

Sequential behaviour runs in one rolled-back sandbox as the restricted `farmmargin_app` role. The
concurrency tests need real connections, which cannot see an uncommitted sandbox, so they commit a
throwaway schema and roles, fail if any of them already exist (never skip silently), and always
drop them.
"""

import asyncio
import os
import selectors
from collections.abc import Awaitable, Callable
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

from farmmargin.infrastructure import preference_store as ps
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.preference_store import AppendStatus, PreferenceStoreError
from farmmargin.infrastructure.tenant_session import tenant_transaction
from farmmargin.intelligence.graph import preferences as pf
from farmmargin.intelligence.graph.preferences import (
    IST,
    Actor,
    ActorRole,
    ConsentDecision,
    Kind,
    PreferenceError,
    PreferenceEvent,
    PreferenceKey,
    Source,
)

pytestmark = [pytest.mark.db, pytest.mark.integration]
ROLES = ("farmmargin_app", "farmmargin_owner", "farmmargin_ingest")
DAY = timedelta(days=1)
CATALOG = frozenset({"mandi-a", "mandi-b", "mandi-c"})
FARMER = Actor("u-farmer", ActorRole.FARMER, True)
BYSTANDER = Actor("u-son", ActorRole.FARMER, False)  # same phone, session not verified
SYSTEM = Actor("job-observer", ActorRole.SYSTEM, True)
INSERT = f"""INSERT INTO fm.farm_preference_events({ps._COLUMNS})
    VALUES (:tenant_id,:farm_id,:event_id,:kind,:pref_key,:recorded_at,:actor_id,:actor_role,
    :actor_authorized,:value_token,:quiet_start,:quiet_end,CAST(:mandi_ids AS text[]),:source,
    :evidence_id,:proposal_id)"""


def _runner() -> asyncio.Runner:
    return asyncio.Runner(
        loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
    )


def _url() -> str:
    raw = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Isolated PostgreSQL URL required")
    return assert_safe_test_database_url(raw).replace("postgresql://", "postgresql+psycopg://")


def _consent(tenant: UUID, farm: UUID, granted: bool = True) -> ConsentDecision:
    return ConsentDecision(str(tenant), str(farm), pf.PERSONALIZATION_PURPOSE, granted)


def _ev(
    tenant: UUID,
    farm: UUID,
    kind: Kind,
    key: PreferenceKey,
    event_id: str,
    at: datetime,
    *,
    value: Any = None,
    actor: Actor = FARMER,
    source: Source = Source.FARMER_STATED,
    proposal: str | None = None,
) -> PreferenceEvent:
    ids = (event_id, str(tenant), str(farm), kind, key, at, actor)
    if kind is Kind.REVOKED:
        return PreferenceEvent(*ids)
    if kind is Kind.CONFIRMED:
        return PreferenceEvent(*ids, value, proposal_id=proposal)
    return PreferenceEvent(*ids, value, source=source, evidence_id="msg-1")


def _pair(
    tenant: UUID,
    farm: UUID,
    key: PreferenceKey,
    value: Any,
    name: str,
    proposed_at: datetime,
    confirmed_at: datetime,
    source: Source = Source.FARMER_STATED,
) -> tuple[PreferenceEvent, PreferenceEvent]:
    who = SYSTEM if source is Source.OBSERVED else FARMER
    p = _ev(
        tenant,
        farm,
        Kind.PROPOSED,
        key,
        f"{name}-p",
        proposed_at,
        value=value,
        actor=who,
        source=source,
    )
    c = _ev(
        tenant,
        farm,
        Kind.CONFIRMED,
        key,
        f"{name}-c",
        confirmed_at,
        value=value,
        proposal=p.event_id,
    )
    return p, c


async def _put(
    sessions: async_sessionmaker[AsyncSession], tenant: UUID, *events: PreferenceEvent
) -> None:
    for e in events:
        async with tenant_transaction(sessions, tenant) as db:
            farm = UUID(e.farm_id)
            status = await ps.append(
                db, tenant, e, _consent(tenant, farm), known_market_ids=CATALOG
            )
            assert status is AppendStatus.APPENDED


async def _context(
    sessions: async_sessionmaker[AsyncSession],
    tenant: UUID,
    farm: UUID,
    now: datetime | None = None,
    granted: bool = True,
) -> dict[str, Any]:
    async with tenant_transaction(sessions, tenant) as db:
        return dict(
            await ps.load_for_context(db, tenant, farm, _consent(tenant, farm, granted), now)
        )


async def _count(db: AsyncSession, farm: UUID, table: str = "farm_preference_events") -> int:
    n = await db.scalar(text(f"SELECT count(*) FROM fm.{table} WHERE farm_id=:f"), {"f": farm})
    assert isinstance(n, int)
    return n


async def _refused(db: AsyncSession, sql: str, sqlstate: str, **args: Any) -> None:
    with pytest.raises(DBAPIError) as e:
        async with db.begin_nested():
            await db.execute(text(sql), args)
    assert getattr(e.value.orig, "sqlstate", None) == sqlstate


async def _refused_conn(conn: AsyncConnection, sql: str, sqlstate: str) -> None:
    with pytest.raises(DBAPIError) as e:
        async with conn.begin_nested():
            await conn.exec_driver_sql(sql)
    assert getattr(e.value.orig, "sqlstate", None) == sqlstate


def _code(error: pytest.ExceptionInfo[Any]) -> str:
    return str(error.value)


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


def test_migration_follows_the_chain_and_never_downgrades() -> None:
    cfg = Config()
    cfg.set_main_option("script_location", str(Path(ps.__file__).with_name("alembic")))
    script = ScriptDirectory.from_config(cfg).get_revision("026_farm_preferences")
    assert script is not None and script.down_revision == "025_agent_checkpoints"
    with pytest.raises(RuntimeError):
        script.module.downgrade()


def test_preference_store_sequential_behaviour_and_rls() -> None:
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
                farms = {n: uuid4() for n in ("rt", "order", "expiry", "erase", "other", "big")}
                fb = uuid4()
                for t in (a, b):
                    await conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": t})
                for f in farms.values():
                    await conn.execute(
                        text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
                        {"f": f, "t": a},
                    )
                await conn.execute(
                    text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
                    {"f": fb, "t": b},
                )
                now = await conn.scalar(text("SELECT clock_timestamp()"))
                assert isinstance(now, datetime)
                await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
                sessions = async_sessionmaker(bind=conn, join_transaction_mode="create_savepoint")
                await _round_trip(sessions, a, farms["rt"], now)
                await _resend_and_conflict(sessions, a, farms["rt"], farms["other"], now)
                await _consent_and_catalog(sessions, a, farms["rt"], now)
                await _cross_tenant(sessions, a, b, farms["rt"], fb, now)
                await _grants_and_constraints(sessions, conn, a, farms["rt"], now)
                await _revoke_and_reconfirm(sessions, a, farms["order"], now)
                await _expiry(sessions, a, farms["expiry"], now)
                await _erase_and_tombstones(sessions, conn, a, farms, now)
                await _event_limit(sessions, conn, a, farms["big"], now)
            finally:
                await outer.rollback()
    finally:
        await engine.dispose()


async def _round_trip(
    sessions: async_sessionmaker[AsyncSession], a: UUID, farm: UUID, now: datetime
) -> None:
    k = PreferenceKey
    t = now.astimezone(IST)  # the farmer's clock; stored as the same instant
    pairs = [
        _pair(a, farm, k.AREA_UNIT, " Guntha ", "area", t - 5 * DAY, t - 4 * DAY),  # typed locally
        _pair(a, farm, k.RESPONSE_LANGUAGE, "te_IN", "lang", t - 5 * DAY, t - 4 * DAY),
        _pair(a, farm, k.WEIGHT_UNIT, "QTL", "weight", t - 5 * DAY, t - 4 * DAY),
        _pair(a, farm, k.CHANNEL, "voice", "chan", t - 5 * DAY, t - 4 * DAY),
        _pair(a, farm, k.QUIET_HOURS, "21:30-05:30", "quiet", t - 5 * DAY, t - 4 * DAY),
        _pair(
            a, farm, k.PREFERRED_MANDIS, ["mandi-b", "mandi-a"], "mandi", t - 5 * DAY, t - 4 * DAY
        ),
        _pair(a, farm, k.EXPLAIN_LEVEL, "brief", "explain", t - 5 * DAY, t - 4 * DAY),
    ]
    for p, c in pairs:
        await _put(sessions, a, p, c)
    expected = {
        "area_unit": "gunta",
        "response_language": "te",
        "weight_unit": "quintal",
        "channel": "voice",
        "notification_quiet_hours": {"start": "21:30", "end": "05:30", "tz": "Asia/Kolkata"},
        "preferred_mandi_ids": ["mandi-b", "mandi-a"],  # the farmer's priority order survives
        "explain_level": "brief",
    }
    assert await _context(sessions, a, farm) == expected
    async with tenant_transaction(sessions, a) as db:
        got = await ps.load(db, a, farm, _consent(a, farm))
        item = got.get(k.AREA_UNIT)
        assert item is not None and item.source is Source.FARMER_STATED
        assert item.expires_at == item.confirmed_at + pf.RETENTION_DEFAULT
        assert item.confirmed_at.tzinfo is not None and item.value == "gunta"
        assert [i.key for i in got.items] == [x for x in k if x.value in expected]
        # The row holds typed columns only: no value text outside the closed sets.
        row = (
            await db.execute(
                text("""SELECT value_token,quiet_start,quiet_end,mandi_ids FROM
                fm.farm_preference_events WHERE event_id='quiet-c'""")
            )
        ).one()
        assert (row.value_token, row.quiet_start, row.quiet_end, row.mandi_ids) == (
            None,
            21 * 60 + 30,
            5 * 60 + 30,
            None,
        )
    # A farm that never stated anything: nothing, never a default value.
    assert await _context(sessions, a, uuid4()) == {}


async def _resend_and_conflict(
    sessions: async_sessionmaker[AsyncSession], a: UUID, farm: UUID, other: UUID, now: datetime
) -> None:
    k = PreferenceKey
    old = _ev(a, farm, Kind.PROPOSED, k.AREA_UNIT, "area-p", now - 5 * DAY, value="gunta")
    async with tenant_transaction(sessions, a) as db:
        before = await _count(db, farm)
        # The same event again (the farmer typed "Gunta" this time): one event, a no-op.
        again = _ev(a, farm, Kind.PROPOSED, k.AREA_UNIT, "area-p", now - 5 * DAY, value="GUNTA")
        status = await ps.append(db, a, again, _consent(a, farm), known_market_ids=CATALOG)
        assert status is AppendStatus.DUPLICATE and old == again
        assert await _count(db, farm) == before
        # The same id with other content is an integrity error, and nothing changes.
        for clash in (
            _ev(a, farm, Kind.PROPOSED, k.AREA_UNIT, "area-p", now - 5 * DAY, value="acre"),
            _ev(a, farm, Kind.PROPOSED, k.AREA_UNIT, "area-p", now - 4 * DAY, value="gunta"),
            _ev(a, farm, Kind.REVOKED, k.AREA_UNIT, "area-p", now - 5 * DAY),
        ):
            with pytest.raises(PreferenceError) as e:
                await ps.append(db, a, clash, _consent(a, farm), known_market_ids=CATALOG)
            assert _code(e) == "EVENT_ID_CONFLICT"
        # The same id on another farm of the tenant is a conflict too, never a silent no-op.
        elsewhere = _ev(
            a, other, Kind.PROPOSED, k.AREA_UNIT, "area-p", now - 5 * DAY, value="gunta"
        )
        with pytest.raises(PreferenceError) as e:
            await ps.append(db, a, elsewhere, _consent(a, other), known_market_ids=CATALOG)
        assert _code(e) == "EVENT_ID_CONFLICT"
        assert await _count(db, other) == 0 and await _count(db, farm) == before
        # A resend still needs consent: it is not a way around the gate.
        with pytest.raises(PreferenceError) as e:
            await ps.append(db, a, again, _consent(a, farm, False), known_market_ids=CATALOG)
        assert _code(e) == "NO_CONSENT"
    assert (await _context(sessions, a, farm))["area_unit"] == "gunta"


async def _consent_and_catalog(
    sessions: async_sessionmaker[AsyncSession], a: UUID, farm: UUID, now: datetime
) -> None:
    k = PreferenceKey
    none = _consent(a, farm, False)
    async with tenant_transaction(sessions, a) as db:
        before = await _count(db, farm)
        stranger = _consent(a, uuid4())  # a decision about another farm is not this farm's
        for decision in (none, stranger):
            for e in (
                _ev(a, farm, Kind.PROPOSED, k.CHANNEL, "n-p", now - DAY, value="text"),
                _ev(
                    a,
                    farm,
                    Kind.CONFIRMED,
                    k.CHANNEL,
                    "n-c",
                    now - DAY,
                    value="voice",
                    proposal="chan-p",
                ),
            ):
                with pytest.raises(PreferenceError) as err:
                    await ps.append(db, a, e, decision, known_market_ids=CATALOG)
                assert _code(err) == "NO_CONSENT"
        # A revoke never needs consent: withdrawing must always work.
        revoke = _ev(a, farm, Kind.REVOKED, k.EXPLAIN_LEVEL, "explain-r", now - DAY)
        assert await ps.append(db, a, revoke, none, known_market_ids=CATALOG) is (
            AppendStatus.APPENDED
        )
        assert await _count(db, farm) == before + 1
        # Reads need it: without consent nothing comes back, with it the revoke hides the value.
        assert await ps.load_for_context(db, a, farm, none) == {}
        assert (await ps.load(db, a, farm, none)).items == ()
        got = await ps.load_for_context(db, a, farm, _consent(a, farm))
        assert "explain_level" not in got and got["channel"] == "voice"
        # Market catalog: an unknown mandi is refused, an empty catalog refuses every mandi.
        bad = _ev(
            a,
            farm,
            Kind.PROPOSED,
            k.PREFERRED_MANDIS,
            "m2-p",
            now - DAY,
            value=["mandi-a", "mandi-zz"],
        )
        for catalog in (CATALOG, frozenset[str]()):
            with pytest.raises(PreferenceError) as err:
                await ps.append(db, a, bad, _consent(a, farm), known_market_ids=catalog)
            assert _code(err) == "UNKNOWN_MARKET"
        # Lifecycle rules reach the store through the core: no proposal, a changed value,
        # a future date, a bystander's confirmation.
        orphan = _ev(
            a, farm, Kind.CONFIRMED, k.CHANNEL, "o-c", now - DAY, value="text", proposal="missing-p"
        )
        changed = _ev(
            a, farm, Kind.CONFIRMED, k.CHANNEL, "ch-c", now - DAY, value="text", proposal="chan-p"
        )
        future = _ev(a, farm, Kind.PROPOSED, k.CHANNEL, "f-p", now + 2 * DAY, value="text")
        for e, code in (
            (orphan, "CONFIRM_NO_PROPOSAL"),
            (changed, "CONFIRM_MISMATCH"),
            (future, "FUTURE_EVENT"),
        ):
            with pytest.raises(PreferenceError) as err:
                await ps.append(db, a, e, _consent(a, farm), known_market_ids=CATALOG)
            assert _code(err) == code
        with pytest.raises(PreferenceError) as err:
            _ev(
                a,
                farm,
                Kind.CONFIRMED,
                k.CHANNEL,
                "b-c",
                now - DAY,
                value="voice",
                proposal="chan-p",
                actor=BYSTANDER,
            )
        assert _code(err) == "NOT_AUTHORIZED"
        assert await _count(db, farm) == before + 1  # the session survived every refusal
        # A wrong scope is refused before any row is written.
        with pytest.raises(PreferenceError) as err:
            await ps.append(db, uuid4(), revoke, none, known_market_ids=CATALOG)
        assert _code(err) == "SCOPE_MISMATCH"


async def _cross_tenant(
    sessions: async_sessionmaker[AsyncSession],
    a: UUID,
    b: UUID,
    farm_a: UUID,
    farm_b: UUID,
    now: datetime,
) -> None:
    k = PreferenceKey
    async with tenant_transaction(sessions, b) as db:
        # Naming A's farm from B's scope sees nothing, and erases nothing.
        assert await ps.load_for_context(db, b, farm_a, _consent(b, farm_a)) == {}
        assert await ps.erase(db, b, farm_a) == ()
        # B cannot write into A (row-level security), nor into a farm B does not own.
        mine = _ev(a, farm_a, Kind.REVOKED, k.CHANNEL, "x-r", now - DAY)
        with pytest.raises(PreferenceStoreError) as err:
            await ps.append(db, a, mine, _consent(a, farm_a), known_market_ids=CATALOG)
        assert err.value.code == "TENANT_SCOPE"
        foreign = _ev(b, farm_a, Kind.REVOKED, k.CHANNEL, "x-r2", now - DAY)
        with pytest.raises(PreferenceStoreError) as err:
            await ps.append(db, b, foreign, _consent(b, farm_a), known_market_ids=CATALOG)
        assert err.value.code == "UNKNOWN_FARM"
        p, c = _pair(b, farm_b, k.CHANNEL, "text", "bchan", now - 3 * DAY, now - 2 * DAY)
        for e in (p, c):
            await ps.append(db, b, e, _consent(b, farm_b), known_market_ids=CATALOG)
        assert await ps.load_for_context(db, b, farm_b, _consent(b, farm_b)) == {"channel": "text"}
        assert await db.scalar(text("SELECT count(*) FROM fm.farm_preference_events")) == 2
    # An id used in B is B's own: A may use the same text, and A's events are untouched by B.
    async with tenant_transaction(sessions, a) as db:
        same = _ev(a, farm_a, Kind.REVOKED, k.WEIGHT_UNIT, "bchan-p", now - DAY)
        assert await ps.append(db, a, same, _consent(a, farm_a), known_market_ids=CATALOG) is (
            AppendStatus.APPENDED
        )
        assert await ps.load_for_context(db, a, farm_b, _consent(a, farm_b)) == {}
        assert "weight_unit" not in await ps.load_for_context(db, a, farm_a, _consent(a, farm_a))
        assert await db.scalar(text("SELECT count(*) FROM fm.farm_preference_events")) > 2


async def _grants_and_constraints(
    sessions: async_sessionmaker[AsyncSession],
    conn: AsyncConnection,
    a: UUID,
    farm: UUID,
    now: datetime,
) -> None:
    k = PreferenceKey
    async with tenant_transaction(sessions, a) as db:
        # Append-only for the application role: no UPDATE, DELETE or TRUNCATE, no grant at all.
        for sql in (
            "UPDATE fm.farm_preference_events SET actor_id=actor_id",
            "UPDATE fm.farm_preference_events SET value_token='acre'",
            "DELETE FROM fm.farm_preference_events",
            "TRUNCATE fm.farm_preference_events",
            "INSERT INTO fm.farm_preference_erasures(tenant_id,farm_id,event_id) "
            "VALUES (gen_random_uuid(),gen_random_uuid(),'x')",
            "UPDATE fm.farm_preference_erasures SET farm_id=farm_id",
            "DELETE FROM fm.farm_preference_erasures",
            "TRUNCATE fm.farm_preference_erasures",
        ):
            await _refused(db, sql, "42501")
        # The erase function cannot be used to delete anything but exactly the farm's stored ids.
        await _refused(
            db, "SELECT fm.erase_farm_preferences(:f, ARRAY['area-p']::text[])", "FM021", f=farm
        )
        assert await _count(db, farm) > 0

        base = ps.event_params(
            a, _ev(a, farm, Kind.PROPOSED, k.AREA_UNIT, "raw-p", now - DAY, value="acre")
        )
        inserted: Any = await db.execute(text(INSERT), base)
        assert inserted.rowcount == 1  # the shape itself is valid
        mandi = ps.event_params(
            a,
            _ev(a, farm, Kind.PROPOSED, k.PREFERRED_MANDIS, "raw-m", now - DAY, value=["mandi-a"]),
        )
        quiet = ps.event_params(
            a, _ev(a, farm, Kind.PROPOSED, k.QUIET_HOURS, "raw-q", now - DAY, value="22:00-06:00")
        )
        revoke = ps.event_params(a, _ev(a, farm, Kind.REVOKED, k.AREA_UNIT, "raw-r", now - DAY))
        confirm = ps.event_params(
            a,
            _ev(
                a,
                farm,
                Kind.CONFIRMED,
                k.AREA_UNIT,
                "raw-c",
                now - DAY / 2,
                value="acre",
                proposal="raw-p",
            ),
        )
        bad_shapes: list[dict[str, Any]] = [
            {**base, "value_token": "bigha"},  # no fixed size
            {**base, "value_token": "bag"},
            {**base, "value_token": None},  # unknown is never stored as an empty value
            {**base, "value_token": "acre", "quiet_start": 0},  # a value in the wrong column
            {**base, "value_token": "Acre"},  # canonical form only
            {**base, "pref_key": "farmer_name"},  # closed registry
            {**base, "pref_key": "weight_unit"},  # acre is not a weight
            {**base, "kind": "DELETED"},
            {**base, "actor_role": "MODEL"},  # a model never writes an event
            {**base, "actor_role": "MEMBER"},  # a bystander cannot state a preference
            {**base, "actor_authorized": False},
            {**base, "source": "OBSERVED"},  # a farmer cannot sign as the observer
            {**base, "source": None},
            {**base, "evidence_id": None},
            {**base, "proposal_id": "raw-p"},
            {**base, "event_id": "has space"},
            {**base, "event_id": "x" * 65},
            {**mandi, "mandi_ids": ["mandi-a", "mandi-a"]},
            {**mandi, "mandi_ids": ["m1", "m2", "m3", "m4", "m5", "m6"]},
            {**mandi, "mandi_ids": []},
            {**mandi, "mandi_ids": None},
            {**mandi, "mandi_ids": ["mandi a"]},
            {**mandi, "value_token": "mandi-a"},
            {**quiet, "quiet_end": 22 * 60 + 30},  # half an hour of quiet
            {**quiet, "quiet_end": 601},  # 22:00 to 10:01 is over 12 hours
            {**quiet, "quiet_start": quiet["quiet_end"]},
            {**quiet, "quiet_start": 1440},
            {**quiet, "quiet_end": None},
            {**revoke, "value_token": "acre"},  # a revoke carries no value
            {**revoke, "source": "FARMER_STATED"},
            {**confirm, "actor_authorized": False},  # a bystander cannot confirm
            {**confirm, "actor_role": "SYSTEM"},
            {**confirm, "source": "FARMER_STATED"},
        ]
        for bad in bad_shapes:
            await _refused(db, INSERT, "23514", **bad)
        # Rules the CHECKs cannot see: dating, confirmation, ids, farm and tenant.
        await _refused(
            db, INSERT, "FM011", **{**revoke, "event_id": "raw-f", "recorded_at": now + DAY}
        )
        await _refused(db, INSERT, "FM013", **{**confirm, "value_token": "ha"})
        await _refused(db, INSERT, "FM013", **{**confirm, "value_token": None})
        await _refused(db, INSERT, "FM013", **{**confirm, "proposal_id": "no-such"})
        await _refused(db, INSERT, "FM013", **{**confirm, "recorded_at": now - 2 * DAY})
        await _refused(
            db, INSERT, "FM013", **{**confirm, "pref_key": "weight_unit", "value_token": "kg"}
        )
        await _refused(db, INSERT, "23505", **base)  # event id is unique per tenant
        await _refused(db, INSERT, "23503", **{**base, "event_id": "raw-x", "farm_id": uuid4()})
        await _refused(db, INSERT, "42501", **{**base, "event_id": "raw-y", "tenant_id": uuid4()})
        assert await _count(db, farm) > 0

    # Even without the application role's limits, rows only change by erasure.
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    for sql, state in (
        ("UPDATE fm.farm_preference_events SET actor_id=actor_id", "FM015"),
        ("TRUNCATE fm.farm_preference_events", "FM015"),
        ("DELETE FROM fm.farm_preference_events WHERE event_id='raw-p'", "FM014"),
        ("UPDATE fm.farm_preference_erasures SET farm_id=farm_id", "FM015"),
        ("DELETE FROM fm.farm_preference_erasures", "FM015"),
        ("TRUNCATE fm.farm_preference_erasures", "FM015"),
    ):
        await _refused_conn(conn, sql, state)
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")


async def _revoke_and_reconfirm(
    sessions: async_sessionmaker[AsyncSession], a: UUID, farm: UUID, now: datetime
) -> None:
    k = PreferenceKey
    p1, c1 = _pair(a, farm, k.CHANNEL, "voice", "v1", now - 10 * DAY, now - 9 * DAY)
    revoke = _ev(a, farm, Kind.REVOKED, k.CHANNEL, "v-r", now - 8 * DAY, actor=BYSTANDER)
    p2, c2 = _pair(a, farm, k.CHANNEL, "text", "v2", now - 7 * DAY, now - 6 * DAY)
    await _put(sessions, a, p1, c1)
    assert (await _context(sessions, a, farm))["channel"] == "voice"
    await _put(sessions, a, revoke)  # anyone but the model may revoke, even a bystander
    assert "channel" not in await _context(sessions, a, farm)
    await _put(sessions, a, p2, c2)  # a later re-confirmation beats the earlier revoke
    assert (await _context(sessions, a, farm))["channel"] == "text"
    async with tenant_transaction(sessions, a) as db:
        # Replaying the old confirmation changes nothing; a backdated one hides behind the revoke.
        replay = await ps.append(db, a, c1, _consent(a, farm), known_market_ids=CATALOG)
        assert replay is AppendStatus.DUPLICATE
        late = _ev(
            a,
            farm,
            Kind.CONFIRMED,
            k.CHANNEL,
            "v1-late",
            now - 8 * DAY - DAY / 2,
            value="voice",
            proposal="v1-p",
        )
        await ps.append(db, a, late, _consent(a, farm), known_market_ids=CATALOG)
        assert (await ps.load_for_context(db, a, farm, _consent(a, farm)))["channel"] == "text"
        # The same instant: the revoke wins, whichever was stored first.
        t = now - 3 * DAY
        p3, c3 = _pair(a, farm, k.EXPLAIN_LEVEL, "brief", "x1", t - DAY, t)
        same = _ev(a, farm, Kind.REVOKED, k.EXPLAIN_LEVEL, "x1-r", t)
        for e in (same, p3, c3):
            await ps.append(db, a, e, _consent(a, farm), known_market_ids=CATALOG)
        assert "explain_level" not in await ps.load_for_context(db, a, farm, _consent(a, farm))
        # Re-stating it later works again.
        p4, c4 = _pair(a, farm, k.EXPLAIN_LEVEL, "detailed", "x2", now - DAY, now - DAY / 2)
        for e in (p4, c4):
            await ps.append(db, a, e, _consent(a, farm), known_market_ids=CATALOG)
        got = await ps.load_for_context(db, a, farm, _consent(a, farm))
        assert got["explain_level"] == "detailed"


async def _expiry(
    sessions: async_sessionmaker[AsyncSession], a: UUID, farm: UUID, now: datetime
) -> None:
    k = PreferenceKey
    obs, stated = Source.OBSERVED, Source.FARMER_STATED
    cases = [  # (key, value, source, age of the confirmation in days, still valid)
        (k.RESPONSE_LANGUAGE, "hi", obs, 91, False),  # observed values live 90 days
        (k.WEIGHT_UNIT, "kg", obs, 89, True),
        (k.CHANNEL, "text", stated, 360, True),  # farmer-stated ones 365 days
        (k.EXPLAIN_LEVEL, "brief", stated, 366, False),
    ]
    for i, (key, value, source, age, _) in enumerate(cases):
        confirmed = now - timedelta(days=age)
        await _put(
            sessions, a, *_pair(a, farm, key, value, f"ex{i}", confirmed - DAY, confirmed, source)
        )
    got = await _context(sessions, a, farm)
    assert got == {"weight_unit": "kg", "channel": "text"}  # an expired one never falls back
    # The exact instant of expiry is already expired; the caller may ask about a later time.
    async with tenant_transaction(sessions, a) as db:
        item = (await ps.load(db, a, farm, _consent(a, farm))).get(k.WEIGHT_UNIT)
        assert item is not None
        assert await ps.load_for_context(db, a, farm, _consent(a, farm), item.expires_at) == {
            "channel": "text"
        }
        later = item.expires_at - timedelta(microseconds=1)
        assert "weight_unit" in await ps.load_for_context(db, a, farm, _consent(a, farm), later)
        assert await ps.load_for_context(db, a, farm, _consent(a, farm), now + 400 * DAY) == {}
        # A caller clock behind the database clock is refused: it could show expired values.
        for behind in (now - 800 * DAY, now - 10 * DAY):
            with pytest.raises(PreferenceStoreError) as stale:
                await ps.load(db, a, farm, _consent(a, farm), behind)
            assert stale.value.code == "CLOCK_BEHIND"


async def _erase_and_tombstones(
    sessions: async_sessionmaker[AsyncSession],
    conn: AsyncConnection,
    a: UUID,
    farms: dict[str, UUID],
    now: datetime,
) -> None:
    k = PreferenceKey
    farm, keep = farms["erase"], farms["rt"]
    p1, c1 = _pair(a, farm, k.AREA_UNIT, "cent", "er1", now - 4 * DAY, now - 3 * DAY)
    p2, c2 = _pair(a, farm, k.PREFERRED_MANDIS, ["mandi-c"], "er2", now - 4 * DAY, now - 3 * DAY)
    rev = _ev(a, farm, Kind.REVOKED, k.CHANNEL, "er3-r", now - 2 * DAY)
    await _put(sessions, a, p1, c1, p2, c2, rev)
    async with tenant_transaction(sessions, a) as db:
        kept_before = await _count(db, keep)
        ids = sorted(e.event_id for e in (p1, c1, p2, c2, rev))
        tombs = await ps.erase(db, a, farm)
        assert [t.event_id for t in tombs] == ids
        assert await _count(db, farm) == 0  # the values, provenance and actors are gone
        assert await _count(db, farm, "farm_preference_erasures") == 5  # the ids stay on record
        assert await _count(db, keep) == kept_before  # another farm is untouched
        assert await ps.load_for_context(db, a, farm, _consent(a, farm)) == {}
        assert await ps.erase(db, a, farm) == ()  # nothing left, nothing invented
        assert await _count(db, farm, "farm_preference_erasures") == 5

        # Erased ids cannot be replayed: not on the farm, not on another farm, not directly.
        for e in (p1, c1, rev):
            with pytest.raises(PreferenceError) as err:
                await ps.append(db, a, e, _consent(a, farm), known_market_ids=CATALOG)
            assert _code(err) == "ERASED_EVENT"
        moved = _ev(a, keep, Kind.PROPOSED, k.AREA_UNIT, "er1-p", now - 4 * DAY, value="cent")
        with pytest.raises(PreferenceError) as err:
            await ps.append(db, a, moved, _consent(a, keep), known_market_ids=CATALOG)
        assert _code(err) == "ERASED_EVENT"
        await _refused(db, INSERT, "FM012", **ps.event_params(a, p1))
        await _refused(db, INSERT, "FM012", **ps.event_params(a, moved))
        # A new confirmation of an erased proposal has nothing to confirm.
        again = _ev(
            a,
            farm,
            Kind.CONFIRMED,
            k.AREA_UNIT,
            "er1-c2",
            now - DAY,
            value="cent",
            proposal="er1-p",
        )
        with pytest.raises(PreferenceStoreError) as e2:
            await ps.append(db, a, again, _consent(a, farm), known_market_ids=CATALOG)
        assert e2.value.code == "CONFIRM_MISMATCH"
        assert await _count(db, farm) == 0
        # The farm can start again with fresh ids, and a second erasure adds only the new ids.
        n1, n2 = _pair(a, farm, k.AREA_UNIT, "acre", "er4", now - 2 * DAY, now - DAY)
        for e in (n1, n2):
            await ps.append(db, a, e, _consent(a, farm), known_market_ids=CATALOG)
        assert await ps.load_for_context(db, a, farm, _consent(a, farm)) == {"area_unit": "acre"}
        assert [t.event_id for t in await ps.erase(db, a, farm)] == ["er4-c", "er4-p"]
        assert await _count(db, farm, "farm_preference_erasures") == 7

    # Whatever the role, an erased event's row cannot return and its tombstone cannot go.
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    await _refused_conn(conn, "DELETE FROM fm.farm_preference_erasures", "FM015")
    row = await conn.execute(
        text("SELECT count(*) FROM fm.farm_preference_events WHERE event_id='er1-p'")
    )
    assert row.scalar() == 0
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")


async def _event_limit(
    sessions: async_sessionmaker[AsyncSession],
    conn: AsyncConnection,
    a: UUID,
    farm: UUID,
    now: datetime,
) -> None:
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    await conn.execute(
        text("""INSERT INTO fm.farm_preference_events(tenant_id,farm_id,event_id,kind,pref_key,
        recorded_at,actor_id,actor_role,actor_authorized)
        SELECT :t,:f,'big-'||g,'REVOKED','channel',CAST(:at AS timestamptz)-g*interval '1 second',
        'u-farmer','FARMER',true FROM generate_series(1,CAST(:n AS integer)) g"""),
        {"t": a, "f": farm, "at": now - DAY, "n": pf.MAX_EVENTS + 1},
    )
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
    async with tenant_transaction(sessions, a) as db:
        # A farm over the limit is refused, never silently truncated; erasure still works.
        new = _ev(a, farm, Kind.REVOKED, PreferenceKey.CHANNEL, "big-new", now - 1 * DAY / 2)
        with pytest.raises(PreferenceError) as err:
            await ps.append(db, a, new, _consent(a, farm), known_market_ids=CATALOG)
        assert _code(err) == "TOO_MANY_EVENTS"
        with pytest.raises(PreferenceError) as err:
            await ps.load(db, a, farm, _consent(a, farm))
        assert _code(err) == "TOO_MANY_EVENTS"
        assert len(await ps.erase(db, a, farm)) == pf.MAX_EVENTS + 1
        assert await _count(db, farm) == 0


# ---- real concurrency: committed throwaway schema --------------------------------------------
def test_concurrent_appends_and_erase() -> None:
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
    farms = [uuid4() for _ in range(5)]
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
            for f in farms:
                c.execute(
                    text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
                    {"f": f, "t": tenant},
                )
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
        await _same_id_identical(sessions, tenant, farms[0], now, rolls_back=False)
        await _same_id_identical(sessions, tenant, farms[1], now, rolls_back=True)
        await _same_id_conflicting(sessions, tenant, farms[2], now)
        await _same_id_two_farms(sessions, tenant, farms[3], farms[4], now)
        await _erase_waits_for_append(sessions, tenant, farms[3], now)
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


Op = Callable[[AsyncSession], Awaitable[Any]]


async def _contend(
    sessions: async_sessionmaker[AsyncSession],
    tenant: UUID,
    first: Op,
    second: Op,
    *,
    rolls_back: bool = False,
) -> tuple[Any, Any]:
    """First runs and holds its transaction open; second must block on it, then resolve."""
    started, release = asyncio.Event(), asyncio.Event()

    async def one() -> Any:
        try:
            async with tenant_transaction(sessions, tenant) as db:
                try:
                    out = await first(db)
                finally:
                    started.set()  # a failing first op must not leave the others waiting forever
                await release.wait()
                if rolls_back:
                    raise ArithmeticError("synthetic rollback")
                return out
        except ArithmeticError:
            return None  # rolled back: it stored nothing

    async def two() -> Any:
        await started.wait()
        async with tenant_transaction(sessions, tenant) as db:
            await db.execute(text("SET LOCAL lock_timeout='20s'"))
            try:
                return await second(db)
            except PreferenceError as e:
                return e

    t1, t2 = asyncio.create_task(one()), asyncio.create_task(two())
    await started.wait()
    await asyncio.sleep(1.0)
    assert not t2.done()  # blocked on the first writer's farm lock: appends are serialized
    release.set()
    return await asyncio.wait_for(t1, 30), await asyncio.wait_for(t2, 30)


def _append(tenant: UUID, e: PreferenceEvent) -> Op:
    async def run(db: AsyncSession) -> AppendStatus:
        return await ps.append(
            db, tenant, e, _consent(tenant, UUID(e.farm_id)), known_market_ids=CATALOG
        )

    return run


async def _stored(sessions: async_sessionmaker[AsyncSession], tenant: UUID, farm: UUID) -> int:
    async with tenant_transaction(sessions, tenant) as db:
        return await _count(db, farm)


async def _same_id_identical(
    sessions: async_sessionmaker[AsyncSession],
    tenant: UUID,
    farm: UUID,
    now: datetime,
    *,
    rolls_back: bool,
) -> None:
    e = _ev(
        tenant,
        farm,
        Kind.PROPOSED,
        PreferenceKey.AREA_UNIT,
        f"race-{int(rolls_back)}-p",
        now - DAY,
        value="acre",
    )
    a, b = await _contend(
        sessions, tenant, _append(tenant, e), _append(tenant, e), rolls_back=rolls_back
    )
    if rolls_back:
        # The holder never committed: the rival inserts it, and exactly one row exists.
        assert a is None and b is AppendStatus.APPENDED
    else:
        assert (a, b) == (AppendStatus.APPENDED, AppendStatus.DUPLICATE)
    assert await _stored(sessions, tenant, farm) == 1


async def _same_id_conflicting(
    sessions: async_sessionmaker[AsyncSession], tenant: UUID, farm: UUID, now: datetime
) -> None:
    k = PreferenceKey
    first = _ev(tenant, farm, Kind.PROPOSED, k.AREA_UNIT, "clash-p", now - DAY, value="acre")
    rival = _ev(tenant, farm, Kind.PROPOSED, k.AREA_UNIT, "clash-p", now - DAY, value="ha")
    a, b = await _contend(sessions, tenant, _append(tenant, first), _append(tenant, rival))
    assert a is AppendStatus.APPENDED
    assert isinstance(b, PreferenceError) and str(b) == "EVENT_ID_CONFLICT"
    assert await _stored(sessions, tenant, farm) == 1
    async with tenant_transaction(sessions, tenant) as db:
        stored = await db.scalar(
            text("SELECT value_token FROM fm.farm_preference_events WHERE event_id='clash-p'")
        )
    assert stored == "acre"  # the first writer's content stands


async def _same_id_two_farms(
    sessions: async_sessionmaker[AsyncSession],
    tenant: UUID,
    farm1: UUID,
    farm2: UUID,
    now: datetime,
) -> None:
    k = PreferenceKey
    one = _ev(tenant, farm1, Kind.PROPOSED, k.CHANNEL, "twin-p", now - DAY, value="text")
    two = _ev(tenant, farm2, Kind.PROPOSED, k.CHANNEL, "twin-p", now - DAY, value="text")
    t1 = asyncio.create_task(_run(sessions, tenant, _append(tenant, one)))
    t2 = asyncio.create_task(_run(sessions, tenant, _append(tenant, two)))
    results = await asyncio.wait_for(asyncio.gather(t1, t2), 30)
    outcomes = sorted(str(r) for r in results)
    # Whichever commits first owns the id; the other farm gets a conflict, never a silent no-op.
    assert outcomes == ["APPENDED", "EVENT_ID_CONFLICT"]
    total = await _stored(sessions, tenant, farm1) + await _stored(sessions, tenant, farm2)
    assert total == 1


async def _run(sessions: async_sessionmaker[AsyncSession], tenant: UUID, op: Op) -> Any:
    async with tenant_transaction(sessions, tenant) as db:
        try:
            return await op(db)
        except PreferenceError as e:
            return e


async def _erase_waits_for_append(
    sessions: async_sessionmaker[AsyncSession], tenant: UUID, farm: UUID, now: datetime
) -> None:
    """An erase that starts while an append is open waits, then erases that event as well."""
    e = _ev(tenant, farm, Kind.REVOKED, PreferenceKey.CHANNEL, "late-r", now - DAY)

    async def erase(db: AsyncSession) -> tuple[pf.Tombstone, ...]:
        return await ps.erase(db, tenant, farm)

    a, b = await _contend(sessions, tenant, _append(tenant, e), erase)
    assert a is AppendStatus.APPENDED
    assert "late-r" in [t.event_id for t in b]
    assert await _stored(sessions, tenant, farm) == 0
    async with tenant_transaction(sessions, tenant) as db:
        with pytest.raises(PreferenceError) as err:
            await ps.append(db, tenant, e, _consent(tenant, farm), known_market_ids=CATALOG)
        assert _code(err) == "ERASED_EVENT"
