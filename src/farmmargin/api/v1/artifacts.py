"""Bounded synthetic evidence uploads and authenticated, short-lived downloads."""

import asyncio
import hashlib
import hmac
import time
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Annotated
from uuid import UUID

from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel
from sqlalchemy import text
from valkey.exceptions import ValkeyError

from farmmargin.api.v1.identity import Authorized, Context, bearer, identity
from farmmargin.core.artifact_codec import LIMIT, MEDIA_TYPE, ArtifactCodec, decode_sale
from farmmargin.core.errors import AppError

router = APIRouter(prefix="/api/v1", tags=["evidence"])
verified = asynccontextmanager(identity)


class Uploaded(BaseModel):
    artifact_id: UUID
    evidence_id: UUID
    sha256: str
    expires_at: datetime


class ArtifactInfo(Uploaded):
    size_bytes: int
    media_type: str
    download_url: str


class EvidenceInfo(BaseModel):
    id: UUID
    artifact_id: UUID
    source_uri: str
    version: str
    effective_at: datetime | None
    observed_at: datetime | None
    available_at: datetime
    quality: str
    license_ref: str
    review_ref: str


def missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def codec(request: Request) -> ArtifactCodec:
    value: ArtifactCodec | None = request.app.state.artifact_codec
    if not value:
        raise AppError(
            code="STORAGE_UNAVAILABLE", message="Local storage key unavailable", status_code=503
        )
    return value


async def scope(ctx: Context, consent: UUID) -> None:
    if not await ctx.db.scalar(
        text("""SELECT true FROM fm.consents WHERE id=:id AND revoked_at IS NULL
        AND expires_at>clock_timestamp() AND purpose='margin_analysis' AND version=1 AND 'sales'=ANY(fields)
        FOR SHARE"""),
        {"id": consent},
    ):
        raise AppError(code="FORBIDDEN", message="Active sales consent required", status_code=403)


@router.post(
    "/artifacts/uploads",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {MEDIA_TYPE: {"schema": {"type": "string", "format": "binary"}}},
        }
    },
)
async def upload(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    consent_id: Annotated[UUID, Header(alias="X-Consent-ID")],
    checksum: Annotated[str, Header(alias="X-Content-SHA256", pattern="^[0-9a-f]{64}$")],
) -> Uploaded:
    async with verified(request, credentials) as ctx:
        await scope(ctx, consent_id)
    crypt = codec(request)
    if (
        request.headers.get("content-type") != MEDIA_TYPE
        or request.headers.get("content-encoding", "identity") != "identity"
    ):
        raise AppError(
            code="UNSUPPORTED_TYPE", message="Unsupported content format", status_code=415
        )
    if "content-disposition" in request.headers:
        raise AppError(
            code="INVALID_METADATA", message="File names are not accepted", status_code=422
        )
    raw = bytearray()
    digest = hashlib.sha256()
    try:
        async with asyncio.timeout(5):
            async for chunk in request.stream():
                if len(raw) + len(chunk) > LIMIT:
                    raise AppError(
                        code="TOO_LARGE", message="Upload exceeds size limit", status_code=413
                    )
                raw.extend(chunk)
                digest.update(chunk)
    except TimeoutError:
        raise AppError(code="TIMEOUT", message="Upload timed out", status_code=408) from None
    if not hmac.compare_digest(checksum, digest.hexdigest()):
        raise AppError(code="CHECKSUM_MISMATCH", message="Upload digest mismatch", status_code=422)
    try:
        size = len(raw)
        cipher = crypt.seal(decode_sale(bytes(raw)))
    except ValueError:
        raise AppError(
            code="INVALID_CONTENT", message="Invalid synthetic sale record", status_code=422
        ) from None
    finally:
        raw.clear()
    async with verified(request, credentials) as ctx:
        await scope(ctx, consent_id)
        args = dict(
            t=ctx.member.tenant_id,
            m=ctx.member.membership_id,
            c=consent_id,
            d=checksum,
            mt=MEDIA_TYPE,
            n=size,
        )
        await ctx.db.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
            {"key": f"artifact:{args['t']}:{args['m']}:{consent_id}:{checksum}"},
        )
        row = (
            (
                await ctx.db.execute(
                    text("""SELECT a.id AS artifact_id,e.id AS evidence_id,a.sha256,a.expires_at
            FROM fm.artifacts a JOIN fm.evidence e ON e.artifact_id=a.id WHERE a.consent_id=:c AND a.sha256=:d"""),
                    args,
                )
            )
            .mappings()
            .one_or_none()
        )
        if row is not None:
            return Uploaded.model_validate(row)
        artifact = (
            await ctx.db.execute(
                text("""INSERT INTO fm.artifacts(tenant_id,member_id,consent_id,sha256,size_bytes,media_type,quarantine_status,expires_at)
            SELECT :t,:m,id,:d,:n,:mt,'CLEAN',least(expires_at,clock_timestamp()+interval '24 hours') FROM fm.consents WHERE id=:c
            RETURNING id,expires_at"""),
                args,
            )
        ).one()
        args.update(a=artifact.id, expiry=artifact.expires_at, cipher=cipher)
        await ctx.db.execute(
            text("""INSERT INTO fm.artifact_content(tenant_id,id,consent_id,expires_at,ciphertext)
            VALUES(:t,:a,:c,:expiry,:cipher)"""),
            args,
        )
        evidence = await ctx.db.scalar(
            text("""INSERT INTO fm.evidence(tenant_id,artifact_id,source_uri,version,quality,available_at,license_ref,review_ref)
            VALUES(:t,:a,:uri,'1','SYNTHETIC',clock_timestamp(),'local-synthetic-only','strict-sale-decoder-v1') RETURNING id"""),
            args | {"uri": f"urn:fm:artifact:{artifact.id}"},
        )
        result = Uploaded(
            artifact_id=artifact.id,
            evidence_id=evidence,
            sha256=checksum,
            expires_at=artifact.expires_at,
        )
        await ctx.audit("ARTIFACT_STORED", result)
        return result


@router.get("/artifacts/{artifact_id}")
async def metadata(
    artifact_id: UUID, request: Request, response: Response, ctx: Authorized
) -> ArtifactInfo:
    response.headers["Cache-Control"] = "private, no-store"
    row = (
        (
            await ctx.db.execute(
                text("""SELECT a.id AS artifact_id,e.id AS evidence_id,a.sha256,a.expires_at,
        a.size_bytes,a.media_type,a.consent_id FROM fm.artifacts a JOIN fm.evidence e ON a.id=e.artifact_id WHERE a.id=:id"""),
                {"id": artifact_id},
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise missing()
    crypt = codec(request)
    args = (
        ctx.member.tenant_id,
        ctx.member.membership_id,
        row["consent_id"],
        artifact_id,
        row["sha256"],
    )
    now = int(time.time())
    key = crypt.binding(*args).decode("ascii")
    ticket = crypt.ticket(*args, now=now)
    cache = request.app.state.artifact_cache
    if cache is not None:
        try:
            async with asyncio.timeout(0.15):
                cached = await cache.get(key)
                if isinstance(cached, str) and crypt.authorized(cached, *args, now=now):
                    ticket = cached
                else:
                    await cache.set(key, ticket, ex=30)
        except (TimeoutError, ValkeyError, OSError, UnicodeError):
            pass  # Cache is disposable. The fresh ticket above remains valid.
    return ArtifactInfo.model_validate(
        dict(row) | {"download_url": f"/api/v1/artifacts/{artifact_id}/content?ticket={ticket}"}
    )


@router.get("/artifacts/{artifact_id}/content", response_class=Response)
async def download(
    artifact_id: UUID,
    request: Request,
    ctx: Authorized,
    ticket: Annotated[str, Query(max_length=2048)],
) -> Response:
    row = (
        await ctx.db.execute(
            text("""SELECT a.sha256,a.consent_id,b.ciphertext FROM fm.artifacts a
        JOIN fm.artifact_content b ON b.id=a.id AND b.tenant_id=a.tenant_id WHERE a.id=:id"""),
            {"id": artifact_id},
        )
    ).one_or_none()
    if row is None:
        raise missing()
    await scope(ctx, row.consent_id)
    crypt = codec(request)
    if not crypt.authorized(
        ticket,
        ctx.member.tenant_id,
        ctx.member.membership_id,
        row.consent_id,
        artifact_id,
        row.sha256,
        now=int(time.time()),
    ):
        raise missing()
    try:
        data = crypt.open(bytes(row.ciphertext), row.sha256)
    except (InvalidToken, ValueError):
        raise AppError(
            code="STORAGE_UNAVAILABLE", message="Content unavailable", status_code=503
        ) from None
    return Response(
        data,
        media_type=MEDIA_TYPE,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/evidence/{evidence_id}")
async def evidence(evidence_id: UUID, ctx: Authorized) -> EvidenceInfo:
    row = (
        (
            await ctx.db.execute(
                text("""SELECT id,artifact_id,source_uri,version,effective_at,observed_at,available_at,
        quality,license_ref,review_ref FROM fm.evidence WHERE id=:id"""),
                {"id": evidence_id},
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise missing()
    return EvidenceInfo.model_validate(row)
