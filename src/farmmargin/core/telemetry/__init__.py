"""Minimal sanitized logging and OpenTelemetry plumbing (bounded P02)."""

from farmmargin.core.telemetry.logging import (
    TelemetryContext,
    configure_telemetry,
    emit_structured_event,
)

__all__ = [
    "TelemetryContext",
    "configure_telemetry",
    "emit_structured_event",
]
