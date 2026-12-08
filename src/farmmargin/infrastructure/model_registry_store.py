"""PostgreSQL model registry (P05), tenant-scoped by RLS, with DB triggers as the second check.

Writers take a per-tenant advisory lock, then load and replay the whole registry. Cards are re-hashed
on load and every stored event is replayed through the domain rules, so an edited card or an event
the rules would refuse fails closed instead of selecting a champion. Actors are loaded as people
(user ids) for the four-eyes rule.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.contracts import canonical_json
from farmmargin.core.errors import AppError
from farmmargin.intelligence.ml.registry import (
    Entry,
    EntryKey,
    ModelCard,
    Registry,
    RegistryEvent,
    RegistryRejected,
    card_sha256,
)


class StoredRegistryCorrupt(RuntimeError):
    """A stored card or event no longer passes its hash or the registry rules."""


@dataclass(frozen=True)
class Loaded:
    registry: Registry
    ids: dict[EntryKey, UUID]


@dataclass(frozen=True)
class StoredWrite:
    """A row found by idempotency key: what was asked, by whom, and what it recorded."""

    request_sha256: str
    actor_membership_id: UUID
    key: EntryKey
    target: str
    series_scope: str
    card_sha256: str
    action: Literal["REGISTER", "SUBMIT", "PROMOTE", "REJECT", "RETIRE"]
    scope_seq: int | None
    replaces: EntryKey | None
    review_valid_until: datetime | None
    recorded_at: datetime


async def lock(db: AsyncSession, tenant: UUID) -> None:
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"fm.model_registry:{tenant}"},
    )


async def person(db: AsyncSession, membership: UUID) -> str:
    user = await db.scalar(
        text("SELECT user_id FROM fm.memberships WHERE id=:m"), {"m": membership}
    )
    if user is None:
        raise AppError(code="IDENTITY_UNAVAILABLE", message="Unknown member", status_code=403)
    return str(user)


def _utc(value: datetime | None) -> datetime | None:
    return None if value is None else value.astimezone(UTC)


async def load(db: AsyncSession) -> Loaded:
    cards = await db.execute(
        text("""SELECT c.id,c.card,c.card_sha256,c.recorded_at,m.user_id FROM fm.model_cards c
        JOIN fm.memberships m ON m.tenant_id=c.tenant_id AND m.id=c.actor_membership_id""")
    )
    entries: list[Entry] = []
    ids: dict[EntryKey, UUID] = {}
    keys: dict[UUID, EntryKey] = {}
    try:
        for r in cards:
            m = r._mapping
            card = ModelCard.model_validate_json(canonical_json(m["card"]))
            if card_sha256(card) != m["card_sha256"]:
                raise StoredRegistryCorrupt("Model card failed integrity check")
            entry = Entry(
                card=card,
                card_sha256=m["card_sha256"],
                registered_by=str(m["user_id"]),
                registered_at=m["recorded_at"].astimezone(UTC),
            )
            ids[entry.key] = m["id"]
            keys[m["id"]] = entry.key
            entries.append(entry)
        rows = await db.execute(
            text("""SELECT e.*,m.user_id FROM fm.model_registry_events e
            JOIN fm.memberships m ON m.tenant_id=e.tenant_id AND m.id=e.actor_membership_id
            ORDER BY e.target,e.series_scope,e.scope_seq""")
        )
        events = [
            RegistryEvent(
                key=keys[m["entry_id"]],
                target=m["target"],
                series_scope=m["series_scope"],
                scope_seq=m["scope_seq"],
                action=m["action"],
                actor=str(m["user_id"]),
                at=m["recorded_at"].astimezone(UTC),
                replaces=None if m["replaces_entry_id"] is None else keys[m["replaces_entry_id"]],
                review_valid_until=_utc(m["review_valid_until"]),
                gate_sha256=m["gate_sha256"],
                reason=m["reason"],
            )
            for m in (r._mapping for r in rows)
        ]
        return Loaded(Registry(entries, events), ids)
    except (ValidationError, KeyError, RegistryRejected) as exc:
        raise StoredRegistryCorrupt(type(exc).__name__) from None


async def by_idempotency(db: AsyncSession, key: str) -> StoredWrite | None:
    r = (
        await db.execute(
            text("""SELECT request_sha256,actor_membership_id,model_id,version,target,series_scope,
            card_sha256,'REGISTER' AS action,NULL::integer AS scope_seq,NULL AS r_model,
            NULL AS r_version,NULL::timestamptz AS review_valid_until,recorded_at
            FROM fm.model_cards WHERE idempotency_key=:k
            UNION ALL
            SELECT e.request_sha256,e.actor_membership_id,c.model_id,c.version,e.target,
            e.series_scope,c.card_sha256,e.action,e.scope_seq,p.model_id,p.version,
            e.review_valid_until,e.recorded_at FROM fm.model_registry_events e
            JOIN fm.model_cards c ON c.tenant_id=e.tenant_id AND c.id=e.entry_id
            LEFT JOIN fm.model_cards p ON p.tenant_id=e.tenant_id AND p.id=e.replaces_entry_id
            WHERE e.idempotency_key=:k"""),
            {"k": key},
        )
    ).first()
    if r is None:
        return None
    m: Any = r._mapping
    return StoredWrite(
        request_sha256=m["request_sha256"],
        actor_membership_id=m["actor_membership_id"],
        key=EntryKey(model_id=m["model_id"], version=m["version"]),
        target=m["target"],
        series_scope=m["series_scope"],
        card_sha256=m["card_sha256"],
        action=m["action"],
        scope_seq=m["scope_seq"],
        replaces=None
        if m["r_model"] is None
        else EntryKey(model_id=m["r_model"], version=m["r_version"]),
        review_valid_until=_utc(m["review_valid_until"]),
        recorded_at=m["recorded_at"].astimezone(UTC),
    )


def _conflict() -> AppError:
    return AppError(
        code="WRITE_CONFLICT",
        message="Another registry write landed first; reload and retry",
        status_code=409,
        retryable=True,
    )


async def insert_card(
    db: AsyncSession, tenant: UUID, member: UUID, entry: Entry, idem: str, request_sha: str
) -> None:
    c = entry.card
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.model_cards(tenant_id,id,model_id,version,target,
                series_scope,data_kind,card,card_sha256,request_sha256,idempotency_key,
                actor_membership_id,recorded_at) VALUES (:t,:id,:model,:version,:target,:scope,
                :kind,CAST(:card AS jsonb),:sha,:req,:idem,:actor,:at)"""),
                dict(
                    t=tenant,
                    id=uuid4(),
                    model=c.model_id,
                    version=c.version,
                    target=c.target,
                    scope=c.series_scope,
                    kind=c.data_kind,
                    card=canonical_json(c),
                    sha=entry.card_sha256,
                    req=request_sha,
                    idem=idem,
                    actor=member,
                    at=entry.registered_at,
                ),
            )
    except IntegrityError:
        raise _conflict() from None


async def insert_event(
    db: AsyncSession,
    tenant: UUID,
    member: UUID,
    ids: dict[EntryKey, UUID],
    ev: RegistryEvent,
    idem: str,
    request_sha: str,
) -> None:
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.model_registry_events(tenant_id,entry_id,target,
                series_scope,scope_seq,action,replaces_entry_id,review_valid_until,gate_sha256,
                reason,request_sha256,idempotency_key,actor_membership_id,recorded_at) VALUES
                (:t,:entry,:target,:scope,:seq,:action,:replaces,:until,:gate,:reason,:req,:idem,
                :actor,:at)"""),
                dict(
                    t=tenant,
                    entry=ids[ev.key],
                    target=ev.target,
                    scope=ev.series_scope,
                    seq=ev.scope_seq,
                    action=ev.action,
                    replaces=None if ev.replaces is None else ids[ev.replaces],
                    until=ev.review_valid_until,
                    gate=ev.gate_sha256,
                    reason=ev.reason,
                    req=request_sha,
                    idem=idem,
                    actor=member,
                    at=ev.at,
                ),
            )
    except IntegrityError:
        raise _conflict() from None
