"""Model cards and the beats-every-baseline promotion gate (MASTER_SPEC §9.2, §9.3 step 4, §9.5).

A card is the reviewed description of one model version: what it is for and not for, the data it
was trained on (each source with its licence and whether its rights were reviewed for training),
the feature version and policy, the paired backtest it was judged on (by report hash), and its
known limits and subgroup notes. Its SHA-256 over canonical JSON identifies exactly what was
reviewed.

The gate, per declared horizon and per baseline, on the same paired set (equal counts):
- every declared metric is known for the candidate and the baseline (unknown is never zero);
- the candidate is never worse than the baseline beyond the metric's declared relative tolerance:
  candidate <= baseline x (1 + tolerance);
- summed over the declared horizons, the candidate is strictly better than the baseline, so a tie
  everywhere is not a win;
- at least `min_paired` (>= 30) paired forecasts at every horizon;
- if a coverage floor is declared, the candidate's P10-P90 coverage is known and >= it everywhere.
Every metric here is an error (lower is better). Passing the gate does not promote anything.
"""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, canonical_hash
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel
from farmmargin.intelligence.ml.forecast.backtest import BacktestReport

REGISTRY_POLICY = "fm-model-registry-2026-12"
MIN_PAIRED = 30
MAX_TOLERANCE = Decimal("0.25")
ModelTarget = Literal["M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M10", "M11"]
DataKind = Literal["REAL", "SYNTHETIC"]
Metric = Literal["MAE", "RMSE", "MASE", "PINBALL_P10", "PINBALL_P50", "PINBALL_P90"]
Sha256 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Slug = Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9._-]{0,63}$")]
Scope = Annotated[str, Field(min_length=1, max_length=256)]
_Error = Annotated[ExactDecimal, Field(ge=0)]


class DataSource(StrictModel):
    source_id: NonEmpty
    licence: NonEmpty
    manifest_sha256: Sha256
    authorized: bool  # training rights for this purpose were reviewed and granted


class HorizonScore(StrictModel):
    horizon_days: int = Field(ge=1, le=366)
    n: int = Field(ge=0)  # paired forecasts scored
    mae: _Error | None
    rmse: _Error | None
    mase: _Error | None
    pinball_p10: _Error | None
    pinball_p50: _Error | None
    pinball_p90: _Error | None
    coverage_p10_p90: Annotated[ExactDecimal, Field(ge=0, le=1)] | None

    def value(self, metric: Metric) -> Decimal | None:
        return {
            "MAE": self.mae,
            "RMSE": self.rmse,
            "MASE": self.mase,
            "PINBALL_P10": self.pinball_p10,
            "PINBALL_P50": self.pinball_p50,
            "PINBALL_P90": self.pinball_p90,
        }[metric]


def _distinct_horizons(scores: tuple[HorizonScore, ...]) -> None:
    hs = [s.horizon_days for s in scores]
    if hs != sorted(set(hs)):
        raise ValueError("Horizon scores must be ascending and distinct")


class BaselineScores(StrictModel):
    method: NonEmpty
    scores: tuple[HorizonScore, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def ordered(self) -> "BaselineScores":
        _distinct_horizons(self.scores)
        return self


class PairedEvidence(StrictModel):
    """Candidate and baseline scores from one paired backtest, identified by its report hash."""

    report_sha256: Sha256
    data_kind: DataKind
    feature_version: NonEmpty
    first_issue: date
    last_issue: date
    candidate: tuple[HorizonScore, ...] = Field(min_length=1)
    baselines: tuple[BaselineScores, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def consistent(self) -> "PairedEvidence":
        if self.first_issue > self.last_issue:
            raise ValueError("first_issue must not be after last_issue")
        _distinct_horizons(self.candidate)
        methods = [b.method for b in self.baselines]
        if len(methods) != len(set(methods)):
            raise ValueError("Baseline methods must be distinct")
        return self


class MetricGate(StrictModel):
    metric: Metric
    tolerance: Annotated[ExactDecimal, Field(ge=0, le=MAX_TOLERANCE)]  # relative, per horizon


class ModelCard(StrictModel):
    schema_version: Literal["1"] = "1"
    model_id: Slug
    version: Slug
    target: ModelTarget
    series_scope: Scope  # one champion per target and scope, e.g. "IN-AP|paddy|all-markets"
    intended_use: NonEmpty
    out_of_scope_uses: tuple[NonEmpty, ...] = Field(min_length=1)
    training_start: date
    training_end: date
    data_sources: tuple[DataSource, ...] = Field(min_length=1)
    data_kind: DataKind
    feature_version: NonEmpty
    policy: NonEmpty
    horizons: tuple[int, ...] = Field(min_length=1)
    gates: tuple[MetricGate, ...] = Field(min_length=1)
    coverage_floor: Annotated[ExactDecimal, Field(gt=0, lt=1)] | None
    min_paired: int = Field(ge=MIN_PAIRED)
    metrics: PairedEvidence
    known_limits: tuple[NonEmpty, ...] = Field(min_length=1)
    subgroup_notes: tuple[NonEmpty, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def consistent(self) -> "ModelCard":
        if self.training_start > self.training_end:
            raise ValueError("training_start must not be after training_end")
        if list(self.horizons) != sorted(set(self.horizons)) or self.horizons[0] < 1:
            raise ValueError("Horizons must be positive, ascending and distinct")
        if len({g.metric for g in self.gates}) != len(self.gates):
            raise ValueError("Each gate metric is declared once")
        if self.metrics.data_kind != self.data_kind:
            raise ValueError("The card's data kind must match its evaluation data kind")
        if self.metrics.feature_version != self.feature_version:
            raise ValueError("The evaluation must use the card's feature version")
        return self


def card_sha256(card: ModelCard) -> str:
    return canonical_hash(card)


class GateResult(StrictModel):
    passed: bool
    failures: tuple[str, ...]
    evidence_sha256: Sha256  # hash of the evaluated metrics block

    @model_validator(mode="after")
    def consistent(self) -> "GateResult":
        if self.passed == bool(self.failures):
            raise ValueError("A gate passes exactly when nothing failed")
        return self


def beats_baselines(card: ModelCard) -> GateResult:
    """Evaluate the card's declared gate on its own paired evidence."""
    ev = card.metrics
    cand = {s.horizon_days: s for s in ev.candidate}
    failures: list[str] = []
    for h in card.horizons:
        c = cand.get(h)
        if c is None:
            failures.append(f"MISSING_HORIZON:candidate:h{h}")
            continue
        if c.n < card.min_paired:
            failures.append(f"TOO_FEW_PAIRED:h{h}")
        if card.coverage_floor is not None and (
            c.coverage_p10_p90 is None or c.coverage_p10_p90 < card.coverage_floor
        ):
            failures.append(f"COVERAGE_BELOW_FLOOR:h{h}")
    for b in ev.baselines:
        base = {s.horizon_days: s for s in b.scores}
        for h in card.horizons:
            if h not in base:
                failures.append(f"MISSING_HORIZON:{b.method}:h{h}")
            elif h in cand and base[h].n != cand[h].n:
                failures.append(f"UNPAIRED:{b.method}:h{h}")
        for g in card.gates:
            slack = WORK_CONTEXT.add(Decimal(1), g.tolerance)
            total_c = total_b = Decimal(0)
            complete = True
            for h in card.horizons:
                cv = cand[h].value(g.metric) if h in cand else None
                bv = base[h].value(g.metric) if h in base else None
                if cv is None or bv is None:
                    complete = False
                    if h in cand and h in base:
                        failures.append(f"METRIC_UNKNOWN:{g.metric}:{b.method}:h{h}")
                    continue
                if cv > WORK_CONTEXT.multiply(bv, slack):
                    failures.append(f"WORSE_BEYOND_TOLERANCE:{g.metric}:{b.method}:h{h}")
                total_c = WORK_CONTEXT.add(total_c, cv)
                total_b = WORK_CONTEXT.add(total_b, bv)
            if complete and total_c >= total_b:
                failures.append(f"NOT_BETTER_OVERALL:{g.metric}:{b.method}")
    return GateResult(
        passed=not failures,
        failures=tuple(failures),
        evidence_sha256=canonical_hash(ev),
    )


def report_sha256(report: BacktestReport) -> str:
    """Hash of the report's JSON form (its per-horizon counts are keyed by integer horizon)."""
    return canonical_hash(report.model_dump(mode="json"))


def baseline_scores(report: BacktestReport, method: str) -> BaselineScores:
    """One M01 baseline's per-horizon scores from a rolling-origin backtest report."""
    return BaselineScores(
        method=method,
        scores=tuple(
            HorizonScore(
                horizon_days=s.horizon_days,
                n=s.n,
                mae=s.mae,
                rmse=s.rmse,
                mase=s.mase,
                pinball_p10=s.pinball_p10,
                pinball_p50=s.pinball_p50,
                pinball_p90=s.pinball_p90,
                coverage_p10_p90=s.coverage_p10_p90,
            )
            for s in sorted(report.scores, key=lambda s: s.horizon_days)
            if s.method == method
        ),
    )
