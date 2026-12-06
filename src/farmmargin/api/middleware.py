"""Request correlation and sanitized observability middleware."""

from __future__ import annotations

import time
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response

from farmmargin.core.ids import resolve_correlation_id
from farmmargin.core.telemetry import emit_structured_event


def register_middleware(app: FastAPI) -> None:
    """Register request correlation and minimal safe logging middleware."""

    @app.middleware("http")
    async def correlation_and_observability_middleware(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        raw_header = request.headers.get("X-Request-ID") or request.headers.get("X-Correlation-ID")
        trace_id = resolve_correlation_id(raw_header)
        request.state.trace_id = trace_id

        started = time.perf_counter()
        telemetry = getattr(request.app.state, "telemetry", None)
        if telemetry is not None:
            with telemetry.tracer.start_as_current_span("http.request") as span:
                span.set_attribute("http.method", request.method)
                span.set_attribute("url.path", request.url.path)
                span.set_attribute("farmmargin.trace_id", trace_id)
                response = await call_next(request)
                span.set_attribute("http.status_code", response.status_code)
        else:
            response = await call_next(request)

        duration_ms = (time.perf_counter() - started) * 1000.0
        response.headers["X-Request-ID"] = trace_id
        if "authorization" in request.headers:
            response.headers["Cache-Control"] = "private, no-store"
        if telemetry is not None:
            outcome = "ok" if response.status_code < 400 else "degraded"
            emit_structured_event(
                telemetry.logger,
                event="http.request",
                trace_id=trace_id,
                outcome=outcome,
                duration_ms=duration_ms,
                status_code=response.status_code,
                method=request.method,
                path=request.url.path,
            )
        return response
