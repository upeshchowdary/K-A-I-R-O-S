"""F03-T02 OCR receipt/label drafts (MASTER_SPEC §8 F03, §10.3): deterministic, engine-neutral.

OCR tokens become typed candidate fields with status CONFIDENT / UNCERTAIN / CONFLICT / MISSING,
typed reasons and token provenance. Every critical field (amounts, quantities, units, product
identity, registration, dates) is confirmed by the farmer before anything could be posted, even a
CONFIDENT one; a draft is never verified automatically and label text never overrides a verified
catalog registration. Policy values: `policy.py`.
"""

from datetime import date

from farmmargin.domain.procurement.catalog import ProductCatalog
from farmmargin.domain.procurement.ocr.confirm import (
    Action,
    ChangeRequest,
    ConfirmationRejected,
    FieldChange,
    FieldState,
    Resolved,
    changes,
    resolve,
)
from farmmargin.domain.procurement.ocr.document import (
    LabelIdentity,
    LineCheck,
    ParsedDocument,
    TotalCheck,
)
from farmmargin.domain.procurement.ocr.fields import DocumentType, DraftField, TokenRef
from farmmargin.domain.procurement.ocr.label import parse_label
from farmmargin.domain.procurement.ocr.layout import TokenLike, lines_of
from farmmargin.domain.procurement.ocr.policy import PARSER_POLICY_VERSION
from farmmargin.domain.procurement.ocr.receipt import parse_receipt


def parse_document(
    document_type: DocumentType,
    tokens: tuple[TokenLike, ...],
    *,
    upload_day: date,
    catalog: ProductCatalog,
) -> ParsedDocument:
    """Candidate fields of one document; `upload_day` is the India calendar day it was stored."""
    lines = lines_of(tokens)
    parse = parse_receipt if document_type == "RECEIPT" else parse_label
    return parse(lines, tokens, upload_day=upload_day, catalog=catalog)


__all__ = [
    "PARSER_POLICY_VERSION",
    "Action",
    "ChangeRequest",
    "ConfirmationRejected",
    "DocumentType",
    "DraftField",
    "FieldChange",
    "FieldState",
    "LabelIdentity",
    "LineCheck",
    "ParsedDocument",
    "Resolved",
    "TokenLike",
    "TokenRef",
    "TotalCheck",
    "changes",
    "parse_document",
    "resolve",
]
