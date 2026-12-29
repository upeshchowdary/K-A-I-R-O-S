"""What anybody on the internet can reach without signing in: size, headers, errors, cost per call."""

from __future__ import annotations

import asyncio
import gzip
import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
import yaml
from fastapi import FastAPI
from sqlalchemy.exc import DataError, OperationalError

from farmmargin.api.middleware import JSON_BODY_LIMIT
from farmmargin.api.v1 import identity as identity_module
from farmmargin.api.v1 import sources
from farmmargin.api.v1.market_report import _accepts_gzip
from farmmargin.core.config import Settings, load_settings
from farmmargin.core.identity import Claims
from farmmargin.core.yaml_text import safe_yaml
from farmmargin.infrastructure.probes import (
    DependencyCheckResult,
    ReadinessReport,
    RealDependencyProbe,
)
from farmmargin.main import create_app

pytestmark = pytest.mark.unit
WEB = "https://kairos-web.example.com"
EVENTS = f"/api/v1/farms/{uuid.uuid4()}/events"
JSON = {"Content-Type": "application/json"}


class StubProbe:
    async def check_readiness(self) -> ReadinessReport:
        return ReadinessReport(ready=True, checks=[])

    async def close(self) -> None:
        return None


def settings(env: str = "staging") -> Settings:
    return load_settings(
        _env_file=None,
        app_env=env,
        mode="demo",
        database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/t",
        valkey_url="valkey://:pw@127.0.0.1:6380/0",
        cors_allowed_origins=WEB,
    )


@asynccontextmanager
async def running(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=transport, base_url="http://test") as client,
    ):
        yield client


async def test_a_large_body_is_refused_whether_or_not_its_size_is_declared() -> None:
    big = b'{"a":"' + b"x" * JSON_BODY_LIMIT + b'"}'

    async def chunks() -> AsyncIterator[bytes]:
        for at in range(0, len(big), 65_536):
            yield big[at : at + 65_536]

    async with running(create_app(settings(), dependency_probe=StubProbe())) as client:
        declared = await client.post(EVENTS, content=big, headers={**JSON, "Origin": WEB})
        streamed = await client.post(EVENTS, content=chunks(), headers=JSON)
        small = await client.post(EVENTS, content=b"{}", headers=JSON)
    for reply in (declared, streamed):
        assert reply.status_code == 413
        assert reply.json()["error"]["code"] == "TOO_LARGE"
        assert reply.json()["error"]["trace_id"] == reply.headers["x-request-id"]
    assert declared.headers["access-control-allow-origin"] == WEB
    assert small.json()["error"]["code"] == "IDENTITY_UNAVAILABLE"


async def test_photo_uploads_keep_their_own_larger_limit() -> None:
    path = f"/api/v1/seasons/{uuid.uuid4()}/media?consent_id={uuid.uuid4()}&purpose=CROP"
    async with running(create_app(settings(), dependency_probe=StubProbe())) as client:
        reply = await client.post(path, content=b"x" * (JSON_BODY_LIMIT + 1))
    assert reply.status_code != 413


async def test_every_answer_carries_the_security_headers() -> None:
    async with running(create_app(settings(), dependency_probe=StubProbe())) as client:
        replies = [await client.get(p) for p in ("/api/v1/health/live", "/nothing", "/api/v1/me")]
    for reply in replies:
        assert reply.headers["x-content-type-options"] == "nosniff"
        assert reply.headers["x-frame-options"] == "DENY"
        assert reply.headers["cache-control"] == "no-store"
        assert reply.headers["strict-transport-security"].startswith("max-age=")
        assert "default-src 'none'" in reply.headers["content-security-policy"]
    async with running(create_app(settings("test"), dependency_probe=StubProbe())) as client:
        local = await client.get("/api/v1/health/live")
        docs = await client.get("/docs")
    assert "strict-transport-security" not in local.headers
    assert docs.status_code == 200 and "content-security-policy" not in docs.headers


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
async def test_a_hosted_app_never_shows_its_docs_even_with_the_setting_forgotten(path: str) -> None:
    hosted = settings()
    assert hosted.expose_local_docs is True  # the default
    async with running(create_app(hosted, dependency_probe=StubProbe())) as client:
        assert (await client.get(path)).status_code == 404


async def test_an_unexpected_failure_can_be_read_by_the_page_and_traced() -> None:
    app = create_app(settings(), dependency_probe=StubProbe())

    @app.get("/_boom")
    async def boom() -> None:
        raise RuntimeError("secret detail")

    async with running(app) as client:
        reply = await client.get("/_boom", headers={"Origin": WEB, "X-Request-ID": "abcd-1234"})
        other = await client.get("/_boom", headers={"Origin": "https://evil.example.org"})
        wrong = await client.post("/api/v1/health/live")
    assert reply.status_code == 500 and "secret" not in reply.text
    assert reply.headers["x-request-id"] == "abcd-1234"
    assert reply.headers["access-control-allow-origin"] == WEB
    assert reply.headers["x-content-type-options"] == "nosniff"
    assert "access-control-allow-origin" not in other.headers
    assert wrong.status_code == 405 and wrong.headers["allow"] == "GET"


async def test_many_readiness_questions_open_one_connection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    probe = RealDependencyProbe(database_url="x", valkey_url="x", timeout_seconds=1)
    looks: list[str] = []
    status = "OK"

    def result(name: str) -> DependencyCheckResult:
        return DependencyCheckResult.model_validate(
            dict(dependency=name, status=status, latency_ms=1.0, detail="x")
        )

    async def postgres() -> DependencyCheckResult:
        looks.append("db")
        await asyncio.sleep(0)
        return result("postgres")

    async def cache() -> DependencyCheckResult:
        return result("valkey")

    monkeypatch.setattr(probe, "_check_postgres", postgres)
    monkeypatch.setattr(probe, "_check_valkey", cache)
    replies = await asyncio.gather(*(probe.check_readiness() for _ in range(20)))
    assert len(looks) == 1 and all(r.ready for r in replies)

    monkeypatch.setattr(probe, "READY_SECONDS", 0.0)
    status = "UNAVAILABLE"
    assert (await probe.check_readiness()).ready is False
    assert len(looks) == 2
    monkeypatch.setattr(probe, "FAILED_SECONDS", 0.0)
    status = "OK"
    assert (await probe.check_readiness()).ready is True


async def test_the_source_lists_are_read_from_disk_once(monkeypatch: pytest.MonkeyPatch) -> None:
    sources._manifests.cache_clear()
    reads: list[Path] = []
    real = sources.load_manifest
    monkeypatch.setattr(sources, "load_manifest", lambda p: (reads.append(p), real(p))[1])
    async with running(create_app(settings(), dependency_probe=StubProbe())) as client:
        first = (await client.get("/api/v1/sources/manifests")).json()
        count = len(reads)
        second = (await client.get("/api/v1/sources/manifests")).json()
        states = (await client.get("/api/v1/sources/coverage")).json()["states"]
    assert first["count"] == count > 0 and len(reads) == count
    assert second["sources"] == first["sources"]
    assert states["IN-AP"]["market_prices"] == "CONFIGURED"


def test_the_fast_yaml_reader_gives_what_the_plain_one_gives(repo_root: Path) -> None:
    files = [
        *(repo_root / "data/manifests").glob("*.yaml"),
        repo_root / "data/reference/market_aliases/IN-AP.yaml",
    ]
    for path in files:
        text = path.read_text(encoding="utf-8")
        assert safe_yaml(text) == yaml.safe_load(text)
    with pytest.raises(yaml.YAMLError):
        safe_yaml("!!python/object/apply:os.getcwd []")


@pytest.mark.parametrize(
    ("header", "expected"),
    [("gzip, deflate, br", True), ("br;q=1, gzip;q=0.5", True), ("", False), ("gzip; q=0", False)],
)
def test_compression_only_when_asked_for(header: str, expected: bool) -> None:
    assert _accepts_gzip(header) is expected


async def test_the_price_report_travels_compressed_and_unchanged() -> None:
    app = create_app(settings(), dependency_probe=StubProbe())
    body = json.dumps({"rows": ["Adoni APMC"] * 500}).encode()

    class Reports:
        async def report(self, raw_day: str) -> bytes:
            return body

        async def close(self) -> None:
            return None

    async with running(app) as client:
        app.state.market_reports = Reports()
        url = "/api/v1/market-report?day=current"
        plain = await client.get(url, headers={"Accept-Encoding": "identity"})
        async with client.stream("GET", url, headers={"Accept-Encoding": "gzip"}) as reply:
            raw = b"".join([chunk async for chunk in reply.aiter_raw()])
    assert plain.content == body and "content-encoding" not in plain.headers
    assert reply.headers["content-encoding"] == "gzip" and gzip.decompress(raw) == body
    assert "accept-encoding" in reply.headers["vary"].lower()
    assert len(raw) * 5 < len(body)


@pytest.mark.parametrize(
    ("failure", "status", "code", "retryable"),
    [
        (DataError("x", {}, Exception()), 422, "INVALID_VALUE", False),
        (OperationalError("x", {}, Exception()), 503, "IDENTITY_UNAVAILABLE", True),
    ],
)
async def test_a_value_that_cannot_be_stored_is_not_called_an_outage(
    monkeypatch: pytest.MonkeyPatch, failure: Exception, status: int, code: str, retryable: bool
) -> None:
    ids = Claims("i", "s", uuid.uuid4(), uuid.uuid4())

    class Verifier:
        def verify(self, token: str) -> Claims:
            return ids

    @asynccontextmanager
    async def broken(*_: object) -> AsyncIterator[None]:
        raise failure
        yield

    monkeypatch.setattr(identity_module, "tenant_transaction", broken)
    app = create_app(settings(), dependency_probe=StubProbe())
    async with running(app) as client:
        app.state.identity_verifier = Verifier()
        app.state.identity_sessions = None
        reply = await client.get("/api/v1/me", headers={"Authorization": "Bearer x"})
    assert reply.status_code == status
    assert reply.json()["error"]["code"] == code
    assert reply.json()["error"]["retryable"] is retryable
