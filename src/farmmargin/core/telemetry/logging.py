"""Sanitized structured logging and local OpenTelemetry tracer setup.

Never logs raw request bodies, headers, credentials, tokens, or connection strings.
"""

from __future__ import annotations

import json
import logging
import sys
from dataclasses import dataclass
from datetime import UTC, datetime

from opentelemetry import trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider


@dataclass(frozen=True)
class TelemetryContext:
    """Minimal telemetry handles bound to FastAPI app state."""

    logger: logging.Logger
    tracer: trace.Tracer
    otel_enabled: bool


def configure_telemetry(
    *, service_name: str, log_level: str, otel_enabled: bool
) -> TelemetryContext:
    """Configure sanitized logger and local in-process OpenTelemetry tracer."""
    logger = logging.getLogger("farmmargin.api")
    logger.setLevel(getattr(logging, log_level.upper(), logging.INFO))
    logger.handlers.clear()
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(handler)
    logger.propagate = False

    if otel_enabled:
        provider = TracerProvider(resource=Resource.create({"service.name": service_name}))
        tracer = provider.get_tracer("farmmargin.bootstrap", "0.1.0")
    else:
        tracer = trace.NoOpTracer()

    return TelemetryContext(logger=logger, tracer=tracer, otel_enabled=otel_enabled)


def emit_structured_event(
    logger: logging.Logger,
    *,
    event: str,
    trace_id: str,
    outcome: str,
    duration_ms: float | None = None,
    error_code: str | None = None,
    status_code: int | None = None,
    method: str | None = None,
    path: str | None = None,
) -> None:
    """Emit a single sanitized JSON log record without high-cardinality or secret fields."""
    payload: dict[str, object] = {
        "timestamp_utc": datetime.now(UTC).isoformat(),
        "event": event,
        "trace_id": trace_id,
        "outcome": outcome,
    }
    if duration_ms is not None:
        payload["duration_ms"] = round(duration_ms, 2)
    if error_code is not None:
        payload["error_code"] = error_code
    if status_code is not None:
        payload["status_code"] = status_code
    if method is not None:
        payload["method"] = method
    if path is not None:
        payload["path"] = path
    logger.info(json.dumps(payload, separators=(",", ":")))
