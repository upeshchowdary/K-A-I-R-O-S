"""Receipt candidates: supplier, invoice number/date, line items, tax, discount, round-off, total.

Layout rules (documented, deterministic): the item table starts after a header row (two or more
column words and no digits) or, without one, after the last invoice-number/date line (items then
carry NO_TABLE_HEADER); it ends at the first total/sub-total/tax/discount/round-off line that
carries an amount. An item line ends with its amount, preceded by an optional unit price and a
quantity with an optional unit. The supplier is the first text line above the table (always
LAYOUT_HEURISTIC). Amount lines take the last amount-shaped piece after their keyword.
"""

import re
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal, localcontext

from farmmargin.core.numeric import WORK_CONTEXT
from farmmargin.core.units import NormalizedQuantity, normalize_quantity
from farmmargin.domain.procurement.catalog import IdentityObservation, ProductCatalog
from farmmargin.domain.procurement.ocr.document import (
    CheckStatus,
    LineCheck,
    ParsedDocument,
    TotalCheck,
)
from farmmargin.domain.procurement.ocr.layout import Candidate, Line, Piece, TokenLike, segments
from farmmargin.domain.procurement.ocr.lexicon import (
    UNIT_DIMENSION,
    Reading,
    date_shaped,
    money_shaped,
    parse_date,
    parse_money,
    parse_quantity,
    unit_word,
)
from farmmargin.domain.procurement.ocr.policy import (
    LINE_TOLERANCE_PAISE,
    MAX_LINE_ITEMS,
    MAX_PACK_MULTIPLE,
    RECEIPT_MAX_AGE_DAYS,
    TOTAL_TOLERANCE_PAISE,
)

_NOT_A_TAX_LINE = r"(?![a-z])(?!\s*(?:in(?![a-z])|no(?![a-z])|number|reg|invoice|id(?![a-z])))"
_KEYS: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (k, re.compile(p))
    for k, p in (
        ("SUBTOTAL", r"\bsub\s*-?\s*total(?![a-z])"),
        ("ROUND_OFF", r"\bround(?:ed|ing)?\s*-?\s*off(?![a-z])|\br\s*/\s*off(?![a-z])"),
        (
            "INVOICE_NO",
            r"\b(?:tax\s+)?(?:invoice|inv|bill|receipt|rcpt|cash\s+memo)\s*(?:no|number|#)\.?"
            r"|बिल\s*(?:नं|संख्या|नंबर)\.?|బిల్లు\s*(?:నం|నెం)\.?",
        ),
        ("DATE", r"\b(?:date|dt|dated)(?![a-z])\.?|दिनांक|तारीख|తేదీ"),
        (
            "TOTAL",
            r"\b(?:grand\s+total|net\s+total|net\s+amount|total\s+amount|amount\s+payable"
            r"|bill\s+amount|total)(?![a-z])|మొత్తం|कुल\s*राशि|कुल",
        ),
        ("TAX", rf"\b(?:cgst|sgst|igst|utgst|gst|tax|vat){_NOT_A_TAX_LINE}|जीएसटी|జీఎస్టీ|टैक्स"),
        ("DISCOUNT", r"\b(?:discount|disc)(?![a-z])\.?|छूट|తగ్గింపు|రాయితీ"),
    )
)
_AMOUNT_KEYS = {"TOTAL": "total", "TAX": "tax", "DISCOUNT": "discount", "ROUND_OFF": "round_off"}
_HEADER_WORDS = frozenset(
    {
        *("item", "items", "particulars", "description", "product", "qty", "quantity", "rate"),
        *("price", "amount", "amt", "mrp", "వివరాలు", "పరిమాణం", "ధర", "మొత్తం"),
        *("विवरण", "मात्रा", "दर", "राशि"),
    }
)
_SEPARATORS = frozenset({"x", chr(0xD7), "@", "*", "="})  # chr(0xD7) is the multiplication sign
_NUMBER = re.compile(r"^-?[0-9]+(?:\.[0-9]+)?$")
_LETTER = re.compile(r"[^\W\d_]")
_ENDS_TABLE = frozenset({"TOTAL", "SUBTOTAL", "TAX", "DISCOUNT", "ROUND_OFF"})
Segments = list[tuple[str, tuple[Piece, ...]]]


def _header(line: Line) -> bool:
    words = {w.strip(".:/").casefold() for w in line.text.split()}
    return not re.search(r"[0-9]", line.text) and len(words & _HEADER_WORDS) >= 2


def _keyword_segments(line: Line) -> Segments:
    """Keyword segments; an amount keyword without an amount after it is not a keyword."""
    _, segs = segments(line, _KEYS)
    return [
        (k, v)
        for k, v in segs
        if k not in _ENDS_TABLE or any(money_shaped(p.text) and "%" not in p.text for p in v)
    ]


def _qty_tail(rest: list[Piece]) -> tuple[Piece, Piece | None, int] | None:
    """A quantity at the end of `rest`: (number piece, separate unit piece or None, consumed)."""
    if len(rest) >= 2 and unit_word(rest[-1].text) and _NUMBER.fullmatch(rest[-2].text):
        return rest[-2], rest[-1], 2
    if rest and parse_quantity(rest[-1].text)[1] is not None:
        return rest[-1], rest[-1], 1
    if rest and _NUMBER.fullmatch(rest[-1].text):
        return rest[-1], None, 1
    return None


@dataclass(frozen=True)
class _Item:
    description: tuple[Piece, ...]
    amount: Piece
    unit_price: Piece | None
    quantity: Piece | None
    unit: Piece | None


def _item(pieces: tuple[Piece, ...]) -> _Item | None:
    ps = [p for p in pieces if p.text.casefold() not in _SEPARATORS]
    if len(ps) < 2 or not money_shaped(ps[-1].text):
        return None
    rest, price = ps[:-1], None
    qty = None
    if rest and money_shaped(rest[-1].text) and (qty := _qty_tail(rest[:-1])) is not None:
        price, rest = rest[-1], rest[: len(rest) - 1 - qty[2]]
    elif (qty := _qty_tail(rest)) is not None:
        rest = rest[: len(rest) - qty[2]]
    if not rest or not any(_LETTER.search(p.text) for p in rest):
        return None
    return _Item(
        description=tuple(rest),
        amount=ps[-1],
        unit_price=price,
        quantity=None if qty is None else qty[0],
        unit=None if qty is None else qty[1],
    )


def _money(key: str, pieces: tuple[Piece, ...], *, signed: bool) -> Candidate:
    amounts = [p for p in pieces if money_shaped(p.text) and "%" not in p.text]
    return Candidate.read(key, parse_money(amounts[-1].text, signed=signed), (amounts[-1],))


def _merge(key: str, found: list[Candidate], *, add: bool = False) -> Candidate:
    """Several lines for one field: summed (tax, discount) or required to agree (others)."""
    if len(found) == 1:
        return found[0]
    pieces = tuple(p for c in found for p in c.pieces)
    values = [c.value for c in found]
    reasons = [r for c in found for r in c.reasons]
    if add:
        known = [v for v in values if isinstance(v, int)]
        return Candidate(
            key, sum(known) if len(known) == len(values) else None, (), reasons, pieces
        )
    distinct = sorted({v for v in values if v is not None}, key=str)
    if len(distinct) == 1 and None not in values:
        return Candidate(key, distinct[0], (), reasons, pieces)
    return Candidate(key, None, tuple(distinct), [*reasons, "MULTIPLE_VALUES"], pieces)


def read_date(
    pieces: tuple[Piece, ...], earliest: date, latest: date, *, months: bool = False
) -> tuple[Reading, tuple[Piece, ...]] | None:
    """The first date-shaped run of one to three pieces, read within [earliest, latest]."""
    for n in (3, 2, 1):
        for start in range(len(pieces) - n + 1):
            window = pieces[start : start + n]
            text = " ".join(p.text for p in window)
            if date_shaped(text):
                return parse_date(text, earliest=earliest, latest=latest, months=months), window
    return None


def _shifted(a: int, b: int) -> bool:
    """a and b differ by a power of ten (a dropped or added digit or decimal point)."""
    if a <= 0 or b <= 0 or a == b:
        return False
    big, small = max(a, b), min(a, b)
    return big % small == 0 and big // small in (10, 100, 1000)


def _table(lines: list[Line], kinds: list[set[str]]) -> tuple[int | None, int, int]:
    """(header line, first item line, end line) of the item table."""
    header = next((i for i, line in enumerate(lines) if _header(line)), None)
    first = 0 if header is None else header + 1
    end = next((i for i in range(first, len(lines)) if kinds[i] & _ENDS_TABLE), len(lines))
    if header is not None:
        return header, header + 1, end
    anchors = [i for i in range(end) if kinds[i] & {"INVOICE_NO", "DATE"}]
    return None, anchors[-1] + 1 if anchors else min(1, end), end


def parse_receipt(
    lines: list[Line], tokens: tuple[TokenLike, ...], *, upload_day: date, catalog: ProductCatalog
) -> ParsedDocument:
    earliest, latest = upload_day - timedelta(days=RECEIPT_MAX_AGE_DAYS), upload_day
    segs = [_keyword_segments(line) for line in lines]
    kinds = [{k for k, _ in s} for s in segs]
    header, start, end = _table(lines, kinds)

    supplier = Candidate("supplier_name")
    for i in range(min(start, end)):
        line = lines[i]
        if not kinds[i] and i != header and _LETTER.search(line.text):
            supplier = Candidate("supplier_name", line.text[:512], (), [], line.pieces)
            supplier.add("LAYOUT_HEURISTIC")
            break

    found: dict[str, list[Candidate]] = {}
    for kind, values in (kv for s in segs for kv in s):
        if kind == "INVOICE_NO":
            words = [p for p in values if p.text.strip(":-#.")]
            if words:
                c = Candidate(
                    "invoice_number", words[0].text.strip(":-#.")[:128], (), [], (words[0],)
                )
                found.setdefault("invoice_number", []).append(c)
        elif kind == "DATE" and (got := read_date(values, earliest, latest)) is not None:
            found.setdefault("invoice_date", []).append(Candidate.read("invoice_date", *got))
        elif kind in _AMOUNT_KEYS:
            key = _AMOUNT_KEYS[kind]
            c = _money(key, values, signed=kind in ("DISCOUNT", "ROUND_OFF"))
            if kind == "DISCOUNT" and isinstance(c.value, int):
                c.value = abs(c.value)  # printed as "-50.00" or "50.00"; kept as a magnitude
            found.setdefault(key, []).append(c)
    if "invoice_date" not in found:  # an unlabelled date above the table: a candidate only
        for line in lines[: start or end]:
            if (got := read_date(line.pieces, earliest, latest)) is not None:
                c = Candidate.read("invoice_date", *got)
                c.add("NO_LABEL_KEYWORD")
                found["invoice_date"] = [c]
                break
    number, when, total = (
        _merge(k, found[k]) if k in found else Candidate(k)
        for k in ("invoice_number", "invoice_date", "total")
    )
    optional: dict[str, Candidate] = {
        k: _merge(k, found[k], add=k != "round_off")
        for k in ("tax", "discount", "round_off")
        if k in found
    }

    items: list[dict[str, Candidate]] = []
    for i in range(start, end):
        if i != header and not kinds[i] and len(items) < MAX_LINE_ITEMS:
            parsed = _item(lines[i].pieces)
            if parsed is not None:
                items.append(_row(len(items) + 1, parsed, bare=header is None))
    checks = [_line_check(n, row, catalog) for n, row in enumerate(items, start=1)]
    total_check = _total_check(total, items, optional)
    for check, row in zip(checks, items, strict=True):
        if check.arithmetic == "UNVERIFIABLE":
            for k in ("quantity", "unit_price"):
                if row[k].pieces:
                    row[k].add("LINE_ARITHMETIC_UNVERIFIABLE")
            if total_check.status != "MATCH" and row["amount"].pieces:
                row["amount"].add("LINE_ARITHMETIC_UNVERIFIABLE")
    if not items and total.pieces:
        total.add("NO_LINE_ITEMS")
    cands = [supplier, number, when, total, *optional.values()]
    cands += [
        row[k] for row in items for k in ("description", "quantity", "unit", "unit_price", "amount")
    ]
    return ParsedDocument(
        document_type="RECEIPT",
        fields=tuple(c.build(tokens) for c in cands),
        line_checks=tuple(checks),
        total_check=total_check,
        flags=() if lines else ("NO_TEXT_READ",),
    )


def _row(n: int, item: _Item, *, bare: bool) -> dict[str, Candidate]:
    def key(name: str) -> str:
        return f"line.{n}.{name}"

    desc = item.description
    text = " ".join(p.text for p in desc)[:512]
    row = {
        "description": Candidate(key("description"), text, (), [], desc),
        "amount": Candidate.read(key("amount"), parse_money(item.amount.text), (item.amount,)),
        "unit_price": Candidate(key("unit_price")),
        "quantity": Candidate(key("quantity")),
        "unit": Candidate(key("unit")),
    }
    if item.unit_price is not None:
        reading = parse_money(item.unit_price.text)
        row["unit_price"] = Candidate.read(key("unit_price"), reading, (item.unit_price,))
    if item.quantity is not None:
        reading = parse_quantity(item.quantity.text)[0]
        row["quantity"] = Candidate.read(key("quantity"), reading, (item.quantity,))
    if item.unit is not None:
        word = parse_quantity(item.unit.text)[1] or unit_word(item.unit.text)
        if word is not None:
            row["unit"] = Candidate(key("unit"), word, (), [], (item.unit,))
    if isinstance(row["unit_price"].value, int) and row["unit_price"].value <= 0:
        row["unit_price"].add("NON_POSITIVE_PRICE")
    if bare:
        for c in row.values():
            if c.pieces:
                c.add("NO_TABLE_HEADER")
    return row


def _line_check(n: int, row: dict[str, Candidate], catalog: ProductCatalog) -> LineCheck:
    qty, price, amount = row["quantity"].value, row["unit_price"].value, row["amount"].value
    computed: int | None = None
    status: CheckStatus = "UNVERIFIABLE"
    if isinstance(qty, str) and isinstance(price, int) and isinstance(amount, int):
        with localcontext(WORK_CONTEXT):
            computed = int((Decimal(qty) * price).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        status = "MATCH" if abs(computed - amount) <= LINE_TOLERANCE_PAISE else "MISMATCH"
        if status == "MISMATCH":
            for k in ("quantity", "unit_price", "amount"):
                row[k].add("LINE_ARITHMETIC_MISMATCH")
                if _shifted(computed, amount):
                    row[k].add("POSSIBLE_DIGIT_SHIFT")
    candidates: tuple[str, ...] = ()
    desc = row["description"].value
    if isinstance(desc, str):
        match = catalog.identify(IdentityObservation(source="OCR", name_text=desc))
        candidates = () if match.status == "CONFLICT" else match.candidates
        product = catalog.get(candidates[0]) if len(candidates) == 1 else None
        unit = row["unit"].value
        if product is not None and isinstance(unit, str):
            _catalog_range(product.pack_sizes, unit, qty, row)
    return LineCheck(
        line=n, arithmetic=status, computed_paise=computed, catalog_candidates=candidates
    )


def _catalog_range(
    packs: tuple[NormalizedQuantity, ...],
    unit: str,
    qty: int | str | None,
    row: dict[str, Candidate],
) -> None:
    """Between the smallest catalog pack and MAX_PACK_MULTIPLE of the largest (500 g read as
    500 kg of a 1 kg-pack product is outside); a unit of another dimension is a conflict."""
    dim = UNIT_DIMENSION[unit]
    if dim is not None and dim not in {p.dimension for p in packs}:
        row["unit"].add("UNIT_DIMENSION_MISMATCH")
        return
    if not isinstance(qty, str) or Decimal(qty) <= 0:
        return
    if dim is None:  # a count of bags or packs
        if Decimal(qty) > MAX_PACK_MULTIPLE:
            row["quantity"].add("QUANTITY_OUTSIDE_CATALOG_RANGE")
        return
    value = normalize_quantity(Decimal(qty), unit).value
    sizes = [p.value for p in packs if p.dimension == dim]
    if value < min(sizes) or value > max(sizes) * MAX_PACK_MULTIPLE:
        row["quantity"].add("QUANTITY_OUTSIDE_CATALOG_RANGE")
        row["unit"].add("QUANTITY_OUTSIDE_CATALOG_RANGE")


def _total_check(
    total: Candidate, items: list[dict[str, Candidate]], optional: dict[str, Candidate]
) -> TotalCheck:
    tolerance = 0 if "round_off" in optional else TOTAL_TOLERANCE_PAISE
    parts = [row["amount"].value for row in items] + [c.value for c in optional.values()]
    printed = total.value
    if not items or not isinstance(printed, int) or not all(isinstance(v, int) for v in parts):
        if total.pieces:
            total.add("TOTAL_UNVERIFIABLE")
        return TotalCheck(
            status="UNVERIFIABLE",
            computed_paise=None,
            difference_paise=None,
            tolerance_paise=tolerance,
        )
    sign = {"tax": 1, "discount": -1, "round_off": 1}
    computed = sum(_int(row["amount"].value) for row in items) + sum(
        sign[k] * _int(c.value) for k, c in optional.items()
    )
    difference = printed - computed
    if abs(difference) <= tolerance:
        return TotalCheck(
            status="MATCH",
            computed_paise=computed,
            difference_paise=difference,
            tolerance_paise=tolerance,
        )
    total.add("TOTAL_MISMATCH")
    if _shifted(computed, printed):
        total.add("POSSIBLE_DIGIT_SHIFT")
    for c in [row["amount"] for row in items] + list(optional.values()):
        c.add("TOTAL_MISMATCH")
    return TotalCheck(
        status="MISMATCH",
        computed_paise=computed,
        difference_paise=difference,
        tolerance_paise=tolerance,
    )


def _int(v: object) -> int:
    return v if isinstance(v, int) else 0
