"""FastAPI application factory and lifespan lifecycle (Stage 01 bounded P02)."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from farmmargin.api.errors import register_exception_handlers
from farmmargin.api.middleware import register_middleware
from farmmargin.api.v1.router import api_v1_router
from farmmargin.core.clock import Clock, SystemClock
from farmmargin.core.config import Settings, load_settings
from farmmargin.core.telemetry import configure_telemetry, emit_structured_event
from farmmargin.infrastructure.probes import DependencyProbe, RealDependencyProbe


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
        try:
            yield
        finally:
            await probe.close()
            emit_structured_event(
                telemetry.logger,
                event="app.shutdown",
                trace_id="00000000",
                outcome="ok",
            )

    docs_url = "/docs" if resolved_settings.expose_local_docs else None
    redoc_url = "/redoc" if resolved_settings.expose_local_docs else None
    openapi_url = "/openapi.json" if resolved_settings.expose_local_docs else None

    app = FastAPI(
        title="AVIO FarmMargin AI — Stage 01 Foundation API",
        version="0.1.0",
        description=(
            "Bounded Stage 01 bootstrap exposing system health and capability contracts only. "
            "Domain features F01-F11 and production security/auth remain unimplemented."
        ),
        lifespan=lifespan,
        docs_url=docs_url,
        redoc_url=redoc_url,
        openapi_url=openapi_url,
    )
    register_middleware(app)
    register_exception_handlers(app)
    app.include_router(api_v1_router)
    return app
