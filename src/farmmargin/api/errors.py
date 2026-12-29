"""Safe exception handlers producing §5.2 ErrorEnvelope responses without leaks."""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from farmmargin.api.deps import get_trace_id
from farmmargin.api.middleware import edge_headers
from farmmargin.core.errors import AppError, ErrorEnvelope, FieldErrorDetail, build_error_envelope
from farmmargin.core.telemetry import emit_structured_event


def _log_error(request: Request, *, trace_id: str, code: str, status_code: int) -> None:
    telemetry = getattr(request.app.state, "telemetry", None)
    if telemetry is not None:
        emit_structured_event(
            telemetry.logger,
            event="http.error",
            trace_id=trace_id,
            outcome="error",
            error_code=code,
            status_code=status_code,
            method=request.method,
            path=request.url.path,
        )


def register_exception_handlers(app: FastAPI) -> None:
    """Attach safe exception handlers to the FastAPI instance."""

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        trace_id = get_trace_id(request)
        _log_error(request, trace_id=trace_id, code=exc.code, status_code=exc.status_code)
        envelope = build_error_envelope(
            code=exc.code,
            message=exc.message,
            trace_id=trace_id,
            retryable=exc.retryable,
            field_errors=exc.field_errors,
        )
        headers = (
            None
            if exc.retry_after_seconds is None
            else {"Retry-After": str(exc.retry_after_seconds)}
        )
        return JSONResponse(
            status_code=exc.status_code, content=envelope.model_dump(), headers=headers
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        trace_id = get_trace_id(request)
        field_errors: list[FieldErrorDetail] = []
        for err in exc.errors()[:20]:
            loc = ".".join(str(part) for part in err.get("loc", ())) or "request"
            err_type = str(err.get("type", "validation_error"))[:64]
            # Never echo user-supplied input values; keep Pydantic structural message only
            msg = str(err.get("msg", "Invalid value"))[:256]
            field_errors.append(FieldErrorDetail(field=loc[:128], code=err_type, message=msg))
        _log_error(request, trace_id=trace_id, code="VALIDATION_ERROR", status_code=422)
        envelope: ErrorEnvelope = build_error_envelope(
            code="VALIDATION_ERROR",
            message="Request validation failed.",
            trace_id=trace_id,
            retryable=False,
            field_errors=field_errors,
        )
        return JSONResponse(status_code=422, content=envelope.model_dump())

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        trace_id = get_trace_id(request)
        code_map = {
            400: "BAD_REQUEST",
            401: "UNAUTHORIZED",
            403: "FORBIDDEN",
            404: "NOT_FOUND",
            405: "METHOD_NOT_ALLOWED",
            409: "CONFLICT",
            413: "TOO_LARGE",
            429: "RATE_LIMITED",
            503: "SERVICE_UNAVAILABLE",
        }
        code = code_map.get(exc.status_code, f"HTTP_{exc.status_code}")
        safe_message = (
            "Requested route or resource is not available."
            if exc.status_code == 404
            else "Request could not be processed."
        )
        _log_error(request, trace_id=trace_id, code=code, status_code=exc.status_code)
        envelope = build_error_envelope(
            code=code,
            message=safe_message,
            trace_id=trace_id,
            retryable=exc.status_code in {429, 503},
        )
        return JSONResponse(
            status_code=exc.status_code, content=envelope.model_dump(), headers=exc.headers
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        del exc  # Intentionally do not inspect or echo raw exception messages/tracebacks
        trace_id = get_trace_id(request)
        _log_error(request, trace_id=trace_id, code="INTERNAL_ERROR", status_code=500)
        envelope = build_error_envelope(
            code="INTERNAL_ERROR",
            message="An unexpected internal error occurred.",
            trace_id=trace_id,
            retryable=False,
        )
        # This answer is made outside every middleware, so it carries their headers itself.
        # Without the origin header a browser hides the whole answer from the page.
        headers = {"X-Request-ID": trace_id, **edge_headers(request)}
        settings = getattr(request.app.state, "settings", None)
        origin = request.headers.get("origin")
        if settings is not None and origin is not None and origin in settings.cors_origins:
            headers |= {
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Expose-Headers": "X-Request-ID",
                "Vary": "Origin",
            }
        return JSONResponse(status_code=500, content=envelope.model_dump(), headers=headers)
