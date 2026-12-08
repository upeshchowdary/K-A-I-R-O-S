"""PostgreSQL purchase-check results (F03), append-only and visible to the farm owner only (RLS).

Loaded outcomes are re-hashed, so an edited row fails closed instead of being shown as a check.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError


class StoredCheckCorrupt(RuntimeError):
    """A stored purchase-check outcome no longer matches its hash."""


@dataclass(frozen=True)
class StoredCheck:
    check_id: UUID
    farm_id: UUID
    season_id: UUID
    actor_id: UUID
    request_sha256: str
    outcome: dict[str, Any]
    created_at: datetime
    expires_at: datetime


_COLUMNS = """id,farm_id,season_id,actor_membership_id,request_sha256,outcome,outcome_sha256,
    created_at,expires_at"""


def _row(r: Any) -> StoredCheck:
    m = r._mapping
    if canonical_hash(m["outcome"]) != m["outcome_sha256"]:
        raise StoredCheckCorrupt("Purchase check failed integrity check")
    return StoredCheck(
        check_id=m["id"],
        farm_id=m["farm_id"],
        season_id=m["season_id"],
        actor_id=m["actor_membership_id"],
        request_sha256=m["request_sha256"],
        outcome=m["outcome"],
        created_at=m["created_at"].astimezone(UTC),
        expires_at=m["expires_at"].astimezone(UTC),
    )


async def get(db: AsyncSession, check_id: UUID) -> StoredCheck | None:
    r = (
        await db.execute(
            text(f"SELECT {_COLUMNS} FROM fm.purchase_checks WHERE id=:id"), {"id": check_id}
        )
    ).first()
    return None if r is None else _row(r)


async def by_idempotency(db: AsyncSession, key: str) -> StoredCheck | None:
    r = (
        await db.execute(
            text(f"SELECT {_COLUMNS} FROM fm.purchase_checks WHERE idempotency_key=:k"), {"k": key}
        )
    ).first()
    return None if r is None else _row(r)


async def insert(
    db: AsyncSession,
    *,
    tenant: UUID,
    check: StoredCheck,
    consent_id: UUID,
    request: dict[str, Any],
    idempotency_key: str,
) -> None:
    decision = check.outcome["decision"]
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.purchase_checks(tenant_id,id,farm_id,season_id,consent_id,
                request,request_sha256,outcome,outcome_sha256,primary_result,approvable,
                idempotency_key,actor_membership_id,created_at,expires_at) VALUES (:t,:id,:farm,
                :season,:consent,CAST(:req AS jsonb),:req_sha,CAST(:out AS jsonb),:out_sha,
                :primary,:approvable,:idem,:actor,:at,:exp)"""),
                dict(
                    t=tenant,
                    id=check.check_id,
                    farm=check.farm_id,
                    season=check.season_id,
                    consent=consent_id,
                    req=canonical_json(request),
                    req_sha=check.request_sha256,
                    out=canonical_json(check.outcome),
                    out_sha=canonical_hash(check.outcome),
                    primary=decision["primary"],
                    approvable=decision["approvable"],
                    idem=idempotency_key,
                    actor=check.actor_id,
                    at=check.created_at,
                    exp=check.expires_at,
                ),
            )
    except IntegrityError:
        raise AppError(
            code="WRITE_CONFLICT",
            message="Another request used this Idempotency-Key; retry to replay it",
            status_code=409,
            retryable=True,
        ) from None


@dataclass(frozen=True)
class StoredRequest:
    consent_id: UUID
    quote_id: UUID | None
    facts: dict[str, Any]


async def request_of(db: AsyncSession, check_id: UUID) -> StoredRequest | None:
    """The request a stored check answered, verified against its hash, for re-running it."""
    r = (
        await db.execute(
            text("SELECT consent_id,request,request_sha256 FROM fm.purchase_checks WHERE id=:id"),
            {"id": check_id},
        )
    ).first()
    if r is None:
        return None
    m = r._mapping
    if canonical_hash(m["request"]) != m["request_sha256"]:
        raise StoredCheckCorrupt("Purchase check request failed integrity check")
    req = m["request"]
    quote = req.get("quote_id")
    if str(m["consent_id"]) != req.get("consent_id"):
        raise StoredCheckCorrupt("Purchase check consent does not match its request")
    return StoredRequest(
        consent_id=m["consent_id"],
        quote_id=None if quote is None else UUID(quote),
        facts=req["facts"],
    )
