"""PostgreSQL F10 action previews and their appended state events (owner-only, RLS).

A loaded preview is re-hashed and re-validated, so an edited row fails closed.
"""

from dataclasses import dataclass
from datetime import UTC
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError
from farmmargin.domain.execution import ActionEvent, PurchasePreview


class StoredActionCorrupt(RuntimeError):
    """A stored preview no longer matches its hash."""


@dataclass(frozen=True)
class StoredAction:
    preview: PurchasePreview
    sha256: str
    actor_id: UUID
    request_sha256: str
    events: tuple[ActionEvent, ...]


_COLUMNS = "id,preview,preview_sha256,actor_membership_id,request_sha256"


async def _load(db: AsyncSession, where: str, value: Any) -> StoredAction | None:
    r = (
        await db.execute(text(f"SELECT {_COLUMNS} FROM fm.actions WHERE {where}=:v"), {"v": value})
    ).first()
    if r is None:
        return None
    m = r._mapping
    if canonical_hash(m["preview"]) != m["preview_sha256"]:
        raise StoredActionCorrupt("Action preview failed integrity check")
    rows = await db.execute(
        text("SELECT seq,state,at FROM fm.action_events WHERE action_id=:a ORDER BY seq"),
        {"a": m["id"]},
    )
    return StoredAction(
        preview=PurchasePreview.model_validate_json(canonical_json(m["preview"])),
        sha256=m["preview_sha256"],
        actor_id=m["actor_membership_id"],
        request_sha256=m["request_sha256"],
        events=tuple(ActionEvent(seq=e.seq, state=e.state, at=e.at.astimezone(UTC)) for e in rows),
    )


async def get(db: AsyncSession, action_id: UUID) -> StoredAction | None:
    return await _load(db, "id", action_id)


async def by_idempotency(db: AsyncSession, key: str) -> StoredAction | None:
    return await _load(db, "idempotency_key", key)


async def by_check(db: AsyncSession, check_id: UUID) -> StoredAction | None:
    return await _load(db, "source_check_id", check_id)


def _conflict(message: str) -> AppError:
    return AppError(code="WRITE_CONFLICT", message=message, status_code=409, retryable=True)


async def insert(
    db: AsyncSession,
    *,
    tenant: UUID,
    actor: UUID,
    preview: PurchasePreview,
    request_sha256: str,
    idempotency_key: str,
) -> str:
    doc = preview.model_dump(mode="json")
    sha = canonical_hash(doc)
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.actions(tenant_id,id,farm_id,action_type,source_check_id,
                preview,preview_sha256,request_sha256,idempotency_key,actor_membership_id,
                created_at,expires_at) VALUES (:t,:id,:farm,:type,:check,CAST(:doc AS jsonb),
                :sha,:req,:idem,:actor,:at,:exp)"""),
                dict(
                    t=tenant,
                    id=UUID(preview.action_id),
                    farm=UUID(preview.farm_id),
                    type=preview.action_type,
                    check=UUID(preview.evidence.purchase_check_id),
                    doc=canonical_json(doc),
                    sha=sha,
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=actor,
                    at=preview.created_at,
                    exp=preview.expires_at,
                ),
            )
    except IntegrityError:
        raise _conflict("This check or Idempotency-Key was just previewed; retry") from None
    return sha


async def append_event(
    db: AsyncSession, *, tenant: UUID, actor: UUID, action: StoredAction, event: ActionEvent
) -> None:
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.action_events(tenant_id,action_id,farm_id,seq,state,at,
                actor_membership_id) VALUES (:t,:a,:f,:seq,:state,:at,:actor)"""),
                dict(
                    t=tenant,
                    a=UUID(action.preview.action_id),
                    f=UUID(action.preview.farm_id),
                    seq=event.seq,
                    state=event.state,
                    at=event.at,
                    actor=actor,
                ),
            )
    except IntegrityError:
        raise _conflict("The action changed at the same time; reload it") from None
