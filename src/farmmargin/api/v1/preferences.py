"""Farmer preferences (P08 memory layer c): list, propose, confirm, revoke, erase.

Only the verified farm owner (role `farmer`, owner of the farm) may call. The actor of every event is
the authenticated farmer, resolved by the server: no request field names an actor, a role, a source,
a time or a tenant, so a body cannot make the model or the system confirm anything. A value is typed
and checked by the core against the closed registry (no free text); a confirmation carries only the
id of the proposal and takes the key and value from the stored proposal.

Consent is the `personalization` purpose on the farm (`fm.consents`, fields `preferences`). It is
rechecked in the same transaction as every write, under a share lock. Without it a propose or a
confirm is refused with 403 CONSENT_REQUIRED and the list returns nothing; revoking a stored
preference and erasing always work. Revoking the consent deletes nothing: it makes the stored
preferences unusable at once, and `DELETE /farms/{farm_id}/preferences` is the separate, explicit
erasure.

Time is the database clock. Every write needs an `Idempotency-Key` (a UUID); the event ids derive
from it, a retry with the same body replays the stored event (200) and a retry with a different
body is a 409. Errors carry a fixed code and message, never a value or an id.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Annotated
from uuid import UUID

import yaml
from fastapi import APIRouter, Header, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.core.errors import AppError
from farmmargin.infrastructure import farm_store
from farmmargin.infrastructure import preference_store as ps
from farmmargin.intelligence.graph import preferences as pf
from farmmargin.intelligence.graph.preferences import (
    Actor,
    ActorRole,
    Kind,
    PreferenceError,
    PreferenceEvent,
    PreferenceKey,
    Source,
)

router = APIRouter(tags=["preferences"])
ROOT = Path(__file__).resolve().parents[4]
MARKET_DIR = ROOT / "data/reference/markets"
Token = Annotated[str, StringConstraints(min_length=1, max_length=32)]
MandiId = Annotated[str, StringConstraints(min_length=1, max_length=64)]
WireValue = str | list[str] | dict[str, str]
Builder = Callable[[datetime, str], Awaitable[PreferenceEvent]]


class ValueIn(BaseModel):
    """A typed value: a token or a window as text, or an ordered list of market ids."""

    model_config = ConfigDict(extra="forbid")
    value: Token | Annotated[list[MandiId], Field(min_length=1, max_length=pf.MAX_MANDIS)]


class ConfirmIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    proposal_id: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$")]


class PreferenceOut(BaseModel):
    key: PreferenceKey
    value: WireValue
    source: Source
    confirmed_at: str
    expires_at: str


class PendingOut(BaseModel):
    proposal_id: str
    key: PreferenceKey
    value: WireValue
    source: Source
    proposed_at: str


class PreferencesOut(BaseModel):
    farm_id: UUID
    consent_active: bool
    preferences: list[PreferenceOut]
    pending: list[PendingOut]


class PreferenceEventOut(BaseModel):
    event_id: str
    key: PreferenceKey
    kind: Kind
    recorded_at: str
    created: bool


class ErasedOut(BaseModel):
    farm_id: UUID
    erased_events: int


# Fixed outcome per core or store code; anything not listed is an integrity fault (500).
_STATUS: dict[str, tuple[int, str, str]] = {
    "NO_CONSENT": (403, "CONSENT_REQUIRED", "Active personalization consent required"),
    "NOT_AUTHORIZED": (403, "FORBIDDEN", "Operation outside authorized scope"),
    "EVENT_ID_CONFLICT": (409, "IDEMPOTENCY_CONFLICT", "Idempotency key reused with other content"),
    "ERASED_EVENT": (409, "EVENT_ERASED", "This request was erased and cannot be replayed"),
    "TOO_MANY_EVENTS": (409, "PREFERENCE_LOG_FULL", "Preference log is full; erase to start over"),
    "UNKNOWN_MARKET": (422, "UNKNOWN_MARKET", "Market is not in the reviewed catalog"),
    "FUTURE_EVENT": (409, "CONFIRM_REJECTED", "Preference event rejected"),
    "CONFIRM_MISMATCH": (409, "CONFIRM_REJECTED", "Confirmation does not match its proposal"),
    "CONFIRM_NO_PROPOSAL": (409, "CONFIRM_REJECTED", "Confirmation does not match its proposal"),
    "CONFIRM_BEFORE_PROPOSAL": (
        409,
        "CONFIRM_REJECTED",
        "Confirmation does not match its proposal",
    ),
    "TENANT_SCOPE": (404, "NOT_FOUND", "Record unavailable"),
    "UNKNOWN_FARM": (404, "NOT_FOUND", "Record unavailable"),
}
_INTEGRITY = AppError(
    code="PREFERENCE_INTEGRITY", message="Preference storage failed validation", status_code=500
)


def refusal(exc: Exception) -> AppError:
    """The fixed, value-free API error for a core or store refusal."""
    code = str(exc)
    known = (
        _STATUS.get(code) if isinstance(exc, PreferenceError | ps.PreferenceStoreError) else None
    )
    if known is None and isinstance(exc, PreferenceError) and code.startswith("BAD_"):
        known = (422, "INVALID_PREFERENCE", "Preference request is not valid")
    if known is None:
        return AppError(
            code=_INTEGRITY.code, message=_INTEGRITY.message, status_code=_INTEGRITY.status_code
        )
    return AppError(code=known[1], message=known[2], status_code=known[0])


@lru_cache(maxsize=1)
def known_market_ids() -> frozenset[str]:
    """Market ids of the reviewed catalog (`data/reference/markets`); never empty, fails closed."""
    ids: set[str] = set()
    for path in sorted(MARKET_DIR.glob("*.yaml")):
        doc = yaml.safe_load(path.read_text(encoding="utf-8"))
        if not isinstance(doc, dict) or not isinstance(doc.get("markets"), list):
            raise ValueError("market catalog malformed")
        for row in doc["markets"]:
            if not isinstance(row, dict) or not isinstance(row.get("market_id"), str):
                raise ValueError("market catalog malformed")
            ids.add(row["market_id"])
    if not ids:
        raise ValueError("market catalog empty")
    return frozenset(ids)


def _catalog() -> frozenset[str]:
    try:
        return known_market_ids()
    except (OSError, ValueError, yaml.YAMLError):
        raise AppError(
            code="REFERENCE_INTEGRITY", message="Market catalog failed validation", status_code=500
        ) from None


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def actor_of(ctx: Context) -> Actor:
    """The one actor of this API: the authenticated farmer, verified as the farm's owner."""
    return Actor(str(ctx.member.membership_id), ActorRole.FARMER, True)


async def _gate(ctx: Context, farm_id: UUID) -> None:
    if ctx.member.role != "farmer":
        raise denied()
    if await farm_store.owned_farm_name(ctx.db, farm_id, lock=False) is None:
        raise _missing()


def wire_value(key: PreferenceKey, value: pf.Value) -> WireValue:
    """Plain JSON form of a typed value, the same one the context builder returns."""
    if isinstance(value, pf.QuietHours):
        start, end = value.text().split("-")
        return {"start": start, "end": end, "tz": "Asia/Kolkata"}
    return pf.serialize_value(value)


def _stamp(t: datetime) -> str:
    return t.isoformat()


async def _append(
    ctx: Context,
    farm_id: UUID,
    idem: UUID,
    suffix: str,
    key: PreferenceKey,
    build: Builder,
    response: Response,
) -> PreferenceEventOut:
    """Stamp, check and store one event; a replay of the same request returns the stored one."""
    tenant = ctx.member.tenant_id
    event_id = f"{idem}.{suffix}"
    try:
        prior = await ps.get_event(ctx.db, tenant, farm_id, event_id)
        at = prior.at if prior is not None else await ps.db_now(ctx.db)
        event: PreferenceEvent = await build(at, event_id)
        consent = await ps.consent_decision(ctx.db, tenant, farm_id, lock=True)
        status = await ps.append(ctx.db, tenant, event, consent, known_market_ids=_catalog())
    except (PreferenceError, ps.PreferenceStoreError) as exc:
        raise refusal(exc) from None
    out = PreferenceEventOut(
        event_id=event.event_id,
        key=event.key,
        kind=event.kind,
        recorded_at=_stamp(event.at),
        created=status is ps.AppendStatus.APPENDED,
    )
    if out.created:
        await ctx.audit(f"PREFERENCE_{event.kind.value}", out)
        response.status_code = 201
    else:
        response.status_code = 200
    return out


@router.get("/farms/{farm_id}/preferences")
async def list_preferences(farm_id: UUID, ctx: Authorized) -> PreferencesOut:
    await _gate(ctx, farm_id)
    tenant = ctx.member.tenant_id
    try:
        consent = await ps.consent_decision(ctx.db, tenant, farm_id)
        at = await ps.db_now(ctx.db)
        current = await ps.load(ctx.db, tenant, farm_id, consent, at)
        pending = await ps.pending_proposals(ctx.db, tenant, farm_id, consent, at)
    except (PreferenceError, ps.PreferenceStoreError) as exc:
        raise refusal(exc) from None
    return PreferencesOut(
        farm_id=farm_id,
        consent_active=consent.granted,
        preferences=[
            PreferenceOut(
                key=p.key,
                value=wire_value(p.key, p.value),
                source=p.source,
                confirmed_at=_stamp(p.confirmed_at),
                expires_at=_stamp(p.expires_at),
            )
            for p in current.items
        ],
        pending=[
            PendingOut(
                proposal_id=e.event_id,
                key=e.key,
                value=wire_value(e.key, e.value),
                source=e.source or Source.FARMER_STATED,
                proposed_at=_stamp(e.at),
            )
            for e in pending
            if e.value is not None
        ],
    )


@router.post("/farms/{farm_id}/preferences/{key}/proposals")
async def propose(
    farm_id: UUID,
    key: PreferenceKey,
    body: ValueIn,
    ctx: Authorized,
    response: Response,
    idempotency_key: Annotated[UUID, Header()],
) -> PreferenceEventOut:
    """The farmer states a value. It is only a proposal until the farmer confirms it."""
    await _gate(ctx, farm_id)
    tenant = ctx.member.tenant_id

    async def build(at: datetime, event_id: str) -> PreferenceEvent:
        return PreferenceEvent(
            event_id,
            str(tenant),
            str(farm_id),
            Kind.PROPOSED,
            key,
            at,
            actor_of(ctx),
            value=tuple(body.value) if isinstance(body.value, list) else body.value,
            source=Source.FARMER_STATED,
            evidence_id=str(idempotency_key),
        )

    return await _append(ctx, farm_id, idempotency_key, "p", key, build, response)


@router.post("/farms/{farm_id}/preferences/{key}/confirmations")
async def confirm(
    farm_id: UUID,
    key: PreferenceKey,
    body: ConfirmIn,
    ctx: Authorized,
    response: Response,
    idempotency_key: Annotated[UUID, Header()],
) -> PreferenceEventOut:
    """The farmer confirms a stored proposal; key and value come from the proposal, not the body."""
    await _gate(ctx, farm_id)
    tenant = ctx.member.tenant_id

    async def build(at: datetime, event_id: str) -> PreferenceEvent:
        proposal = await ps.get_event(ctx.db, tenant, farm_id, body.proposal_id)
        if proposal is None or proposal.kind is not Kind.PROPOSED or proposal.key is not key:
            raise PreferenceError("CONFIRM_NO_PROPOSAL")
        return PreferenceEvent(
            event_id,
            str(tenant),
            str(farm_id),
            Kind.CONFIRMED,
            key,
            at,
            actor_of(ctx),
            value=proposal.value,
            proposal_id=proposal.event_id,
        )

    return await _append(ctx, farm_id, idempotency_key, "c", key, build, response)


@router.post("/farms/{farm_id}/preferences/{key}/revocations")
async def revoke(
    farm_id: UUID,
    key: PreferenceKey,
    ctx: Authorized,
    response: Response,
    idempotency_key: Annotated[UUID, Header()],
) -> PreferenceEventOut:
    """Stop using the key's value. Needs no consent: a farmer can always withdraw."""
    await _gate(ctx, farm_id)
    tenant = ctx.member.tenant_id

    async def build(at: datetime, event_id: str) -> PreferenceEvent:
        return PreferenceEvent(
            event_id, str(tenant), str(farm_id), Kind.REVOKED, key, at, actor_of(ctx)
        )

    return await _append(ctx, farm_id, idempotency_key, "r", key, build, response)


@router.delete("/farms/{farm_id}/preferences")
async def erase(farm_id: UUID, ctx: Authorized) -> ErasedOut:
    """Erase every stored preference event of the farm. Needs no consent; ids stay on record."""
    await _gate(ctx, farm_id)
    try:
        tombstones = await ps.erase(ctx.db, ctx.member.tenant_id, farm_id)
    except (PreferenceError, ps.PreferenceStoreError) as exc:
        raise refusal(exc) from None
    out = ErasedOut(farm_id=farm_id, erased_events=len(tombstones))
    await ctx.audit("PREFERENCES_ERASED", out)
    return out
