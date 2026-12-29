"""Request correlation and sanitized observability middleware."""

from __future__ import annotations

import re
import time
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from farmmargin.core.errors import build_error_envelope
from farmmargin.core.ids import resolve_correlation_id
from farmmargin.core.telemetry import emit_structured_event

# The largest JSON document any route takes is 64 KiB of content; this leaves room for spacing.
JSON_BODY_LIMIT = 256 * 1024
# These read their own stream, after sign-in, each with its own smaller or larger limit.
_STREAMED = re.compile(r"/api/v1/(?:artifacts/uploads|seasons/[^/]+/media)/?")
_DOCS = frozenset({"/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"})


def edge_headers(request: Request) -> dict[str, str]:
    """What every answer of a JSON API says to browsers and caches."""
    headers = {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
    }
    if request.url.path not in _DOCS:  # the local docs pages load scripts
        headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    settings = getattr(request.app.state, "settings", None)
    if settings is not None and settings.app_env not in {"local", "test"}:
        headers["Strict-Transport-Security"] = "max-age=31536000"
    return headers


class BodyLimit:
    """Refuses an oversized body before it is held in memory: FastAPI reads JSON before sign-in."""

    def __init__(self, app: ASGIApp, limit: int = JSON_BODY_LIMIT) -> None:
        self._app = app
        self._limit = limit

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or _STREAMED.fullmatch(scope["path"]):
            await self._app(scope, receive, send)
            return
        declared = Request(scope).headers.get("content-length", "")
        if declared.isdigit() and int(declared) > self._limit:
            envelope = build_error_envelope(
                code="TOO_LARGE",
                message="Request body is too large.",
                trace_id=resolve_correlation_id(scope.get("state", {}).get("trace_id")),
            )
            await JSONResponse(status_code=413, content=envelope.model_dump())(scope, receive, send)
            return
        seen = 0

        async def bounded() -> Message:
            nonlocal seen
            message = await receive()
            if message["type"] == "http.request":
                seen += len(message.get("body", b""))
                if seen > self._limit:  # no declared length, or a false one
                    raise HTTPException(status_code=413)
            return message

        await self._app(scope, bounded, send)


def register_middleware(app: FastAPI) -> None:
    """Register the body limit, request correlation and minimal safe logging middleware."""
    app.add_middleware(BodyLimit)  # added first, so it runs inside the correlation below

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
        for name, value in edge_headers(request).items():
            response.headers.setdefault(name, value)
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
