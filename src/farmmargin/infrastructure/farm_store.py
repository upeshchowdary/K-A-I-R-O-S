"""PostgreSQL farm event log (F01). Each call runs in the caller's tenant/member-scoped transaction.

Row-level security already limits rows to farms the bound member owns; queries still name the farm.
Loaded rows are re-hashed and replayed through the domain twin, so a tampered or reordered log fails
closed instead of producing a margin.
"""

import asyncio
from collections.abc import Sequence
from datetime import UTC
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.contracts import canonical_json
from farmmargin.core.errors import AppError
from farmmargin.domain.farm import ConsentGuard, EventRejected, FarmDigitalTwin, FarmEvent

_OWNED = """SELECT f.name FROM fm.farms f JOIN fm.farm_owners o
    ON o.tenant_id=f.tenant_id AND o.farm_id=f.id
    WHERE f.id=:farm AND o.membership_id=nullif(current_setting('fm.member_id',true),'')::uuid"""


class StoredLogCorrupt(RuntimeError):
    """A persisted farm event no longer matches its stored hash or does not replay."""


async def owned_farm_name(db: AsyncSession, farm: UUID, *, lock: bool) -> str | None:
    """Farm name when the bound member owns it. With `lock`, serialize writers for this farm."""
    name = await db.scalar(text(_OWNED), {"farm": farm})
    if name is not None and lock:
        await db.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"fm.farm_events:{farm}"},
        )
    return None if name is None else str(name)


async def season_farm(db: AsyncSession, season: UUID) -> UUID | None:
    value = await db.scalar(
        text("SELECT farm_id FROM fm.season_farms WHERE season_id=:s"), {"s": season}
    )
    return value if isinstance(value, UUID) else None


async def load_twin(
    db: AsyncSession, tenant: UUID, farm: UUID, farm_name: str, consent: ConsentGuard
) -> FarmDigitalTwin:
    rows = await db.execute(
        text("""SELECT id,sequence,kind,effective_at,recorded_at,available_at,actor_membership_id,
        source,quality,idempotency_key,expected_revision,payload,content_sha256
        FROM fm.farm_events WHERE farm_id=:farm ORDER BY sequence"""),
        {"farm": farm},
    )
    # Hashing and replaying a long log is CPU work; off the loop, other requests keep moving.
    return await asyncio.to_thread(_replay, rows.all(), tenant, farm, farm_name, consent)


def _replay(
    rows: Sequence[Any], tenant: UUID, farm: UUID, farm_name: str, consent: ConsentGuard
) -> FarmDigitalTwin:
    events: list[FarmEvent] = []
    for r in rows:
        try:
            ev = FarmEvent(
                event_id=str(r.id),
                tenant_id=str(tenant),
                farm_id=str(farm),
                actor_id=str(r.actor_membership_id),
                sequence=r.sequence,
                kind=r.kind,
                effective_at=r.effective_at.astimezone(UTC),
                recorded_at=r.recorded_at.astimezone(UTC),
                available_at=r.available_at.astimezone(UTC),
                source=r.source,
                quality=r.quality,
                idempotency_key=r.idempotency_key,
                expected_revision=r.expected_revision,
                payload=r.payload,
            )
        except ValueError as exc:
            raise StoredLogCorrupt(f"Stored farm event {r.id} is invalid") from exc
        if ev.content_sha256 != r.content_sha256:
            raise StoredLogCorrupt(f"Stored farm event {r.id} does not match its hash")
        events.append(ev)
    try:
        return FarmDigitalTwin.restore(
            tenant_id=str(tenant),
            farm_id=str(farm),
            farm_name=farm_name,
            events=events,
            consent=consent,
        )
    except (EventRejected, ValueError) as exc:
        raise StoredLogCorrupt("Stored farm log does not replay") from exc


async def insert_event(db: AsyncSession, tenant: UUID, ev: FarmEvent) -> None:
    """Append one domain-accepted event (and its season index row) or raise a 409."""
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.farm_events(id,tenant_id,farm_id,sequence,kind,effective_at,
                recorded_at,available_at,actor_membership_id,source,quality,idempotency_key,
                expected_revision,payload,content_sha256) VALUES (:id,:tenant,:farm,:seq,:kind,
                :effective,:recorded,:available,:actor,:source,:quality,:key,:expected,
                CAST(:payload AS jsonb),:digest)"""),
                dict(
                    id=UUID(ev.event_id),
                    tenant=tenant,
                    farm=UUID(ev.farm_id),
                    seq=ev.sequence,
                    kind=ev.kind,
                    effective=ev.effective_at,
                    recorded=ev.recorded_at,
                    available=ev.available_at,
                    actor=UUID(ev.actor_id),
                    source=ev.source,
                    quality=ev.quality,
                    key=ev.idempotency_key,
                    expected=ev.expected_revision,
                    payload=canonical_json(ev.payload),
                    digest=ev.content_sha256,
                ),
            )
            if ev.kind == "SEASON_STARTED":
                await db.execute(
                    text("""INSERT INTO fm.season_farms(tenant_id,season_id,farm_id,event_id)
                    VALUES (:tenant,:season,:farm,:id)"""),
                    dict(
                        tenant=tenant,
                        season=UUID(str(ev.payload["season_id"])),
                        farm=UUID(ev.farm_id),
                        id=UUID(ev.event_id),
                    ),
                )
    except IntegrityError:
        raise AppError(
            code="WRITE_CONFLICT",
            message="Another write changed this farm or season id is taken; reload and retry",
            status_code=409,
            retryable=True,
        ) from None
