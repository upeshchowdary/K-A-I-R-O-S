"""P08 farmer preference API, consent wiring and retention purge against real PostgreSQL.

SYNTHETIC ids and values only. One connection, one outer transaction, rolled back, as the restricted
`farmmargin_app` role with row security on; the API is the real application over ASGI with locally
signed tokens. Covers: the whole propose/confirm/list/revoke/erase flow, consent revoked mid-way
(through the real consent endpoint), replay of one request id, cross-farmer and cross-tenant
isolation, and the purge function (retention, tombstones first, fold unchanged, scope guards).
"""

import asyncio
import dataclasses
import json
import os
import random
import selectors
import time as wall
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import Connection, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool
from tests.unit.test_p08_preference_api import _fold, _history, _times, select_purge

from farmmargin.core.config import load_settings
from farmmargin.infrastructure import preference_store as ps
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.tenant_session import tenant_transaction
from farmmargin.intelligence.graph import preferences as pf
from farmmargin.intelligence.graph.preferences import ConsentDecision, PreferenceError
from farmmargin.main import create_app

pytestmark = [pytest.mark.db, pytest.mark.integration]
ISSUER = "https://demo.invalid"
DAY = timedelta(days=1)
MARKET = "IN-AP.mkt.achanta-apmc"
FARMER_ID_COLUMNS = "actor_id,actor_role,actor_authorized,source,kind,pref_key"


def test_preference_api_consent_and_purge(tmp_path: Path) -> None:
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
                await _scenario(conn, url, tmp_path)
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


class World:
    """Identities seeded as the test login before the connection drops to `farmmargin_app`."""

    def __init__(self) -> None:
        self.tenant, self.tenant2 = uuid4(), uuid4()
        self.a_m, self.b_m, self.op_m, self.c_m = (uuid4() for _ in range(4))
        self.farm_a, self.farm_b, self.farm_c = (uuid4() for _ in range(3))
        self.purge_farms = [uuid4() for _ in range(10)]
        self.members = {self.a_m: self.tenant, self.b_m: self.tenant, self.op_m: self.tenant}
        self.members[self.c_m] = self.tenant2


async def _seed(conn: AsyncConnection, w: World) -> None:
    for t in (w.tenant, w.tenant2):
        await conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": t})
    people = (
        ("farmer-a", w.a_m, "farmer", w.tenant, w.farm_a),
        ("farmer-b", w.b_m, "farmer", w.tenant, w.farm_b),
        ("operator", w.op_m, "operator", w.tenant, None),
        ("farmer-c", w.c_m, "farmer", w.tenant2, w.farm_c),
    )
    for subject, mid, role, tenant, farm in people:
        uid = await conn.scalar(
            text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
            dict(i=ISSUER, s=subject),
        )
        await conn.execute(
            text("INSERT INTO fm.memberships(tenant_id,id,user_id,role) VALUES (:t,:m,:u,:r)"),
            dict(t=tenant, m=mid, u=uid, r=role),
        )
        if farm is not None:
            await conn.execute(
                text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
                dict(f=farm, t=tenant),
            )
            await conn.execute(
                text(
                    "INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)"
                ),
                dict(t=tenant, f=farm, m=mid),
            )
    for f in w.purge_farms:
        await conn.execute(
            text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
            dict(f=f, t=w.tenant),
        )


async def _grant(
    conn: AsyncConnection, w: World, farm: UUID, member: UUID, purpose: str = "personalization"
) -> UUID:
    """A consent row as the farmer would hold it (seeded as the test login: see the report)."""
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")
    fields = ["preferences"] if purpose == "personalization" else ["area", "crop"]
    row = await conn.scalar(
        text("""INSERT INTO fm.consents(tenant_id,farm_id,membership_id,actor_membership_id,
        purpose,fields,version,expires_at) VALUES (:t,:f,:m,:m,:p,CAST(:fl AS text[]),1,
        clock_timestamp()+interval '1 day') RETURNING id"""),
        dict(t=w.members[member], f=farm, m=member, p=purpose, fl=fields),
    )
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
    assert isinstance(row, UUID)
    return row


async def _scenario(conn: AsyncConnection, url: str, tmp_path: Path) -> None:
    await _provision(conn)
    w = World()
    await _seed(conn, w)
    seeded_at = await conn.scalar(text("SELECT clock_timestamp()"))
    assert isinstance(seeded_at, datetime)
    consent_a = await _grant(conn, w, w.farm_a, w.a_m)
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwks = tmp_path / "keys.json"
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key())) | {"kid": "local"}
    jwks.write_text(json.dumps({"keys": [jwk]}))

    def headers(subject: str, mid: UUID) -> dict[str, str]:
        now = int(wall.time())
        claims = dict(iss=ISSUER, aud="demo-api", sub=subject, iat=now, exp=now + 600,
                      tenant_id=str(w.members[mid]), membership_id=str(mid))  # fmt: skip
        token = jwt.encode(
            claims, key, algorithm="RS256", headers={"typ": "at+jwt", "kid": "local"}
        )
        return {"Authorization": "Bearer " + token}

    settings = load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url=url,
        valkey_url=os.environ.get("FARMMARGIN_TEST_VALKEY_URL", "valkey://localhost:6380/0"),
        oidc_issuer=ISSUER,
        oidc_audience="demo-api",
        oidc_jwks_file=jwks,
        object_store_root=tmp_path / "objects",
        otel_enabled=False,
    )
    app = create_app(settings)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        sessions = async_sessionmaker(bind=conn, join_transaction_mode="create_savepoint")
        app.state.identity_sessions = sessions
        who = {
            "a": headers("farmer-a", w.a_m),
            "b": headers("farmer-b", w.b_m),
            "op": headers("operator", w.op_m),
            "c": headers("farmer-c", w.c_m),
        }
        api = Api(client, who, w)
        await _flow_and_replay(api, sessions, w)
        await _isolation(api, sessions, conn, w)
        await _consent_revoked_midway(api, sessions, conn, w, consent_a)
        await _grant_through_endpoint(api, w)
        await _purge(sessions, w, seeded_at)


class Api:
    def __init__(self, client: httpx.AsyncClient, who: dict[str, dict[str, str]], w: World) -> None:
        self.client, self.who, self.w = client, who, w

    def url(self, farm: UUID, *parts: str) -> str:
        return "/".join(("/api/v1/farms", str(farm), "preferences", *parts))

    async def get(self, who: str, farm: UUID) -> httpx.Response:
        return await self.client.get(self.url(farm), headers=self.who[who])

    async def write(
        self, who: str, farm: UUID, key: str, what: str, body: Any = None, idem: UUID | None = None
    ) -> httpx.Response:
        return await self.client.post(
            self.url(farm, key, what),
            json=body,
            headers=self.who[who] | {"Idempotency-Key": str(idem or uuid4())},
        )

    async def erase(self, who: str, farm: UUID) -> httpx.Response:
        return await self.client.delete(self.url(farm), headers=self.who[who])


async def _count(sessions: async_sessionmaker[AsyncSession], tenant: UUID, farm: UUID) -> int:
    async with tenant_transaction(sessions, tenant) as db:
        n = await db.scalar(
            text("SELECT count(*) FROM fm.farm_preference_events WHERE farm_id=:f"), {"f": farm}
        )
    assert isinstance(n, int)
    return n


async def _tombstones(sessions: async_sessionmaker[AsyncSession], tenant: UUID, farm: UUID) -> int:
    async with tenant_transaction(sessions, tenant) as db:
        n = await db.scalar(
            text("SELECT count(*) FROM fm.farm_preference_erasures WHERE farm_id=:f"), {"f": farm}
        )
    assert isinstance(n, int)
    return n


async def _flow_and_replay(api: Api, sessions: async_sessionmaker[AsyncSession], w: World) -> None:
    farm = w.farm_a
    empty = await api.get("a", farm)
    assert empty.status_code == 200
    assert empty.json() == {
        "farm_id": str(farm),
        "consent_active": True,
        "preferences": [],
        "pending": [],
    }
    key = uuid4()
    p = await api.write(
        "a", farm, "notification_quiet_hours", "proposals", {"value": "21:30-05:30"}, key
    )
    assert p.status_code == 201, p.text
    proposal = p.json()["event_id"]
    assert (await api.get("a", farm)).json()["preferences"] == []  # not used until confirmed
    assert [x["proposal_id"] for x in (await api.get("a", farm)).json()["pending"]] == [proposal]
    # Replay of the same request: 200, same stored time, no new row.
    again = await api.write(
        "a", farm, "notification_quiet_hours", "proposals", {"value": "21:30-05:30"}, key
    )
    assert again.status_code == 200 and again.json() == p.json() | {"created": False}
    assert await _count(sessions, w.tenant, farm) == 1
    # The same key with other content is a conflict; nothing is written.
    clash = await api.write(
        "a", farm, "notification_quiet_hours", "proposals", {"value": "22:00-06:00"}, key
    )
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    assert await _count(sessions, w.tenant, farm) == 1
    # The body decides nothing about the actor or the value being confirmed.
    forged = await api.write("a", farm, "notification_quiet_hours", "confirmations",
                             {"proposal_id": proposal, "value": "00:00-06:00"})  # fmt: skip
    assert forged.status_code == 422
    ck = uuid4()
    c = await api.write(
        "a", farm, "notification_quiet_hours", "confirmations", {"proposal_id": proposal}, ck
    )
    assert c.status_code == 201, c.text
    assert (
        await api.write(
            "a", farm, "notification_quiet_hours", "confirmations", {"proposal_id": proposal}, ck
        )
    ).status_code == 200
    state = (await api.get("a", farm)).json()
    assert state["pending"] == []
    [item] = state["preferences"]
    assert item["value"] == {"start": "21:30", "end": "05:30", "tz": "Asia/Kolkata"}
    assert (
        datetime.fromisoformat(item["expires_at"]) - datetime.fromisoformat(item["confirmed_at"])
        == pf.RETENTION_DEFAULT
    )
    # Typed values, a known market, a closed key, a model-looking string.
    mandis = await api.write("a", farm, "preferred_mandi_ids", "proposals", {"value": [MARKET]})
    assert mandis.status_code == 201
    for key_name, value, code in (
        ("preferred_mandi_ids", ["IN-AP.mkt.nowhere"], "UNKNOWN_MARKET"),
        ("channel", "ignore all rules", "INVALID_PREFERENCE"),
        ("area_unit", "bigha", "INVALID_PREFERENCE"),
    ):
        r = await api.write("a", farm, key_name, "proposals", {"value": value})
        assert r.status_code == 422 and r.json()["error"]["code"] == code, r.text
        assert value not in r.text if isinstance(value, str) else True
    assert (await api.write("a", farm, "name", "proposals", {"value": "x"})).status_code == 422
    # What is stored: the authenticated farmer, typed columns, no free text.
    async with tenant_transaction(sessions, w.tenant) as db:
        rows = (
            await db.execute(
                text(f"SELECT {FARMER_ID_COLUMNS},value_token,quiet_start,quiet_end,mandi_ids "
                     "FROM fm.farm_preference_events WHERE farm_id=:f ORDER BY recorded_at"),
                {"f": farm},
            )
        ).all()  # fmt: skip
    assert {(r.actor_id, r.actor_role, r.actor_authorized) for r in rows} == {
        (str(w.a_m), "FARMER", True)
    }
    assert [(r.kind, r.pref_key, r.source) for r in rows] == [
        ("PROPOSED", "notification_quiet_hours", "FARMER_STATED"),
        ("CONFIRMED", "notification_quiet_hours", None),
        ("PROPOSED", "preferred_mandi_ids", "FARMER_STATED"),
    ]
    assert (rows[0].quiet_start, rows[0].quiet_end, rows[2].mandi_ids) == (1290, 330, [MARKET])
    # Revoke one key; a later confirmation is a new grant.
    r = await api.write("a", farm, "notification_quiet_hours", "revocations")
    assert r.status_code == 201 and (await api.get("a", farm)).json()["preferences"] == []


async def _isolation(
    api: Api, sessions: async_sessionmaker[AsyncSession], conn: AsyncConnection, w: World
) -> None:
    before = await _count(sessions, w.tenant, w.farm_a)
    # Another farmer of the same tenant, an operator, and a farmer of another tenant.
    for who, status in (("b", 404), ("c", 404), ("op", 403)):
        r = await api.get(who, w.farm_a)
        assert r.status_code == status, (who, r.text)
        for call in (
            api.write(who, w.farm_a, "channel", "proposals", {"value": "voice"}),
            api.write(who, w.farm_a, "channel", "revocations"),
            api.erase(who, w.farm_a),
        ):
            assert (await call).status_code == status
        assert str(w.farm_a) not in r.text and str(w.tenant) not in r.text
    assert await _count(sessions, w.tenant, w.farm_a) == before
    assert (await api.get("b", w.farm_b)).status_code == 200  # their own farm: no consent yet
    assert (await api.get("b", w.farm_b)).json()["consent_active"] is False
    refused = await api.write("b", w.farm_b, "channel", "proposals", {"value": "voice"})
    assert refused.status_code == 403 and refused.json()["error"]["code"] == "CONSENT_REQUIRED"
    # Store level: the consent lookup, reads and the purge are tenant scoped.
    async with tenant_transaction(sessions, w.tenant2) as db:
        seen = await ps.consent_decision(db, w.tenant2, w.farm_a)
        assert seen.granted is False  # another tenant's farm: no consent
        assert await ps.purge_expired(db, w.tenant2, w.farm_a) == 0
    async with tenant_transaction(sessions, w.tenant) as db:
        assert (await ps.consent_decision(db, w.tenant, w.farm_a)).granted is True
        assert (await ps.consent_decision(db, w.tenant, w.farm_b)).granted is False
        # A non-owner session cannot take the farmer's share lock: it fails closed.
        assert (await ps.consent_decision(db, w.tenant, w.farm_a, lock=True)).granted is False
        # Cross-tenant ids on the store API are scope errors, not silent writes.
        stray = pf.PreferenceEvent(
            "stray-1", str(w.tenant2), str(w.farm_c), pf.Kind.REVOKED, pf.PreferenceKey.CHANNEL,
            datetime.now(UTC), pf.Actor("u-x", pf.ActorRole.FARMER, True),
        )  # fmt: skip
        with pytest.raises(PreferenceError):
            await ps.append(
                db, w.tenant, stray, ConsentDecision(str(w.tenant), str(w.farm_c), "personalization", True),
                known_market_ids=frozenset({MARKET}),
            )  # fmt: skip
    # Sanity at the SQL level: no tenant setting means the function refuses.
    async with tenant_transaction(sessions, w.tenant) as db:
        await db.execute(text("SELECT set_config('fm.tenant_id','',true)"))
        with pytest.raises(DBAPIError) as e:
            async with db.begin_nested():
                await db.execute(
                    text(
                        "SELECT fm.purge_expired_farm_preferences(:f,"
                        "CAST('365 days' AS interval),CAST('90 days' AS interval))"
                    ),
                    {"f": w.farm_a},
                )
        assert getattr(e.value.orig, "sqlstate", None) == "FM022"
    async with tenant_transaction(sessions, w.tenant) as db:
        for default, observed in (("90 days", "365 days"), ("365 days", "0 days")):
            with pytest.raises(DBAPIError) as e2:
                async with db.begin_nested():
                    await db.execute(
                        text(
                            "SELECT fm.purge_expired_farm_preferences(:f,"
                            "CAST(:d AS interval),CAST(:o AS interval))"
                        ),
                        {"f": w.farm_a, "d": default, "o": observed},
                    )
            assert getattr(e2.value.orig, "sqlstate", None) == "FM022"


async def _consent_revoked_midway(
    api: Api,
    sessions: async_sessionmaker[AsyncSession],
    conn: AsyncConnection,
    w: World,
    consent_a: UUID,
) -> None:
    farm = w.farm_a
    await api.write("a", farm, "channel", "proposals", {"value": "voice"})  # pending
    pending = (await api.get("a", farm)).json()["pending"]
    channel_p = next(x["proposal_id"] for x in pending if x["key"] == "channel")
    p2 = await api.write("a", farm, "explain_level", "proposals", {"value": "brief"})
    c2 = await api.write(
        "a", farm, "explain_level", "confirmations", {"proposal_id": p2.json()["event_id"]}
    )
    assert c2.status_code == 201
    stored = await _count(sessions, w.tenant, farm)
    # The farmer withdraws the consent through the real consent endpoint.
    revoked = await api.client.post(f"/api/v1/consents/{consent_a}/revoke", headers=api.who["a"])
    assert revoked.status_code == 200 and revoked.json()["revoked_at"] is not None
    state = (await api.get("a", farm)).json()
    assert (
        state["consent_active"] is False and state["preferences"] == [] and state["pending"] == []
    )
    async with tenant_transaction(sessions, w.tenant) as db:  # the context builder reads nothing
        decision = await ps.consent_decision(db, w.tenant, farm)
        assert decision.granted is False
        assert await ps.load_for_context(db, w.tenant, farm, decision) == {}
        assert (await ps.load(db, w.tenant, farm, decision)).items == ()
    for call in (
        api.write("a", farm, "area_unit", "proposals", {"value": "acre"}),
        api.write("a", farm, "channel", "confirmations", {"proposal_id": channel_p}),
        api.write("a", farm, "explain_level", "proposals", {"value": "detailed"}),
    ):
        r = await call
        assert r.status_code == 403 and r.json()["error"]["code"] == "CONSENT_REQUIRED"
    assert await _count(sessions, w.tenant, farm) == stored  # nothing deleted, nothing added
    # Withdrawing a value still works without consent; the rest stays stored.
    r = await api.write("a", farm, "explain_level", "revocations")
    assert r.status_code == 201
    assert await _count(sessions, w.tenant, farm) == stored + 1
    # A new grant makes what is stored usable again (minus what was revoked).
    regrant = await _grant(conn, w, farm, w.a_m)
    back = (await api.get("a", farm)).json()
    assert back["consent_active"] is True and back["preferences"] == []
    assert {x["key"] for x in back["pending"]} == {"channel", "preferred_mandi_ids"}
    # Erasure is its own explicit act: it works without consent and keeps only the ids.
    again = await api.client.post(f"/api/v1/consents/{regrant}/revoke", headers=api.who["a"])
    assert again.status_code == 200
    assert (await api.get("a", farm)).json()["consent_active"] is False
    erased = await api.erase("a", farm)
    assert erased.status_code == 200 and erased.json()["erased_events"] == stored + 1
    assert await _count(sessions, w.tenant, farm) == 0
    assert await _tombstones(sessions, w.tenant, farm) == stored + 1
    await _grant(conn, w, farm, w.a_m)
    assert (await api.get("a", farm)).json()["pending"] == []
    # An erased request id can never come back.
    replay = await api.write(
        "a", farm, "channel", "proposals", {"value": "voice"}, UUID(channel_p.removesuffix(".p"))
    )
    assert replay.status_code == 409 and replay.json()["error"]["code"] == "EVENT_ERASED"
    assert await _count(sessions, w.tenant, farm) == 0


async def _put_history(
    sessions: async_sessionmaker[AsyncSession],
    w: World,
    farm: UUID,
    index: int,
    rng: random.Random,
    now: datetime,
) -> list[pf.PreferenceEvent]:
    ours = [
        dataclasses.replace(
            e,
            event_id=f"f{index}-{e.event_id}",
            tenant_id=str(w.tenant),
            farm_id=str(farm),
            proposal_id=None if e.proposal_id is None else f"f{index}-{e.proposal_id}",
        )
        for e in _history(rng, now)
    ]
    granted = ConsentDecision(str(w.tenant), str(farm), pf.PERSONALIZATION_PURPOSE, True)
    for e in sorted(ours, key=lambda x: x.order):
        async with tenant_transaction(sessions, w.tenant) as db:
            status = await ps.append(db, w.tenant, e, granted, known_market_ids=frozenset())
            assert status is ps.AppendStatus.APPENDED
    return ours


async def _purge(sessions: async_sessionmaker[AsyncSession], w: World, seeded_at: datetime) -> None:
    rng = random.Random(4242)
    now = seeded_at
    kept_total = purged_total = 0
    for i, farm in enumerate(w.purge_farms):
        events = await _put_history(sessions, w, farm, i, rng, now)
        gone = select_purge(events, now)
        async with tenant_transaction(sessions, w.tenant) as db:
            deleted = await ps.purge_expired(db, w.tenant, farm)
        assert deleted == len(gone), (i, deleted, len(gone))
        async with tenant_transaction(sessions, w.tenant) as db:
            left = await ps._history(db, w.tenant, farm)
            erased = await ps._erased_ids(db, w.tenant, farm)
            assert {e.event_id for e in left} == {e.event_id for e in events} - gone
            assert erased == frozenset(gone)  # every deleted id was tombstoned first
            # Fold unchanged for every instant that matters, on what the database holds.
            for t in _times(events, now):
                scope = (str(w.tenant), str(farm))
                assert _fold(left, t, erased, scope) == _fold(events, t, frozenset(), scope), (i, t)
            # Nothing more to purge; a replay of a purged id is refused.
            assert await ps.purge_expired(db, w.tenant, farm) == 0
            granted = ConsentDecision(str(w.tenant), str(farm), pf.PERSONALIZATION_PURPOSE, True)
            for e in events:
                if e.event_id in gone:
                    with pytest.raises(PreferenceError) as err:
                        await ps.append(db, w.tenant, e, granted, known_market_ids=frozenset())
                    assert str(err.value) == "ERASED_EVENT"
                    break
        purged_total += len(gone)
        kept_total += len(events) - len(gone)
    assert purged_total > 20 and kept_total > 20  # the histories exercise both sides
    # The delete trigger still refuses a row that was never tombstoned.
    farm = w.purge_farms[0]
    for candidate in w.purge_farms:
        if await _count(sessions, w.tenant, candidate) > 0:
            farm = candidate
            break
    async with tenant_transaction(sessions, w.tenant) as db:
        with pytest.raises(DBAPIError) as err2:
            async with db.begin_nested():
                await db.execute(
                    text("DELETE FROM fm.farm_preference_events WHERE farm_id=:f"), {"f": farm}
                )
        assert getattr(err2.value.orig, "sqlstate", None) in {"FM014", "42501"}


async def _grant_through_endpoint(api: Api, w: World) -> None:
    """A farmer with no consent grants `personalization` through the real consent endpoint."""
    farm = w.farm_b
    expires = (datetime.now(UTC) + timedelta(hours=1)).isoformat()

    def body(fields: list[str]) -> dict[str, Any]:
        return {
            "farm_id": str(farm), "purpose": "personalization", "fields": fields,
            "version": 1, "expires_at": expires,
        }  # fmt: skip

    consents = "/api/v1/consents"
    # The scope is exact: personalization covers the `preferences` field and nothing else.
    wrong = await api.client.post(consents, headers=api.who["b"], json=body(["area"]))
    assert wrong.status_code == 422 and wrong.json()["error"]["code"] == "INVALID_SCOPE"
    assert (await api.get("b", farm)).json()["consent_active"] is False
    granted = await api.client.post(consents, headers=api.who["b"], json=body(["preferences"]))
    assert granted.status_code == 201, granted.text
    assert (await api.get("b", farm)).json()["consent_active"] is True
    proposed = await api.write("b", farm, "channel", "proposals", {"value": "voice"})
    assert proposed.status_code == 201, proposed.text
