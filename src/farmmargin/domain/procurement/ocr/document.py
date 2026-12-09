"""The parsed candidate document: fields plus the cross-checks that judged them."""

from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.numeric import StrictModel
from farmmargin.domain.procurement.ocr.fields import DocumentType, DraftField

CheckStatus = Literal["MATCH", "MISMATCH", "UNVERIFIABLE"]
DocumentFlag = Literal["DUPLICATE_INVOICE_CANDIDATE", "EXPIRED_AT_UPLOAD", "NO_TEXT_READ"]


class LineCheck(StrictModel):
    line: int = Field(ge=1)
    arithmetic: CheckStatus
    computed_paise: int | None  # quantity x unit price, half-up to whole paise
    catalog_candidates: tuple[str, ...] = ()  # name matches only: candidates, never identity


class TotalCheck(StrictModel):
    status: CheckStatus
    computed_paise: int | None  # lines + tax - discount + round-off
    difference_paise: int | None  # printed total - computed
    tolerance_paise: int = Field(ge=0)


class LabelIdentity(StrictModel):
    """Catalog candidates the label points to. OCR never makes an identity EXACT; the catalog's
    verified registration stands whatever the label says."""

    status: Literal["CANDIDATE", "CONFLICT", "NOT_FOUND"]
    candidates: tuple[str, ...] = ()
    catalog_registration_no: str | None = None


class ParsedDocument(StrictModel):
    document_type: DocumentType
    fields: tuple[DraftField, ...]
    line_checks: tuple[LineCheck, ...] = ()
    total_check: TotalCheck | None = None
    identity: LabelIdentity | None = None
    flags: tuple[DocumentFlag, ...] = ()

    @model_validator(mode="after")
    def coherent(self) -> "ParsedDocument":
        keys = [f.key for f in self.fields]
        if len(keys) != len(set(keys)):
            raise ValueError("Duplicate field key")
        receipt = self.document_type == "RECEIPT"
        if receipt != (self.total_check is not None) or receipt == (self.identity is not None):
            raise ValueError("Receipts carry a total check; labels carry an identity")
        prefix = ("supplier_name", "invoice_number", "invoice_date", "total", "line.", "tax")
        label = ("brand", "product_name", "registration_no", "net_", "batch", "manufactured_on")
        allowed = (*prefix, "discount", "round_off") if receipt else (*label, "expires_on")
        if any(not k.startswith(allowed) for k in keys):
            raise ValueError("Field does not belong to this document type")
        return self

    def field(self, key: str) -> DraftField | None:
        return next((f for f in self.fields if f.key == key), None)

    @property
    def line_count(self) -> int:
        return len(self.line_checks)
