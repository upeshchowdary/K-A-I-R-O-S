"""Cross-origin access is off by default and limited to the exact configured origins (SYNTHETIC hosts)."""

from __future__ import annotations

import httpx
import pytest

from farmmargin.core.config import Settings, load_settings
from farmmargin.main import create_app

pytestmark = pytest.mark.unit
WEB = "https://kairos-web.example.com"


def _settings(origins: str = "") -> Settings:
    return load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/t",
        valkey_url="valkey://:pw@127.0.0.1:6380/0",
        cors_allowed_origins=origins,
    )


async def _preflight(origin: str, settings: Settings) -> httpx.Response:
    app = create_app(settings)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.options(
            "/api/v1/health/live",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization,idempotency-key",
            },
        )


async def test_the_configured_origin_is_allowed_without_credentials() -> None:
    reply = await _preflight(WEB, _settings(WEB + "/"))
    assert reply.status_code == 200
    assert reply.headers["access-control-allow-origin"] == WEB
    assert "access-control-allow-credentials" not in reply.headers
    assert "idempotency-key" in reply.headers["access-control-allow-headers"].lower()


async def test_any_other_origin_and_the_default_get_no_cors_headers() -> None:
    other = await _preflight("https://evil.example.org", _settings(WEB))
    assert "access-control-allow-origin" not in other.headers
    default = await _preflight(WEB, _settings())
    assert "access-control-allow-origin" not in default.headers


@pytest.mark.parametrize(
    "bad",
    [
        "*",
        "http://kairos.example.com",
        "https://x.example.com/app",
        "kairos.example.com",
        "https://x.com?a=1",
    ],
)
def test_unsafe_origins_are_refused_at_startup(bad: str) -> None:
    with pytest.raises(ValueError, match="CORS_ALLOWED_ORIGINS"):
        _settings(bad)


def test_loopback_http_is_allowed_for_local_work() -> None:
    assert _settings("http://localhost:3100").cors_origins == ("http://localhost:3100",)


@pytest.mark.parametrize("scheme", ["valkey", "valkeys", "redis", "rediss"])
def test_the_cache_address_accepts_the_valkey_and_redis_schemes(scheme: str) -> None:
    settings = load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/t",
        valkey_url=f"{scheme}://:pw@127.0.0.1:6380/0",
    )
    assert settings.valkey_url.get_secret_value().startswith(f"{scheme}://")


def test_the_cache_address_still_rejects_other_schemes() -> None:
    with pytest.raises(ValueError, match="VALKEY_URL"):
        load_settings(
            _env_file=None,
            app_env="test",
            mode="demo",
            database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/t",
            valkey_url="http://127.0.0.1:6380/0",
        )
