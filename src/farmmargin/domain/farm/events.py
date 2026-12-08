"""Canonical immutable farm events, idempotency, concurrency, and consent/tenant errors (F01)."""

import math
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from pydantic import Field, field_validator, model_validator

from farmmargin.core.contracts import (
    NonEmpty,
    QualityFlag,
    UTCInstant,
    canonical_hash,
    canonical_json,
)
from farmmargin.core.numeric import StrictModel
from farmmargin.core.units import FACTORS
from farmmargin.domain.farm.ledger import parse_money_payload

FarmEventKind = Literal[
    "FIELD_GEOMETRY_VERSIONED",
    "SEASON_STARTED",
    "OBSERVATION_RECORDED",
    "SOIL_SAMPLE_VERIFIED",
    "IRRIGATION_RECORDED",
    "INPUT_APPLIED",
    "EXPENSE_POSTED",
    "SALE_POSTED",
    "WEATHER_UPDATED",
    "FIELD_INDEX_UPDATED",
    "CONSTRAINT_UPDATED",
    "OUTCOME_VERIFIED",
    "EVENT_CORRECTED",
    "SEASON_CLOSED",
]

EventQuality = QualityFlag | Literal["STALE", "SUSPECT", "MISSING"]

QUALITY_RANK: dict[EventQuality, int] = {
    "VERIFIED": 6,
    "REPORTED": 5,
    "ESTIMATED": 4,
    "SYNTHETIC": 3,
    "STALE": 2,
    "SUSPECT": 1,
    "UNKNOWN": 0,
    "MISSING": 0,
}

# Event kinds whose mutation represents a single-writer field/season structural change
# (requiring optimistic revision matching during offline sync).
STATE_EDIT_KINDS: frozenset[str] = frozenset(
    {
        "FIELD_GEOMETRY_VERSIONED",
        "SEASON_STARTED",
        "SEASON_CLOSED",
    }
)

# Consent purpose mapping per event kind (default "farm_twin_management" when unspecified).
EVENT_CONSENT_PURPOSE: dict[str, str] = {
    "SOIL_SAMPLE_VERIFIED": "soil_diagnostics",
    "FIELD_INDEX_UPDATED": "remote_sensing_analytics",
    "WEATHER_UPDATED": "agrometeorology_advisory",
    "EXPENSE_POSTED": "farm_financial_ledger",
    "SALE_POSTED": "farm_financial_ledger",
}


class IdempotencyConflict(ValueError):
    """409 Conflict: same idempotency key submitted with different payload content."""


class RevisionConflict(ValueError):
    """409 Conflict: stale expected_revision on structural field/season edit."""


class TenantIsolationError(PermissionError):
    """403 Forbidden: cross-tenant access or mismatched farm scope."""


class ConsentRevokedError(PermissionError):
    """403 Forbidden: processing blocked because consent for required purpose is revoked/absent."""


class EventRejected(ValueError):
    """422: event is invalid against current farm state; nothing was committed."""


LEDGER_KINDS: frozenset[str] = frozenset({"EXPENSE_POSTED", "SALE_POSTED"})
OBSERVATION_KINDS: frozenset[str] = frozenset(
    {"SOIL_SAMPLE_VERIFIED", "OBSERVATION_RECORDED", "IRRIGATION_RECORDED", "INPUT_APPLIED"}
)


def _exact_coordinates(value: Any) -> Any:
    """GeoJSON floats -> Decimal via shortest round-trip repr (exact, hashable, no drift)."""
    if isinstance(value, bool):
        raise ValueError("Boolean is not a coordinate")
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Non-finite coordinate")
        return Decimal(repr(value))
    if isinstance(value, (list, tuple)):
        return [_exact_coordinates(v) for v in value]
    if isinstance(value, dict):
        return {k: _exact_coordinates(v) if k == "coordinates" else v for k, v in value.items()}
    return value


def normalize_payload(payload: Any) -> Any:
    if isinstance(payload, dict) and isinstance(payload.get("polygon_geojson"), dict):
        geo = payload["polygon_geojson"]
        return {
            **payload,
            "polygon_geojson": {**geo, "coordinates": _exact_coordinates(geo.get("coordinates"))},
        }
    return payload


class FarmEvent(StrictModel):
    """Immutable append-only event record for a tenant-owned farm digital twin."""

    event_id: NonEmpty
    tenant_id: NonEmpty
    farm_id: NonEmpty
    actor_id: NonEmpty
    sequence: int = Field(ge=1)
    kind: FarmEventKind
    effective_at: UTCInstant
    recorded_at: UTCInstant
    available_at: UTCInstant
    source: NonEmpty
    quality: EventQuality
    idempotency_key: NonEmpty
    expected_revision: int | None = Field(default=None, ge=0)
    payload: dict[str, Any] = Field(default_factory=dict)

    @field_validator("payload", mode="before")
    @classmethod
    def _normalize_payload(cls, v: Any) -> Any:
        return normalize_payload(v)

    @model_validator(mode="after")
    def validate_payload_and_times(self) -> "FarmEvent":
        try:
            canonical_json(self.payload)
        except (TypeError, ValueError) as exc:
            raise ValueError(
                "Event payload must be canonical JSON (strings/ints/bools, no floats or sets)"
            ) from exc
        if self.available_at < self.recorded_at and self.source == "ExternalProvider":
            raise ValueError(
                "External event availability cannot precede recording unless historical provenance applies"
            )
        p = self.payload
        if self.kind in LEDGER_KINDS:
            parse_money_payload(self.kind, p)
        elif self.kind == "OUTCOME_VERIFIED":
            for req in ("season_id", "harvested_quantity", "harvested_unit"):
                if p.get(req) in (None, ""):
                    raise ValueError(f"OUTCOME_VERIFIED requires {req}")
            hq = p["harvested_quantity"]
            try:
                ok = isinstance(hq, str) and Decimal(hq).is_finite() and Decimal(hq) > 0
            except InvalidOperation:
                ok = False
            if not ok:
                raise ValueError("harvested_quantity must be a positive decimal string")
            unit = p["harvested_unit"]
            if unit not in FACTORS or FACTORS[unit][0] != "mass":
                raise ValueError("harvested_unit must be a mass unit")
        elif self.kind == "FIELD_GEOMETRY_VERSIONED":
            if not p.get("field_id"):
                raise ValueError("FIELD_GEOMETRY_VERSIONED requires field_id")
            if p.get("polygon_geojson") is None and p.get("manual_area") is None:
                raise ValueError("FIELD_GEOMETRY_VERSIONED requires polygon_geojson or manual_area")
            if p.get("manual_area") is not None:
                unit = p.get("manual_unit")
                if unit not in FACTORS or FACTORS[unit][0] != "area":
                    raise ValueError("Invalid area unit on geometry event")
        elif self.kind == "SEASON_STARTED":
            for req in (
                "season_id",
                "field_id",
                "crop_id",
                "region_id",
                "season",
                "sowing_date",
                "geometry_version",
            ):
                if p.get(req) in (None, ""):
                    raise ValueError(f"SEASON_STARTED requires {req}")
            budget = p.get("planned_budget_paise")  # absent = not recorded, never zero
            if budget is not None and (
                not isinstance(budget, int) or isinstance(budget, bool) or budget < 0
            ):
                raise ValueError("planned_budget_paise must be a non-negative integer")
        elif self.kind == "SEASON_CLOSED":
            for req in ("season_id", "closed_at"):
                if p.get(req) in (None, ""):
                    raise ValueError(f"SEASON_CLOSED requires {req}")
        elif self.kind == "EVENT_CORRECTED" and not p.get("target_event_id"):
            raise ValueError("EVENT_CORRECTED requires target_event_id")
        elif self.kind in OBSERVATION_KINDS and p.get("value") is None:
            raise ValueError(f"{self.kind} requires value")
        return self

    @property
    def content_sha256(self) -> str:
        """Hash of every client-supplied semantic field; idempotent retries must match exactly."""
        return canonical_hash(
            {
                "kind": self.kind,
                "actor_id": self.actor_id,
                "effective_at": self.effective_at.isoformat(),
                "available_at": self.available_at.isoformat(),
                "source": self.source,
                "quality": self.quality,
                "payload": self.payload,
            }
        )
