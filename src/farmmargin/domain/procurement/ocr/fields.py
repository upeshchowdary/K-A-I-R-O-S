"""Typed OCR draft fields: value, status, reasons and provenance (F03-T02, MASTER_SPEC §10.3).

A field is a candidate read from OCR tokens, never a verified fact. Values are typed by kind:
MONEY integer paise, QUANTITY a positive decimal string, UNIT a lexicon unit, DATE "YYYY-MM-DD",
MONTH "YYYY-MM" (labels often print only a month), TEXT a string. Unknown is None, never zero.
"""

import re
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.numeric import ExactDecimal, StrictModel, exact_decimal
from farmmargin.domain.procurement.ocr.lexicon import UNITS, valid_period
from farmmargin.domain.procurement.ocr.policy import CONFIDENCE_THRESHOLD

DocumentType = Literal["RECEIPT", "PRODUCT_LABEL"]
FieldStatus = Literal["CONFIDENT", "UNCERTAIN", "CONFLICT", "MISSING"]
ValueKind = Literal["MONEY", "SIGNED_MONEY", "QUANTITY", "UNIT", "DATE", "MONTH", "TEXT"]
Reason = Literal[
    "OCR_CONFIDENCE_LOW",
    "OCR_CONFIDENCE_UNKNOWN",
    "LAYOUT_HEURISTIC",
    "NO_LABEL_KEYWORD",
    "NO_TABLE_HEADER",
    "UNREADABLE_NUMBER",
    "INVALID_DIGIT_GROUPING",
    "AMBIGUOUS_DECIMAL_SEPARATOR",
    "AMOUNT_OUT_OF_RANGE",
    "NEGATIVE_AMOUNT",
    "NON_POSITIVE_QUANTITY",
    "NON_POSITIVE_PRICE",
    "UNKNOWN_UNIT",
    "LINE_ARITHMETIC_MISMATCH",
    "LINE_ARITHMETIC_UNVERIFIABLE",
    "POSSIBLE_DIGIT_SHIFT",
    "TOTAL_MISMATCH",
    "TOTAL_UNVERIFIABLE",
    "NO_LINE_ITEMS",
    "MULTIPLE_VALUES",
    "INVALID_DATE",
    "AMBIGUOUS_DAY_MONTH",
    "DAY_MONTH_ORDER_INFERRED",
    "DATE_IN_FUTURE",
    "DATE_BEFORE_LOWER_BOUND",
    "EXPIRY_BEFORE_MANUFACTURE",
    "QUANTITY_OUTSIDE_CATALOG_RANGE",
    "UNIT_DIMENSION_MISMATCH",
    "NET_CONTENT_NOT_A_CATALOG_PACK",
    "REGISTRATION_CONTRADICTS_CATALOG",
    "REGISTRATION_NOT_IN_CATALOG",
    "IDENTIFIERS_POINT_TO_DIFFERENT_PRODUCTS",
]
CONFLICT_REASONS: frozenset[str] = frozenset(
    {
        "MULTIPLE_VALUES",
        "EXPIRY_BEFORE_MANUFACTURE",
        "UNIT_DIMENSION_MISMATCH",
        "REGISTRATION_CONTRADICTS_CATALOG",
        "IDENTIFIERS_POINT_TO_DIFFERENT_PRODUCTS",
    }
)

LINE_FIELDS = ("description", "quantity", "unit", "unit_price", "amount")
FIELD_KEY = re.compile(
    r"^(?:supplier_name|invoice_number|invoice_date|tax|discount|round_off|total|brand"
    r"|product_name|registration_no|net_quantity|net_unit|batch|manufactured_on|expires_on"
    r"|line\.[1-9][0-9]{0,2}\.(?:description|quantity|unit|unit_price|amount))$"
)
FieldKey = str


def field_spec(key: str) -> tuple[ValueKind, bool, bool]:
    """(kind, critical, absent_allowed) of a field key. Amounts, quantities, units, product
    identity, registration and dates are critical: always confirmed before anything is posted."""
    name = key.rsplit(".", 1)[-1]
    kinds: dict[str, tuple[ValueKind, bool, bool]] = {
        "supplier_name": ("TEXT", True, False),
        "invoice_number": ("TEXT", True, True),  # many small-shop bills have none
        "invoice_date": ("DATE", True, False),
        "tax": ("MONEY", True, True),
        "discount": ("MONEY", True, True),
        "round_off": ("SIGNED_MONEY", True, True),
        "total": ("MONEY", True, False),
        "description": ("TEXT", True, False),
        "quantity": ("QUANTITY", True, False),
        "unit": ("UNIT", True, False),
        "unit_price": ("MONEY", True, True),
        "amount": ("MONEY", True, False),
        "brand": ("TEXT", False, True),
        "product_name": ("TEXT", True, False),
        "registration_no": ("TEXT", True, True),  # some non-regulated inputs carry none
        "net_quantity": ("QUANTITY", True, False),
        "net_unit": ("UNIT", True, False),
        "batch": ("TEXT", False, True),
        "manufactured_on": ("MONTH", True, True),
        "expires_on": ("MONTH", True, True),
    }
    return kinds[name]


def value_ok(kind: ValueKind, value: int | str) -> bool:
    if kind in ("MONEY", "SIGNED_MONEY"):
        return (
            isinstance(value, int)
            and not isinstance(value, bool)
            and (value >= 0 or kind == "SIGNED_MONEY")
            and abs(value) < 10**15
        )
    if not isinstance(value, str):
        return False
    if kind == "QUANTITY":  # a read zero is kept (with NON_POSITIVE_QUANTITY); never confirmed
        try:
            return exact_decimal(value) >= 0
        except ValueError:
            return False
    if kind == "UNIT":
        return value in UNITS
    if kind in ("DATE", "MONTH"):
        return valid_period(value, months=kind == "MONTH")
    return 0 < len(value.strip()) <= 512


class TokenRef(StrictModel):
    index: int = Field(ge=0)  # position in the OcrResult whose hash the draft records
    page: int = Field(ge=1)
    polygon: tuple[tuple[int, int], ...] = Field(min_length=3, max_length=16)
    confidence: ExactDecimal | None


class DraftField(StrictModel):
    key: str = Field(pattern=FIELD_KEY.pattern)
    kind: ValueKind
    critical: bool
    absent_allowed: bool
    status: FieldStatus
    reasons: tuple[Reason, ...] = ()
    value: int | str | None = None
    alternatives: tuple[int | str, ...] = ()
    confidence: ExactDecimal | None = None  # weakest token proxy used; None if any is unknown
    catalog_value: str | None = None  # the verified catalog value that stands (registration)
    raw_text: str | None = Field(default=None, max_length=2048)
    tokens: tuple[TokenRef, ...] = ()

    @model_validator(mode="after")
    def coherent(self) -> "DraftField":
        kind, critical, absent = field_spec(self.key)
        if (kind, critical, absent) != (self.kind, self.critical, self.absent_allowed):
            raise ValueError("Field kind or criticality does not match its key")
        if self.value is not None and not value_ok(self.kind, self.value):
            raise ValueError("Field value does not match its kind")
        if any(not value_ok(self.kind, a) for a in self.alternatives):
            raise ValueError("Alternative does not match the field kind")
        if self.status == "MISSING" and (
            self.value is not None or self.alternatives or self.tokens
        ):
            raise ValueError("A MISSING field has no value, alternatives or tokens")
        if self.status != "MISSING" and not self.tokens:
            raise ValueError("A read field keeps the tokens it was read from")
        if self.status == "CONFIDENT" and (
            self.value is None
            or self.reasons
            or self.confidence is None
            or self.confidence < CONFIDENCE_THRESHOLD
        ):
            raise ValueError("CONFIDENT needs a value, no reasons and confidence above threshold")
        if self.status in ("UNCERTAIN", "CONFLICT") and not self.reasons:
            raise ValueError("An uncertain or conflicting field says why")
        conflict = any(r in CONFLICT_REASONS for r in self.reasons)
        if conflict != (self.status == "CONFLICT"):
            raise ValueError("CONFLICT status and conflict reasons go together")
        return self
