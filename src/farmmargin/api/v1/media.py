"""P06-T01 farm image upload: `POST /seasons/{id}/media`, `GET /media/{id}`.

Farmer only, on a season of a farm they own, under an active `farm_media` consent with `photos`.
The body is the raw image (JPEG, PNG or WebP; the format is taken from the bytes, never from the
Content-Type or a file name, and a Content-Disposition is refused). Every POST needs an
`Idempotency-Key`. The body is read and inspected outside any database transaction; the write
transaction re-checks the owner and the consent before anything is stored.

Answers:
- 201 ACCEPTED: the metadata-free re-encoding is stored and a record is returned;
- 200 ACCEPTED with `duplicate=true`: this farm already holds the same upload or the same image
  (under a consent that is still active); that record is returned and nothing new is stored;
- 200 replay: the same request under the same key returns its record;
- 200 RETAKE: the image is readable but not usable (too small, blurry, dark or blown out); nothing
  is stored, the reasons and metrics say what to fix;
- 413/415/422: refused by the security gate; nothing is stored.
The response never contains a storage path, file name or metadata value.
"""

import asyncio
from contextlib import asynccontextmanager
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, bearer, denied, identity
from farmmargin.application.media import MediaKind, MediaRecord, upload_request_sha
from farmmargin.core.clock import Clock
from farmmargin.core.errors import AppError
from farmmargin.infrastructure import farm_store, media_store
from farmmargin.infrastructure.consent import permits_processing
from farmmargin.infrastructure.object_store import ContentStore
from farmmargin.intelligence.multimodal import (
    GateOutcome,
    GateRejected,
    ImagePolicy,
    QualityCheck,
    inspect_image,
)

router = APIRouter(prefix="/api/v1", tags=["media"])
verified = asynccontextmanager(identity)
CONTENT_TYPES = ("image/jpeg", "image/png", "image/webp", "application/octet-stream")
UPLOAD_SECONDS = 120  # slow rural links; the body is read outside any transaction
SLOT_WAIT_SECONDS = 30


class MediaOut(BaseModel):
    status: Literal["ACCEPTED", "RETAKE"]
    duplicate: bool
    media: MediaRecord | None  # the stored record; None for RETAKE (nothing stored)
    quality: QualityCheck


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def _integrity() -> AppError:
    return AppError(
        code="REFERENCE_INTEGRITY", message="Stored record failed integrity check", status_code=500
    )


def _stored_out(stored: media_store.StoredMedia, *, duplicate: bool) -> MediaOut:
    return MediaOut(
        status="ACCEPTED", duplicate=duplicate, media=stored.record, quality=stored.record.quality
    )


async def _authorize(ctx: Context, season_id: UUID, consent_id: UUID) -> UUID:
    """The season's farm, when the caller is its owning farmer under an active photo consent."""
    if ctx.member.role != "farmer":
        raise denied()
    farm = await farm_store.season_farm(ctx.db, season_id)
    if farm is None or await farm_store.owned_farm_name(ctx.db, farm, lock=False) is None:
        raise _missing()  # another farmer's season is not disclosed
    if not await permits_processing(
        ctx.db,
        consent_id=consent_id,
        farm_id=farm,
        purpose="farm_media",
        fields=frozenset({"photos"}),
        version=1,
    ):
        raise AppError(
            code="CONSENT_REQUIRED",
            message="Active consent for this data required",
            status_code=403,
        )
    return farm


def _check_headers(request: Request, limit: int) -> None:
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if (
        media_type not in CONTENT_TYPES
        or request.headers.get("content-encoding", "identity") != "identity"
    ):
        raise AppError(
            code="UNSUPPORTED_MEDIA_TYPE",
            message="Send the image bytes as image/jpeg, image/png, image/webp or octet-stream",
            status_code=415,
        )
    if "content-disposition" in request.headers:
        raise AppError(
            code="INVALID_METADATA", message="File names are not accepted", status_code=422
        )
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > limit:
        raise AppError(code="TOO_LARGE", message="Upload exceeds size limit", status_code=413)


async def _read_body(request: Request, limit: int) -> bytes:
    raw = bytearray()
    try:
        async with asyncio.timeout(UPLOAD_SECONDS):
            async for chunk in request.stream():
                if len(raw) + len(chunk) > limit:
                    raise AppError(
                        code="TOO_LARGE", message="Upload exceeds size limit", status_code=413
                    )
                raw.extend(chunk)
    except TimeoutError:
        raise AppError(code="TIMEOUT", message="Upload timed out", status_code=408) from None
    return bytes(raw)


async def _inspect(request: Request, data: bytes, policy: ImagePolicy) -> GateOutcome:
    """Decode in a worker thread, at most a few images at a time (bounded memory)."""
    slots: asyncio.Semaphore = request.app.state.media_slots
    try:
        async with asyncio.timeout(SLOT_WAIT_SECONDS):
            await slots.acquire()
    except TimeoutError:
        raise AppError(
            code="MEDIA_BUSY",
            message="Image checks are busy; retry",
            status_code=503,
            retryable=True,
        ) from None
    try:
        return await asyncio.to_thread(inspect_image, data, policy)
    except GateRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=exc.status) from None
    finally:
        slots.release()


@router.post(
    "/seasons/{season_id}/media",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                t: {"schema": {"type": "string", "format": "binary"}} for t in CONTENT_TYPES
            },
        }
    },
)
async def upload_media(
    season_id: UUID,
    request: Request,
    response: Response,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    clock: Annotated[Clock, Depends(get_clock)],
    consent_id: Annotated[UUID, Query()],
    kind: Annotated[MediaKind, Query()],
    idempotency_key: Annotated[UUID, Header()],
) -> MediaOut:
    policy: ImagePolicy = request.app.state.media_policy
    async with verified(request, credentials) as ctx:
        await _authorize(ctx, season_id, consent_id)
    _check_headers(request, policy.max_bytes)
    store: ContentStore = request.app.state.media_store
    outcome = await _inspect(request, await _read_body(request, policy.max_bytes), policy)
    facts = outcome.facts
    key = str(idempotency_key)
    request_sha = upload_request_sha(season_id, consent_id, kind, facts.original_sha256)
    async with verified(request, credentials) as ctx:
        farm = await _authorize(ctx, season_id, consent_id)  # consent row share-locked from here
        await media_store.lock_farm(ctx.db, farm)
        try:
            prior = await media_store.by_idempotency(ctx.db, key)
            existing = await media_store.duplicate(
                ctx.db, farm, facts.original_sha256, facts.stored_sha256
            )
        except media_store.StoredMediaCorrupt:
            raise _integrity() from None
        if prior is not None:
            if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
                raise AppError(
                    code="IDEMPOTENCY_CONFLICT",
                    message="Idempotency-Key reused with a different request",
                    status_code=409,
                )
            response.status_code = 200
            return _stored_out(prior, duplicate=False)
        if existing is not None:
            response.status_code = 200
            return _stored_out(existing, duplicate=True)
        if outcome.quality.verdict == "RETAKE":
            out = MediaOut(status="RETAKE", duplicate=False, media=None, quality=outcome.quality)
            await ctx.audit("MEDIA_RETAKE", out)
            response.status_code = 200
            return out
        record = MediaRecord(
            media_id=uuid4(),
            farm_id=farm,
            season_id=season_id,
            kind=kind,
            created_at=clock.now_utc(),
            image=facts,
            quality=outcome.quality,
            policy_version=outcome.policy_version,
        )
        # Bytes first: a row never names a missing object (an object without a row is unreachable).
        # The object lock (held to commit) keeps the retention job from deleting these bytes
        # between `put` finding them already stored and this row becoming visible.
        await media_store.lock_object(ctx.db, facts.stored_sha256)
        try:
            address = await asyncio.to_thread(store.put, outcome.stored)
        except OSError:
            raise AppError(
                code="STORAGE_UNAVAILABLE",
                message="Media storage unavailable",
                status_code=503,
                retryable=True,
            ) from None
        if address != facts.stored_sha256:
            raise _integrity()
        await media_store.insert(
            ctx.db,
            tenant=ctx.member.tenant_id,
            actor=ctx.member.membership_id,
            consent_id=consent_id,
            record=record,
            request_sha256=request_sha,
            idempotency_key=key,
        )
        out = MediaOut(status="ACCEPTED", duplicate=False, media=record, quality=record.quality)
        await ctx.audit("MEDIA_STORED", out)
        return out


@router.get("/media/{media_id}")
async def get_media(media_id: UUID, ctx: Authorized, response: Response) -> MediaOut:
    if ctx.member.role != "farmer":
        raise denied()
    response.headers["Cache-Control"] = "private, no-store"
    try:
        stored = await media_store.get(ctx.db, media_id)
    except media_store.StoredMediaCorrupt:
        raise _integrity() from None
    if stored is None:  # another farmer's, or its consent was revoked or expired (RLS)
        raise _missing()
    return _stored_out(stored, duplicate=False)
