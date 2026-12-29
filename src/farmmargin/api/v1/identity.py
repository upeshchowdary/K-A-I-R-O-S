"""Local identity and purpose-specific consent endpoints."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import DataError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.api.deps import get_trace_id
from farmmargin.core.contracts import canonical_hash
from farmmargin.core.errors import AppError
from farmmargin.core.identity import LocalVerifier, TokenRejected
from farmmargin.infrastructure.member_scope import bind_member
from farmmargin.infrastructure.tenant_session import tenant_transaction

router = APIRouter(prefix="/api/v1", tags=["identity"])
bearer = HTTPBearer(auto_error=False)
STATEMENT_MS = "8000"  # the site gives up after 10 s
Purpose = Literal[
    "farm_records",
    "margin_analysis",
    "price_benchmark",
    "scheme_eligibility",
    "farm_media",
    "personalization",
]
FieldName = Literal[
    "area", "crop", "expenses", "sales", "prices", "eligibility_facts", "photos", "preferences"
]
# price_benchmark: the farm's recorded quotes join the tenant's anonymous price pool, and nothing else.
# scheme_eligibility: facts the farmer states for a scheme screening (age, land, income tax status)
# are kept with that screening only; they never feed the farm ledger or margins.
# farm_media: photos the farmer uploads for a season (crop, receipt, product label), kept only as a
# metadata-free re-encoding; revoking it hides them.
# personalization: opt-in typed farm preferences (no free text); revoking it stops new writes and hides
# stored preferences from context immediately (erasure is a separate farmer action).
SCOPES: dict[str, frozenset[str]] = {
    "farm_records": frozenset({"area", "crop"}),
    "margin_analysis": frozenset({"area", "crop", "expenses", "sales"}),
    "price_benchmark": frozenset({"prices"}),
    "scheme_eligibility": frozenset({"eligibility_facts"}),
    "farm_media": frozenset({"photos"}),
    "personalization": frozenset({"preferences"}),
}


class Member(BaseModel):
    membership_id: UUID
    tenant_id: UUID
    role: str


class ConsentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    farm_id: UUID
    purpose: Purpose
    fields: Annotated[set[FieldName], Field(min_length=1, max_length=4)]
    version: Literal[1]
    expires_at: AwareDatetime


class ConsentRecord(BaseModel):
    id: UUID
    farm_id: UUID
    purpose: str
    fields: list[str]
    version: int
    expires_at: datetime
    revoked_at: datetime | None


@dataclass
class Context:
    db: AsyncSession
    member: Member
    trace_id: str

    async def audit(self, kind: str, record: BaseModel) -> None:
        await self.db.execute(
            text(
                """INSERT INTO fm.audit_events(tenant_id,actor_membership_id,trace_id,kind,payload_sha256) VALUES (:tenant,:actor,:trace,:kind,:digest)"""
            ),
            dict(
                tenant=self.member.tenant_id,
                actor=self.member.membership_id,
                trace=self.trace_id,
                kind=kind,
                digest=canonical_hash(record),
            ),
        )


def denied() -> AppError:
    return AppError(code="FORBIDDEN", message="Operation outside authorized scope", status_code=403)


async def identity(
    request: Request, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
) -> AsyncIterator[Context]:
    verifier: LocalVerifier | None = request.app.state.identity_verifier
    if verifier is None:
        raise AppError(
            code="IDENTITY_UNAVAILABLE", message="Local identity is unconfigured", status_code=503
        )
    if credentials is None:
        raise AppError(
            code="UNAUTHENTICATED", message="Bearer access token required", status_code=401
        )
    try:
        claims = await asyncio.to_thread(verifier.verify, credentials.credentials)
    except TokenRejected:
        raise AppError(
            code="UNAUTHENTICATED", message="Invalid access token", status_code=401
        ) from None
    except OSError:
        raise AppError(
            code="IDENTITY_UNAVAILABLE", message="Identity keys unavailable", status_code=503
        ) from None
    try:
        async with tenant_transaction(request.app.state.identity_sessions, claims.tenant) as db:
            # Nothing here may wait longer than the caller does, or waiting writers drain the pool.
            await db.execute(
                text("SELECT set_config('statement_timeout',:ms,true)"), {"ms": STATEMENT_MS}
            )
            role = await bind_member(db, claims)
            if role is None:
                raise denied()
            yield Context(
                db,
                Member(membership_id=claims.membership, tenant_id=claims.tenant, role=role),
                get_trace_id(request),
            )
    except DataError:
        # The database is well; the value sent cannot be stored. A 503 would be retried for ever.
        raise AppError(
            code="INVALID_VALUE", message="A value cannot be stored", status_code=422
        ) from None
    except (SQLAlchemyError, PermissionError):
        raise AppError(
            code="IDENTITY_UNAVAILABLE",
            message="Identity storage unavailable",
            status_code=503,
            retryable=True,
        ) from None


Authorized = Annotated[Context, Depends(identity, scope="function")]


@router.get("/me")
async def me(ctx: Authorized) -> Member:
    if ctx.member.role == "admin":
        await ctx.audit("ADMIN_SELF_READ", ctx.member)
    return ctx.member


@router.post("/consents", status_code=201)
async def grant(body: ConsentInput, ctx: Authorized) -> ConsentRecord:
    if ctx.member.role != "farmer":
        raise denied()
    if not body.fields <= SCOPES[body.purpose]:
        raise AppError(code="INVALID_SCOPE", message="Fields outside this purpose", status_code=422)
    if not await ctx.db.scalar(
        text("SELECT CAST(:expiry AS timestamptz)>clock_timestamp()"), {"expiry": body.expires_at}
    ):
        raise AppError(code="INVALID_EXPIRY", message="Future expiry required", status_code=422)
    result = await ctx.db.execute(
        text("""INSERT INTO fm.consents(tenant_id,farm_id,membership_id,actor_membership_id,
        purpose,fields,version,expires_at) SELECT tenant_id,farm_id,membership_id,membership_id,:purpose,
        CAST(:fields AS text[]),1,:expiry FROM fm.farm_owners WHERE farm_id=:farm AND membership_id=:member
        RETURNING id,farm_id,purpose,fields,version,expires_at,revoked_at"""),
        dict(
            purpose=body.purpose,
            fields=sorted(body.fields),
            expiry=body.expires_at,
            farm=body.farm_id,
            member=ctx.member.membership_id,
        ),
    )
    row = result.mappings().one_or_none()
    if row is None:
        raise denied()
    record = ConsentRecord.model_validate(row)
    await ctx.audit("CONSENT_GRANTED", record)
    return record


@router.post("/consents/{consent_id}/revoke")
async def revoke(consent_id: UUID, ctx: Authorized) -> ConsentRecord:
    # Lock before transition to make concurrent revoke retries idempotent.
    rec = (
        (
            await ctx.db.execute(
                text("""SELECT id,farm_id,purpose,fields,version,expires_at,revoked_at
        FROM fm.consents WHERE id=:id FOR UPDATE"""),
                {"id": consent_id},
            )
        )
        .mappings()
        .one_or_none()
    )
    if rec is None:
        raise AppError(code="NOT_FOUND", message="Consent unavailable", status_code=404)
    if rec["revoked_at"] is None:
        rec = (
            (
                await ctx.db.execute(
                    text("""UPDATE fm.consents SET revoked_at=clock_timestamp() WHERE id=:id
            RETURNING id,farm_id,purpose,fields,version,expires_at,revoked_at"""),
                    {"id": consent_id},
                )
            )
            .mappings()
            .one()
        )
        await ctx.audit("CONSENT_REVOKED", ConsentRecord.model_validate(rec))
    return ConsentRecord.model_validate(rec)
