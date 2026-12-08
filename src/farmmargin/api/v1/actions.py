"""F10 action previews: `POST /actions/previews`, `GET /actions/{id}`, `POST /actions/{id}/cancel`.

Farmer only, on their own approvable purchase check that names a recorded quote. The check is
re-run now under its own consent and must give the same results on the same evidence; any change
is 409 `CHECK_STALE` (check again). One preview per check: asking again returns it (200). Every
POST needs an `Idempotency-Key`. No partner adapter is configured, so a preview is
`IN_PERSON_ONLY`: there is no approval or submission endpoint, and nothing is ordered, paid,
recorded in the ledger or shared with anyone. Cancel works only before expiry and is idempotent.
"""

from datetime import datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, ConfigDict

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, denied
from farmmargin.api.v1.purchase_checks import check_inputs, evaluate
from farmmargin.application.action_preview import PreviewRejected, purchase_preview
from farmmargin.application.purchase_check import PurchaseCheckOutcome
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError
from farmmargin.domain.execution import ActionEvent, ActionState, PurchasePreview, current_state
from farmmargin.infrastructure import action_store, farm_store, purchase_check_store

router = APIRouter(prefix="/api/v1", tags=["actions"])


class PreviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    purchase_check_id: UUID


class ActionOut(BaseModel):
    action_id: UUID
    state: ActionState
    preview: PurchasePreview
    preview_sha256: str
    history: tuple[ActionEvent, ...]


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def _integrity() -> AppError:
    return AppError(
        code="REFERENCE_INTEGRITY", message="Stored record failed integrity check", status_code=500
    )


def _out(a: action_store.StoredAction, now: datetime) -> ActionOut:
    return ActionOut(
        action_id=UUID(a.preview.action_id),
        state=current_state(a.events, a.preview.expires_at, now),
        preview=a.preview,
        preview_sha256=a.sha256,
        history=a.events,
    )


async def _action(ctx: Authorized, action_id: UUID) -> action_store.StoredAction:
    try:
        found = await action_store.get(ctx.db, action_id)
    except action_store.StoredActionCorrupt:
        raise _integrity() from None
    if found is None:  # another farmer's action is invisible (RLS), not forbidden
        raise _missing()
    return found


@router.post("/actions/previews", status_code=201)
async def create_preview(
    body: PreviewIn,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> ActionOut:
    if ctx.member.role != "farmer":
        raise denied()
    key = str(idempotency_key)
    request_sha = canonical_hash(body.model_dump(mode="json"))
    now = clock.now_utc()
    try:
        check = await purchase_check_store.get(ctx.db, body.purchase_check_id)
        request = await purchase_check_store.request_of(ctx.db, body.purchase_check_id)
        prior = await action_store.by_idempotency(ctx.db, key)
        existing = await action_store.by_check(ctx.db, body.purchase_check_id)
    except (purchase_check_store.StoredCheckCorrupt, action_store.StoredActionCorrupt):
        raise _integrity() from None
    if check is None or request is None:
        raise _missing()
    if prior is not None:
        if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
            raise AppError(
                code="IDEMPOTENCY_CONFLICT",
                message="Idempotency-Key reused with a different request",
                status_code=409,
            )
        response.status_code = 200
        return _out(prior, now)
    if existing is not None:  # one preview per check; a changed purchase is a new check
        response.status_code = 200
        return _out(existing, now)
    name = await farm_store.owned_farm_name(ctx.db, check.farm_id, lock=False)
    if name is None:
        raise _missing()
    stored = PurchaseCheckOutcome.model_validate_json(canonical_json(check.outcome))
    fresh = product = quote = quote_sha = None
    if stored.evidence.quote_id is not None and now < check.expires_at:
        inputs = await check_inputs(
            ctx, check.farm_id, request.consent_id, request.quote_id, request.facts
        )
        quote = None if inputs.quote is None else inputs.quote.view
        quote_sha = None if inputs.quote is None else inputs.quote.sha256
        try:
            fresh, product = await evaluate(
                ctx, check.farm_id, name, check.season_id, inputs, now, rerun_of=check.check_id
            )
        except AppError as exc:
            if exc.status_code >= 500:
                raise
            fresh = None  # e.g. the planned harvest date has passed: the check no longer runs
    try:
        preview = purchase_preview(
            action_id=str(uuid4()),
            check_id=str(check.check_id),
            stored=stored,
            stored_sha256=canonical_hash(check.outcome),
            check_expires_at=check.expires_at,
            fresh=fresh,
            product=product,
            quote=quote,
            quote_sha256=quote_sha,
            farm_id=str(check.farm_id),
            season_id=str(check.season_id),
            now=now,
        )
    except PreviewRejected as exc:
        raise AppError(code=exc.code, message=str(exc)[:300], status_code=exc.status) from None
    sha = await action_store.insert(
        ctx.db,
        tenant=ctx.member.tenant_id,
        actor=ctx.member.membership_id,
        preview=preview,
        request_sha256=request_sha,
        idempotency_key=key,
    )
    out = ActionOut(
        action_id=UUID(preview.action_id),
        state="PREVIEWED",
        preview=preview,
        preview_sha256=sha,
        history=(),
    )
    await ctx.audit("ACTION_PREVIEWED", out)
    return out


@router.get("/actions/{action_id}")
async def get_action(
    action_id: UUID, ctx: Authorized, clock: Annotated[Clock, Depends(get_clock)]
) -> ActionOut:
    if ctx.member.role != "farmer":
        raise denied()
    return _out(await _action(ctx, action_id), clock.now_utc())


@router.post("/actions/{action_id}/cancel")
async def cancel_action(
    action_id: UUID, ctx: Authorized, clock: Annotated[Clock, Depends(get_clock)]
) -> ActionOut:
    if ctx.member.role != "farmer":
        raise denied()
    action = await _action(ctx, action_id)
    now = clock.now_utc()
    state = current_state(action.events, action.preview.expires_at, now)
    if state == "CANCELLED":
        return _out(action, now)
    if state != "PREVIEWED":
        raise AppError(
            code="ACTION_EXPIRED",
            message="This preview has expired; nothing to cancel",
            status_code=409,
        )
    event = ActionEvent(seq=len(action.events) + 1, state="CANCELLED", at=now)
    await action_store.append_event(
        ctx.db,
        tenant=ctx.member.tenant_id,
        actor=ctx.member.membership_id,
        action=action,
        event=event,
    )
    out = _out(await _action(ctx, action_id), now)
    await ctx.audit("ACTION_CANCELLED", out)
    return out
