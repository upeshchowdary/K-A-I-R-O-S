"""F03 need inputs: season input plans (four-eyes) and farm stock counts.

- `POST /seasons/{id}/input-plan/proposals`: the farm owner proposes the season's inputs under a
  consent that shares area and crop (the reviewer sees crop, area and the lines, nothing else).
- `POST /seasons/{id}/input-plan/reviews`: an agronomist reviewer who is not the proposer approves
  or rejects exactly the latest proposal. Revoking the consent hides the plan from reviewers.
- `GET /seasons/{id}/input-plan`, `GET /input-plans/pending`: owner or reviewer reads.
- `POST /farms/{id}/stock-counts`: the farm owner states on hand, on order and applied so far.
Every POST needs an `Idempotency-Key`: a retry replays (200), another request under the key is 409.
"""

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Response
from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.application.farm_ledger import RECORDS
from farmmargin.application.input_plan import (
    PlanDocument,
    PlanProposalIn,
    PlanRejected,
    StockCount,
    StockCountIn,
    build_count,
    build_plan,
)
from farmmargin.application.reference_review import build_catalog
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError
from farmmargin.domain.farm import ConsentGuard
from farmmargin.domain.farm.twin import FarmSnapshot
from farmmargin.domain.procurement import ProductCatalog
from farmmargin.infrastructure import farm_store, input_plan_store, reference_store
from farmmargin.infrastructure.consent import permits_processing

router = APIRouter(prefix="/api/v1", tags=["input-plans"])
BODY_LIMIT = 16_384


def _bounded(v: dict[str, Any]) -> dict[str, Any]:
    try:
        size = len(canonical_json(v))
    except (TypeError, ValueError):
        raise ValueError("Must be canonical JSON without floats") from None
    if size > BODY_LIMIT:
        raise ValueError("Too large")
    return v


BoundedJson = Annotated[dict[str, Any], AfterValidator(_bounded)]


class PlanProposalBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent_id: UUID
    expected_revision: int = Field(ge=0)  # latest revision the farmer saw; 0 for the first
    plan: BoundedJson  # PlanProposalIn as JSON (decimals as strings)


class PlanReviewBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1)
    decision: Literal["APPROVE", "REJECT"]
    reason: str | None = Field(default=None, min_length=1, max_length=500)


class StockCountBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent_id: UUID
    count: BoundedJson  # StockCountIn as JSON


class PlanRevisionOut(BaseModel):
    revision_id: UUID
    farm_id: UUID
    season_id: UUID
    revision: int
    action: str
    document: PlanDocument
    reason: str | None
    recorded_at: datetime


class InputPlanOut(BaseModel):
    season_id: UUID
    live: PlanRevisionOut | None  # latest approval; a pending proposal does not replace it
    revisions: list[PlanRevisionOut]


class StockCountOut(BaseModel):
    farm_id: UUID
    count: StockCount


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def _integrity() -> AppError:
    return AppError(
        code="REFERENCE_INTEGRITY", message="Stored record failed integrity check", status_code=500
    )


def _rejected(exc: PlanRejected) -> AppError:
    return AppError(code=exc.code, message=str(exc), status_code=422)


def _invalid(code: str, exc: Exception) -> AppError:
    return AppError(code=code, message=str(exc)[:300], status_code=422)


def _idempotency_conflict() -> AppError:
    return AppError(
        code="IDEMPOTENCY_CONFLICT",
        message="Idempotency-Key reused with a different request",
        status_code=409,
    )


def _rev_out(r: input_plan_store.PlanRevision) -> PlanRevisionOut:
    return PlanRevisionOut(
        revision_id=r.revision_id,
        farm_id=r.farm_id,
        season_id=r.season_id,
        revision=r.revision,
        action=r.action,
        document=r.document,
        reason=r.reason,
        recorded_at=r.recorded_at,
    )


async def _consented(ctx: Context, consent: UUID, farm: UUID, fields: frozenset[str]) -> None:
    for purpose in sorted(RECORDS):
        if await permits_processing(
            ctx.db, consent_id=consent, farm_id=farm, purpose=purpose, fields=fields, version=1
        ):
            return
    raise AppError(
        code="CONSENT_REQUIRED", message="Active consent for this data required", status_code=403
    )


async def _owned_season(ctx: Context, season: UUID) -> tuple[UUID, str]:
    farm = await farm_store.season_farm(ctx.db, season)
    name = None if farm is None else await farm_store.owned_farm_name(ctx.db, farm, lock=False)
    if farm is None or name is None:
        raise _missing()
    return farm, name


async def _catalog(ctx: Context) -> ProductCatalog:
    try:
        return build_catalog(await reference_store.load(ctx.db, "CATALOG_PRODUCT"))
    except reference_store.StoredReferenceCorrupt:
        raise _integrity() from None


async def _snapshot(ctx: Context, farm: UUID, name: str) -> FarmSnapshot:
    try:
        twin = await farm_store.load_twin(
            ctx.db, ctx.member.tenant_id, farm, name, ConsentGuard(granted_purposes=frozenset())
        )
    except farm_store.StoredLogCorrupt:
        raise AppError(
            code="LEDGER_INTEGRITY", message="Farm log failed integrity check", status_code=500
        ) from None
    return twin.snapshot(tenant_id=twin.tenant_id)


def _stale() -> AppError:
    return AppError(
        code="STALE_PLAN",
        message="The plan changed since it was read; reload and retry",
        status_code=409,
    )


async def _replay(
    ctx: Context, key: str, request_sha: str, response: Response
) -> PlanRevisionOut | None:
    try:
        prior = await input_plan_store.plan_by_idempotency(ctx.db, key)
    except input_plan_store.StoredPlanCorrupt:
        raise _integrity() from None
    if prior is None:
        return None
    if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
        raise _idempotency_conflict()
    response.status_code = 200
    return _rev_out(prior)


async def _latest(ctx: Context, season: UUID) -> input_plan_store.PlanRevision | None:
    try:
        rows = await input_plan_store.revisions(ctx.db, season, limit=1)
    except input_plan_store.StoredPlanCorrupt:
        raise _integrity() from None
    return rows[0] if rows else None


@router.post("/seasons/{season_id}/input-plan/proposals", status_code=201)
async def propose_input_plan(
    season_id: UUID,
    body: PlanProposalBody,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> PlanRevisionOut:
    if ctx.member.role != "farmer":
        raise denied()
    try:
        proposal = PlanProposalIn.model_validate_json(canonical_json(body.plan))
    except ValueError as exc:
        raise _invalid("INVALID_INPUT_PLAN", exc) from None
    farm, name = await _owned_season(ctx, season_id)
    await _consented(ctx, body.consent_id, farm, frozenset({"area", "crop"}))
    key = str(idempotency_key)
    request_sha = canonical_hash({"season_id": str(season_id), **body.model_dump(mode="json")})
    if (replayed := await _replay(ctx, key, request_sha, response)) is not None:
        return replayed
    await input_plan_store.lock_season(ctx.db, season_id)
    latest = await _latest(ctx, season_id)
    if body.expected_revision != (latest.revision if latest else 0):
        raise _stale()
    try:
        document = build_plan(
            proposal, await _snapshot(ctx, farm, name), str(season_id), await _catalog(ctx)
        )
    except PlanRejected as exc:
        raise _rejected(exc) from None
    rev = input_plan_store.PlanRevision(
        revision_id=uuid4(),
        farm_id=farm,
        season_id=season_id,
        revision=body.expected_revision + 1,
        action="PROPOSE",
        document=document,
        reason=None,
        consent_id=body.consent_id,
        actor_id=ctx.member.membership_id,
        request_sha256=request_sha,
        recorded_at=clock.now_utc(),
    )
    await input_plan_store.insert_revision(
        ctx.db, tenant=ctx.member.tenant_id, rev=rev, reviews=None, idempotency_key=key
    )
    out = _rev_out(rev)
    await ctx.audit("INPUT_PLAN_PROPOSED", out)
    return out


@router.post("/seasons/{season_id}/input-plan/reviews", status_code=201)
async def review_input_plan(
    season_id: UUID,
    body: PlanReviewBody,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> PlanRevisionOut:
    if ctx.member.role != "agronomist_reviewer":
        raise denied()
    if (body.decision == "REJECT") != (body.reason is not None):
        raise AppError(
            code="INVALID_REVIEW",
            message="A rejection needs a reason; an approval takes none",
            status_code=422,
        )
    key = str(idempotency_key)
    request_sha = canonical_hash({"season_id": str(season_id), **body.model_dump(mode="json")})
    if (replayed := await _replay(ctx, key, request_sha, response)) is not None:
        return replayed
    await input_plan_store.lock_season(ctx.db, season_id)
    latest = await _latest(ctx, season_id)  # invisible once the farmer revokes the consent
    if latest is None:
        raise _missing()
    if latest.revision != body.revision or latest.action != "PROPOSE":
        raise _stale()
    if await input_plan_store.same_person(ctx.db, ctx.member.membership_id, latest.actor_id):
        raise AppError(
            code="SELF_REVIEW", message="A plan needs a second person to review", status_code=403
        )
    if body.decision == "APPROVE":
        catalog = await _catalog(ctx)
        gone = [
            line.product_id for line in latest.document.lines if not catalog.get(line.product_id)
        ]
        if gone:  # retired or withdrawn since the proposal: the farmer must propose again
            raise AppError(
                code="PRODUCT_NOT_LIVE",
                message=f"No longer in the approved catalog: {', '.join(gone)}",
                status_code=409,
            )
    rev = input_plan_store.PlanRevision(
        revision_id=uuid4(),
        farm_id=latest.farm_id,
        season_id=season_id,
        revision=latest.revision + 1,
        action=body.decision,
        document=latest.document,  # copied: the reviewer cannot change the quantities
        reason=body.reason,
        consent_id=latest.consent_id,
        actor_id=ctx.member.membership_id,
        request_sha256=request_sha,
        recorded_at=clock.now_utc(),
    )
    await input_plan_store.insert_revision(
        ctx.db, tenant=ctx.member.tenant_id, rev=rev, reviews=latest.revision, idempotency_key=key
    )
    out = _rev_out(rev)
    await ctx.audit(f"INPUT_PLAN_{body.decision}D", out)
    return out


@router.get("/seasons/{season_id}/input-plan")
async def get_input_plan(season_id: UUID, ctx: Authorized) -> InputPlanOut:
    if ctx.member.role not in ("farmer", "agronomist_reviewer"):
        raise denied()
    try:
        rows = await input_plan_store.revisions(ctx.db, season_id)
        live = await input_plan_store.latest_approval(ctx.db, season_id)
    except input_plan_store.StoredPlanCorrupt:
        raise _integrity() from None
    if not rows:  # another farmer's season, or a reviewer without an active consent
        if ctx.member.role == "farmer":
            await _owned_season(ctx, season_id)
        else:
            raise _missing()
    return InputPlanOut(
        season_id=season_id,
        live=None if live is None else _rev_out(live),
        revisions=[_rev_out(r) for r in rows],
    )


@router.get("/input-plans/pending")
async def pending_input_plans(ctx: Authorized) -> list[PlanRevisionOut]:
    if ctx.member.role != "agronomist_reviewer":
        raise denied()
    try:
        return [_rev_out(r) for r in await input_plan_store.pending(ctx.db)]
    except input_plan_store.StoredPlanCorrupt:
        raise _integrity() from None


@router.post("/farms/{farm_id}/stock-counts", status_code=201)
async def record_stock_count(
    farm_id: UUID,
    body: StockCountBody,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> StockCountOut:
    if ctx.member.role != "farmer":
        raise denied()
    try:
        stated = StockCountIn.model_validate_json(canonical_json(body.count))
    except ValueError as exc:
        raise _invalid("INVALID_STOCK_COUNT", exc) from None
    name = await farm_store.owned_farm_name(ctx.db, farm_id, lock=False)
    if name is None:
        raise _missing()
    await _consented(ctx, body.consent_id, farm_id, frozenset({"crop"}))
    key = str(idempotency_key)
    request_sha = canonical_hash({"farm_id": str(farm_id), **body.model_dump(mode="json")})
    try:
        prior = await input_plan_store.count_by_idempotency(ctx.db, key)
    except input_plan_store.StoredPlanCorrupt:
        raise _integrity() from None
    if prior is not None:
        if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
            raise _idempotency_conflict()
        response.status_code = 200
        return StockCountOut(farm_id=prior.farm_id, count=prior.count)
    try:
        count = build_count(
            stated,
            await _snapshot(ctx, farm_id, name),
            await _catalog(ctx),
            str(uuid4()),
            clock.now_utc(),
        )
    except PlanRejected as exc:
        raise _rejected(exc) from None
    await input_plan_store.insert_count(
        ctx.db,
        tenant=ctx.member.tenant_id,
        farm=farm_id,
        count=count,
        consent_id=body.consent_id,
        actor=ctx.member.membership_id,
        request_sha256=request_sha,
        idempotency_key=key,
    )
    out = StockCountOut(farm_id=farm_id, count=count)
    await ctx.audit("STOCK_COUNTED", out)
    return out
