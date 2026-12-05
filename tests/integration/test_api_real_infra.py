"""Real isolated PostgreSQL (PostGIS+pgvector) & Valkey FastAPI integration tests."""

from __future__ import annotations

import httpx
import pytest

from farmmargin.core.config import load_settings
from farmmargin.infrastructure.db_guard import (
    assert_safe_test_database_url,
    assert_safe_test_valkey_url,
)
from farmmargin.main import create_app


@pytest.mark.integration
async def test_api_readiness_against_real_postgres_and_valkey(
    test_database_url: str | None,
    test_valkey_url: str | None,
) -> None:
    if not test_database_url or not test_valkey_url:
        pytest.skip("BLOCKED_EXTERNAL: FARMMARGIN_TEST_DATABASE_URL / VALKEY_URL unset")

    safe_pg = assert_safe_test_database_url(test_database_url)
    safe_vk = assert_safe_test_valkey_url(test_valkey_url)

    settings = load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url=safe_pg,
        valkey_url=safe_vk,
        probe_timeout_seconds=3.0,
    )
    app = create_app(settings)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client,
    ):
        live = await client.get("/api/v1/health/live")
        assert live.status_code == 200
        assert live.json()["status"] == "alive"

        ready = await client.get("/api/v1/health/ready")
        assert ready.status_code == 200
        body = ready.json()
        assert body["status"] == "ready"
        assert body["foundation_ready"] is True
        assert body["product_ready"] is False
        assert {c["dependency"]: c["status"] for c in body["checks"]} == {
            "postgres": "OK",
            "valkey": "OK",
        }

        caps = await client.get("/api/v1/capabilities")
        assert caps.status_code == 200
        assert caps.json()["product_ready"] is False


@pytest.mark.integration
async def test_api_readiness_fails_503_with_real_broken_valkey(
    test_database_url: str | None,
) -> None:
    if not test_database_url:
        pytest.skip("BLOCKED_EXTERNAL: FARMMARGIN_TEST_DATABASE_URL unset")

    safe_pg = assert_safe_test_database_url(test_database_url)
    settings = load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url=safe_pg,
        valkey_url="valkey://127.0.0.1:59998/0",
        probe_timeout_seconds=0.4,
    )
    app = create_app(settings)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client,
    ):
        ready = await client.get("/api/v1/health/ready")
        assert ready.status_code == 503
        body = ready.json()
        assert body["status"] == "not_ready"
        assert body["foundation_ready"] is False
        statuses = {c["dependency"]: c["status"] for c in body["checks"]}
        assert statuses["postgres"] == "OK"
        assert statuses["valkey"] in {"UNAVAILABLE", "TIMEOUT"}
