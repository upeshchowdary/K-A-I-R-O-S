"""Acceptance scenarios used inside the isolated identity and PostgreSQL drill."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
from fastapi import FastAPI
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.identity import Claims
from farmmargin.infrastructure import jobs
from farmmargin.infrastructure.member_scope import bind_member
from farmmargin.infrastructure.tenant_session import tenant_transaction
from farmmargin.local_jobs import cycle


async def exercise_jobs(
    app: FastAPI,
    client: httpx.AsyncClient,
    admin: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    claims: Claims,
    consent: UUID,
) -> UUID:
    @asynccontextmanager
    async def transaction() -> AsyncIterator[AsyncSession]:
        async with tenant_transaction(app.state.identity_sessions, claims.tenant) as db:
            assert await bind_member(db, claims) == "farmer"
            yield db

    async def enqueue(key: UUID) -> UUID:
        response = await client.post(
            "/api/v1/jobs/consent-review",
            headers=owner | {"Idempotency-Key": str(key)},
            json={"consent_id": str(consent)},
        )
        assert response.status_code == 202, response.text
        return UUID(response.json()["id"])

    async def status(job: UUID) -> dict[str, object]:
        response = await client.get(f"/api/v1/jobs/{job}", headers=owner)
        assert response.status_code == 200
        return dict(response.json())

    # A business write, journal and outbox must all roll back together.
    try:
        async with transaction() as db:
            await jobs.enqueue(
                db, claims.tenant, claims.membership, consent, uuid4(), "rollback-test"
            )
            raise ArithmeticError("synthetic rollback")
    except ArithmeticError:
        with admin.connect() as c:
            for table in ("jobs", "outbox", "job_events"):
                assert c.scalar(text(f"SELECT count(*) FROM fm.{table}")) == 0
    key = uuid4()
    job = await enqueue(key)
    assert await enqueue(key) == job
    path = f"/api/v1/jobs/{job}"
    assert (await client.get(path, headers=outsider)).status_code == 404
    assert (await client.get(path + "/events", headers=outsider)).status_code == 404
    async with transaction() as a:
        first = await jobs.claim(a, "first")
        assert first and first[0] == job
        async with transaction() as b:
            assert await jobs.claim(b, "competing") is None
    with admin.begin() as c:
        c.execute(
            text("UPDATE fm.jobs SET lease_until=now()-interval '1 second' WHERE id=:id"),
            {"id": job},
        )
    async with transaction() as db:
        second = await jobs.claim(db, "recover")
        assert second and second[1] != first[1]
        assert not await jobs.finish(db, *first, "stale")
        assert await jobs.heartbeat(db, *second)
        assert await jobs.finish(db, *second, "retry", retryable=True)
    async with transaction() as db:
        assert await jobs.claim(db, "backoff") is None
    with admin.begin() as c:
        c.execute(text("UPDATE fm.jobs SET due_at=now() WHERE id=:id"), {"id": job})
    async with transaction() as db:
        third = await jobs.claim(db, "attempt3")
        assert third and await jobs.finish(db, *third, "success")
        assert not await jobs.finish(db, *third, "duplicate")
    view = await status(job)
    assert view["status"] == "SUCCEEDED" and view["result_ref"] == str(consent)
    response = await client.get(path + "/events", headers=owner | {"Last-Event-ID": "1"})
    ids = [int(line[4:]) for line in response.text.splitlines() if line.startswith("id: ")]
    assert ids == list(range(2, ids[-1] + 1)) and "event: done" in response.text
    cancelled = await enqueue(uuid4())
    async with transaction() as db:
        attempt = await jobs.claim(db, "cancel")
        assert attempt and attempt[0] == cancelled
    for _ in range(2):
        assert (await client.post(f"/api/v1/jobs/{cancelled}/cancel", headers=owner)).json()[
            "status"
        ] == "CANCELLED"
    async with transaction() as db:
        assert not await jobs.finish(db, *attempt, "cancelled")
    settings = app.state.settings
    env = dict(
        APP_ENV="test",
        FARMMARGIN_MODE="demo",
        DATABASE_URL=settings.database_url.get_secret_value(),
        VALKEY_URL=settings.valkey_url.get_secret_value(),
        OIDC_ISSUER=claims.issuer,
        OIDC_AUDIENCE=settings.oidc_audience,
        OIDC_JWKS_FILE=str(settings.oidc_jwks_file),
        FARMMARGIN_JOB_ACCESS_TOKEN=owner["Authorization"].split()[1],
        FARMMARGIN_SCHEDULE_CONSENT_ID=str(consent),
    )
    with patch.dict("os.environ", env):
        await cycle("scheduler")
        await cycle("scheduler")
        await cycle("worker")
    with admin.connect() as c:
        assert c.scalar(text("SELECT count(*) FROM fm.jobs")) == 3
        assert c.scalar(text("SELECT count(*) FROM fm.outbox WHERE delivered_at IS NULL")) == 0
    exhausted = await enqueue(uuid4())
    for number in range(3):
        with admin.begin() as c:
            c.execute(
                text("UPDATE fm.jobs SET due_at=clock_timestamp() WHERE id=:id"), {"id": exhausted}
            )
        async with transaction() as db:
            work = await jobs.claim(db, "retry-limit")
            assert work and work[0] == exhausted
            assert await jobs.finish(db, *work, "transient-failure", retryable=True)
        state = await status(exhausted)
        assert state["attempt"] == number + 1
        assert state["status"] == ("FAILED" if number == 2 else "QUEUED")
    with admin.connect() as c:
        assert c.scalar(
            text("SELECT delivered_at IS NOT NULL FROM fm.outbox WHERE job_id=:id"),
            {"id": exhausted},
        )
    pending = await enqueue(uuid4())
    assert (await status(pending))["status"] == "QUEUED"
    return pending
