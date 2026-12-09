"""M05 quote price review over HTTP against real PostgreSQL RLS and the price pool (SYNTHETIC).

Everything runs on one connection inside an outer transaction that is rolled back: roles, schema,
migrations, synthetic tenant/farmers/farms/catalog and every API request (each request is a
savepoint, as `farmmargin_app`). Every product, shop, person and price is invented.

Consents created in this transaction all carry its start time (`now()`), so "opted in after the
quote was recorded" is produced by recording one quote with the app clock set before that start.
"""

import asyncio
import json
import os
import selectors
import time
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
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from farmmargin.core.clock import local_india_date
from farmmargin.core.config import load_settings
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.main import create_app

pytestmark = pytest.mark.db
ISSUER = "https://demo.invalid"
GTIN = "8900000000029"
PRICE, DEARER = 26_650, 30_000  # paise per 45 kg bag, SYNTHETIC
OWN_SHOP = "Syn M05 Own Shop"


class _Clock:
    def __init__(self) -> None:
        self.at: datetime | None = None

    def now_utc(self) -> datetime:
        return self.at or datetime.now(UTC)


def test_m05_price_review_owner_only_consent_bound_and_pool_scoped(tmp_path: Path) -> None:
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


async def _scenario(conn: AsyncConnection, url: str, tmp_path: Path) -> None:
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
    await conn.exec_driver_sql("RESET ROLE")  # fm.users has FORCE RLS: seed as the superuser

    tenant = uuid4()
    await conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": tenant})
    people = {"farmer-a": "farmer", "operator": "operator", "reviewer": "agronomist_reviewer"}
    people |= {f"syn-pool-{i}": "farmer" for i in range(1, 7)}
    members: dict[str, UUID] = {}
    farms: dict[str, UUID] = {}
    for subject, role in people.items():
        members[subject] = uuid4()
        uid = await conn.scalar(
            text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
            dict(i=ISSUER, s=subject),
        )
        await conn.execute(
            text("INSERT INTO fm.memberships(tenant_id,id,user_id,role) VALUES (:t,:m,:u,:r)"),
            dict(t=tenant, m=members[subject], u=uid, r=role),
        )
        if role == "farmer":
            farms[subject] = uuid4()
            await conn.execute(
                text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
                dict(f=farms[subject], t=tenant),
            )
            await conn.execute(
                text("""INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id)
                VALUES (:t,:f,:m)"""),
                dict(t=tenant, f=farms[subject], m=members[subject]),
            )
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwks = tmp_path / "keys.json"
    jwks.write_text(
        json.dumps(
            {
                "keys": [
                    json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
                    | {"kid": "local"}
                ]
            }
        )
    )

    def headers(subject: str) -> dict[str, str]:
        now = int(time.time())
        token = jwt.encode(
            dict(
                iss=ISSUER,
                aud="demo-api",
                sub=subject,
                iat=now,
                exp=now + 300,
                tenant_id=str(tenant),
                membership_id=str(members[subject]),
            ),
            key,
            algorithm="RS256",
            headers={"typ": "at+jwt", "kid": "local"},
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
    clock = _Clock()
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        app.state.identity_sessions = async_sessionmaker(
            bind=conn, join_transaction_mode="create_savepoint"
        )
        app.state.clock = clock  # after startup, which installs the system clock
        await _run(client, conn, headers, farms, members, clock)


def _pack(v: str) -> dict[str, Any]:
    return dict(
        original_value=v,
        original_unit="kg",
        value=v,
        unit="kg",
        dimension="mass",
        source="observed",
        package_weight=None,
    )


async def _run(
    client: httpx.AsyncClient,
    conn: AsyncConnection,
    headers: Any,
    farms: dict[str, UUID],
    members: dict[str, UUID],
    clock: _Clock,
) -> None:
    async def post(path: str, hdr: dict[str, str], body: Any = None, **kw: Any) -> httpx.Response:
        return await client.post(
            path, headers=hdr | {"Idempotency-Key": str(kw.pop("key", uuid4()))}, json=body, **kw
        )

    # A reviewed SYNTHETIC catalog product: drafted by an operator, approved by a reviewer.
    product = dict(
        product_id="syn-m05-urea",
        brand="SynFert",
        name="Syn M05 Urea",
        category="FERTILIZER",
        gtins=[GTIN],
        pack_sizes=[_pack("45")],
        status="DRAFT",
    )
    r = await post(
        "/api/v1/admin/catalog/revisions",
        headers("operator"),
        dict(expected_revision=0, document=product),
    )
    assert r.status_code == 201, r.text
    r = await post(
        "/api/v1/admin/catalog/reviews",
        headers("reviewer"),
        dict(ref_key="syn-m05-urea", revision=1, action="APPROVE"),
    )
    assert r.status_code == 201, r.text

    expires = (datetime.now(UTC) + timedelta(hours=1)).isoformat()

    async def consent(subject: str, purpose: str, fields: list[str]) -> str:
        r = await client.post(
            "/api/v1/consents",
            headers=headers(subject),
            json=dict(
                farm_id=str(farms[subject]),
                purpose=purpose,
                fields=fields,
                version=1,
                expires_at=expires,
            ),
        )
        assert r.status_code == 201, r.text
        return str(r.json()["id"])

    async def record(subject: str, cid: str, shop: str, price: int, credit: bool = False) -> str:
        today = local_india_date(clock.now_utc()).isoformat()
        q = dict(
            supplier_name=shop,
            product=dict(source="BARCODE_SCAN", gtin=GTIN),
            status="RESPONDED",
            received_on=today,
            valid_through=today,
            pack=dict(value="45", unit="kg"),
            pack_count=1,
            price_per_pack_paise=price,
            tax_included=True,
            fulfilment="PICKUP",
            delivery_paise=4_000,  # the farmer's own fetch cost: not part of the counter price
            other_fees_paise=0,
            discount_paise=0,
            payment="CREDIT" if credit else "CASH",
            credit_days=30 if credit else None,
        )
        r = await post(
            "/api/v1/quotes",
            headers(subject),
            dict(farm_id=str(farms[subject]), consent_id=cid, quote=q),
        )
        assert r.status_code == 201, r.text
        return str(r.json()["record"]["quote"]["quote_id"])

    margin = {s: await consent(s, "margin_analysis", ["expenses"]) for s in farms}
    shared = {
        s: await consent(s, "price_benchmark", ["prices"])
        for s in ("farmer-a", *(f"syn-pool-{i}" for i in range(1, 5)))
    }
    a = "farmer-a"
    anchor = await record(a, margin[a], OWN_SHOP, DEARER)
    quote_ids = [await record(a, margin[a], "Syn M05 Second Shop", PRICE)]  # own, shared
    for i in range(1, 5):  # opted in before recording
        s = f"syn-pool-{i}"
        quote_ids.append(await record(s, margin[s], f"Syn M05 Shop {i}", PRICE))
    quote_ids.append(await record("syn-pool-1", margin["syn-pool-1"], OWN_SHOP, PRICE))  # same shop
    quote_ids.append(  # a credit price is never judged against cash
        await record("syn-pool-2", margin["syn-pool-2"], "Syn M05 Credit Shop", 28_000, True)
    )
    quote_ids.append(await record("syn-pool-6", margin["syn-pool-6"], "Syn M05 Shop 6", 9_000))
    clock.at = datetime.now(UTC) - timedelta(hours=3)  # before this transaction's consents
    quote_ids.append(await record("syn-pool-5", margin["syn-pool-5"], "Syn M05 Shop 5", 9_000))
    clock.at = None
    await consent("syn-pool-5", "price_benchmark", ["prices"])  # after recording: not retroactive

    def review(subject: str, quote: str, cid: str, key: UUID | None = None) -> Any:
        return post(
            f"/api/v1/quotes/{quote}/price-reviews",
            headers(subject),
            params=dict(consent_id=cid),
            key=key or uuid4(),
        )

    # Another farm's quote is not disclosed; the wrong consent or role is refused.
    assert (await review("syn-pool-1", anchor, margin["syn-pool-1"])).status_code == 404
    records = await consent(a, "farm_records", ["crop"])
    for cid in (records, shared[a], margin["syn-pool-1"]):
        refused = await review(a, anchor, cid)
        assert refused.status_code == 403, refused.text
        assert refused.json()["error"]["code"] == "CONSENT_REQUIRED"
    assert (await review("operator", anchor, margin[a])).status_code == 403
    no_key = await client.post(
        f"/api/v1/quotes/{anchor}/price-reviews",
        headers=headers(a),
        params=dict(consent_id=margin[a]),
    )
    assert no_key.status_code == 422

    # The farmer's own quote, judged at the counter against the opted-in pool.
    key = uuid4()
    r = await review(a, anchor, margin[a], key)
    assert r.status_code == 201, r.text
    body = r.json()
    rec = body["record"]
    rv = rec["review"]
    assert body["farm_id"] == str(farms[a]) and rec["quote_id"] == anchor == rv["item_id"]
    assert rec["price_basis"] == "COUNTER_TOTAL" and rec["payment_terms"] == "CASH"
    assert rv["status"] == "HIGH" and rv["registry_status"] == "UNREGISTERED_BASELINE"
    assert rv["message"].startswith("Needs review") and "not a finding of fraud" in rv["message"]
    # own second shop + 4 opted-in people; not the same shop, credit, late opt-in or no opt-in
    assert (rv["cohort_size"], rec["cohort_contributors"]) == (5, 5), rec
    assert rv["excluded"] == [{"reason": "SAME_SHOP_AS_ITEM", "count": 1}]
    assert rec["pool_excluded"] == [{"reason": "DIFFERENT_TERMS", "count": 1}]
    assert rv["scale_method"] == "UNIFORM" and rv["policy_version"] and rv["inputs_sha256"]
    assert rv["median_paise"] and rv["lower_bound_paise"] and rv["upper_bound_paise"]
    leaks = [str(f) for s, f in farms.items() if s != a]
    leaks += [str(m) for s, m in members.items() if s != a] + quote_ids
    leaks += ["Syn M05", "farmer-stated", OWN_SHOP]
    assert not [x for x in leaks if x in r.text], "review names another farm, quote or shop"

    replay = await review(a, anchor, margin[a], key)
    assert replay.status_code == 200 and replay.json() == body
    reused = await review(a, quote_ids[0], margin[a], key)
    assert reused.status_code == 409 and reused.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    path = f"/api/v1/quote-price-reviews/{rec['review_id']}"
    got = await client.get(path, headers=headers(a))
    assert got.status_code == 200 and got.json() == body
    assert (await client.get(path, headers=headers("syn-pool-1"))).status_code == 404

    # Two people withdraw their opt-in: under 5 shops the score abstains, it is never "fair".
    for s in ("syn-pool-3", "syn-pool-4"):
        revoke = await client.post(f"/api/v1/consents/{shared[s]}/revoke", headers=headers(s))
        assert revoke.status_code == 200, revoke.text
    r = await review(a, anchor, margin[a])
    assert r.status_code == 201, r.text
    rv = r.json()["record"]["review"]
    assert rv["status"] == "INSUFFICIENT_COHORT" and rv["cohort_size"] == 3
    assert rv["median_paise"] is None and rv["upper_bound_paise"] is None
    assert rv["message"].startswith("Not scored")

    # A quote whose recording consent was revoked is not processed.
    revoke = await client.post(f"/api/v1/consents/{margin[a]}/revoke", headers=headers(a))
    assert revoke.status_code == 200, revoke.text
    renewed = await consent(a, "margin_analysis", ["expenses"])
    stale = await review(a, anchor, renewed)
    assert stale.status_code == 403 and stale.json()["error"]["code"] == "CONSENT_REQUIRED"

    # Stored reviews are append-only.
    await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
    assert await conn.scalar(text("SELECT count(*) FROM fm.quote_price_reviews")) == 2
    for statement in (
        "UPDATE fm.quote_price_reviews SET status='WITHIN' WHERE id=:r",
        "DELETE FROM fm.quote_price_reviews WHERE id=:r",
        "TRUNCATE fm.quote_price_reviews",
        """INSERT INTO fm.quote_price_reviews(tenant_id,id,farm_id,quote_id,consent_id,status,
        created_at,document,document_sha256,request_sha256,idempotency_key,actor_membership_id)
        SELECT tenant_id,gen_random_uuid(),farm_id,quote_id,consent_id,'WITHIN',created_at,
        document,document_sha256,request_sha256,'forged',actor_membership_id
        FROM fm.quote_price_reviews WHERE id=:r""",
    ):
        with pytest.raises(DBAPIError):
            async with conn.begin_nested():
                await conn.execute(text(statement), {"r": rec["review_id"]})
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
