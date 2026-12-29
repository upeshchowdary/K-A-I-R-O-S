"""Versioned internal result contracts. These schemas do not grant authorization."""

import hashlib
import json
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, model_validator

from farmmargin.core.clock import to_utc
from farmmargin.core.numeric import ExactDecimal, StrictModel

UTCInstant = Annotated[datetime, AfterValidator(to_utc)]
NonEmpty = Annotated[str, Field(min_length=1, max_length=2048)]
Status = Literal[
    "OK", "PARTIAL", "STALE", "UNKNOWN", "UNSUPPORTED", "REVIEW_REQUIRED", "UNAVAILABLE"
]
QualityFlag = Literal["VERIFIED", "REPORTED", "ESTIMATED", "SYNTHETIC", "UNKNOWN"]
Freshness = Literal["FRESH", "STALE", "UNKNOWN"]


class EvidenceRef(StrictModel):
    evidence_id: UUID
    source_uri: NonEmpty | None
    source_version: NonEmpty
    observed_at: UTCInstant | None
    available_at: UTCInstant
    quality: QualityFlag
    resolution: NonEmpty | None
    page_or_section: NonEmpty | None
    effective_at: UTCInstant | None = None
    license_ref: NonEmpty | None = None
    review_ref: UUID | None = None


class Uncertainty(StrictModel):
    unit: Literal["kg", "ha", "m", "L", "INR", "INR/kg", "kg/ha", "ratio", "probability"]
    p10: ExactDecimal
    p50: ExactDecimal
    p90: ExactDecimal
    method: NonEmpty
    coverage: ExactDecimal = Field(gt=0, le=1)
    lower: ExactDecimal | None = None
    upper: ExactDecimal | None = None

    @model_validator(mode="after")
    def ordered(self) -> "Uncertainty":
        if not self.p10 <= self.p50 <= self.p90:
            raise ValueError("Quantiles must be ordered p10 <= p50 <= p90")
        if (self.lower is None) != (self.upper is None):
            raise ValueError("Both interval bounds are required")
        if (
            self.lower is not None
            and self.upper is not None
            and not self.lower <= self.p10 <= self.p90 <= self.upper
        ):
            raise ValueError("Bounds must contain quantiles")
        if self.unit == "probability":
            values = [self.p10, self.p50, self.p90]
            values.extend(v for v in (self.lower, self.upper) if v is not None)
            if any(v < 0 or v > 1 for v in values):
                raise ValueError("Probabilities must be in [0, 1]")
        return self


class ActionOption(StrictModel):
    action_id: UUID
    kind: NonEmpty
    label: NonEmpty
    preview_id: UUID
    requires_approval: Literal[True] = True
    executable: Literal[False] = False


class DecisionResult(StrictModel):
    schema_version: Literal["1"] = "1"
    decision_id: UUID
    status: Status
    farm_snapshot_id: UUID | None
    as_of: UTCInstant
    expires_at: UTCInstant | None
    evidence: tuple[EvidenceRef, ...]
    assumptions: tuple[NonEmpty, ...]
    missing_fields: tuple[NonEmpty, ...]
    uncertainty: Uncertainty | None
    rule_versions: tuple[NonEmpty, ...]
    model_versions: tuple[NonEmpty, ...]
    next_actions: tuple[ActionOption, ...]
    trace_id: NonEmpty
    supported: bool
    permitted: bool
    freshness: Freshness
    scope: NonEmpty
    reason: NonEmpty | None

    @model_validator(mode="after")
    def consistent(self) -> "DecisionResult":
        if any(ref.available_at > self.as_of for ref in self.evidence):
            raise ValueError("Evidence was not available at the decision as-of time")
        if self.status == "OK":
            if not self.supported or not self.permitted or self.freshness != "FRESH":
                raise ValueError("OK requires supported, permitted, fresh results")
            if self.missing_fields or not self.evidence:
                raise ValueError("OK requires evidence and no missing required fields")
            if self.expires_at is not None and self.expires_at <= self.as_of:
                raise ValueError("OK decision is expired")
        elif self.reason is None:
            raise ValueError("Non-OK decisions require an explicit reason")
        if self.status == "STALE" and self.freshness != "STALE":
            raise ValueError("STALE status requires stale freshness")
        return self


class Result[T](StrictModel):
    schema_version: Literal["1"] = "1"
    status: Status
    data: T | None
    as_of: UTCInstant
    reason: NonEmpty | None
    trace_id: NonEmpty

    @model_validator(mode="after")
    def consistent(self) -> "Result[T]":
        if self.status == "OK" and self.data is None:
            raise ValueError("OK cannot contain absent data")
        if self.status != "OK" and self.reason is None:
            raise ValueError("Non-OK results require an explicit reason")
        if isinstance(self.data, DecisionResult) and self.status != self.data.status:
            raise ValueError("Envelope and decision statuses must agree")
        return self


def _canonical(value: object) -> object:
    if isinstance(value, BaseModel):
        return _canonical(value.model_dump(mode="python"))
    if isinstance(value, Enum):
        return _canonical(value.value)
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("Nonfinite decimal")
        if value == 0:
            return "0"
        if len(value.as_tuple().digits) > 128 or abs(value.adjusted()) > 128:
            raise ValueError("Decimal exceeds canonical encoding bounds")
        text = format(value, "f")
        return text.rstrip("0").rstrip(".") if "." in text else text
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, datetime):
        return to_utc(value).isoformat(timespec="microseconds").replace("+00:00", "Z")
    if isinstance(value, date):  # a calendar date, e.g. a scheme's effective date
        return value.isoformat()
    if isinstance(value, dict):
        if not all(isinstance(k, str) for k in value):
            raise ValueError("Canonical object keys must be strings")
        return {k: _canonical(v) for k, v in value.items()}
    if isinstance(value, (tuple, list)):
        return [_canonical(item) for item in value]
    raise ValueError("Unsupported canonical value (floats and unordered collections forbidden)")


def canonical_json(value: object) -> str:
    """Project v1 encoding, not RFC 8785; hash only validated typed payloads."""
    return json.dumps(
        _canonical(value),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    )


def storable_text(value: object) -> bool:
    """False when any text inside holds NUL or a lone surrogate, which PostgreSQL cannot store."""
    if isinstance(value, str):
        return "\x00" not in value and not any("\ud800" <= c <= "\udfff" for c in value)
    if isinstance(value, dict):
        return all(storable_text(k) and storable_text(v) for k, v in value.items())
    if isinstance(value, (list, tuple)):
        return all(storable_text(v) for v in value)
    return True


def canonical_hash(value: object) -> str:
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()
