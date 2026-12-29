"""FastAPI application factory and lifespan lifecycle (Stage 01 bounded P02)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from valkey.asyncio import Valkey

from farmmargin.api.errors import register_exception_handlers
from farmmargin.api.middleware import register_middleware
from farmmargin.api.v1.actions import router as action_router
from farmmargin.api.v1.admin_models import router as model_registry_router
from farmmargin.api.v1.admin_reference import router as reference_router
from farmmargin.api.v1.artifacts import router as artifact_router
from farmmargin.api.v1.farms import router as farm_router
from farmmargin.api.v1.identity import router as identity_router
from farmmargin.api.v1.input_plans import router as input_plan_router
from farmmargin.api.v1.jobs import router as jobs_router
from farmmargin.api.v1.media import router as media_router
from farmmargin.api.v1.ocr_drafts import router as ocr_draft_router
from farmmargin.api.v1.purchase_checks import router as purchase_check_router
from farmmargin.api.v1.quotes import router as quote_router
from farmmargin.api.v1.router import api_v1_router
from farmmargin.api.v1.schemes import router as scheme_router
from farmmargin.application.market_report import MarketReportService, OgdMarketReportReader
from farmmargin.core.artifact_codec import ArtifactCodec
from farmmargin.core.clock import Clock, SystemClock
from farmmargin.core.config import Settings, load_settings
from farmmargin.core.identity import LocalVerifier
from farmmargin.core.telemetry import configure_telemetry, emit_structured_event
from farmmargin.infrastructure.object_store import LocalContentStore, media_root
from farmmargin.infrastructure.ocr_paddle import OcrEngineUnavailable, build_ocr_engine
from farmmargin.infrastructure.probes import DependencyProbe, RealDependencyProbe
from farmmargin.intelligence.multimodal import ImagePolicy


def create_app(
    settings: Settings | None = None,
    *,
    dependency_probe: DependencyProbe | None = None,
    clock: Clock | None = None,
) -> FastAPI:
    """Create the bounded Stage 01 FastAPI application without import-time side effects."""
    resolved_settings = settings or load_settings()
    resolved_clock = clock or SystemClock()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        telemetry = configure_telemetry(
            service_name=resolved_settings.service_name,
            log_level=resolved_settings.log_level,
            otel_enabled=resolved_settings.otel_enabled,
        )
        probe = dependency_probe or RealDependencyProbe(
            database_url=resolved_settings.database_url.get_secret_value(),
            valkey_url=resolved_settings.valkey_url.get_secret_value(),
            timeout_seconds=resolved_settings.probe_timeout_seconds,
        )
        app.state.artifact_codec = None
        app.state.artifact_cache = None
        if resolved_settings.artifact_master_key:
            app.state.artifact_codec = ArtifactCodec(
                resolved_settings.artifact_master_key.get_secret_value().encode("ascii")
            )
            app.state.artifact_cache = Valkey.from_url(
                resolved_settings.valkey_url.get_secret_value(),
                decode_responses=True,
                socket_timeout=0.1,
                socket_connect_timeout=0.1,
            )
        app.state.media_policy = ImagePolicy(
            max_bytes=resolved_settings.media_max_bytes,
            max_pixels=resolved_settings.media_max_pixels,
        )
        app.state.media_store = LocalContentStore(media_root(resolved_settings.object_store_root))
        app.state.media_slots = asyncio.Semaphore(2)  # bounded concurrent image decodes
        try:  # optional OCR engine; None when OCR_ENGINE=none or the engine cannot run here
            app.state.ocr_engine = build_ocr_engine(resolved_settings)
        except OcrEngineUnavailable as exc:
            app.state.ocr_engine = None
            emit_structured_event(
                telemetry.logger,
                event="ocr.unavailable",
                trace_id="00000000",
                outcome="degraded",
                error_code=exc.code,
            )
        app.state.ocr_slots = asyncio.Semaphore(1)  # one OCR read at a time (bounded memory)
        ogd_key = resolved_settings.ogd_api_key
        app.state.market_reports = MarketReportService(  # without a key it only answers 503
            OgdMarketReportReader(ogd_key, resolved_clock)
            if ogd_key and ogd_key.get_secret_value()
            else None,
            clock=resolved_clock,
            logger=telemetry.logger,
        )
        app.state.identity_verifier = None
        engine = None
        if (
            resolved_settings.oidc_issuer
            and resolved_settings.oidc_audience
            and resolved_settings.oidc_jwks_file
        ):
            app.state.identity_verifier = LocalVerifier(
                resolved_settings.oidc_issuer,
                resolved_settings.oidc_audience,
                resolved_settings.oidc_jwks_file,
            )
            url = make_url(resolved_settings.database_url.get_secret_value()).set(
                drivername="postgresql+psycopg"
            )
            # A hosted database that sleeps closes idle connections: test one before use and renew
            # it before that happens. Waking it takes seconds, so connecting gets a little longer.
            engine = create_async_engine(
                url,
                hide_parameters=True,
                pool_size=5,
                max_overflow=5,
                pool_timeout=3,
                pool_pre_ping=True,
                pool_recycle=240,
                connect_args={"connect_timeout": 5},
            )
            app.state.identity_sessions = async_sessionmaker(engine)
        app.state.settings = resolved_settings
        app.state.clock = resolved_clock
        app.state.dependency_probe = probe
        app.state.telemetry = telemetry

        emit_structured_event(
            telemetry.logger,
            event="app.startup",
            trace_id="00000000",
            outcome="ok",
        )
        app.state.market_reports.warm()
        try:
            yield
        finally:
            await app.state.market_reports.close()
            if app.state.artifact_cache is not None:
                await app.state.artifact_cache.aclose()
            if engine is not None:
                await engine.dispose()
            await probe.close()
            emit_structured_event(
                telemetry.logger,
                event="app.shutdown",
                trace_id="00000000",
                outcome="ok",
            )

    # Hosted: never, even when the setting (on by default) was forgotten there.
    docs = resolved_settings.expose_local_docs and resolved_settings.app_env in {"local", "test"}
    docs_url = "/docs" if docs else None
    redoc_url = "/redoc" if docs else None
    openapi_url = "/openapi.json" if docs else None

    app = FastAPI(
        title="AVIO FarmMargin AI — Stage 01 Foundation API",
        version="0.1.0",
        description=(
            "System health, capabilities and opt-in local identity and consent contracts. "
            "Pilot and production modes are disabled."
        ),
        lifespan=lifespan,
        docs_url=docs_url,
        redoc_url=redoc_url,
        openapi_url=openapi_url,
    )
    register_middleware(app)
    if resolved_settings.cors_origins:
        # Added last, so it is outermost and answers preflights before anything else. Exact origins only,
        # no cookies (bearer tokens travel in the Authorization header).
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(resolved_settings.cors_origins),
            allow_credentials=False,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=[
                "Authorization",
                "Content-Type",
                "Accept-Language",
                "Idempotency-Key",
                "X-Request-ID",
                "X-Correlation-ID",
            ],
            expose_headers=["X-Request-ID"],
            max_age=600,
        )
    register_exception_handlers(app)
    app.include_router(api_v1_router)
    app.include_router(identity_router)
    app.include_router(jobs_router)
    app.include_router(artifact_router)
    app.include_router(farm_router)
    app.include_router(reference_router)
    app.include_router(model_registry_router)
    app.include_router(purchase_check_router)
    app.include_router(action_router)
    app.include_router(input_plan_router)
    app.include_router(quote_router)
    app.include_router(scheme_router)
    app.include_router(media_router)
    app.include_router(ocr_draft_router)
    return app
