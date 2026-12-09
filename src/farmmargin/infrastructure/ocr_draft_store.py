"""PostgreSQL OCR drafts, confirmations and confirmed invoice keys (migration 023_ocr_drafts):
append-only, owner-only RLS; drafts and confirmations also need the image's consent to be live.

Loaded documents are re-hashed and re-validated, so an edited row fails closed.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.application.ocr_drafts import ConfirmationRecord, OcrDraft
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError


class StoredDraftCorrupt(RuntimeError):
    """A stored draft or confirmation no longer matches its hash."""


@dataclass(frozen=True)
class StoredDraft:
    draft: OcrDraft
    consent_id: UUID
    actor_id: UUID
    request_sha256: str


@dataclass(frozen=True)
class StoredConfirmation:
    record: ConfirmationRecord
    actor_id: UUID
    request_sha256: str


def _checked(document: Any, sha: str) -> str:
    if canonical_hash(document) != sha:
        raise StoredDraftCorrupt("Stored record failed integrity check")
    return canonical_json(document)


_DRAFT = "document,document_sha256,consent_id,actor_membership_id,request_sha256"
_CONF = "document,document_sha256,actor_membership_id,request_sha256"


def _draft(r: Any) -> StoredDraft:
    m = r._mapping
    try:
        draft = OcrDraft.model_validate_json(_checked(m["document"], m["document_sha256"]))
    except ValueError:
        raise StoredDraftCorrupt("Stored draft failed validation") from None
    return StoredDraft(draft, m["consent_id"], m["actor_membership_id"], m["request_sha256"])


def _confirmation(r: Any) -> StoredConfirmation:
    m = r._mapping
    try:
        record = ConfirmationRecord.model_validate_json(
            _checked(m["document"], m["document_sha256"])
        )
    except ValueError:
        raise StoredDraftCorrupt("Stored confirmation failed validation") from None
    return StoredConfirmation(record, m["actor_membership_id"], m["request_sha256"])


async def _one_draft(db: AsyncSession, where: str, args: dict[str, Any]) -> StoredDraft | None:
    r = (
        await db.execute(
            text(f"SELECT {_DRAFT} FROM fm.ocr_drafts WHERE {where} ORDER BY created_at, id"), args
        )
    ).first()
    return None if r is None else _draft(r)


async def get(db: AsyncSession, draft_id: UUID) -> StoredDraft | None:
    return await _one_draft(db, "id=:v", {"v": draft_id})


async def by_idempotency(db: AsyncSession, key: str) -> StoredDraft | None:
    return await _one_draft(db, "idempotency_key=:v", {"v": key})


async def for_image(
    db: AsyncSession, farm: UUID, media: UUID, stored_sha256: str
) -> StoredDraft | None:
    """The first visible draft of this farm for this image record or the same stored image."""
    return await _one_draft(
        db,
        "farm_id=:f AND (media_id=:m OR stored_sha256=:s)",
        {"f": farm, "m": media, "s": stored_sha256},
    )


async def confirmations(db: AsyncSession, draft_id: UUID) -> list[StoredConfirmation]:
    rows = await db.execute(
        text(f"SELECT {_CONF} FROM fm.ocr_draft_confirmations WHERE draft_id=:d ORDER BY sequence"),
        {"d": draft_id},
    )
    return [_confirmation(r) for r in rows]


async def confirmation_by_idempotency(db: AsyncSession, key: str) -> StoredConfirmation | None:
    r = (
        await db.execute(
            text(f"SELECT {_CONF} FROM fm.ocr_draft_confirmations WHERE idempotency_key=:k"),
            {"k": key},
        )
    ).first()
    return None if r is None else _confirmation(r)


async def invoice_confirmed(db: AsyncSession, farm: UUID, invoice_key_sha256: str) -> bool:
    found = await db.scalar(
        text("""SELECT true FROM fm.ocr_receipt_invoices
            WHERE farm_id=:f AND invoice_key_sha256=:k"""),
        {"f": farm, "k": invoice_key_sha256},
    )
    return found is True


async def lock(db: AsyncSession, key: str) -> None:
    """Serialize writes of one farm's drafts (duplicate check and insert are one step)."""
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), {"key": key})


def _conflict() -> AppError:
    return AppError(
        code="WRITE_CONFLICT",
        message="Another request changed this record; reload and retry",
        status_code=409,
        retryable=True,
    )


async def insert_draft(
    db: AsyncSession,
    *,
    tenant: UUID,
    actor: UUID,
    consent_id: UUID,
    draft: OcrDraft,
    request_sha256: str,
    idempotency_key: str,
) -> None:
    doc = draft.model_dump(mode="json")
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.ocr_drafts(tenant_id,id,farm_id,media_id,consent_id,
                document_type,stored_sha256,ocr_result_sha256,created_at,document,document_sha256,
                request_sha256,idempotency_key,actor_membership_id) VALUES (:t,:id,:farm,:media,
                :consent,:type,:stored,:ocr,:at,CAST(:doc AS jsonb),:sha,:req,:idem,:actor)"""),
                dict(
                    t=tenant,
                    id=draft.draft_id,
                    farm=draft.farm_id,
                    media=draft.media_id,
                    consent=consent_id,
                    type=draft.document_type,
                    stored=draft.provenance.source_sha256,
                    ocr=draft.provenance.ocr_result_sha256,
                    at=draft.created_at,
                    doc=canonical_json(doc),
                    sha=canonical_hash(doc),
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=actor,
                ),
            )
    except IntegrityError:
        raise _conflict() from None


async def insert_confirmation(
    db: AsyncSession,
    *,
    tenant: UUID,
    actor: UUID,
    farm: UUID,
    consent_id: UUID,
    record: ConfirmationRecord,
    request_sha256: str,
    idempotency_key: str,
) -> None:
    doc = record.model_dump(mode="json")
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.ocr_draft_confirmations(tenant_id,id,draft_id,farm_id,
                consent_id,sequence,status_after,created_at,document,document_sha256,
                request_sha256,idempotency_key,actor_membership_id) VALUES (:t,:id,:draft,:farm,
                :consent,:seq,:status,:at,CAST(:doc AS jsonb),:sha,:req,:idem,:actor)"""),
                dict(
                    t=tenant,
                    id=record.confirmation_id,
                    draft=record.draft_id,
                    farm=farm,
                    consent=consent_id,
                    seq=record.sequence,
                    status=record.status_after,
                    at=record.created_at,
                    doc=canonical_json(doc),
                    sha=canonical_hash(doc),
                    req=request_sha256,
                    idem=idempotency_key,
                    actor=actor,
                ),
            )
    except IntegrityError:
        raise _conflict() from None


async def claim_invoice(
    db: AsyncSession,
    *,
    tenant: UUID,
    actor: UUID,
    farm: UUID,
    invoice_key_sha256: str,
    draft_id: UUID,
    confirmation_id: UUID,
    at: datetime,
) -> bool:
    """Record a confirmed bill; False when this farm already confirmed the same bill."""
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.ocr_receipt_invoices(tenant_id,farm_id,invoice_key_sha256,
                draft_id,confirmation_id,created_at,actor_membership_id)
                VALUES (:t,:farm,:key,:draft,:conf,:at,:actor)"""),
                dict(
                    t=tenant,
                    farm=farm,
                    key=invoice_key_sha256,
                    draft=draft_id,
                    conf=confirmation_id,
                    at=at,
                    actor=actor,
                ),
            )
    except IntegrityError:
        return False
    return True
