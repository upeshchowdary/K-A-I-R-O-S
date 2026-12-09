"""Farmer confirmation of OCR draft fields (append-only, per field).

The farmer CONFIRMs a read value, CORRECTs it (the change keeps before and after) or states a field
is ABSENT from the document (only where documents legitimately omit it). The latest change of a
field wins. A document is complete only when every critical field is confirmed, corrected or
absent; it is never verified automatically. A corrected registration does not change the catalog:
the verified catalog registration stands and `registration_agrees` reports whether they match.
"""

import re
from collections.abc import Sequence
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, localcontext
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.numeric import WORK_CONTEXT, StrictModel, exact_decimal
from farmmargin.domain.procurement.catalog import normalize_name, normalize_registration
from farmmargin.domain.procurement.ocr.document import ParsedDocument
from farmmargin.domain.procurement.ocr.fields import FIELD_KEY, DraftField, value_ok
from farmmargin.domain.procurement.ocr.lexicon import decimal_text, period_bounds
from farmmargin.domain.procurement.ocr.policy import LINE_TOLERANCE_PAISE, TOTAL_TOLERANCE_PAISE

Action = Literal["CONFIRM", "CORRECT", "ABSENT"]
Resolution = Literal["PENDING", "CONFIRMED", "CORRECTED", "ABSENT"]
Arithmetic = Literal["CONSISTENT", "INCONSISTENT", "INCOMPLETE"]
_RESOLUTION: dict[str, Resolution] = {
    "CONFIRM": "CONFIRMED",
    "CORRECT": "CORRECTED",
    "ABSENT": "ABSENT",
}
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


class ConfirmationRejected(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class ChangeRequest(StrictModel):
    key: str = Field(pattern=FIELD_KEY.pattern)
    action: Action
    value: int | str | None = None


class FieldChange(StrictModel):
    key: str = Field(pattern=FIELD_KEY.pattern)
    action: Action
    before: int | str | None
    after: int | str | None

    @model_validator(mode="after")
    def coherent(self) -> "FieldChange":
        if self.action == "ABSENT" and self.after is not None:
            raise ValueError("ABSENT has no value")
        if self.action == "CONFIRM" and (self.after is None or self.after != self.before):
            raise ValueError("CONFIRM keeps the read value")
        if self.action == "CORRECT" and self.after is None:
            raise ValueError("CORRECT gives a value")
        return self


class FieldState(StrictModel):
    key: str
    critical: bool
    resolution: Resolution
    value: int | str | None


class Resolved(StrictModel):
    fields: tuple[FieldState, ...]
    pending: tuple[str, ...]  # critical fields still unconfirmed
    complete: bool
    arithmetic: Arithmetic | None  # receipts: on the confirmed values
    registration_agrees: bool | None  # labels: confirmed label registration vs catalog
    invoice_identity: tuple[str, str] | None  # normalized (supplier, invoice number) once complete


def accept(f: DraftField, value: int | str | None, upload_day: date) -> int | str | None:
    """The canonical value a farmer may confirm for this field, or None when it is not acceptable
    (a zero quantity, a date after the upload day, a control character, a wrong type)."""
    if value is None or isinstance(value, bool) or not value_ok(f.kind, value):
        return None
    if f.kind == "QUANTITY" and isinstance(value, str):
        q = exact_decimal(value)
        return decimal_text(q) if q > 0 else None
    if f.kind == "TEXT" and isinstance(value, str):
        text = " ".join(value.split())
        return text if text and not _CONTROL.search(value) else None
    past_only = f.key in ("invoice_date", "manufactured_on")
    if past_only and isinstance(value, str) and period_bounds(value)[0] > upload_day:
        return None
    return value


def changes(
    parsed: ParsedDocument,
    prior: Sequence[FieldChange],
    requested: Sequence[ChangeRequest],
    *,
    upload_day: date,
) -> tuple[FieldChange, ...]:
    """Validate a batch of farmer changes against the draft and the changes already recorded."""
    current = {s.key: s.value for s in resolve(parsed, prior).fields}
    seen: set[str] = set()
    out: list[FieldChange] = []
    for r in requested:
        f = parsed.field(r.key)
        if f is None:
            raise ConfirmationRejected("UNKNOWN_FIELD", "The draft has no such field")
        if r.key in seen:
            raise ConfirmationRejected("DUPLICATE_FIELD", "A field appears twice in one request")
        seen.add(r.key)
        before = current[r.key]
        if r.action == "CONFIRM":
            if r.value is not None:
                raise ConfirmationRejected("VALUE_NOT_EXPECTED", "CONFIRM takes no value")
            after = accept(f, before, upload_day)
            if after is None or after != before:
                raise ConfirmationRejected(
                    "NOTHING_TO_CONFIRM", "This field has no acceptable value; correct it instead"
                )
        elif r.action == "CORRECT":
            after = accept(f, r.value, upload_day)
            if after is None:
                raise ConfirmationRejected("INVALID_VALUE", "The value does not fit this field")
        else:
            if r.value is not None:
                raise ConfirmationRejected("VALUE_NOT_EXPECTED", "ABSENT takes no value")
            if not f.absent_allowed:
                raise ConfirmationRejected(
                    "ABSENT_NOT_ALLOWED", "This field is on every such document"
                )
            after = None
        out.append(FieldChange(key=r.key, action=r.action, before=before, after=after))
    return tuple(out)


def resolve(parsed: ParsedDocument, recorded: Sequence[FieldChange]) -> Resolved:
    latest = {c.key: c for c in recorded}
    states: list[FieldState] = []
    for f in parsed.fields:
        c = latest.get(f.key)
        resolution: Resolution = "PENDING" if c is None else _RESOLUTION[c.action]
        states.append(
            FieldState(
                key=f.key,
                critical=f.critical,
                resolution=resolution,
                value=f.value if c is None else c.after,
            )
        )
    pending = tuple(s.key for s in states if s.critical and s.resolution == "PENDING")
    done = {s.key: s for s in states if s.resolution != "PENDING"}
    arithmetic: Arithmetic | None = None
    agrees: bool | None = None
    invoice: tuple[str, str] | None = None
    if parsed.document_type == "RECEIPT":
        arithmetic = _arithmetic(parsed, done)
        supplier, number = done.get("supplier_name"), done.get("invoice_number")
        if not pending and supplier and number and isinstance(number.value, str):
            invoice = (
                normalize_name(str(supplier.value)),
                normalize_registration(number.value),
            )
    else:
        reg = done.get("registration_no")
        catalog = parsed.identity.catalog_registration_no if parsed.identity else None
        if reg is not None and isinstance(reg.value, str) and catalog is not None:
            agrees = normalize_registration(reg.value) == normalize_registration(catalog)
    return Resolved(
        fields=tuple(states),
        pending=pending,
        complete=not pending,
        arithmetic=arithmetic,
        registration_agrees=agrees,
        invoice_identity=invoice,
    )


def _arithmetic(parsed: ParsedDocument, done: dict[str, FieldState]) -> Arithmetic:
    def value(key: str) -> int | str | None:
        s = done.get(key)
        return None if s is None else s.value

    def known(key: str) -> bool:
        return key in done

    lines = parsed.line_count
    keys = ["total"] + [
        f"line.{n}.{k}" for n in range(1, lines + 1) for k in ("quantity", "amount")
    ]
    keys += [f"line.{n}.unit_price" for n in range(1, lines + 1)]
    keys += [k for k in ("tax", "discount", "round_off") if parsed.field(k) is not None]
    if not lines or not all(known(k) for k in keys):
        return "INCOMPLETE"
    consistent = True
    all_prices_known = True
    for n in range(1, lines + 1):
        qty, price, amount = (value(f"line.{n}.{k}") for k in ("quantity", "unit_price", "amount"))
        if isinstance(qty, str) and isinstance(price, int) and isinstance(amount, int):
            with localcontext(WORK_CONTEXT):
                computed = int((Decimal(qty) * price).quantize(Decimal(1), rounding=ROUND_HALF_UP))
            consistent &= abs(computed - amount) <= LINE_TOLERANCE_PAISE
        else:
            all_prices_known = False
    amounts = [value(f"line.{n}.amount") for n in range(1, lines + 1)]
    total = value("total")
    tax, discount, round_off = (value(k) for k in ("tax", "discount", "round_off"))
    computed_total = sum(a for a in amounts if isinstance(a, int))
    computed_total += _int(tax) - _int(discount) + _int(round_off)
    tolerance = 0 if isinstance(round_off, int) else TOTAL_TOLERANCE_PAISE
    consistent &= isinstance(total, int) and abs(total - computed_total) <= tolerance
    if not consistent:
        return "INCONSISTENT"
    return "CONSISTENT" if all_prices_known else "INCOMPLETE"


def _int(v: object) -> int:
    return v if isinstance(v, int) and not isinstance(v, bool) else 0
