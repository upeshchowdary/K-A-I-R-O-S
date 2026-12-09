"""F04 net sale options over HTTP against real PostgreSQL (SYNTHETIC mandi data and model cards).

One connection, one outer transaction, rolled back. SYNTHETIC mandi prices go through the real
ingestion path (OGD adapter behind httpx.MockTransport on a reserved .invalid host) into the
point-in-time projections the endpoint reads. Model cards are the SYNTHETIC REAL-kind fixtures of
`tests/unit/test_model_registry.py`; they describe no real model.
"""

import asyncio
import json
import os
import selectors
import time as wall
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from pydantic import SecretStr
from sqlalchemy import Connection, text
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from tests.db.test_media_upload import _consent
from tests.db.test_source_ingestion import Clock, csv
from tests.source_fixtures import CLOSURES, HOST, market_manifest
from tests.unit.test_model_registry import _card_doc

from farmmargin.application.ingestion import run_partition
from farmmargin.core.clock import FixedClock
from farmmargin.core.config import load_settings
from farmmargin.domain.sources.batch import AliasEntry, AliasMap, PartitionKey
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client
from farmmargin.infrastructure.providers.ogd import OgdMarketAdapter, OgdRequestConfig
from farmmargin.infrastructure.providers.raw_store import RawStore
from farmmargin.intelligence.ml.forecast import IST
from farmmargin.main import create_app

pytestmark = pytest.mark.db
ISSUER = "https://demo.invalid"
SRC = "synthetic_mandi_graded"
NOW = datetime(2026, 12, 9, 6, 0, tzinfo=UTC)  # 11:30 India time
LAST = date(2026, 12, 8)  # latest market day
DAYS = 95
COLUMNS = ("state", "district", "market", "commodity", "variety", "grade", "date", "min", "max",
           "modal", "arrivals")  # fmt: skip
FLAT = {"state": "FLAT", "paise": 50_000, "basis": "USER_ASSUMPTION"}
LOGI = {"transport": FLAT, "loading": FLAT, "commission": FLAT, "market_fee": FLAT}
SPOIL = {"low_percent": "1", "high_percent": "2", "basis": "USER_ASSUMPTION"}


def _manifest() -> Any:
    fields = list(market_manifest().model_dump()["fields"])
    fields.insert(5, dict(name="grade", kind="text", required=False, role="grade"))
    return market_manifest(source_id=SRC, fields=tuple(fields))


def _aliases() -> AliasMap:
    entries = (
        ("state", "Andhra Pradesh", "IN-AP", None),
        ("district", "Guntur", "IN-AP-GNT", "IN-AP"),
        ("market", "Tenali", "MKT-TENALI", "IN-AP-GNT"),
        ("market", "Ponnur", "MKT-PONNUR", "IN-AP-GNT"),
        ("market", "Rythu Bazar", "MKT-RB-GNT", "IN-AP-GNT"),
        ("crop", "Paddy(Dhan)(Common)", "paddy", None),
        ("variety", "Common", "paddy-common", "paddy"),
        ("grade", "FAQ", "FAQ", "paddy"),
    )
    return AliasMap(
        AliasEntry.model_validate(
            dict(kind=k, alias=a, canonical_id=c, scope=s, reviewed_by="fixture-review")
        )
        for k, a, c, s in entries
    )


def _row(market: str, day: date, modal: int, grade: str = "FAQ", arrivals: str = "12.5") -> str:
    return ",".join(
        (
            "Andhra Pradesh", "Guntur", market, "Paddy(Dhan)(Common)", "Common", grade,
            day.strftime("%d/%m/%Y"), str(modal - 200), str(modal + 100), str(modal), arrivals,
        )
    )  # fmt: skip


def test_f04_sale_options_api(tmp_path: Path) -> None:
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


async def _ingest(conn: AsyncConnection, tmp_path: Path) -> None:
    """SYNTHETIC: Tenali FAQ daily (one late correction), Ponnur FAQ stops 1 Dec, Rythu Bazar
    reports no grade. Each day publishes 06:00 IST the next morning."""
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_ingest")
    sessions = async_sessionmaker(bind=conn, join_transaction_mode="create_savepoint")
    clock, store, m = Clock(), RawStore(tmp_path / "raw"), _manifest()
    adapter = OgdMarketAdapter(
        m,
        OgdRequestConfig(base_url=f"https://{HOST}/resource",
                         resource_id="00000000-0000-4000-8000-000000000000",
                         date_filter_field="arrival_date", page_limit=50),
        SecretStr("FixtureKey0001"), _aliases(), CLOSURES,
    )  # fmt: skip
    served: dict[str, bytes] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        return csv(served[request.url.params["filters[arrival_date]"]])

    async def run(day: date, rows: list[str], version: str, at: datetime) -> None:
        served[day.strftime("%d/%m/%Y")] = ("\n".join((",".join(COLUMNS), *rows)) + "\n").encode()
        clock.now = at
        key = PartitionKey(source_id=SRC, partition=day.isoformat(), requested_version=version)
        async with build_client(httpx.MockTransport(handler)) as client:
            done = await run_partition(
                sessions, adapter, key, client=client, store=store, clock=clock,
                allow_synthetic=True, policy=FetchPolicy(max_attempts=1),
            )  # fmt: skip
        assert done.status == "PUBLISHED" and done.quarantined == 0, done

    for i in reversed(range(DAYS)):
        day = LAST - timedelta(days=i)
        rows = [_row("Tenali", day, 2400 + 10 * (i % 7), arrivals="" if i % 5 == 1 else "12.5")]
        if day <= date(2026, 12, 1):
            rows.append(_row("Ponnur", day, 2300))
        if i % 3 == 0:
            rows.append(_row("Rythu Bazar", day, 2100, grade=""))
        if day == LAST:
            rows[0] = _row("Tenali", day, 2450)
        if any(c.market_id == "MKT-TENALI" and c.local_date == day for c in CLOSURES):
            rows = rows[1:]  # notified holiday: a closed market reports no price
        if rows:
            await run(day, rows, "v1", datetime.combine(day + timedelta(days=1), time(6), IST))
    # Correction to 8 Dec, published 10:30 IST on 9 Dec (after the 09:00 forecast issue).
    fixed = [_row("Tenali", LAST, 2500), _row("Rythu Bazar", LAST, 2100, grade="")]
    await run(LAST, fixed, "v2", datetime(2026, 12, 9, 5, 0, tzinfo=UTC))
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION DEFAULT")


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
    await conn.exec_driver_sql("RESET ROLE")  # fm.users is FORCE RLS: insert as the test login

    tenant, a_m, b_m, op_m, rev_m, farm_a, farm_b = (uuid4() for _ in range(7))
    await conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": tenant})
    for subject, mid, role, farm in (
        ("farmer-a", a_m, "farmer", farm_a),
        ("farmer-b", b_m, "farmer", farm_b),
        ("operator", op_m, "operator", None),
        ("reviewer", rev_m, "agronomist_reviewer", None),
    ):
        uid = await conn.scalar(
            text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
            dict(i=ISSUER, s=subject),
        )
        await conn.execute(
            text("INSERT INTO fm.memberships(tenant_id,id,user_id,role) VALUES (:t,:m,:u,:role)"),
            dict(t=tenant, m=mid, u=uid, role=role),
        )
        if farm is None:
            continue
        await conn.execute(
            text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
            dict(f=farm, t=tenant),
        )
        await conn.execute(
            text("INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)"),
            dict(t=tenant, f=farm, m=mid),
        )
    await _ingest(conn, tmp_path)
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwks = tmp_path / "keys.json"
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key())) | {"kid": "local"}
    jwks.write_text(json.dumps({"keys": [jwk]}))

    def headers(subject: str, mid: UUID) -> dict[str, str]:
        now = int(wall.time())
        claims = dict(iss=ISSUER, aud="demo-api", sub=subject, iat=now, exp=now + 600,
                      tenant_id=str(tenant), membership_id=str(mid))  # fmt: skip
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
        app.state.identity_sessions = async_sessionmaker(
            bind=conn, join_transaction_mode="create_savepoint"
        )
        app.state.clock = FixedClock(NOW)  # after startup, which sets the system clock
        a, b = headers("farmer-a", a_m), headers("farmer-b", b_m)
        op, rev = headers("operator", op_m), headers("reviewer", rev_m)
        await _run(app, client, conn, a, b, op, rev, farm_a, farm_b)


async def _run(
    app: Any,
    client: httpx.AsyncClient,
    conn: AsyncConnection,
    a: dict[str, str],
    b: dict[str, str],
    op: dict[str, str],
    rev: dict[str, str],
    farm_a: UUID,
    farm_b: UUID,
) -> None:
    sales_a = await _consent(client, a, farm_a, "margin_analysis", ["sales"])
    expenses_a = await _consent(client, a, farm_a, "margin_analysis", ["expenses"])
    records_a = await _consent(client, a, farm_a, "farm_records", ["crop"])
    sales_b = await _consent(client, b, farm_b, "margin_analysis", ["sales"])

    def doc(consent: str, **over: Any) -> dict[str, Any]:
        return {
            "consent_id": consent,
            "source_id": SRC,
            "produce": {
                "crop_id": "paddy",
                "variety_id": "paddy-common",
                "grade_id": "FAQ",
                "quantity": {"value": "10", "unit": "quintal"},
            },
            "latest_sale_date": "2026-12-31",
            "sell_now": [
                {"option_id": "now-tenali", "market_id": "MKT-TENALI", "logistics": LOGI},
                {"option_id": "now-ponnur", "market_id": "MKT-PONNUR", "logistics": LOGI},
                {"option_id": "now-rb", "market_id": "MKT-RB-GNT", "logistics": LOGI},
                {"option_id": "now-none", "market_id": "MKT-NOWHERE", "logistics": LOGI},
            ],
            "wait": [
                {"option_id": "wait-7", "market_id": "MKT-TENALI", "horizon_days": 7,
                 "storage": FLAT, "spoilage": SPOIL, "logistics": LOGI},
                {"option_id": "wait-3", "market_id": "MKT-TENALI", "horizon_days": 3,
                 "storage": FLAT, "spoilage": None, "logistics": LOGI},
                {"option_id": "wait-far", "market_id": "MKT-NOWHERE", "horizon_days": 7,
                 "storage": FLAT, "spoilage": SPOIL, "logistics": LOGI},
            ],
        } | over  # fmt: skip

    async def ask(hdr: dict[str, str], farm: UUID, body: dict[str, Any]) -> httpx.Response:
        return await client.post(f"/api/v1/farms/{farm}/sale-options", headers=hdr, json=body)

    audits = await conn.scalar(text("SELECT count(*) FROM fm.audit_events"))

    # --- Sell now from stored prices, stale, missing; wait from the served baseline. ---
    r = await ask(a, farm_a, doc(sales_a))
    assert r.status_code == 200, r.text
    out = r.json()
    res = out["result"]
    assert out["farm_id"] == str(farm_a) and res["bids_unavailable"] is True
    assert res["as_of"].startswith("2026-12-09T06:00") and len(res["inputs_sha256"]) == 64
    opts = {o["option_id"]: o for o in res["options"]}
    assert set(opts) == {"now-tenali", "now-ponnur", "wait-7", "wait-3", "wait-far"}
    t = opts["now-tenali"]
    # The correction published at 10:30 IST is the latest revision known at 11:30 IST.
    assert t["evidence_id"] == f"{SRC}:MKT-TENALI:paddy:paddy-common:FAQ:2026-12-08:r2"
    assert (t["status"], t["source_date"], t["price_inr_per_kg"]) == (
        "AVAILABLE",
        "2026-12-08",
        "25",
    )
    assert Decimal(t["arrivals_tonnes"]) == Decimal("12.5") and t["quantity_kg"] == "1000"
    assert (t["gross_paise"], t["net_paise"], t["rank"]) == (2_500_000, 2_300_000, 1)
    p = opts["now-ponnur"]
    assert (p["status"], p["source_date"], p["net_paise"], p["rank"]) == (
        "STALE", "2026-12-01", None, None,
    )  # fmt: skip
    assert "LAST_OBSERVATION_TOO_OLD" in p["reasons"]
    assert res["ranking"] == ["now-tenali"] and res["best_actual_option_id"] == "now-tenali"
    assert sorted((m["option_id"], m["market_id"]) for m in out["missing_evidence"]) == [
        ("now-none", "MKT-NOWHERE"),
        ("now-rb", "MKT-RB-GNT"),  # reports no grade: never matched to FAQ
    ]
    w7 = opts["wait-7"]
    assert (w7["status"], w7["source_date"], w7["sale_date"], w7["wait_days"]) == (
        "AVAILABLE", "2026-12-09", "2026-12-16", 7,
    )  # fmt: skip
    assert w7["forecast_model_version"] == "ROLLING_MEDIAN_28@m01-baselines-2026-12"
    assert w7["forecast_registry_status"] == "UNREGISTERED_BASELINE"
    assert w7["forecast_support"] == "SUPPORTED" and w7["actionable"] is False
    assert w7["net_p10_paise"] <= w7["net_p50_paise"] <= w7["net_p90_paise"]
    assert w7["p10_beats_best_actual"] in (True, False) and w7["rank"] is None
    assert w7["evidence_id"] == (
        f"{SRC}:MKT-TENALI:paddy:paddy-common:FAQ:"
        "ROLLING_MEDIAN_28@m01-baselines-2026-12:2026-12-09:h7"
    )
    assert opts["wait-3"]["status"] == "UNKNOWN" and "SPOILAGE_UNKNOWN" in opts["wait-3"]["reasons"]
    far = opts["wait-far"]
    assert far["status"] == "UNKNOWN" and "FORECAST_UNSUPPORTED:SPARSE_HISTORY" in far["reasons"]
    serving = {s["option_id"]: s["serving"] for s in out["wait_serving"]}
    assert {s["status"] for s in serving.values()} == {"BASELINE_NO_CHAMPION"}
    assert serving["wait-7"]["checked_scopes"] == [
        f"{SRC}|paddy|MKT-TENALI", f"{SRC}|paddy|all-markets",
    ]  # fmt: skip
    assert "₹23,000.00" in out["rendered"]["now-tenali"]["en"]
    assert "ఇప్పుడే అమ్మకం" in out["rendered"]["now-tenali"]["te"]
    assert out["rendered"]["now-ponnur"]["en"].startswith("Sell now · MKT-PONNUR · old price")

    # Point in time: before the 10:30 IST correction the first revision is the evidence.
    app.state.clock = FixedClock(datetime(2026, 12, 9, 4, 0, tzinfo=UTC))
    early = (await ask(a, farm_a, doc(sales_a))).json()["result"]["options"][0]
    assert early["evidence_id"].endswith(":2026-12-08:r1") and early["price_inr_per_kg"] == "24.5"
    # Before 09:00 IST the served forecast is the previous day's issue, never a future one.
    app.state.clock = FixedClock(datetime(2026, 12, 9, 3, 0, tzinfo=UTC))  # 08:30 IST
    pre = (await ask(a, farm_a, doc(sales_a))).json()["result"]["options"]
    pre_w7 = next(o for o in pre if o["option_id"] == "wait-7")
    assert (pre_w7["source_date"], pre_w7["sale_date"]) == ("2026-12-08", "2026-12-15")
    app.state.clock = FixedClock(NOW)

    # --- Refusals: no evidence injection, owner only, consent purpose and fields. ---
    inject = doc(sales_a)
    inject["sell_now"][0] = inject["sell_now"][0] | {"price": {"amount_inr": "99", "per": "kg"}}
    assert (await ask(a, farm_a, inject)).status_code == 422
    assert (await ask(a, farm_a, doc(sales_a, as_of="2027-01-01T00:00:00Z"))).status_code == 422
    assert (await ask(a, farm_a, doc(sales_a, bid_options=[]))).status_code == 422
    for consent in (expenses_a, records_a, sales_b):
        r = await ask(a, farm_a, doc(consent))
        assert (r.status_code, r.json()["error"]["code"]) == (403, "CONSENT_REQUIRED"), r.text
    r = await ask(b, farm_a, doc(sales_a))  # another farmer's farm is invisible
    assert (r.status_code, r.json()["error"]["code"]) == (404, "NOT_FOUND")
    r = await ask(op, farm_a, doc(sales_a))  # staff do not read a farmer's sale options
    assert (r.status_code, r.json()["error"]["code"]) == (403, "FORBIDDEN")
    assert (await ask(b, farm_b, doc(sales_b))).status_code == 200
    revoke = await client.post(f"/api/v1/consents/{sales_a}/revoke", headers=a)
    assert revoke.status_code == 200
    r = await ask(a, farm_a, doc(sales_a))
    assert (r.status_code, r.json()["error"]["code"]) == (403, "CONSENT_REQUIRED")
    # Read-only: the only audit row since the first request is the consent revocation.
    assert await conn.scalar(text("SELECT count(*) FROM fm.audit_events")) == audits + 1
    sales_a = await _consent(client, a, farm_a, "margin_analysis", ["sales"])

    # --- A promoted champion is reported, never served: there is no runtime for it. ---
    card = _card_doc("v1", series_scope=f"{SRC}|paddy|all-markets")
    for path, hdr, payload in (
        ("cards", op, {"card": card}),
        ("submissions", op, {"model_id": card["model_id"], "version": "v1"}),
        ("reviews", rev, {"model_id": card["model_id"], "version": "v1", "action": "PROMOTE",
                          "review_valid_until": (NOW + timedelta(days=1)).isoformat()}),
    ):  # fmt: skip
        r = await client.post(
            f"/api/v1/admin/models/{path}", headers=hdr | {"Idempotency-Key": str(uuid4())},
            json=payload,
        )  # fmt: skip
        assert r.status_code == 201, r.text
    out = (await ask(a, farm_a, doc(sales_a))).json()
    s7 = next(s for s in out["wait_serving"] if s["option_id"] == "wait-7")["serving"]
    assert s7["status"] == "BASELINE_CHAMPION_RUNTIME_UNAVAILABLE"
    assert s7["served"] == "UNREGISTERED_BASELINE"
    assert (s7["champion_scope"], s7["champion_model"]) == (
        f"{SRC}|paddy|all-markets", "m01-synthetic-gbm@v1",
    )  # fmt: skip
    w7 = next(o for o in out["result"]["options"] if o["option_id"] == "wait-7")
    assert w7["forecast_registry_status"] == "UNREGISTERED_BASELINE"
    assert w7["forecast_model_version"].startswith("ROLLING_MEDIAN_28@")
    app.state.clock = FixedClock(NOW + timedelta(days=2))
    out = (await ask(a, farm_a, doc(sales_a))).json()
    statuses = {s["serving"]["status"] for s in out["wait_serving"]}
    assert statuses == {"BASELINE_CHAMPION_REVIEW_EXPIRED"}
    stale_now = next(o for o in out["result"]["options"] if o["option_id"] == "now-tenali")
    assert stale_now["status"] == "AVAILABLE"  # 8 Dec is 3 days old on 11 Dec: still in policy
    app.state.clock = FixedClock(NOW + timedelta(days=3))
    later = (await ask(a, farm_a, doc(sales_a))).json()["result"]
    assert later["options"][0]["status"] == "STALE" and later["ranking"] == []
