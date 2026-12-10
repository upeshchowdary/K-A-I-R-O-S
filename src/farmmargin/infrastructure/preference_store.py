"""PostgreSQL store for durable farmer preferences (migration 026_farm_preferences).

The domain core (`intelligence.graph.preferences`) owns every rule: the closed registry, the
lifecycle, the fold, consent, idempotency and erasure. This module only persists its immutable
events as append-only typed rows and calls the core inside the same transaction:

- `append` takes one advisory lock per (tenant, farm), reads the farm's stored events and erased
  ids, runs `check_append` against them with the database clock, then inserts. An identical resend
  is a no-op (`DUPLICATE`); the same id with other content, on this farm or another one of the
  tenant, is an error. The lock also serializes with `erase` and with a rival append of one id, so
  exactly one of two concurrent identical appends inserts.
- `load` / `load_for_context` fold the stored events with `fold` / `read_for_context`. Reads are
  gated by the same consent decision as the core: without a granted decision nothing is returned.
- `erase` asks the core for the tombstones, then calls the one definer function that records them
  and deletes the events. The ids stay on record for good, so a replay cannot bring them back.

CONSENT: the purpose is `personalization` (fields `preferences`, version 1) in `fm.consents`.
`consent_decision` resolves the typed `ConsentDecision` the core requires from a fresh database
check (migration 028): never cached, so revoking the consent stops new writes and hides every
stored preference on the very next call. A farmer session passes `lock=True`, which holds a share
lock on the consent row until the transaction ends, so a revoke waits for an in-flight write and
every later write is refused. A revoke deletes nothing; `erase` is the separate farmer action. The
market catalog is the caller's (`known_market_ids`); it is required, so the mandi check cannot be
skipped by leaving it out.

PURGE: `purge_expired` calls the definer function of migration 028, which removes events past
retention (tombstone first) without changing what `fold` returns. It takes the retention from
the core's constants, so the numbers live in one place.

Time: appends and reads use the database clock unless a read passes its own aware `now`; a caller
clock never decides what an append may be dated. Errors carry a short code only, never an id or a
value. A stored row that does not map to a valid event raises `CORRUPT_ROW`; it is never skipped.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.intelligence.graph.preferences import (
    CLOCK_SKEW,
    MAX_EVENTS,
    PERSONALIZATION_PURPOSE,
    RETENTION_DEFAULT,
    RETENTION_OBSERVED,
    Actor,
    ActorRole,
    ConsentDecision,
    ContextValue,
    Kind,
    PreferenceError,
    PreferenceEvent,
    PreferenceKey,
    PreferenceSet,
    QuietHours,
    Source,
    Tombstone,
    Value,
    check_append,
    fold,
    has_consent,
    read_for_context,
    retention_for,
)
from farmmargin.intelligence.graph.preferences import (
    erase as core_erase,
)

MAX_TOMBSTONES = 100_000
_COLUMNS = """tenant_id,farm_id,event_id,kind,pref_key,recorded_at,actor_id,actor_role,
    actor_authorized,value_token,quiet_start,quiet_end,mandi_ids,source,evidence_id,proposal_id"""
# SQLSTATEs raised by the database (the migration's triggers and constraints).
_CODES = {
    "42501": "TENANT_SCOPE",
    "23503": "UNKNOWN_FARM",
    "23505": "EVENT_ID_CONFLICT",
    "23514": "DB_CHECK",
    "FM011": "FUTURE_EVENT",
    "FM012": "ERASED_EVENT",
    "FM013": "CONFIRM_MISMATCH",
    "FM021": "ERASE_MISMATCH",
    "FM022": "PURGE_SCOPE",
}


class PreferenceStoreError(ValueError):
    """A short code only, never an id, a value or a farm."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class AppendStatus(StrEnum):
    APPENDED = "APPENDED"
    DUPLICATE = "DUPLICATE"  # the same event was already stored: nothing was written


def _sqlstate(error: DBAPIError) -> str | None:
    state = getattr(error.orig, "sqlstate", None)
    return state if isinstance(state, str) else None


def store_error(error: DBAPIError) -> PreferenceStoreError:
    return PreferenceStoreError(_CODES.get(_sqlstate(error) or "", "DB_ERROR"))


def _tenant(tenant: object) -> UUID:
    if not isinstance(tenant, UUID):
        raise PreferenceStoreError("BAD_TENANT")
    return tenant


def _farm(farm: object) -> UUID:
    if not isinstance(farm, UUID):
        raise PreferenceStoreError("BAD_FARM")
    return farm


def event_farm(tenant: UUID, event: PreferenceEvent) -> UUID:
    """The farm uuid of an event, after checking that it is this tenant's canonical ids."""
    if not isinstance(event, PreferenceEvent):
        raise PreferenceError("BAD_event")
    if event.tenant_id != str(_tenant(tenant)):
        raise PreferenceError("SCOPE_MISMATCH")
    try:
        farm = UUID(event.farm_id)
    except ValueError:
        raise PreferenceError("BAD_farm_id") from None
    if str(farm) != event.farm_id:  # one spelling only, so an identical resend compares equal
        raise PreferenceError("BAD_farm_id")
    return farm


def event_params(tenant: UUID, event: PreferenceEvent) -> dict[str, Any]:
    """Typed column values of one event (pure; the row is what `row_to_event` reads back)."""
    farm = event_farm(tenant, event)
    value = event.value
    quiet = value if isinstance(value, QuietHours) else None
    return {
        "tenant_id": tenant,
        "farm_id": farm,
        "event_id": event.event_id,
        "kind": event.kind.value,
        "pref_key": event.key.value,
        "recorded_at": event.at,
        "actor_id": event.actor.actor_id,
        "actor_role": event.actor.role.value,
        "actor_authorized": event.actor.authorized,
        "value_token": value if isinstance(value, str) else None,
        "quiet_start": quiet.start_minute if quiet else None,
        "quiet_end": quiet.end_minute if quiet else None,
        "mandi_ids": list(value) if isinstance(value, tuple) else None,
        "source": event.source.value if event.source else None,
        "evidence_id": event.evidence_id,
        "proposal_id": event.proposal_id,
    }


def _value(key: PreferenceKey, m: Mapping[str, Any]) -> Value | None:
    """The one typed value column group the key uses; any other column must be empty."""
    columns = ("value_token", "quiet_start", "quiet_end", "mandi_ids")
    used: tuple[str, ...] = ()
    if m["kind"] != Kind.REVOKED.value:
        if key is PreferenceKey.QUIET_HOURS:
            used = ("quiet_start", "quiet_end")
        elif key is PreferenceKey.PREFERRED_MANDIS:
            used = ("mandi_ids",)
        else:
            used = ("value_token",)
    if any(m[c] is not None for c in columns if c not in used):
        raise PreferenceError("BAD_value")
    if not used:
        return None
    if key is PreferenceKey.QUIET_HOURS:
        return QuietHours(m["quiet_start"], m["quiet_end"])
    if key is PreferenceKey.PREFERRED_MANDIS:
        return tuple(m["mandi_ids"])
    return m["value_token"]  # type: ignore[no-any-return]


def row_to_event(m: Mapping[str, Any]) -> PreferenceEvent:
    """Rebuild and re-validate one stored row; a row the core refuses is `CORRUPT_ROW`."""
    try:
        key = PreferenceKey(m["pref_key"])
        source = m["source"]
        return PreferenceEvent(
            event_id=m["event_id"],
            tenant_id=str(m["tenant_id"]),
            farm_id=str(m["farm_id"]),
            kind=Kind(m["kind"]),
            key=key,
            at=m["recorded_at"].astimezone(UTC),
            actor=Actor(m["actor_id"], ActorRole(m["actor_role"]), m["actor_authorized"]),
            value=_value(key, m),
            source=None if source is None else Source(source),
            evidence_id=m["evidence_id"],
            proposal_id=m["proposal_id"],
        )
    except (PreferenceError, ValueError, TypeError, KeyError, AttributeError):
        raise PreferenceStoreError("CORRUPT_ROW") from None


async def _lock(db: AsyncSession, farm: UUID) -> None:
    await db.execute(text("SELECT fm.farm_preference_lock(:f)"), {"f": farm})


async def _clock(db: AsyncSession) -> datetime:
    now = await db.scalar(text("SELECT clock_timestamp()"))
    if not isinstance(now, datetime):
        raise PreferenceStoreError("DB_ERROR")
    return now


async def _rows(
    db: AsyncSession, tenant: UUID, farm: UUID, limit: int | None = None
) -> Sequence[Mapping[str, Any]]:
    sql = f"""SELECT {_COLUMNS} FROM fm.farm_preference_events WHERE tenant_id=:t AND farm_id=:f
        ORDER BY recorded_at,event_id"""
    args: dict[str, Any] = {"t": tenant, "f": farm}
    if limit is not None:
        sql += " LIMIT :n"
        args["n"] = limit
    result = await db.execute(text(sql), args)
    return [dict(row._mapping) for row in result]


async def _history(db: AsyncSession, tenant: UUID, farm: UUID) -> list[PreferenceEvent]:
    # One more than the core accepts, so a farm over the limit is refused, never truncated.
    return [row_to_event(m) for m in await _rows(db, tenant, farm, MAX_EVENTS + 1)]


async def _erased_ids(db: AsyncSession, tenant: UUID, farm: UUID) -> frozenset[str]:
    result = await db.execute(
        text("""SELECT event_id FROM fm.farm_preference_erasures
        WHERE tenant_id=:t AND farm_id=:f LIMIT :n"""),
        {"t": tenant, "f": farm, "n": MAX_TOMBSTONES + 1},
    )
    ids = frozenset(str(r.event_id) for r in result)
    if len(ids) > MAX_TOMBSTONES:
        raise PreferenceStoreError("TOO_MANY_TOMBSTONES")
    return ids


async def append(
    db: AsyncSession,
    tenant: UUID,
    event: PreferenceEvent,
    consent: ConsentDecision,
    *,
    known_market_ids: frozenset[str],
) -> AppendStatus:
    """Append one event after the core's checks; an identical resend writes nothing.

    `db` is a tenant transaction (`tenant_transaction`) for `tenant`. The core refuses a bad
    scope, a missing consent (not for a revoke), an erased id, an unknown market, a broken
    confirmation and a conflicting duplicate with a `PreferenceError`; a refusal rolls back only
    this call's savepoint, so the caller's transaction stays usable.
    """
    farm = event_farm(tenant, event)
    if not isinstance(consent, ConsentDecision):
        raise PreferenceError("BAD_consent")
    if not isinstance(known_market_ids, frozenset):
        raise PreferenceError("BAD_market_catalog")
    params = event_params(tenant, event)
    try:
        async with db.begin_nested():
            await _lock(db, farm)  # before reading: a rival's commit is then visible
            now = await _clock(db)
            history = await _history(db, tenant, farm)
            erased = await _erased_ids(db, tenant, farm)
            elsewhere = await db.scalar(
                text("""SELECT EXISTS (SELECT FROM fm.farm_preference_erasures
                WHERE tenant_id=:t AND event_id=:e)"""),
                {"t": tenant, "e": event.event_id},
            )
            if elsewhere:  # ids are unique per tenant, so an id erased on another farm is erased
                erased = erased | {event.event_id}
            check_append(
                history, event, now, consent, erased_ids=erased, known_market_ids=known_market_ids
            )
            inserted = await db.execute(
                text(f"""INSERT INTO fm.farm_preference_events({_COLUMNS})
                VALUES (:tenant_id,:farm_id,:event_id,:kind,:pref_key,:recorded_at,:actor_id,
                :actor_role,:actor_authorized,:value_token,:quiet_start,:quiet_end,
                CAST(:mandi_ids AS text[]),:source,:evidence_id,:proposal_id)
                ON CONFLICT (tenant_id,event_id) DO NOTHING RETURNING event_id"""),
                params,
            )
            if inserted.first() is not None:
                return AppendStatus.APPENDED
            stored = (
                await db.execute(
                    text(f"""SELECT {_COLUMNS} FROM fm.farm_preference_events
                    WHERE tenant_id=:t AND event_id=:e"""),
                    {"t": tenant, "e": event.event_id},
                )
            ).first()
            if stored is None:  # cannot happen under the lock; never claim a write not there
                raise PreferenceStoreError("DB_ERROR")
            if row_to_event(dict(stored._mapping)) != event:  # includes tenant and farm
                raise PreferenceError("EVENT_ID_CONFLICT")
            return AppendStatus.DUPLICATE
    except DBAPIError as e:
        raise store_error(e) from None


def _now(now: datetime | None, clock: datetime) -> datetime:
    if now is None:
        return clock
    if not isinstance(now, datetime) or now.tzinfo is None:
        raise PreferenceStoreError("NAIVE_TIME")
    if now < clock - CLOCK_SKEW:  # a slow caller clock would show an expired value as live
        raise PreferenceStoreError("CLOCK_BEHIND")
    return now


async def load(
    db: AsyncSession,
    tenant: UUID,
    farm: UUID,
    consent: ConsentDecision,
    now: datetime | None = None,
) -> PreferenceSet:
    """The farm's effective preferences (typed values with provenance); empty without consent."""
    _tenant(tenant)
    _farm(farm)
    if not isinstance(consent, ConsentDecision):
        raise PreferenceError("BAD_consent")
    try:
        at = _now(now, await _clock(db))
        if not has_consent(consent, str(tenant), str(farm)):
            return PreferenceSet(str(tenant), str(farm), at.astimezone(UTC), ())
        history = await _history(db, tenant, farm)
        erased = await _erased_ids(db, tenant, farm)
    except DBAPIError as e:
        raise store_error(e) from None
    return fold(history, at, tenant_id=str(tenant), farm_id=str(farm), erased_ids=erased)


async def load_for_context(
    db: AsyncSession,
    tenant: UUID,
    farm: UUID,
    consent: ConsentDecision,
    now: datetime | None = None,
) -> dict[str, ContextValue]:
    """What `get_preferences` returns: validated typed values by registry key, `{}` w/o consent."""
    _tenant(tenant)
    _farm(farm)
    if not isinstance(consent, ConsentDecision):
        raise PreferenceError("BAD_consent")
    try:
        at = _now(now, await _clock(db))
        if not has_consent(consent, str(tenant), str(farm)):
            return {}
        history = await _history(db, tenant, farm)
        erased = await _erased_ids(db, tenant, farm)
    except DBAPIError as e:
        raise store_error(e) from None
    return read_for_context(
        history, at, consent, tenant_id=str(tenant), farm_id=str(farm), erased_ids=erased
    )


def tombstones_for(
    tenant: UUID, farm: UUID, rows: Sequence[Mapping[str, Any]]
) -> tuple[Tombstone, ...]:
    """The core's tombstones for the stored rows.

    A row that no longer maps to a valid event is still erased: its id (already shape-checked by
    the database) gets a tombstone directly, so erasure never depends on a row being readable.
    """
    events: list[PreferenceEvent] = []
    unreadable: list[str] = []
    for m in rows:
        try:
            events.append(row_to_event(m))
        except PreferenceStoreError:
            unreadable.append(str(m["event_id"]))
    known = core_erase(events, tenant_id=str(tenant), farm_id=str(farm))
    seen = {t.event_id for t in known}
    extra = [Tombstone(i, str(tenant), str(farm)) for i in sorted(set(unreadable) - seen)]
    return tuple(sorted([*known, *extra], key=lambda t: t.event_id))


async def erase(db: AsyncSession, tenant: UUID, farm: UUID) -> tuple[Tombstone, ...]:
    """Erase every stored preference event of one farm (right to erasure).

    Returns the tombstones now on record (one per erased event id, sorted). Needs no consent: a
    farmer can always withdraw. The values, provenance and actors are deleted; the ids stay.
    """
    _tenant(tenant)
    _farm(farm)
    try:
        async with db.begin_nested():
            await _lock(db, farm)
            tombstones = tombstones_for(tenant, farm, await _rows(db, tenant, farm))
            deleted = await db.scalar(
                text("SELECT fm.erase_farm_preferences(:f, CAST(:ids AS text[]))"),
                {"f": farm, "ids": [t.event_id for t in tombstones]},
            )
            if deleted != len(tombstones):
                raise PreferenceStoreError("ERASE_MISMATCH")
            return tombstones
    except DBAPIError as e:
        raise store_error(e) from None


async def db_now(db: AsyncSession) -> datetime:
    """The database clock: the one time source for stamping events, reads and the purge."""
    try:
        return await _clock(db)
    except DBAPIError as e:
        raise store_error(e) from None


async def consent_decision(
    db: AsyncSession, tenant: UUID, farm: UUID, *, lock: bool = False
) -> ConsentDecision:
    """The farm's `personalization` consent as the core's typed decision, read fresh.

    `lock=False` uses the owner-run lookup of migration 028, so any role of the tenant (the context
    builder) sees the farm's decision. `lock=True` is for the farmer's own session before a write:
    it reads the consent rows under a share lock held to the end of the transaction. Under the
    owner-only row security a session that is not the farm's owner sees no row there, so it is
    refused (fail closed), never granted.
    """
    _tenant(tenant)
    _farm(farm)
    try:
        if lock:
            rows = await db.execute(
                text("""SELECT true FROM fm.consents WHERE farm_id=:f AND purpose=:p AND version=1
                AND revoked_at IS NULL AND expires_at>clock_timestamp()
                AND fields @> ARRAY['preferences'] FOR SHARE"""),
                {"f": farm, "p": PERSONALIZATION_PURPOSE},
            )
            granted = rows.first() is not None
        else:
            granted = (
                await db.scalar(text("SELECT fm.personalization_consent_active(:f)"), {"f": farm})
            ) is True
    except DBAPIError as e:
        raise store_error(e) from None
    return ConsentDecision(str(tenant), str(farm), PERSONALIZATION_PURPOSE, granted)


async def get_event(
    db: AsyncSession, tenant: UUID, farm: UUID, event_id: str
) -> PreferenceEvent | None:
    """One stored event of this farm by id (an idempotent retry reuses its stamped time)."""
    _tenant(tenant)
    _farm(farm)
    try:
        row = (
            await db.execute(
                text(f"""SELECT {_COLUMNS} FROM fm.farm_preference_events
                WHERE tenant_id=:t AND farm_id=:f AND event_id=:e"""),
                {"t": tenant, "f": farm, "e": event_id},
            )
        ).first()
    except DBAPIError as e:
        raise store_error(e) from None
    return None if row is None else row_to_event(dict(row._mapping))


async def pending_proposals(
    db: AsyncSession,
    tenant: UUID,
    farm: UUID,
    consent: ConsentDecision,
    now: datetime | None = None,
) -> tuple[PreferenceEvent, ...]:
    """Proposals still waiting for the farmer: per key the latest PROPOSED event that no later
    event of the key (confirmation or revoke) follows, and that is within its retention.
    Empty without consent. Sorted by key."""
    _tenant(tenant)
    _farm(farm)
    if not isinstance(consent, ConsentDecision):
        raise PreferenceError("BAD_consent")
    try:
        at = _now(now, await _clock(db))
        if not has_consent(consent, str(tenant), str(farm)):
            return ()
        history = await _history(db, tenant, farm)
        erased = await _erased_ids(db, tenant, farm)
    except DBAPIError as e:
        raise store_error(e) from None
    fold(history, at, tenant_id=str(tenant), farm_id=str(farm), erased_ids=erased)  # integrity
    live = [e for e in history if e.event_id not in erased]
    out: list[PreferenceEvent] = []
    for key in PreferenceKey:
        mine = sorted((e for e in live if e.key is key), key=lambda e: e.order)
        if not mine or mine[-1].kind is not Kind.PROPOSED:
            continue
        last = mine[-1]
        if last.source is not None and last.at + retention_for(last.source) > at:
            out.append(last)
    return tuple(out)


async def purge_expired(db: AsyncSession, tenant: UUID, farm: UUID) -> int:
    """Remove the farm's preference events past retention; returns how many.

    The database decides by its own clock, tombstones first, and never changes what `fold` returns
    (see migration 028). Safe to repeat; needs no consent (it only removes data).
    """
    _tenant(tenant)
    _farm(farm)
    try:
        async with db.begin_nested():
            deleted = await db.scalar(
                text("SELECT fm.purge_expired_farm_preferences(:f,:d,:o)"),
                {"f": farm, "d": RETENTION_DEFAULT, "o": RETENTION_OBSERVED},
            )
    except DBAPIError as e:
        raise store_error(e) from None
    if not isinstance(deleted, int):
        raise PreferenceStoreError("DB_ERROR")
    return deleted


__all__ = [
    "AppendStatus",
    "PreferenceStoreError",
    "append",
    "consent_decision",
    "db_now",
    "erase",
    "event_farm",
    "event_params",
    "get_event",
    "load",
    "load_for_context",
    "pending_proposals",
    "purge_expired",
    "row_to_event",
    "store_error",
    "tombstones_for",
]
