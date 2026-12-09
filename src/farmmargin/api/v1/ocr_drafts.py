"""F03-T02 OCR drafts of receipts and product labels the farmer photographed (P06 media).

- `POST /media/{id}/ocr-drafts?consent_id=`: the server reads the farm's own ACCEPTED RECEIPT or
  PRODUCT_LABEL image with its configured OCR engine and stores an editable draft. The client sends
  no OCR output. No engine configured: 503 `OCR_UNAVAILABLE`. The same image already drafted for
  this farm returns that draft (200, `duplicate=true`). The consent must be the image's own active
  `farm_media`/`photos` consent.
- `GET /ocr-drafts/{id}`: the draft, every field's confirmation state, and `posted=false`.
- `POST /ocr-drafts/{id}/confirmations`: the farmer confirms, corrects or marks absent fields
  (append-only, before/after kept). CONFIRMED once every critical field is resolved; a receipt
  whose supplier and invoice number match another confirmed receipt of the farm becomes
  DUPLICATE_INVOICE and is not recorded twice. A CONFIRMED draft is closed (409).
Farmer only, own farm (another farm's image or draft is 404). Every POST needs an
`Idempotency-Key`. Responses and logs never carry image bytes; OCR text stays in the owner's draft.
"""

import asyncio
from contextlib import asynccontextmanager
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, ConfigDict, Field

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, bearer, denied, identity
from farmmargin.application.ocr_drafts import (
    ConfirmationRecord,
    DraftState,
    DraftStatus,
    OcrDraft,
    OcrMismatch,
    build_draft,
    catalog_fingerprint,
    invoice_key,
    read_invoice_key,
    state,
)
from farmmargin.application.reference_review import build_catalog
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_hash
from farmmargin.core.errors import AppError
from farmmargin.domain.procurement.ocr import (
    ChangeRequest,
    ConfirmationRejected,
    changes,
    resolve,
)
from farmmargin.infrastructure import media_store, ocr_draft_store, reference_store
from farmmargin.infrastructure.consent import permits_processing
from farmmargin.infrastructure.object_store import (
    ContentStore,
    ObjectMissing,
    StoredObjectCorrupt,
)
from farmmargin.intelligence.multimodal.ocr_engine import OcrEngine
from farmmargin.intelligence.multimodal.ocr_types import OcrResult

router = APIRouter(prefix="/api/v1", tags=["ocr-drafts"])
verified = asynccontextmanager(identity)
OCR_SECONDS = 90
SLOT_WAIT_SECONDS = 30


class DraftOut(BaseModel):
    duplicate: bool
    draft: OcrDraft
    state: DraftState


class ConfirmationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    changes: list[ChangeRequest] = Field(min_length=1, max_length=500)


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def _integrity() -> AppError:
    return AppError(
        code="REFERENCE_INTEGRITY", message="Stored record failed integrity check", status_code=500
    )


def _no_consent() -> AppError:
    return AppError(
        code="CONSENT_REQUIRED", message="Active consent for this data required", status_code=403
    )


def _idempotency_conflict() -> AppError:
    return AppError(
        code="IDEMPOTENCY_CONFLICT",
        message="Idempotency-Key reused with a different request",
        status_code=409,
    )


def _unavailable(code: str, message: str) -> AppError:
    return AppError(code=code, message=message, status_code=503, retryable=True)


def _lock_key(farm: UUID) -> str:
    return f"fm.ocr_drafts:{farm}"


async def _out(ctx: Context, stored: ocr_draft_store.StoredDraft, *, duplicate: bool) -> DraftOut:
    records = [c.record for c in await ocr_draft_store.confirmations(ctx.db, stored.draft.draft_id)]
    return DraftOut(duplicate=duplicate, draft=stored.draft, state=state(stored.draft, records))


async def _image(ctx: Context, media_id: UUID, consent_id: UUID) -> media_store.StoredMedia:
    """The farmer's own receipt/label image record, under its own still-active consent."""
    if ctx.member.role != "farmer":
        raise denied()
    try:
        stored = await media_store.get(ctx.db, media_id)
    except media_store.StoredMediaCorrupt:
        raise _integrity() from None
    if stored is None:  # another farm's image, or its consent lapsed (RLS)
        raise _missing()
    if stored.record.kind == "CROP_PHOTO":
        raise AppError(
            code="NOT_A_DOCUMENT",
            message="Only receipt and product label images are drafted",
            status_code=422,
        )
    if stored.consent_id != consent_id or not await permits_processing(
        ctx.db,
        consent_id=consent_id,
        farm_id=stored.record.farm_id,
        purpose="farm_media",
        fields=frozenset({"photos"}),
        version=1,
    ):
        raise _no_consent()
    return stored


async def _existing(
    ctx: Context, stored: media_store.StoredMedia, key: str, request_sha: str
) -> DraftOut | None:
    rec = stored.record
    try:
        prior = await ocr_draft_store.by_idempotency(ctx.db, key)
        if prior is not None:
            if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
                raise _idempotency_conflict()
            return await _out(ctx, prior, duplicate=False)
        same = await ocr_draft_store.for_image(
            ctx.db, rec.farm_id, rec.media_id, rec.image.stored_sha256
        )
        return None if same is None else await _out(ctx, same, duplicate=True)
    except ocr_draft_store.StoredDraftCorrupt:
        raise _integrity() from None


async def _read(request: Request, engine: OcrEngine, data: bytes, language: str) -> OcrResult:
    """Run the blocking engine in a worker thread, one image at a time (bounded memory)."""
    slots: asyncio.Semaphore = request.app.state.ocr_slots
    try:
        async with asyncio.timeout(SLOT_WAIT_SECONDS):
            await slots.acquire()
    except TimeoutError:
        raise _unavailable("OCR_BUSY", "Text reading is busy; retry") from None
    languages = ("en",) if language == "en" else (language, "en")
    worker = asyncio.create_task(asyncio.to_thread(engine.read, data, languages=languages))

    def finished(task: asyncio.Task[OcrResult]) -> None:
        slots.release()
        if not task.cancelled():
            task.exception()  # Observe failures after request cancellation or timeout.

    worker.add_done_callback(finished)
    try:
        async with asyncio.timeout(OCR_SECONDS):
            result = await asyncio.shield(worker)
    except TimeoutError:
        raise _unavailable("OCR_FAILED", "Text reading timed out; retry") from None
    except Exception:  # an adapter failure of any kind is a typed refusal, never partial text
        raise _unavailable("OCR_FAILED", "Text reading failed; retry") from None
    if not isinstance(result, OcrResult):
        raise _unavailable("OCR_FAILED", "Text reading failed; retry")
    return result


@router.post("/media/{media_id}/ocr-drafts", status_code=201)
async def create_draft(
    media_id: UUID,
    request: Request,
    response: Response,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    clock: Annotated[Clock, Depends(get_clock)],
    consent_id: Annotated[UUID, Query()],
    idempotency_key: Annotated[UUID, Header()],
    language: Annotated[
        Literal["te", "hi", "en"],
        Query(description="Script to read alongside English on first draft creation"),
    ] = "te",
) -> DraftOut:
    key = str(idempotency_key)
    request_sha = canonical_hash(
        dict(media_id=str(media_id), consent_id=str(consent_id), language=language)
    )
    async with verified(request, credentials) as ctx:
        stored = await _image(ctx, media_id, consent_id)
        if (found := await _existing(ctx, stored, key, request_sha)) is not None:
            response.status_code = 200
            return found
    engine: OcrEngine | None = getattr(request.app.state, "ocr_engine", None)
    if engine is None:
        raise AppError(
            code="OCR_UNAVAILABLE",
            message="No text reader is configured; enter the values by hand",
            status_code=503,
        )
    store: ContentStore = request.app.state.media_store
    try:
        data = await asyncio.to_thread(store.get, stored.record.image.stored_sha256)
    except ObjectMissing:
        raise _missing() from None  # erased after its consent lapsed
    except StoredObjectCorrupt:
        raise _integrity() from None
    except OSError:
        raise _unavailable("STORAGE_UNAVAILABLE", "Media storage unavailable") from None
    result = await _read(request, engine, data, language)

    async with verified(request, credentials) as ctx:
        stored = await _image(ctx, media_id, consent_id)  # consent row share-locked from here
        farm = stored.record.farm_id
        await ocr_draft_store.lock(ctx.db, _lock_key(farm))
        if (found := await _existing(ctx, stored, key, request_sha)) is not None:
            response.status_code = 200
            return found
        try:
            rows = await reference_store.load(ctx.db, "CATALOG_PRODUCT")
        except reference_store.StoredReferenceCorrupt:
            raise _integrity() from None
        try:
            draft = build_draft(
                draft_id=uuid4(),
                media=stored.record,
                result=result,
                catalog=build_catalog(rows),
                catalog_sha256=catalog_fingerprint(rows),
                now=clock.now_utc(),
            )
        except OcrMismatch:
            raise _unavailable("OCR_FAILED", "Text reading did not match the image") from None
        seen = read_invoice_key(draft.document)
        if seen is not None and await ocr_draft_store.invoice_confirmed(ctx.db, farm, seen):
            draft = draft.model_copy(update={"duplicate_invoice_candidate": True})
        await ocr_draft_store.insert_draft(
            ctx.db,
            tenant=ctx.member.tenant_id,
            actor=ctx.member.membership_id,
            consent_id=consent_id,
            draft=draft,
            request_sha256=request_sha,
            idempotency_key=key,
        )
        out = DraftOut(duplicate=False, draft=draft, state=state(draft, []))
        await ctx.audit("OCR_DRAFT_CREATED", out)
        return out


async def _draft(ctx: Context, draft_id: UUID) -> ocr_draft_store.StoredDraft:
    if ctx.member.role != "farmer":
        raise denied()
    try:
        stored = await ocr_draft_store.get(ctx.db, draft_id)
    except ocr_draft_store.StoredDraftCorrupt:
        raise _integrity() from None
    if stored is None:  # another farm's draft, or its image consent lapsed (RLS)
        raise _missing()
    return stored


@router.get("/ocr-drafts/{draft_id}")
async def get_draft(draft_id: UUID, ctx: Authorized, response: Response) -> DraftOut:
    response.headers["Cache-Control"] = "private, no-store"
    stored = await _draft(ctx, draft_id)
    try:
        return await _out(ctx, stored, duplicate=False)
    except ocr_draft_store.StoredDraftCorrupt:
        raise _integrity() from None


@router.post("/ocr-drafts/{draft_id}/confirmations", status_code=201)
async def confirm_fields(
    draft_id: UUID,
    body: ConfirmationBody,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
    response: Response,
) -> DraftOut:
    stored = await _draft(ctx, draft_id)
    draft = stored.draft
    if not await permits_processing(
        ctx.db,
        consent_id=stored.consent_id,
        farm_id=draft.farm_id,
        purpose="farm_media",
        fields=frozenset({"photos"}),
        version=1,
    ):
        raise _no_consent()
    await ocr_draft_store.lock(ctx.db, _lock_key(draft.farm_id))
    key = str(idempotency_key)
    request_sha = canonical_hash(
        dict(draft_id=str(draft_id), changes=[c.model_dump(mode="json") for c in body.changes])
    )
    try:
        prior = await ocr_draft_store.confirmation_by_idempotency(ctx.db, key)
        if prior is not None:
            if prior.request_sha256 != request_sha or prior.actor_id != ctx.member.membership_id:
                raise _idempotency_conflict()
            response.status_code = 200
            return await _out(ctx, stored, duplicate=False)
        records = [c.record for c in await ocr_draft_store.confirmations(ctx.db, draft_id)]
    except ocr_draft_store.StoredDraftCorrupt:
        raise _integrity() from None
    if state(draft, records).status == "CONFIRMED":
        raise AppError(
            code="DRAFT_CLOSED", message="This draft is already confirmed", status_code=409
        )
    recorded = [c for r in records for c in r.changes]
    try:
        new = changes(draft.document, recorded, body.changes, upload_day=draft.upload_day)
    except ConfirmationRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=422) from None
    resolved = resolve(draft.document, [*recorded, *new])
    bill: str | None = None
    status: DraftStatus = "DRAFT"
    if resolved.complete:
        status = "CONFIRMED"
        if resolved.invoice_identity is not None:
            bill = invoice_key(*resolved.invoice_identity)
            if await ocr_draft_store.invoice_confirmed(ctx.db, draft.farm_id, bill):
                status, bill = "DUPLICATE_INVOICE", None
    record = ConfirmationRecord(
        confirmation_id=uuid4(),
        draft_id=draft_id,
        sequence=len(records) + 1,
        created_at=clock.now_utc(),
        changes=new,
        status_after=status,
    )
    await ocr_draft_store.insert_confirmation(
        ctx.db,
        tenant=ctx.member.tenant_id,
        actor=ctx.member.membership_id,
        farm=draft.farm_id,
        consent_id=stored.consent_id,
        record=record,
        request_sha256=request_sha,
        idempotency_key=key,
    )
    if bill is not None and not await ocr_draft_store.claim_invoice(
        ctx.db,
        tenant=ctx.member.tenant_id,
        actor=ctx.member.membership_id,
        farm=draft.farm_id,
        invoice_key_sha256=bill,
        draft_id=draft_id,
        confirmation_id=record.confirmation_id,
        at=record.created_at,
    ):
        raise AppError(
            code="WRITE_CONFLICT",
            message="Another request changed this record; reload and retry",
            status_code=409,
            retryable=True,
        )
    out = DraftOut(duplicate=False, draft=draft, state=state(draft, [*records, record]))
    await ctx.audit("OCR_DRAFT_CONFIRMED", out)
    return out
