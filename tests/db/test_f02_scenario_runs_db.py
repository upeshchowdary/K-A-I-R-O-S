"""F02 scenario runs over HTTP and the scenario-run job handler against real PostgreSQL RLS.

Everything runs on one connection inside an outer transaction that is rolled back (as in
`test_ocr_draft_db.py`). All requests are SYNTHETIC farmer assumptions.
"""

import asyncio
import json
import os
import selectors
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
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
from tests.db.test_media_upload import _consent

from farmmargin.application import scenario_runs
from farmmargin.core.clock import FixedClock
from farmmargin.core.config import load_settings
from farmmargin.core.identity import Claims
from farmmargin.domain.scenarios import (
    ScenarioComparison,
    ScenarioRequest,
    SimulationSettings,
    compare_scenarios,
)
from farmmargin.infrastructure import jobs
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.member_scope import bind_member
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.tenant_session import tenant_transaction
from farmmargin.main import create_app

pytestmark = pytest.mark.db
ISSUER = "https://demo.invalid"
ASSUMED: dict[str, Any] = {
    "provenance": "FARMER_ASSUMED",
    "reference": "SYNTHETIC: farmer's own figure",
    "farmer_approved": True,
}


def _point(value: str, source: dict[str, Any] = ASSUMED) -> dict[str, Any]:
    return {"distribution": {"kind": "POINT", "value": value}, "source": source}


def _option(option_id: str, kind: str, price: dict[str, Any]) -> dict[str, Any]:
    return {
        "option_id": option_id,
        "label": f"SYNTHETIC {option_id}",
        "kind": kind,
        "crop_id": "paddy",
        "variety_id": None,
        "area": {"value": "2", "unit": "acre", "source": ASSUMED},
        "saleable_yield_kg_per_ha": {
            "distribution": {"kind": "TRIANGULAR", "low": "3500", "mode": "4500", "high": "5200"},
            "source": ASSUMED,
        },
        "sale_price_paise_per_kg": price,
        "sale_on": "2027-01-10",
        "costs": [
            {
                "line_id": "inputs",
                "category": "PRODUCTION",
                "basis": "PER_HA",
                "amount_paise": _point("3000000"),
                "paid_on": "2026-07-01",
            }
        ],
    }


def _request(season: str = "SYNTHETIC-kharif-2026") -> dict[str, Any]:
    forecast = {
        "forecast": {
            "source_id": "SYNTHETIC-source",
            "market_id": "SYNTHETIC-market",
            "crop_id": "paddy",
            "variety_id": "UNSPECIFIED",
            "grade_id": "FAQ",
            "sale_on": "2027-01-10",
        }
    }
    return {
        "season_id": season,
        "data_label": "SYNTHETIC",
        "options": [
            _option("A", "NO_CHANGE", _point("2200")),
            _option("B", "ALTERNATIVE", {**_point("2350"), "crn_key": "price"}),
            _option("C", "ALTERNATIVE", forecast),
        ],
        "constraints": {
            "opening_cash_paise": 5_000_000,
            "cash_floor_paise": 0,
            "cash_source": ASSUMED,
        },
    }


def test_scenario_runs_durable_idempotent_owner_only_and_immutable(tmp_path: Path) -> None:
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
    await conn.exec_driver_sql("RESET ROLE")  # fm.users is FORCE RLS: insert as the test login

    t1, t2 = uuid4(), uuid4()
    members: dict[str, tuple[UUID, UUID, UUID]] = {}  # subject -> tenant, membership, farm
    for tenant in (t1, t2):
        await conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": tenant})
    for subject, tenant in (("farmer-a", t1), ("farmer-b", t1), ("farmer-c", t2)):
        mid, farm = uuid4(), uuid4()
        uid = await conn.scalar(
            text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
            dict(i=ISSUER, s=subject),
        )
        await conn.execute(
            text("""INSERT INTO fm.memberships(tenant_id,id,user_id,role)
            VALUES (:t,:m,:u,'farmer')"""),
            dict(t=tenant, m=mid, u=uid),
        )
        await conn.execute(
            text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
            dict(f=farm, t=tenant),
        )
        await conn.execute(
            text("INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)"),
            dict(t=tenant, f=farm, m=mid),
        )
        members[subject] = (tenant, mid, farm)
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
        tenant, mid, _ = members[subject]
        now = int(time.time())
        token = jwt.encode(
            dict(
                iss=ISSUER,
                aud="demo-api",
                sub=subject,
                iat=now,
                exp=now + 600,
                tenant_id=str(tenant),
                membership_id=str(mid),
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
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        # Startup sets app state; the session factory and clock are replaced after it.
        app.state.identity_sessions = async_sessionmaker(
            bind=conn, join_transaction_mode="create_savepoint"
        )
        app.state.clock = FixedClock(datetime(2026, 12, 10, 6, tzinfo=UTC))

        @asynccontextmanager
        async def worker(subject: str) -> AsyncIterator[AsyncSession]:
            tenant, mid, _ = members[subject]
            async with tenant_transaction(app.state.identity_sessions, tenant) as db:
                claims = Claims(issuer=ISSUER, subject=subject, tenant=tenant, membership=mid)
                assert await bind_member(db, claims) == "farmer"
                yield db

        await _run(client, conn, headers, members, worker)


async def _run(
    client: httpx.AsyncClient,
    conn: AsyncConnection,
    headers: Any,
    members: dict[str, tuple[UUID, UUID, UUID]],
    worker: Any,
) -> None:
    a, b, c = headers("farmer-a"), headers("farmer-b"), headers("farmer-c")
    farm_a, farm_b = members["farmer-a"][2], members["farmer-b"][2]
    fields = ["area", "crop", "expenses", "sales"]
    consent_a = await _consent(client, a, farm_a, "margin_analysis", fields)
    records_a = await _consent(client, a, farm_a, "farm_records", ["area", "crop"])
    consent_b = await _consent(client, b, farm_b, "margin_analysis", fields)

    def a_worker() -> Any:
        return worker("farmer-a")

    async def submit(
        body: dict[str, Any], key: UUID, hdr: dict[str, str] = a, farm: UUID = farm_a
    ) -> httpx.Response:
        return await client.post(
            f"/api/v1/farms/{farm}/scenario-runs",
            headers=hdr | {"Idempotency-Key": str(key)},
            json=body,
        )

    async def get(run: str, hdr: dict[str, str] = a) -> httpx.Response:
        return await client.get(f"/api/v1/scenario-runs/{run}", headers=hdr)

    async def as_superuser(sql: str, args: dict[str, Any] | None = None) -> None:
        await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
        try:
            async with conn.begin_nested():
                await conn.execute(text(sql), args or {})
        finally:
            await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    body = dict(consent_id=consent_a, request=_request(), settings={"iterations": 200})

    # Refusals: forged evidence, wrong consent, someone else's farm, non-owner.
    forged = _request()
    forged["options"][1]["sale_price_paise_per_kg"]["source"] = {
        "provenance": "OBSERVED",
        "reference": "SYNTHETIC forged ledger",
    }
    r = await submit(body | {"request": forged}, uuid4())
    assert r.status_code == 422 and r.json()["error"]["code"] == "UNTRUSTED_INPUT", r.text
    r = await submit(body | {"consent_id": records_a}, uuid4())
    assert r.status_code == 403 and r.json()["error"]["code"] == "CONSENT_REQUIRED"
    assert (await submit(body | {"consent_id": consent_b}, uuid4(), hdr=b)).status_code == 404
    assert (await submit(body, uuid4(), hdr=c)).status_code == 404

    # Submit: 202 QUEUED; the forecast reference is stored resolved (31 days out: beyond the baseline horizons).
    key = uuid4()
    r = await submit(body, key)
    assert r.status_code == 202, r.text
    run = r.json()
    run_id = run["run_id"]
    assert run["status"] == "QUEUED" and run["result"] is None
    assert run["seed_source"] == "DERIVED_FROM_REQUEST_SHA256"
    assert run["settings"]["seed"] == scenario_runs.derived_seed(run["request_sha256"])
    assert run["request"]["options"][2]["sale_price_paise_per_kg"] == {
        "reason": "FORECAST_HORIZON_NOT_SUPPORTED:31d"
    }

    # Idempotency: same key and body replays; same key, different body is 409.
    again = await submit(body, key)
    assert again.status_code == 202 and again.json()["run_id"] == run_id
    changed = body | {"settings": {"iterations": 201}}
    r = await submit(changed, key)
    assert r.status_code == 409 and r.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"

    # Owner only: another farm's member and another tenant's member see nothing.
    assert (await get(run_id, b)).status_code == 404
    assert (await get(run_id, c)).status_code == 404
    assert (await get(str(uuid4()))).status_code == 404

    # The consent-review worker never claims a scenario-run job.
    async with a_worker() as db:
        assert await jobs.claim(db, "consent-review-worker") is None

    # Run the job: the result is stored once and read back.
    assert await scenario_runs.run_next(a_worker, "worker-1") == UUID(run["job_id"])
    done = (await get(run_id)).json()
    assert done["status"] == "SUCCEEDED" and done["finished_at"] is not None
    result = ScenarioComparison.model_validate_json(json.dumps(done["result"]))
    expected = compare_scenarios(
        ScenarioRequest.model_validate_json(json.dumps(done["request"])),
        SimulationSettings.model_validate_json(json.dumps(done["settings"])),
    )
    assert result == expected
    assert [o.status for o in result.options] == ["FEASIBLE", "FEASIBLE", "UNSUPPORTED"]
    assert result.options[2].missing == (
        "sale_price_paise_per_kg: FORECAST_HORIZON_NOT_SUPPORTED:31d",
    )
    assert await scenario_runs.run_next(a_worker, "worker-2") is None  # nothing else is due

    # Immutable: the result is written once; request columns and deletes are refused.
    for sql in (
        "UPDATE fm.scenario_runs SET result=result, outcome='SUCCEEDED' WHERE id=:id",
        "UPDATE fm.scenario_runs SET request_sha256=repeat('0',64) WHERE id=:id",
        "DELETE FROM fm.scenario_runs WHERE id=:id",
    ):
        async with a_worker() as db:
            with pytest.raises(DBAPIError):
                async with db.begin_nested():
                    await db.execute(text(sql), {"id": run_id})
        with pytest.raises(DBAPIError):
            await as_superuser(sql, {"id": run_id})  # the trigger binds the owner too
    assert (await get(run_id)).json()["result"] == done["result"]

    # Crash recovery: a worker that claimed and died, then an engine crash; the job is retried
    # and the identical request (same derived seed) gives the identical result.
    r = await submit(body, uuid4())
    retry_id, retry_job = r.json()["run_id"], UUID(r.json()["job_id"])
    async with a_worker() as db:
        claimed = await jobs.claim(db, "doomed", kind="scenario-run")
        assert claimed is not None and claimed[0] == retry_job
    assert (await get(retry_id)).json()["status"] == "RUNNING"
    async with a_worker() as db:
        assert await jobs.claim(db, "competing", kind="scenario-run") is None  # lease held
    await as_superuser(
        "UPDATE fm.jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=:id",
        {"id": retry_job},
    )

    def crash(req: ScenarioRequest, settings: SimulationSettings) -> ScenarioComparison:
        raise RuntimeError("SYNTHETIC engine crash")

    assert await scenario_runs.run_next(a_worker, "crash", compute=crash) == retry_job
    assert (await get(retry_id)).json()["status"] == "QUEUED"  # backed off, nothing stored
    await as_superuser(
        "UPDATE fm.jobs SET due_at=clock_timestamp() WHERE id=:id", {"id": retry_job}
    )
    assert await scenario_runs.run_next(a_worker, "recover") == retry_job
    retried = (await get(retry_id)).json()
    assert retried["status"] == "SUCCEEDED"
    assert retried["request_sha256"] == done["request_sha256"]
    assert retried["result"] == done["result"]

    # A revoked consent hides the run and fails any queued job for it.
    r = await submit(body | {"settings": {"iterations": 10}}, uuid4())
    queued_id = r.json()["run_id"]
    revoked = await client.post(f"/api/v1/consents/{consent_a}/revoke", headers=a)
    assert revoked.status_code == 200, revoked.text
    assert (await get(queued_id)).status_code == 404
    assert (await get(run_id)).status_code == 404
    assert await scenario_runs.run_next(a_worker, "after-revoke") is None
    async with a_worker() as db:
        assert await jobs.status(db, UUID(r.json()["job_id"])) == "FAILED"
