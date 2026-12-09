"""F02 scenario simulator runs (durable `fm.jobs` job of kind 'scenario-run').

- `POST /farms/{farm_id}/scenario-runs` (`Idempotency-Key`): body `{consent_id, request, settings}`
  where `request` is a `ScenarioRequest` (at most 6 options) and `settings` a `SimulationSettings`
  whose `seed` may be omitted (then derived from the stored request's SHA-256). The consent must
  be the farm's active `margin_analysis` consent covering area, crop, expenses and sales. Client
  inputs follow the trust rule in `application.scenario_runs` (422 `UNTRUSTED_INPUT` otherwise);
  a sale price may name a forecast that the server resolves now and stores. 202 with the queued
  run. The same key with the same body returns the same run; with a different body, 409.
- `GET /scenario-runs/{run_id}`: status (QUEUED, RUNNING, SUCCEEDED, TIMED_OUT, FAILED,
  CANCELLED), the stored request and settings, and the `ScenarioComparison` once finished.
Farmer only, own farm and own run: another farm's or tenant's run is 404, as is a run whose
consent has lapsed. Decimals are strings; floats are refused.
"""

from datetime import datetime
from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Response
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, ValidationError

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.application.farm_ledger import MARGIN_FIELDS
from farmmargin.application.market_evidence import EvidenceUnavailable
from farmmargin.application.scenario_runs import (
    KIND,
    ForecastResolver,
    RunStatus,
    Submission,
    is_replay,
    resolve_baseline_forecast,
    resolve_request,
    run_status,
    settle,
    submission_sha256,
    trust_problems,
)
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_json
from farmmargin.core.errors import AppError, FieldErrorDetail
from farmmargin.domain.scenarios import ScenarioComparison, ScenarioRequest, SimulationSettings
from farmmargin.infrastructure import farm_store, jobs, scenario_run_store
from farmmargin.infrastructure.consent import permits_processing
from farmmargin.infrastructure.scenario_run_store import SeedSource, StoredRun, StoredRunCorrupt

router = APIRouter(tags=["scenario-runs"])  # mounted under /api/v1 by api.v1.router
BODY_LIMIT = 65_536


def _bounded(v: dict[str, Any]) -> dict[str, Any]:
    try:
        size = len(canonical_json(v))
    except (TypeError, ValueError):
        raise ValueError("Must be canonical JSON without floats") from None
    if size > BODY_LIMIT:
        raise ValueError("Too large")
    return v


Bounded = Annotated[dict[str, Any], AfterValidator(_bounded)]


class RunBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent_id: UUID
    request: Bounded
    settings: Bounded = Field(default_factory=dict)


class ScenarioRunOut(BaseModel):
    run_id: UUID
    farm_id: UUID
    job_id: UUID
    status: RunStatus
    created_at: datetime
    finished_at: datetime | None
    request_sha256: str
    seed_source: SeedSource
    request: ScenarioRequest
    settings: SimulationSettings
    result: ScenarioComparison | None


def forecast_resolver() -> ForecastResolver:
    """The server's forecast resolver for submitted price references."""
    return resolve_baseline_forecast


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def _integrity() -> AppError:
    return AppError(
        code="REFERENCE_INTEGRITY", message="Stored record failed integrity check", status_code=500
    )


def _out(run: StoredRun) -> ScenarioRunOut:
    try:
        status = run_status(run)
    except StoredRunCorrupt:
        raise _integrity() from None
    return ScenarioRunOut(
        run_id=run.run_id,
        farm_id=run.farm_id,
        job_id=run.job_id,
        status=status,
        created_at=run.created_at,
        finished_at=run.finished_at,
        request_sha256=run.request_sha256,
        seed_source=run.seed_source,
        request=run.request,
        settings=run.settings,
        result=run.result,
    )


def _parse(body: RunBody) -> Submission:
    try:
        submission = Submission.model_validate_json(
            canonical_json(dict(request=body.request, settings=body.settings))
        )
    except ValidationError as exc:
        details = [
            FieldErrorDetail(
                field=(".".join(str(p) for p in e["loc"]) or "request")[:128],
                code=str(e["type"])[:64],
                message=str(e["msg"])[:256],
            )
            for e in exc.errors(include_input=False)[:20]
        ]
        raise AppError(
            code="INVALID_SCENARIO",
            message="Scenario request is invalid",
            status_code=422,
            field_errors=details,
        ) from None
    if problems := trust_problems(submission.request):
        raise AppError(
            code="UNTRUSTED_INPUT",
            message="Only farmer-approved assumptions may be stated; evidence is server-resolved",
            status_code=422,
            field_errors=[
                FieldErrorDetail(field=p.field[:128], code=p.code, message=p.message)
                for p in problems[:20]
            ],
        )
    return submission


async def _get(ctx: Context, run_id: UUID) -> StoredRun | None:
    try:
        return await scenario_run_store.get(ctx.db, run_id)
    except StoredRunCorrupt:
        raise _integrity() from None


@router.post("/farms/{farm_id}/scenario-runs", status_code=202)
async def submit_run(
    farm_id: UUID,
    body: RunBody,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    resolver: Annotated[ForecastResolver, Depends(forecast_resolver)],
) -> ScenarioRunOut:
    if ctx.member.role != "farmer":
        raise denied()
    submission = _parse(body)
    if await farm_store.owned_farm_name(ctx.db, farm_id, lock=False) is None:
        raise _missing()
    if not await permits_processing(
        ctx.db,
        consent_id=body.consent_id,
        farm_id=farm_id,
        purpose="margin_analysis",
        fields=MARGIN_FIELDS,
        version=1,
    ):
        raise AppError(
            code="CONSENT_REQUIRED",
            message="Active consent for this data required",
            status_code=403,
        )
    await scenario_run_store.lock(ctx.db, farm_id)
    key = str(idempotency_key)
    sha = submission_sha256(farm_id, body.consent_id, submission)
    try:
        prior = await scenario_run_store.by_idempotency(ctx.db, key)
    except StoredRunCorrupt:
        raise _integrity() from None
    if prior is not None:
        if not is_replay(prior, sha, ctx.member.membership_id):
            raise AppError(
                code="IDEMPOTENCY_CONFLICT",
                message="Idempotency-Key reused with a different request",
                status_code=409,
            )
        return _out(prior)
    try:
        request = await resolve_request(ctx.db, submission.request, resolver, clock.now_utc())
    except EvidenceUnavailable as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=exc.status) from None
    request_sha, settings, seed_source = settle(request, submission.settings)
    job = await jobs.enqueue(
        ctx.db,
        ctx.member.tenant_id,
        ctx.member.membership_id,
        body.consent_id,
        idempotency_key,
        ctx.trace_id,
        kind=KIND,
    )
    run_id = uuid4()
    await scenario_run_store.insert_run(
        ctx.db,
        tenant=ctx.member.tenant_id,
        actor=ctx.member.membership_id,
        run_id=run_id,
        farm=farm_id,
        consent_id=body.consent_id,
        job_id=job,
        idempotency_key=key,
        submission_sha256=sha,
        request=request,
        request_sha256=request_sha,
        settings=settings,
        seed_source=seed_source,
    )
    stored = await _get(ctx, run_id)
    if stored is None:
        raise _integrity()
    out = _out(stored)
    await ctx.audit("SCENARIO_RUN_SUBMITTED", out)
    return out


@router.get("/scenario-runs/{run_id}")
async def get_run(run_id: UUID, ctx: Authorized, response: Response) -> ScenarioRunOut:
    response.headers["Cache-Control"] = "private, no-store"
    if ctx.member.role != "farmer":
        raise denied()
    stored = await _get(ctx, run_id)
    if stored is None:  # another farm's or member's run, or its consent lapsed (RLS)
        raise _missing()
    return _out(stored)
