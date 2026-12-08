"""F07-T04 prediction vs outcome log: append-only, consent-gated, erasable, read-audited.

- A prediction is frozen when issued (interval, unit, horizon, model version, input hash). Re-issuing
  the same id with other content is refused; nothing is ever edited in place.
- An outcome only compares with a prediction of the same season, metric and unit. Gross and
  saleable yield are different metrics and never compared. An outcome observed outside the
  prediction's horizon, or already known when the prediction was issued, is NOT_COMPARABLE.
- A new outcome (a re-weigh, a weighbridge slip after the farmer's estimate) appends a new check.
  Old checks stay in history; the current check prefers a comparable one, then VERIFIED over
  REPORTED, then the latest.
- `attribution_verified` is true only for a VERIFIED outcome, which must name its evidence.
- Misses are signed distances outside the interval, never clipped; inside the interval it is 0.
- Reads and writes need the farm's `margin_analysis` consent; every read is logged with actor and
  purpose. Erasure drops every stored value and keeps only entry hashes, so the chain still
  verifies and nothing can be reconstructed.
- The log never retrains or updates a model; evaluation feeds reviewed drift reports only.
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import Field, model_validator

from farmmargin.core.clock import local_india_date
from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import StrictModel

Metric = Literal["GROSS_YIELD", "SALEABLE_YIELD", "SEASON_CASH_COST", "FARM_GATE_PRICE"]
UNITS: dict[str, str] = {
    "GROSS_YIELD": "kg",
    "SALEABLE_YIELD": "kg",
    "SEASON_CASH_COST": "paise",
    "FARM_GATE_PRICE": "paise/quintal",
}
PURPOSE = "margin_analysis"
Sha = Field(pattern=r"^[0-9a-f]{64}$")


class PredictionConflict(ValueError):
    """409: the id is already logged with different content; history is not overwritten."""


class ConsentRequired(PermissionError):
    """403: no active `margin_analysis` consent for this farm."""


class LogErased(LookupError):
    """410: the subject's prediction log was erased on request."""


def _paise_whole(unit: str, *values: Decimal) -> None:
    if "paise" in unit and any(v != v.to_integral_value() for v in values):
        raise ValueError("Paise amounts are whole numbers")


class Prediction(StrictModel):
    prediction_id: NonEmpty
    season_id: NonEmpty
    metric: Metric
    unit: NonEmpty
    low: Decimal = Field(ge=0)
    high: Decimal = Field(ge=0)
    horizon_start: date  # India dates the outcome must fall in
    horizon_end: date
    issued_at: UTCInstant
    model_version: NonEmpty
    inputs_sha256: str = Sha

    @model_validator(mode="after")
    def consistent(self) -> "Prediction":
        if self.unit != UNITS[self.metric]:
            raise ValueError(f"{self.metric} is stated in {UNITS[self.metric]}")
        if self.high < self.low or self.horizon_end < self.horizon_start:
            raise ValueError("Interval and horizon must be ordered")
        if not (self.low.is_finite() and self.high.is_finite()):
            raise ValueError("Bounds must be finite")
        _paise_whole(self.unit, self.low, self.high)
        return self


class Outcome(StrictModel):
    outcome_id: NonEmpty
    season_id: NonEmpty
    metric: Metric
    unit: NonEmpty
    value: Decimal = Field(ge=0)
    observed_on: date
    recorded_at: UTCInstant
    quality: Literal["REPORTED", "VERIFIED"]
    evidence_ref: NonEmpty | None = None
    source: NonEmpty

    @model_validator(mode="after")
    def consistent(self) -> "Outcome":
        if self.unit != UNITS[self.metric]:
            raise ValueError(f"{self.metric} is stated in {UNITS[self.metric]}")
        if not self.value.is_finite():
            raise ValueError("Value must be finite")
        if self.quality == "VERIFIED" and self.evidence_ref is None:
            raise ValueError("A VERIFIED outcome names its evidence")
        _paise_whole(self.unit, self.value)
        return self


class PredictionCheck(StrictModel):
    prediction_id: NonEmpty
    outcome_id: NonEmpty
    status: Literal["INSIDE", "BELOW", "ABOVE", "NOT_COMPARABLE"]
    reason: NonEmpty | None = None
    miss: Decimal | None  # signed distance outside the interval; 0 inside; None if not comparable
    unit: NonEmpty
    quality: Literal["REPORTED", "VERIFIED"]
    attribution_verified: bool


def compare(p: Prediction, o: Outcome) -> PredictionCheck:
    reason = None
    if (p.season_id, p.metric, p.unit) != (o.season_id, o.metric, o.unit):
        reason = "DIFFERENT_SEASON_OR_METRIC"
    elif not p.horizon_start <= o.observed_on <= p.horizon_end:
        reason = "OUTSIDE_HORIZON"
    elif o.recorded_at <= p.issued_at or o.observed_on < local_india_date(p.issued_at):
        reason = "OUTCOME_KNOWN_BEFORE_PREDICTION"
    if reason is not None:
        return PredictionCheck(
            prediction_id=p.prediction_id,
            outcome_id=o.outcome_id,
            status="NOT_COMPARABLE",
            reason=reason,
            miss=None,
            unit=p.unit,
            quality=o.quality,
            attribution_verified=False,
        )
    status: Literal["INSIDE", "BELOW", "ABOVE"]
    if o.value < p.low:
        status, miss = "BELOW", o.value - p.low
    elif o.value > p.high:
        status, miss = "ABOVE", o.value - p.high
    else:
        status, miss = "INSIDE", Decimal(0)
    return PredictionCheck(
        prediction_id=p.prediction_id,
        outcome_id=o.outcome_id,
        status=status,
        miss=miss,
        unit=p.unit,
        quality=o.quality,
        attribution_verified=o.quality == "VERIFIED",
    )


EntryKind = Literal["PREDICTION", "OUTCOME", "CHECK", "ACCESS", "ERASURE"]


class LogEntry(StrictModel):
    sequence: int = Field(ge=1)
    kind: EntryKind
    at: UTCInstant
    body: dict[str, Any] | None  # None once erased
    sha256: str = Sha
    prev_sha256: str | None


class PredictionLog:
    """One farm's prediction log. Callers persist `entries`; this class holds the rules."""

    def __init__(self, farm_id: str) -> None:
        self.farm_id = farm_id
        self.entries: list[LogEntry] = []

    @property
    def erased(self) -> bool:
        return any(e.kind == "ERASURE" for e in self.entries)

    def _append(self, kind: EntryKind, at: datetime, body: dict[str, Any]) -> LogEntry:
        prev = self.entries[-1].sha256 if self.entries else None
        seq = len(self.entries) + 1
        sha = canonical_hash({"seq": seq, "kind": kind, "body": body, "prev": prev})
        entry = LogEntry(sequence=seq, kind=kind, at=at, body=body, sha256=sha, prev_sha256=prev)
        self.entries.append(entry)
        return entry

    def _gate(self, granted: frozenset[str]) -> None:
        if self.erased:
            raise LogErased("This prediction log was erased on request")
        if PURPOSE not in granted:
            raise ConsentRequired("Active margin_analysis consent required")

    def _bodies(self, kind: EntryKind) -> list[dict[str, Any]]:
        return [e.body for e in self.entries if e.kind == kind and e.body is not None]

    def predictions(self) -> list[Prediction]:
        return [Prediction.model_validate(b, strict=False) for b in self._bodies("PREDICTION")]

    def outcomes(self) -> list[Outcome]:
        return [Outcome.model_validate(b, strict=False) for b in self._bodies("OUTCOME")]

    def issue(self, p: Prediction, granted: frozenset[str]) -> bool:
        """True when appended, False for an identical replay."""
        self._gate(granted)
        body = p.model_dump(mode="json")
        prior = next((b for b in self._bodies("PREDICTION") if b["prediction_id"] ==
                      p.prediction_id), None)  # fmt: skip
        if prior is not None:
            if prior != body:
                raise PredictionConflict("Prediction already logged with other content")
            return False
        self._append("PREDICTION", p.issued_at, body)
        return True

    def record(self, o: Outcome, granted: frozenset[str]) -> list[PredictionCheck]:
        """Append an outcome and one check per prediction for the same season and metric."""
        self._gate(granted)
        body = o.model_dump(mode="json")
        prior = next((b for b in self._bodies("OUTCOME") if b["outcome_id"] == o.outcome_id), None)
        if prior is not None:
            if prior != body:
                raise PredictionConflict("Outcome already logged with other content")
            return []
        self._append("OUTCOME", o.recorded_at, body)
        checks = [
            compare(p, o)
            for p in self.predictions()
            if (p.season_id, p.metric) == (o.season_id, o.metric)
        ]
        for c in checks:
            self._append("CHECK", o.recorded_at, c.model_dump(mode="json"))
        return checks

    def view(
        self, granted: frozenset[str], *, actor: str, purpose: str, at: datetime
    ) -> dict[str, PredictionCheck]:
        """Current check per prediction: comparable first, VERIFIED before REPORTED, then the
        latest. Every read is itself logged."""
        self._gate(granted)
        self._append("ACCESS", at, {"actor": actor, "purpose": purpose})
        current: dict[str, tuple[tuple[int, int, int], PredictionCheck]] = {}
        for e in self.entries:
            if e.kind != "CHECK" or e.body is None:
                continue
            c = PredictionCheck.model_validate(e.body, strict=False)
            rank = (int(c.status != "NOT_COMPARABLE"), int(c.quality == "VERIFIED"), e.sequence)
            if c.prediction_id not in current or rank > current[c.prediction_id][0]:
                current[c.prediction_id] = (rank, c)
        return {k: v[1] for k, v in sorted(current.items())}

    def history(self, prediction_id: str) -> list[PredictionCheck]:
        return [
            PredictionCheck.model_validate(b, strict=False)
            for b in self._bodies("CHECK")
            if b["prediction_id"] == prediction_id
        ]

    def erase(self, at: datetime, *, request_ref: str) -> None:
        """Deletion request: drop every value, keep hashes so the chain still verifies."""
        self.entries = [e.model_copy(update={"body": None}) for e in self.entries]
        self._append("ERASURE", at, {"request_ref": request_ref})

    def verify_chain(self) -> bool:
        prev = None
        for i, e in enumerate(self.entries, start=1):
            if e.sequence != i or e.prev_sha256 != prev:
                return False
            if e.body is not None:
                want = canonical_hash({"seq": i, "kind": e.kind, "body": e.body, "prev": prev})
                if want != e.sha256:
                    return False
            prev = e.sha256
        return True
