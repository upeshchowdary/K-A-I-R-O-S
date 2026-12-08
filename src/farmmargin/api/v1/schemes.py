"""F11 government scheme discovery and rule-based screening (advisory; the authority decides).

- `GET /schemes?state=IN-AP&language=te`: schemes with a reviewed, published rule version for
  today (IST), with the official source clauses, link and the rule in the farmer's language.
- `POST /schemes/{scheme_id}/eligibility-checks`: the farm owner states facts under an active
  `scheme_eligibility` consent; the screening is frozen with only the facts the rule reads.
- `GET /eligibility-checks/{id}`: the owner reads it back, with whether the rule behind it still
  holds (an amendment, withdrawal or lapsed review means screen again).
Every POST needs an `Idempotency-Key`: a retry replays (200), another request under the key is 409.
Nothing is submitted to any government system and no benefit amount is promised.
"""

from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Path, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.application.reference_review import build_scheme_registry
from farmmargin.application.schemes import (
    STATE_CODE,
    Language,
    SchemeSummary,
    ScreeningRecord,
    ScreeningRejected,
    StatedFact,
    catalogue,
    farmer_facts,
    rule_still_current,
    screen,
)
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_hash
from farmmargin.core.errors import AppError
from farmmargin.domain.schemes import SchemeRegistry
from farmmargin.infrastructure import eligibility_store, farm_store, reference_store
from farmmargin.infrastructure.consent import permits_processing

router = APIRouter(prefix="/api/v1", tags=["schemes"])


class ScreeningIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    farm_id: UUID
    consent_id: UUID
    language: Language = "en"
    facts: list[StatedFact] = Field(max_length=32)


class ScreeningOut(BaseModel):
    farm_id: UUID
    record: ScreeningRecord
    rule_still_current: bool


def _integrity() -> AppError:
    return AppError(
        code="REFERENCE_INTEGRITY", message="Stored record failed integrity check", status_code=500
    )


async def _registry(ctx: Context) -> SchemeRegistry:
    try:
        return build_scheme_registry(await reference_store.load(ctx.db, "SCHEME_RULE"))
    except (reference_store.StoredReferenceCorrupt, ValueError, KeyError):
        raise _integrity() from None


@router.get("/schemes")
async def list_schemes(
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    state: Annotated[str | None, Query(pattern=STATE_CODE.pattern)] = None,
    language: Language = "en",
) -> list[SchemeSummary]:
    return catalogue(await _registry(ctx), state=state, language=language, now=clock.now_utc())


@router.post("/schemes/{scheme_id}/eligibility-checks", status_code=201)
async def check_scheme(
    scheme_id: Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9-]{1,63}$")],
    body: ScreeningIn,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> ScreeningOut:
    if ctx.member.role != "farmer":
        raise denied()
    now = clock.now_utc()
    key = str(idempotency_key)
    request_sha = canonical_hash({"scheme_id": scheme_id, "body": body.model_dump(mode="json")})
    if await farm_store.owned_farm_name(ctx.db, body.farm_id, lock=False) is None:
        raise AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)
    if not await permits_processing(
        ctx.db,
        consent_id=body.consent_id,
        farm_id=body.farm_id,
        purpose="scheme_eligibility",
        fields={"eligibility_facts"},
        version=1,
    ):
        raise AppError(
            code="CONSENT_REQUIRED",
            message="Active consent for this data required",
            status_code=403,
        )
    try:
        prior = await eligibility_store.by_idempotency(ctx.db, key)
    except eligibility_store.StoredScreeningCorrupt:
        raise _integrity() from None
    registry = await _registry(ctx)
    if prior is not None:
        if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
            raise AppError(
                code="IDEMPOTENCY_CONFLICT",
                message="Idempotency-Key reused with a different request",
                status_code=409,
            )
        response.status_code = 200
        return ScreeningOut(
            farm_id=prior.farm_id,
            record=prior.record,
            rule_still_current=rule_still_current(registry, prior.record, now),
        )
    try:
        record = screen(
            registry,
            tenant_id=str(ctx.member.tenant_id),
            scheme_id=scheme_id,
            facts=farmer_facts(body.facts, now),
            language=body.language,
            check_id=str(uuid4()),
            now=now,
        )
    except ScreeningRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=exc.status) from None
    await eligibility_store.insert(
        ctx.db,
        tenant=ctx.member.tenant_id,
        farm=body.farm_id,
        consent_id=body.consent_id,
        record=record,
        actor=ctx.member.membership_id,
        request_sha256=request_sha,
        idempotency_key=key,
    )
    out = ScreeningOut(farm_id=body.farm_id, record=record, rule_still_current=True)
    await ctx.audit("SCHEME_SCREENED", out)
    return out


@router.get("/eligibility-checks/{check_id}")
async def get_screening(
    check_id: UUID, ctx: Authorized, clock: Annotated[Clock, Depends(get_clock)]
) -> ScreeningOut:
    if ctx.member.role != "farmer":
        raise denied()
    try:
        stored = await eligibility_store.get(ctx.db, check_id)
    except eligibility_store.StoredScreeningCorrupt:
        raise _integrity() from None
    if stored is None:  # another farmer's screening is invisible (RLS)
        raise AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)
    return ScreeningOut(
        farm_id=stored.farm_id,
        record=stored.record,
        rule_still_current=rule_still_current(await _registry(ctx), stored.record, clock.now_utc()),
    )
