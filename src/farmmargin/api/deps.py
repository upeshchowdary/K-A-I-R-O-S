"""FastAPI dependency injection helpers bound to app.state."""

from __future__ import annotations

from fastapi import Request

from farmmargin.core.clock import Clock
from farmmargin.core.config import Settings
from farmmargin.core.ids import new_correlation_id
from farmmargin.core.telemetry import TelemetryContext
from farmmargin.infrastructure.probes import DependencyProbe


def get_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_clock(request: Request) -> Clock:
    clock: Clock = request.app.state.clock
    return clock


def get_probe(request: Request) -> DependencyProbe:
    probe: DependencyProbe = request.app.state.dependency_probe
    return probe


def get_telemetry(request: Request) -> TelemetryContext:
    telemetry: TelemetryContext = request.app.state.telemetry
    return telemetry


def get_trace_id(request: Request) -> str:
    trace_id = getattr(request.state, "trace_id", None)
    if isinstance(trace_id, str) and trace_id:
        return trace_id
    return new_correlation_id()
