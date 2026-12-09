"""F03-T02 OCR drafts of farm receipts and product labels (MASTER_SPEC §8 F03, §10.3).

A draft is built by the server from its own OCR read of an ACCEPTED stored image (kind RECEIPT or
PRODUCT_LABEL); a client never supplies OCR output. It records what was read and how (engine,
models, preprocessing, OcrResult hash, parser policy, catalog revision fingerprint), and is never
verified or posted automatically. Farmer confirmations are appended per field; the draft becomes
CONFIRMED only when every critical field is confirmed, corrected or stated absent. A confirmed
receipt whose supplier and invoice number match another confirmed receipt of the farm is
DUPLICATE_INVOICE and is not counted twice. Ledger posting is not done here: `posted` is false.
"""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from farmmargin.application.media import MediaRecord
from farmmargin.application.reference_review import ReferenceRow, live_documents
from farmmargin.core.clock import local_india_date
from farmmargin.core.contracts import canonical_hash
from farmmargin.domain.procurement.catalog import (
    ProductCatalog,
    normalize_name,
    normalize_registration,
)
from farmmargin.domain.procurement.ocr import (
    PARSER_POLICY_VERSION,
    DocumentType,
    FieldChange,
    ParsedDocument,
    Resolved,
    parse_document,
    resolve,
)
from farmmargin.intelligence.multimodal.ocr_types import OcrResult

DraftStatus = Literal["DRAFT", "CONFIRMED", "DUPLICATE_INVOICE"]
SHA = r"^[0-9a-f]{64}$"


class OcrMismatch(ValueError):
    """The engine's result does not describe the stored image it was given."""


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class OcrProvenance(_Frozen):
    engine: str
    engine_version: str
    model_ids: tuple[str, ...]
    languages: tuple[str, ...]
    preprocessing_version: str
    source_sha256: str = Field(pattern=SHA)  # the stored image the engine read
    ocr_result_sha256: str = Field(pattern=SHA)  # field token indexes refer to this result
    token_count: int = Field(ge=0)
    parser_policy_version: str
    catalog_sha256: str = Field(pattern=SHA)  # fingerprint of the live catalog revisions used


class OcrDraft(_Frozen):
    draft_id: UUID
    farm_id: UUID
    media_id: UUID
    document_type: DocumentType
    uploaded_at: datetime  # the stored image's record time; dates are judged against its IST day
    upload_day: date
    created_at: datetime
    provenance: OcrProvenance
    document: ParsedDocument
    duplicate_invoice_candidate: bool  # OCR supplier + invoice number match a confirmed receipt
    verified: Literal[False] = False

    @model_validator(mode="after")
    def coherent(self) -> "OcrDraft":
        if self.document.document_type != self.document_type:
            raise ValueError("Draft and parsed document types differ")
        if self.upload_day != local_india_date(self.uploaded_at):
            raise ValueError("Upload day is the India calendar day of the upload")
        return self


class ConfirmationRecord(_Frozen):
    confirmation_id: UUID
    draft_id: UUID
    sequence: int = Field(ge=1)
    created_at: datetime
    changes: tuple[FieldChange, ...] = Field(min_length=1, max_length=500)
    status_after: DraftStatus


class DraftState(_Frozen):
    status: DraftStatus
    resolved: Resolved
    confirmations: int = Field(ge=0)
    posted: Literal[False] = False  # posting to the farm ledger is not part of this step


def catalog_fingerprint(rows: list[ReferenceRow]) -> str:
    return canonical_hash(sorted([k, r.revision] for k, r in live_documents(rows).items()))


def result_sha256(result: OcrResult) -> str:
    return canonical_hash(result.model_dump(mode="json"))


def build_draft(
    *,
    draft_id: UUID,
    media: MediaRecord,
    result: OcrResult,
    catalog: ProductCatalog,
    catalog_sha256: str,
    now: datetime,
) -> OcrDraft:
    if media.kind == "CROP_PHOTO":
        raise ValueError("Only receipts and product labels are drafted")
    if result.source_sha256 != media.image.stored_sha256 or result.pages != 1:
        raise OcrMismatch("The OCR result does not describe this stored image")
    upload_day = local_india_date(media.created_at)
    parsed = parse_document(media.kind, result.tokens, upload_day=upload_day, catalog=catalog)
    return OcrDraft(
        draft_id=draft_id,
        farm_id=media.farm_id,
        media_id=media.media_id,
        document_type=media.kind,
        uploaded_at=media.created_at,
        upload_day=upload_day,
        created_at=now,
        provenance=OcrProvenance(
            engine=result.engine,
            engine_version=result.engine_version,
            model_ids=result.model_ids,
            languages=result.languages,
            preprocessing_version=result.preprocessing_version,
            source_sha256=result.source_sha256,
            ocr_result_sha256=result_sha256(result),
            token_count=len(result.tokens),
            parser_policy_version=PARSER_POLICY_VERSION,
            catalog_sha256=catalog_sha256,
        ),
        document=parsed,
        duplicate_invoice_candidate=False,
    )


def invoice_key(supplier: str, invoice_number: str) -> str:
    """What makes two receipts the same bill: normalized supplier and invoice number (hashed)."""
    return canonical_hash(
        dict(supplier=normalize_name(supplier), invoice=normalize_registration(invoice_number))
    )


def read_invoice_key(parsed: ParsedDocument) -> str | None:
    """The invoice key as OCR read it (for the duplicate candidate flag before confirmation)."""
    supplier, number = parsed.field("supplier_name"), parsed.field("invoice_number")
    if parsed.document_type != "RECEIPT" or supplier is None or number is None:
        return None
    if isinstance(supplier.value, str) and isinstance(number.value, str):
        return invoice_key(supplier.value, number.value)
    return None


def state(draft: OcrDraft, confirmations: list[ConfirmationRecord]) -> DraftState:
    ordered = sorted(confirmations, key=lambda r: r.sequence)
    recorded = [c for rec in ordered for c in rec.changes]
    status: DraftStatus = ordered[-1].status_after if ordered else "DRAFT"
    return DraftState(
        status=status,
        resolved=resolve(draft.document, recorded),
        confirmations=len(confirmations),
    )
