"""Unit and contract tests for Stage 01 FastAPI app factory, routes, errors, and OpenAPI.

Uses explicitly labeled test doubles (`StubDependencyProbe`, `FixedClock`) for
deterministic failure/timeout simulation; real Postgres/Valkey probes are tested
separately in `tests/integration/test_api_real_infra.py`.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from fastapi import APIRouter

from farmmargin.core.clock import FixedClock
from farmmargin.core.config import Settings, load_settings
from farmmargin.infrastructure.probes import DependencyCheckResult, ReadinessReport
from farmmargin.main import create_app


class StubDependencyProbe:
    """Explicit test double for simulating ready, unavailable, and timeout states."""

    def __init__(self, report: ReadinessReport) -> None:
        self.report = report
        self.closed = False

    async def check_readiness(self) -> ReadinessReport:
        return self.report

    async def close(self) -> None:
        self.closed = True


def _test_settings() -> Settings:
    return load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url="postgresql+psycopg://tester:secret_db_pw@127.0.0.1:15433/farmmargin_test",
        valkey_url="valkey://:secret_vk_pw@127.0.0.1:6380/0",
    )


@pytest.mark.unit
async def test_liveness_readiness_and_capabilities_with_stub_probe(
    capsys: pytest.CaptureFixture[str],
) -> None:
    settings = _test_settings()
    clock = FixedClock(datetime(2026, 12, 5, 18, 0, tzinfo=UTC))
    probe = StubDependencyProbe(
        ReadinessReport(
            ready=True,
            checks=[
                DependencyCheckResult(
                    dependency="postgres",
                    status="OK",
                    latency_ms=1.2,
                    detail="connected with postgis and vector extensions",
                ),
                DependencyCheckResult(
                    dependency="valkey",
                    status="OK",
                    latency_ms=0.5,
                    detail="PING succeeded",
                ),
            ],
        )
    )
    app = create_app(settings, dependency_probe=probe, clock=clock)

    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client,
    ):
        live = await client.get("/api/v1/health/live", headers={"X-Request-ID": "trace-live-01"})
        assert live.status_code == 200
        assert live.headers["X-Request-ID"] == "trace-live-01"
        live_json = live.json()
        assert live_json["status"] == "alive"
        assert live_json["mode"] == "demo"
        assert live_json["trace_id"] == "trace-live-01"

        ready = await client.get("/api/v1/health/ready")
        assert ready.status_code == 200
        ready_json = ready.json()
        assert ready_json["status"] == "ready"
        assert ready_json["foundation_ready"] is True
        assert ready_json["product_ready"] is False
        assert len(ready_json["checks"]) == 2

        caps = await client.get("/api/v1/capabilities")
        assert caps.status_code == 200
        caps_json = caps.json()
        assert caps_json["mode"] == "demo"
        assert caps_json["foundation_phase"] == "P02_LOCAL_FOUNDATION"
        assert caps_json["product_ready"] is False
        scope = caps_json["pilot_scope"]
        assert (
            scope["crop_policy"] == "ALL_SUPPORTED_CROPS" and scope["production_approved"] is False
        )
        features = caps_json["features"]
        assert [f["feature_id"] for f in features] == [f"F{i:02d}" for i in range(1, 12)]
        assert all(f["status"] == "UNAVAILABLE" for f in features)

    assert probe.closed is True
    log_text = capsys.readouterr().err
    assert "secret_db_pw" not in log_text
    assert "secret_vk_pw" not in log_text
    assert "health.ready" in log_text


@pytest.mark.unit
@pytest.mark.parametrize("failure_status", ["UNAVAILABLE", "TIMEOUT"])
async def test_readiness_returns_503_on_dependency_failure_or_timeout(
    failure_status: str,
) -> None:
    settings = _test_settings()
    probe = StubDependencyProbe(
        ReadinessReport(
            ready=False,
            checks=[
                DependencyCheckResult(
                    dependency="postgres",
                    status="OK",
                    latency_ms=1.0,
                    detail="connected with postgis and vector extensions",
                ),
                DependencyCheckResult(
                    dependency="valkey",
                    status=failure_status,  # type: ignore[arg-type]
                    latency_ms=2000.0 if failure_status == "TIMEOUT" else 2.0,
                    detail="probe failed",
                ),
            ],
        )
    )
    app = create_app(settings, dependency_probe=probe)  # clean
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client,
    ):
        resp = await client.get("/api/v1/health/ready")
        assert resp.status_code == 503
        body = resp.json()
        assert body["status"] == "not_ready"
        assert body["foundation_ready"] is False
        assert body["product_ready"] is False


@pytest.mark.unit
@pytest.mark.parametrize(
    "excluded_path",
    [
        "/api/v1/login",
        "/api/v1/farms",
        "/api/v1/expenses",
        "/api/v1/predictions",
        "/api/v1/ocr",
        "/api/v1/chat/sessions",
        # Previews exist; approval and partner dispatch do not (no adapter, F10-T04).
        "/api/v1/actions/00000000-0000-4000-8000-000000000000/approvals",
        "/api/v1/partners/avio/webhooks",
        "/api/v1/mcp",
    ],
)
async def test_unimplemented_feature_routes_absent_and_safe_404(excluded_path: str) -> None:
    app = create_app(
        _test_settings(),
        dependency_probe=StubDependencyProbe(ReadinessReport(ready=True, checks=[])),
    )  # clean
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client,
    ):
        resp = await client.get(excluded_path)
        assert resp.status_code == 404
        err = resp.json()["error"]
        assert err["code"] == "NOT_FOUND"
        assert err["retryable"] is False
        assert err["field_errors"] == []
        assert err["trace_id"]


@pytest.mark.unit
async def test_unexpected_exception_returns_sanitized_500_envelope() -> None:
    app = create_app(
        _test_settings(),
        dependency_probe=StubDependencyProbe(ReadinessReport(ready=True, checks=[])),
    )  # clean
    boom_router = APIRouter()

    @boom_router.get("/_test_boom")
    async def _boom() -> dict[str, str]:
        raise RuntimeError("sensitive_internal_exception_secret_xyz")

    app.include_router(boom_router)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
            base_url="http://testserver",
        ) as client,
    ):
        resp = await client.get("/_test_boom")
        assert resp.status_code == 500
        text = resp.text
        assert "sensitive_internal_exception_secret_xyz" not in text
        assert "Traceback" not in text
        err = resp.json()["error"]
        assert err["code"] == "INTERNAL_ERROR"


@pytest.mark.unit
def test_openapi_routes_and_snapshot_match(repo_root: Path) -> None:
    app = create_app(_test_settings())  # clean
    schema = app.openapi()
    assert sorted(schema["paths"].keys()) == [
        "/api/v1/actions/previews",
        "/api/v1/actions/{action_id}",
        "/api/v1/actions/{action_id}/cancel",
        "/api/v1/admin/catalog/reviews",
        "/api/v1/admin/catalog/revisions",
        "/api/v1/admin/label-rules/reviews",
        "/api/v1/admin/label-rules/revisions",
        "/api/v1/admin/models/cards",
        "/api/v1/admin/models/champion",
        "/api/v1/admin/models/reviews",
        "/api/v1/admin/models/submissions",
        "/api/v1/admin/scheme-rules/reviews",
        "/api/v1/admin/scheme-rules/revisions",
        "/api/v1/artifacts/uploads",
        "/api/v1/artifacts/{artifact_id}",
        "/api/v1/artifacts/{artifact_id}/content",
        "/api/v1/capabilities",
        "/api/v1/consents",
        "/api/v1/consents/{consent_id}/revoke",
        "/api/v1/eligibility-checks/{check_id}",
        "/api/v1/evidence/{evidence_id}",
        "/api/v1/farms/{farm_id}/events",
        "/api/v1/farms/{farm_id}/preferences",
        "/api/v1/farms/{farm_id}/preferences/{key}/confirmations",
        "/api/v1/farms/{farm_id}/preferences/{key}/proposals",
        "/api/v1/farms/{farm_id}/preferences/{key}/revocations",
        "/api/v1/farms/{farm_id}/sale-options",
        "/api/v1/farms/{farm_id}/scenario-runs",
        "/api/v1/farms/{farm_id}/snapshot",
        "/api/v1/farms/{farm_id}/stock-counts",
        "/api/v1/health/live",
        "/api/v1/health/ready",
        "/api/v1/input-plans/pending",
        "/api/v1/jobs/consent-review",
        "/api/v1/jobs/{job_id}",
        "/api/v1/jobs/{job_id}/cancel",
        "/api/v1/jobs/{job_id}/events",
        "/api/v1/market-report",
        "/api/v1/me",
        "/api/v1/media/{media_id}",
        "/api/v1/media/{media_id}/ocr-drafts",
        "/api/v1/ocr-drafts/{draft_id}",
        "/api/v1/ocr-drafts/{draft_id}/confirmations",
        "/api/v1/purchase-checks",
        "/api/v1/purchase-checks/{check_id}",
        "/api/v1/quote-comparisons/{comparison_id}",
        "/api/v1/quote-price-reviews/{review_id}",
        "/api/v1/quotes",
        "/api/v1/quotes/{quote_id}",
        "/api/v1/quotes/{quote_id}/compare",
        "/api/v1/quotes/{quote_id}/price-reviews",
        "/api/v1/scenario-runs/{run_id}",
        "/api/v1/schemes",
        "/api/v1/schemes/{scheme_id}/eligibility-checks",
        "/api/v1/seasons/{season_id}/cashflow",
        "/api/v1/seasons/{season_id}/input-plan",
        "/api/v1/seasons/{season_id}/input-plan/proposals",
        "/api/v1/seasons/{season_id}/input-plan/reviews",
        "/api/v1/seasons/{season_id}/margin",
        "/api/v1/seasons/{season_id}/media",
        "/api/v1/seasons/{season_id}/schedule",
        "/api/v1/sources/coverage",
        "/api/v1/sources/manifests",
    ]
    snapshot_path = repo_root / "docs" / "contracts" / "openapi.json"
    snapshot = json.loads(snapshot_path.read_text(encoding="utf-8"))
    assert schema == snapshot
