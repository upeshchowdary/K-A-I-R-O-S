"""Restricted model registry (`/admin/models/...`, P05): register a model card, submit it for review,
review it (promote, reject, retire), read a scope's champion.

Operators and agronomist reviewers register and submit; only an agronomist reviewer who is a
different person from the registrant and submitter promotes. Nothing is promoted automatically.
Every write needs an `Idempotency-Key`: the same request replays the stored row (200), a different
request under the same key is a 409. Rules are in `intelligence/ml/registry`; the database trigger
checks them again.
"""

from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError, field_validator

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError
from farmmargin.infrastructure import model_registry_store as store
from farmmargin.intelligence.ml.registry import (
    RESULT,
    EntryKey,
    ModelCard,
    ModelTarget,
    RegistryRejected,
    State,
)

router = APIRouter(prefix="/api/v1/admin/models", tags=["model-registry"])
AUTHOR_ROLES = frozenset({"operator", "agronomist_reviewer"})
REVIEWER_ROLES = frozenset({"agronomist_reviewer"})
CARD_LIMIT = 65_536
Slug = Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9._-]{0,63}$")]


class ModelCardIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    card: dict[str, Any]

    @field_validator("card")
    @classmethod
    def bounded(cls, v: dict[str, Any]) -> dict[str, Any]:
        try:
            size = len(canonical_json(v))
        except (TypeError, ValueError):
            raise ValueError(
                "Card must be canonical JSON; decimals as strings, no floats"
            ) from None
        if size > CARD_LIMIT:
            raise ValueError("Card too large")
        return v


class ModelSubmitIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model_id: Slug
    version: Slug


class ModelReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model_id: Slug
    version: Slug
    action: Literal["PROMOTE", "REJECT", "RETIRE"]
    review_valid_until: AwareDatetime | None = None
    reason: str | None = Field(default=None, min_length=1, max_length=500)


class RegistryOut(BaseModel):
    model_id: str
    version: str
    target: str
    series_scope: str
    card_sha256: str
    action: Literal["REGISTER", "SUBMIT", "PROMOTE", "REJECT", "RETIRE"]
    state: State  # the state this write put the model version in
    scope_seq: int | None
    replaced: EntryKey | None  # PROMOTE: the champion it retired
    review_valid_until: AwareDatetime | None
    recorded_at: AwareDatetime
    created: bool


class ChampionOut(BaseModel):
    target: ModelTarget
    series_scope: str
    status: Literal["ACTIVE", "REVIEW_EXPIRED", "NONE"]
    serve: bool  # False: use the documented baseline, never a guess
    model_id: str | None
    version: str | None
    card_sha256: str | None
    promoted_at: AwareDatetime | None
    review_valid_until: AwareDatetime | None


def _integrity() -> AppError:
    return AppError(
        code="REGISTRY_INTEGRITY", message="Model registry failed integrity check", status_code=500
    )


async def _write(
    ctx: Context, clock: Clock, idempotency_key: UUID, body: BaseModel, response: Response
) -> RegistryOut:
    review = isinstance(body, ModelReviewIn)
    if ctx.member.role not in (REVIEWER_ROLES if review else AUTHOR_ROLES):
        raise denied()
    key = str(idempotency_key)
    request_sha = canonical_hash(
        {"kind": type(body).__name__, "body": body.model_dump(mode="json")}
    )
    await store.lock(ctx.db, ctx.member.tenant_id)
    prior = await store.by_idempotency(ctx.db, key)
    if prior is not None:
        if (
            prior.request_sha256 != request_sha
            or prior.actor_membership_id != ctx.member.membership_id
        ):
            raise AppError(
                code="IDEMPOTENCY_CONFLICT",
                message="Idempotency-Key reused with a different request",
                status_code=409,
            )
        response.status_code = 200
        return RegistryOut(
            **prior.key.model_dump(),
            target=prior.target,
            series_scope=prior.series_scope,
            card_sha256=prior.card_sha256,
            action=prior.action,
            state=RESULT[prior.action],
            scope_seq=prior.scope_seq,
            replaced=prior.replaces,
            review_valid_until=prior.review_valid_until,
            recorded_at=prior.recorded_at,
            created=False,
        )
    try:
        loaded = await store.load(ctx.db)
    except store.StoredRegistryCorrupt:
        raise _integrity() from None
    actor = await store.person(ctx.db, ctx.member.membership_id)
    now = clock.now_utc()
    try:
        if isinstance(body, ModelCardIn):
            try:
                card = ModelCard.model_validate_json(canonical_json(body.card))
            except ValidationError as exc:
                raise RegistryRejected("INVALID_MODEL_CARD", str(exc)) from None
            entry = loaded.registry.register(card, actor=actor, at=now)
            await store.insert_card(
                ctx.db, ctx.member.tenant_id, ctx.member.membership_id, entry, key, request_sha
            )
            out = RegistryOut(
                **entry.key.model_dump(),
                target=card.target,
                series_scope=card.series_scope,
                card_sha256=entry.card_sha256,
                action="REGISTER",
                state="REGISTERED",
                scope_seq=None,
                replaced=None,
                review_valid_until=None,
                recorded_at=now,
                created=True,
            )
        else:
            assert isinstance(body, (ModelSubmitIn, ModelReviewIn))
            ek = EntryKey(model_id=body.model_id, version=body.version)
            if isinstance(body, ModelReviewIn):
                ev = loaded.registry.decide(
                    ek,
                    body.action,
                    actor=actor,
                    at=now,
                    review_valid_until=body.review_valid_until,
                    reason=body.reason,
                )
            else:
                ev = loaded.registry.decide(ek, "SUBMIT", actor=actor, at=now)
            await store.insert_event(
                ctx.db,
                ctx.member.tenant_id,
                ctx.member.membership_id,
                loaded.ids,
                ev,
                key,
                request_sha,
            )
            out = RegistryOut(
                **ek.model_dump(),
                target=ev.target,
                series_scope=ev.series_scope,
                card_sha256=loaded.registry.entry(ek).card_sha256,
                action=ev.action,
                state=RESULT[ev.action],
                scope_seq=ev.scope_seq,
                replaced=ev.replaces,
                review_valid_until=ev.review_valid_until,
                recorded_at=now,
                created=True,
            )
    except RegistryRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=exc.status) from None
    await ctx.audit("MODEL_REGISTRY_APPENDED", out)
    return out


IdemKey = Annotated[UUID, Header()]
Now = Annotated[Clock, Depends(get_clock)]


@router.post("/cards", status_code=201)
async def register_card(
    body: ModelCardIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RegistryOut:
    return await _write(ctx, clock, idempotency_key, body, response)


@router.post("/submissions", status_code=201)
async def submit_candidate(
    body: ModelSubmitIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RegistryOut:
    return await _write(ctx, clock, idempotency_key, body, response)


@router.post("/reviews", status_code=201)
async def review_model(
    body: ModelReviewIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RegistryOut:
    return await _write(ctx, clock, idempotency_key, body, response)


@router.get("/champion")
async def read_champion(
    ctx: Authorized,
    clock: Now,
    target: ModelTarget,
    series_scope: Annotated[str, Query(min_length=1, max_length=256)],
) -> ChampionOut:
    if ctx.member.role not in AUTHOR_ROLES:
        raise denied()
    try:
        loaded = await store.load(ctx.db)
    except store.StoredRegistryCorrupt:
        raise _integrity() from None
    champ = loaded.registry.champion(target, series_scope, clock.now_utc())
    if champ is None:
        return ChampionOut(
            target=target,
            series_scope=series_scope,
            status="NONE",
            serve=False,
            model_id=None,
            version=None,
            card_sha256=None,
            promoted_at=None,
            review_valid_until=None,
        )
    return ChampionOut(
        target=target,
        series_scope=series_scope,
        status=champ.status,
        serve=champ.status == "ACTIVE",
        model_id=champ.entry.card.model_id,
        version=champ.entry.card.version,
        card_sha256=champ.entry.card_sha256,
        promoted_at=champ.promoted_at,
        review_valid_until=champ.review_valid_until,
    )
