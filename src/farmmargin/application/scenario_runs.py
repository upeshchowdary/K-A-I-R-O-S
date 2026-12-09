"""F02 scenario runs: what a client may submit, server forecast resolution, and the job handler.

Input trust rule: the client states only its own assumptions. Every client-supplied source (each
input estimate, area, loan and opening cash) must be FARMER_ASSUMED with `farmer_approved=true`;
OBSERVED, FORECAST and REVIEWED_PROFILE are established by the server only, so a client stating
them is refused (422), as are a SANCTIONED_VERIFIED subsidy (its sanction is checked by the
server) and a `calendar_violation` (set by the reviewed crop calendar). A sale price may instead
name a market forecast, `{"forecast": {source_id, market_id, crop_id, variety_id, grade_id,
sale_on}}`; the server resolves it at submit time and stores the resolved estimate (or the
`Unavailable` reason) in the run request, so the job replays exactly what was resolved.

Seed: when the client omits `settings.seed`, it is the first 63 bits of
SHA-256("fm-f02-seed-v1|" + request_sha256), the canonical hash of the stored (resolved) request,
so identical requests give identical results.

Job: kind 'scenario-run' in `fm.jobs`. `run_next` claims one due job of the bound member, runs
`compare_scenarios` in a worker thread (the engine keeps its own time budget; a Monte Carlo
timeout is a typed result, stored as TIMED_OUT with no partial statistics) while renewing the
lease, then finishes the job and writes the result once in one transaction. An exception leaves
the job to the existing retry/backoff (results are seeded, so a retry is identical).
"""

import asyncio
import hashlib
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from datetime import date, datetime
from typing import Annotated, Literal, NamedTuple, Protocol
from uuid import UUID

from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.application import market_evidence
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.scenarios import (
    Estimate,
    InputSource,
    ScenarioComparison,
    ScenarioOption,
    ScenarioRequest,
    SimulationSettings,
    Unavailable,
    compare_scenarios,
    forecast_price_estimate,
)
from farmmargin.infrastructure import jobs, scenario_run_store
from farmmargin.infrastructure.scenario_run_store import Outcome, SeedSource, StoredRun
from farmmargin.intelligence.ml.forecast import HORIZONS, SeriesKey

KIND: jobs.JobKind = "scenario-run"
MAX_OPTIONS = 6
SEED_POLICY = "fm-f02-seed-v1"
HEARTBEAT_SECONDS = 10.0  # well inside the 30 s job lease
RunStatus = Literal["QUEUED", "RUNNING", "SUCCEEDED", "TIMED_OUT", "FAILED", "CANCELLED"]
RefId = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9._:/-]+$")]


class ForecastReference(StrictModel):
    """A market price forecast the server resolves; the client never sends its figures."""

    source_id: RefId
    market_id: RefId
    crop_id: RefId
    variety_id: RefId
    grade_id: RefId
    sale_on: date


class ForecastPrice(StrictModel):
    forecast: ForecastReference


class SubmittedOption(ScenarioOption):
    sale_price_paise_per_kg: Estimate | Unavailable | ForecastPrice | None  # type: ignore[assignment]


class SubmittedRequest(ScenarioRequest):
    options: tuple[SubmittedOption, ...] = Field(min_length=1, max_length=MAX_OPTIONS)


class SubmittedSettings(SimulationSettings):
    seed: int | None = Field(default=None, ge=0, le=2**63 - 1)  # type: ignore[assignment]


class Submission(StrictModel):
    request: SubmittedRequest
    settings: SubmittedSettings


class TrustProblem(NamedTuple):
    field: str
    code: Literal["SERVER_RESOLVED_ONLY", "ASSUMPTION_NOT_APPROVED", "FORECAST_DATE_MISMATCH"]
    message: str


class ForecastResolver(Protocol):
    async def __call__(
        self, db: AsyncSession, ref: ForecastReference, now: datetime
    ) -> Estimate | Unavailable: ...


async def resolve_baseline_forecast(
    db: AsyncSession, ref: ForecastReference, now: datetime
) -> Estimate | Unavailable:
    """The served M01 baseline (`application/market_evidence`) for the referenced series.

    The forecast is the latest daily issue at or before `now`; only its horizons (1, 3, 7, 14 days)
    exist, so a sale date outside them is unavailable, never extrapolated to season end. Stale,
    abstained or intervalless forecasts are refused by `forecast_price_estimate`. A registry that
    fails its integrity replay raises `EvidenceUnavailable` (fail closed).
    """
    issue = market_evidence.issue_date_for(now)
    horizon = (ref.sale_on - issue).days
    if horizon not in HORIZONS:
        return Unavailable(reason=f"FORECAST_HORIZON_NOT_SUPPORTED:{horizon}d")
    key = SeriesKey(
        market_id=ref.market_id,
        crop_id=ref.crop_id,
        variety_id=ref.variety_id,
        grade_id=ref.grade_id,
    )
    evidence = await market_evidence.baseline_forecast(
        db, source_id=ref.source_id, key=key, issue_date=issue, horizon_days=horizon, now=now
    )
    return forecast_price_estimate(evidence.forecast, sale_on=ref.sale_on, as_of=now)


def _source(name: str, source: InputSource, out: list[TrustProblem]) -> None:
    if source.provenance != "FARMER_ASSUMED":
        out.append(
            TrustProblem(
                name,
                "SERVER_RESOLVED_ONLY",
                f"{source.provenance} inputs are resolved by the server, not stated by a client",
            )
        )
    elif not source.farmer_approved:
        out.append(
            TrustProblem(name, "ASSUMPTION_NOT_APPROVED", "A farmer assumption needs approval")
        )


def trust_problems(request: SubmittedRequest) -> list[TrustProblem]:
    """Everything in a client submission that only the server may establish (empty = trusted)."""
    out: list[TrustProblem] = []
    _source("constraints.cash_source", request.constraints.cash_source, out)
    for o in request.options:
        at = f"options.{o.option_id}"
        _source(f"{at}.area.source", o.area.source, out)
        if o.loan is not None:
            _source(f"{at}.loan.source", o.loan.source, out)
        for name, value in (
            ("saleable_yield_kg_per_ha", o.saleable_yield_kg_per_ha),
            ("sale_price_paise_per_kg", o.sale_price_paise_per_kg),
            *((f"costs.{c.line_id}", c.amount_paise) for c in o.costs),
        ):
            if isinstance(value, Estimate):
                _source(f"{at}.{name}.source", value.source, out)
        price = o.sale_price_paise_per_kg
        if isinstance(price, ForecastPrice) and price.forecast.sale_on != o.sale_on:
            out.append(
                TrustProblem(
                    f"{at}.sale_price_paise_per_kg.forecast.sale_on",
                    "FORECAST_DATE_MISMATCH",
                    "The forecast sale date must be the option's sale date",
                )
            )
        for s in o.subsidies:
            if s.status == "SANCTIONED_VERIFIED":
                out.append(
                    TrustProblem(
                        f"{at}.subsidies.{s.subsidy_id}.status",
                        "SERVER_RESOLVED_ONLY",
                        "A sanction is verified by the server; state it as CLAIMED_UNVERIFIED",
                    )
                )
        if o.calendar_violation is not None:
            out.append(
                TrustProblem(
                    f"{at}.calendar_violation",
                    "SERVER_RESOLVED_ONLY",
                    "Calendar admissibility is set by the reviewed crop calendar",
                )
            )
    return out


def submission_sha256(farm: UUID, consent: UUID, submission: Submission) -> str:
    """What an Idempotency-Key is bound to: the farm, consent and the submission as parsed."""
    return canonical_hash(
        dict(farm_id=str(farm), consent_id=str(consent), **submission.model_dump(mode="json"))
    )


def is_replay(prior: StoredRun, sha256: str, actor: UUID) -> bool:
    """Same key: the same member with the same submission replays; anything else is a 409."""
    return prior.submission_sha256 == sha256 and prior.actor_id == actor


async def resolve_request(
    db: AsyncSession, submitted: SubmittedRequest, resolver: ForecastResolver, now: datetime
) -> ScenarioRequest:
    """The engine request with each forecast reference replaced by what the server resolved."""
    options = []
    for o in submitted.options:
        doc = o.model_dump(mode="json")
        price = o.sale_price_paise_per_kg
        if isinstance(price, ForecastPrice):
            got = await resolver(db, price.forecast, now)
            if isinstance(got, Estimate) and got.source.provenance != "FORECAST":
                got = Unavailable(reason="FORECAST_RESOLUTION_INVALID")
            doc["sale_price_paise_per_kg"] = got.model_dump(mode="json")
        options.append(doc)
    body = submitted.model_dump(mode="json") | {"options": options}
    return ScenarioRequest.model_validate_json(canonical_json(body))


def derived_seed(request_sha256: str) -> int:
    digest = hashlib.sha256(f"{SEED_POLICY}|{request_sha256}".encode()).digest()
    return int.from_bytes(digest[:8], "big") >> 1


def settle(
    request: ScenarioRequest, submitted: SubmittedSettings
) -> tuple[str, SimulationSettings, SeedSource]:
    """The request hash, the settings to run with, and where their seed came from."""
    sha = canonical_hash(request.model_dump(mode="json"))
    source: SeedSource = "CLIENT" if submitted.seed is not None else "DERIVED_FROM_REQUEST_SHA256"
    seed = submitted.seed if submitted.seed is not None else derived_seed(sha)
    doc = submitted.model_dump(mode="json") | {"seed": seed}
    return sha, SimulationSettings.model_validate_json(canonical_json(doc)), source


def outcome(result: ScenarioComparison) -> Outcome:
    return "TIMED_OUT" if result.monte_carlo.status == "TIMEOUT" else "SUCCEEDED"


_UNFINISHED: dict[str, RunStatus] = {
    "QUEUED": "QUEUED",
    "RUNNING": "RUNNING",
    "FAILED": "FAILED",
    "CANCELLED": "CANCELLED",
}


def run_status(run: StoredRun) -> RunStatus:
    """The job's state; a succeeded job reports its stored outcome (SUCCEEDED or TIMED_OUT)."""
    if run.job_status == "SUCCEEDED" and run.outcome is not None and run.result is not None:
        return run.outcome
    if run.job_status in _UNFINISHED and run.result is None:
        return _UNFINISHED[run.job_status]
    raise scenario_run_store.StoredRunCorrupt("Run result and job state disagree")


Transaction = Callable[[], AbstractAsyncContextManager[AsyncSession]]
Compute = Callable[[ScenarioRequest, SimulationSettings], ScenarioComparison]


def _observe(task: "asyncio.Task[ScenarioComparison]") -> None:
    if not task.cancelled():
        task.exception()  # a run abandoned after losing its lease; its outcome is discarded


async def run_next(
    transaction: Transaction,
    trace: str,
    *,
    compute: Compute = compare_scenarios,
    heartbeat_seconds: float = HEARTBEAT_SECONDS,
) -> UUID | None:
    """Run one due scenario job of the member bound by `transaction`; the job id, or None."""
    async with transaction() as db:
        claimed = await jobs.claim(db, trace, kind=KIND)
        if claimed is None:
            return None
        job, attempt = claimed
        try:
            run = await scenario_run_store.for_job(db, job)
        except scenario_run_store.StoredRunCorrupt:
            run = None
    if run is None:  # hidden (consent lapsed) or corrupt: fails via the retry limit
        async with transaction() as db:
            await jobs.finish(db, job, attempt, trace, retryable=True)
        return job
    task = asyncio.create_task(asyncio.to_thread(compute, run.request, run.settings))
    while not task.done():
        await asyncio.wait({task}, timeout=heartbeat_seconds)
        if task.done():
            break
        async with transaction() as db:
            alive = await jobs.heartbeat(db, job, attempt)
        if not alive:  # another worker has reclaimed the job
            task.add_done_callback(_observe)
            return job
    try:
        result = task.result()
    except Exception:  # an engine crash is retried by the job mechanism, never stored
        async with transaction() as db:
            await jobs.finish(db, job, attempt, trace, retryable=True)
        return job
    async with transaction() as db:
        if await jobs.finish(db, job, attempt, trace) and await jobs.status(db, job) == "SUCCEEDED":
            await scenario_run_store.record_result(db, run.run_id, result, outcome(result))
    return job
