"""System liveness, readiness, and capability contracts (Stage 01 bounded P02).

Only `/api/v1/health/live`, `/api/v1/health/ready`, and `/api/v1/capabilities` are
implemented here. Domain feature endpoints F01-F11 remain absent until Codex P02+.
"""

from __future__ import annotations

import time
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

from farmmargin.api.deps import get_clock, get_probe, get_settings, get_telemetry, get_trace_id
from farmmargin.core.clock import Clock
from farmmargin.core.config import FarmMarginMode, Settings
from farmmargin.core.errors import ErrorEnvelope
from farmmargin.core.telemetry import TelemetryContext, emit_structured_event
from farmmargin.infrastructure.probes import DependencyCheckResult, DependencyProbe

router = APIRouter(tags=["system"])


class LivenessResponse(BaseModel):
    """Process liveness payload; does not imply dependency or feature readiness."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    status: Literal["alive"]
    mode: FarmMarginMode
    timestamp: datetime
    trace_id: str


class ReadinessResponse(BaseModel):
    """Dependency readiness payload distinguishing foundation vs. product readiness."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    status: Literal["ready", "not_ready"]
    foundation_ready: bool
    product_ready: Literal[False] = False
    mode: FarmMarginMode
    timestamp: datetime
    checks: list[DependencyCheckResult]
    trace_id: str


class PilotScope(BaseModel):
    """Pilot scope (BLK-005 region/crop confirmed by the project owner on 2026-12-06).

    Andhra Pradesh is the initial pilot geography, not a product restriction. The product is
    crop-agnostic: any crop with verified data and reviewed mappings is in scope, and anything
    else is reported as unsupported. Languages remain provisional, and production use still
    needs AVIO approval.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    region: Literal["Andhra Pradesh"] = "Andhra Pradesh"
    crop_policy: Literal["ALL_SUPPORTED_CROPS"] = "ALL_SUPPORTED_CROPS"
    scope_status: Literal["CONFIRMED_FOR_PILOT"] = "CONFIRMED_FOR_PILOT"
    primary_language: Literal["te"] = "te"
    supported_languages: list[str] = ["te", "hi", "en"]
    languages_provisional: Literal[True] = True
    production_approved: Literal[False] = False


class FeatureCapability(BaseModel):
    """Individual feature availability entry."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    feature_id: str
    name: str
    status: Literal["UNAVAILABLE"]
    reason: str


class CapabilitiesResponse(BaseModel):
    """Safe capability registry response for Stage 01 bootstrap."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    mode: FarmMarginMode
    foundation_phase: Literal["P02_LOCAL_FOUNDATION"]
    product_ready: Literal[False] = False
    pilot_scope: PilotScope
    optional_providers: dict[str, str]
    features: list[FeatureCapability]
    trace_id: str


_UNIMPLEMENTED_REASON = "Not implemented in Stage 01 foundation bootstrap; reserved for Codex P02+."

_PLANNED_FEATURES: tuple[tuple[str, str], ...] = (
    ("F01", "Living Farm Digital Twin"),
    ("F02", "AI Alternative Future Simulator"),
    ("F03", "AI Agricultural Purchase Firewall"),
    ("F04", "Market Intelligence & Harvest Timing Optimizer"),
    ("F05", "Autonomous Farmer Collective Intelligence"),
    ("F06", "Causal Farmer Knowledge Network"),
    ("F07", "AI Profit Attribution & Verification"),
    ("F08", "Regional Crop Oversupply Intelligence"),
    ("F09", "Voice-First Personal Farm Manager"),
    ("F10", "Autonomous Recommendation-to-Execution Engine"),
    ("F11", "Government Scheme Eligibility Engine"),
)


@router.get(
    "/health/live",
    response_model=LivenessResponse,
    responses={500: {"model": ErrorEnvelope}},
    summary="Process liveness probe",
)
async def health_live(
    settings: Annotated[Settings, Depends(get_settings)],
    clock: Annotated[Clock, Depends(get_clock)],
    trace_id: Annotated[str, Depends(get_trace_id)],
) -> LivenessResponse:
    """Confirm the API process can answer HTTP requests."""
    return LivenessResponse(
        status="alive",
        mode=settings.mode,
        timestamp=clock.now_utc(),
        trace_id=trace_id,
    )


@router.get(
    "/health/ready",
    response_model=ReadinessResponse,
    responses={
        200: {"model": ReadinessResponse},
        503: {"model": ReadinessResponse},
        500: {"model": ErrorEnvelope},
    },
    summary="Local foundation dependency readiness probe",
)
async def health_ready(
    settings: Annotated[Settings, Depends(get_settings)],
    clock: Annotated[Clock, Depends(get_clock)],
    probe: Annotated[DependencyProbe, Depends(get_probe)],
    telemetry: Annotated[TelemetryContext, Depends(get_telemetry)],
    trace_id: Annotated[str, Depends(get_trace_id)],
) -> JSONResponse:
    """Probe local PostgreSQL (PostGIS+pgvector) and Valkey with bounded deadlines."""
    started = time.perf_counter()
    with telemetry.tracer.start_as_current_span("health.ready.probe") as span:
        span.set_attribute("farmmargin.trace_id", trace_id)
        report = await probe.check_readiness()
        span.set_attribute("farmmargin.ready", report.ready)

    duration_ms = (time.perf_counter() - started) * 1000.0
    emit_structured_event(
        telemetry.logger,
        event="health.ready",
        trace_id=trace_id,
        outcome="ok" if report.ready else "unavailable",
        duration_ms=duration_ms,
        error_code=None if report.ready else "DEPENDENCY_UNAVAILABLE",
        status_code=200 if report.ready else 503,
    )

    payload = ReadinessResponse(
        status="ready" if report.ready else "not_ready",
        foundation_ready=report.ready,
        product_ready=False,
        mode=settings.mode,
        timestamp=clock.now_utc(),
        checks=report.checks,
        trace_id=trace_id,
    )
    return JSONResponse(
        status_code=200 if report.ready else 503,
        content=payload.model_dump(mode="json"),
    )


@router.get(
    "/capabilities",
    response_model=CapabilitiesResponse,
    responses={500: {"model": ErrorEnvelope}},
    summary="Mode, foundation stage, and feature capability registry",
)
async def capabilities(
    settings: Annotated[Settings, Depends(get_settings)],
    trace_id: Annotated[str, Depends(get_trace_id)],
) -> CapabilitiesResponse:
    """Report current mode, bootstrap phase, and unavailable future feature status."""
    return CapabilitiesResponse(
        mode=settings.mode,
        foundation_phase="P02_LOCAL_FOUNDATION",
        product_ready=False,
        pilot_scope=PilotScope(),
        optional_providers=settings.optional_provider_summary(),
        features=[
            FeatureCapability(
                feature_id=fid,
                name=fname,
                status="UNAVAILABLE",
                reason=_UNIMPLEMENTED_REASON,
            )
            for fid, fname in _PLANNED_FEATURES
        ],
        trace_id=trace_id,
    )
