"""Deterministic locale-aware readings of OCR text: digits, rupee amounts, quantities, units, dates.

Nothing here guesses a missing digit. A reading that could mean two things (1.000 as one rupee or a
thousand, 03/04/26 as 3 April or 4 March) returns no value and both alternatives.
"""

import re
import unicodedata
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from farmmargin.core.numeric import exact_decimal
from farmmargin.domain.procurement.ocr.policy import MAX_PLAUSIBLE_PAISE

# Telugu (U+0C66..) and Devanagari (U+0966..) digits read as ASCII digits.
_DIGITS = str.maketrans(
    {chr(0x0C66 + i): str(i) for i in range(10)} | {chr(0x0966 + i): str(i) for i in range(10)}
)

Unit = Literal["g", "kg", "quintal", "ml", "L", "bag", "pack"]
UNITS: tuple[str, ...] = ("g", "kg", "quintal", "ml", "L", "bag", "pack")
# bag and pack are counts: they carry no mass or volume unless the document states one.
UNIT_DIMENSION: dict[str, Literal["mass", "volume"] | None] = {
    "g": "mass",
    "kg": "mass",
    "quintal": "mass",
    "ml": "volume",
    "L": "volume",
    "bag": None,
    "pack": None,
}
_UNIT_WORDS: dict[str, Unit] = {
    **dict.fromkeys(("g", "gm", "gms", "gram", "grams", "gr"), "g"),
    **dict.fromkeys(("kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"), "kg"),
    **dict.fromkeys(("qtl", "qtls", "quintal", "quintals"), "quintal"),
    **dict.fromkeys(("ml", "mls", "millilitre", "milliliter"), "ml"),
    **dict.fromkeys(("l", "lt", "ltr", "ltrs", "litre", "litres", "liter", "liters"), "L"),
    **dict.fromkeys(("bag", "bags"), "bag"),
    **dict.fromkeys(("pack", "packs", "pkt", "pkts", "packet", "packets", "nos", "pcs"), "pack"),
    # Telugu / Hindi spellings seen on local bills.
    **dict.fromkeys(("కిలో", "కేజీ", "किलो", "किग्रा"), "kg"),
    **dict.fromkeys(("గ్రాములు", "గ్రా", "ग्राम"), "g"),
    **dict.fromkeys(("లీటర్", "లీ", "लीटर"), "L"),
    **dict.fromkeys(("క్వింటాల్", "क्विंटल"), "quintal"),
    **dict.fromkeys(("బస్తా", "బస్తాలు", "बोरी", "बैग"), "bag"),
}


def normalize_text(text: str) -> str:
    """NFKC, Indic digits to ASCII, whitespace collapsed."""
    return " ".join(unicodedata.normalize("NFKC", text).translate(_DIGITS).split())


def unit_word(text: str) -> Unit | None:
    return _UNIT_WORDS.get(normalize_text(text).casefold().rstrip("."))


@dataclass(frozen=True)
class Reading:
    """A parsed value (None when unreadable or ambiguous), its alternatives and why it is unsure."""

    value: int | str | None
    alternatives: tuple[int | str, ...] = ()
    reasons: tuple[str, ...] = ()


_CURRENCY = re.compile(r"^(?:₹|rs\.?|inr|रु\.?|రూ\.?)\s*", re.IGNORECASE)
_MONEY = re.compile(r"^[0-9][0-9,]*(?:\.[0-9]+)?$")
_INDIAN = re.compile(r"^[0-9]{1,2}(?:,[0-9]{2})*,[0-9]{3}$")  # 1,00,000
_WESTERN = re.compile(r"^[0-9]{1,3}(?:,[0-9]{3})+$")  # 100,000


def money_shaped(text: str) -> bool:
    body = _CURRENCY.sub("", normalize_text(text)).removesuffix("/-").removesuffix("/=")
    return bool(_MONEY.fullmatch(body.lstrip("-")))


def parse_money(text: str, *, signed: bool = False) -> Reading:
    """Rupees to integer paise. ',' only groups digits (Indian 1,00,000 or 100,000); '.' with one or
    two digits is the paise separator; '.' with three digits is ambiguous and is not chosen."""
    body = _CURRENCY.sub("", normalize_text(text)).removesuffix("/-").removesuffix("/=").strip()
    negative = body.startswith("-")
    body = body.removeprefix("-").strip()
    if not _MONEY.fullmatch(body):
        return Reading(None, reasons=("UNREADABLE_NUMBER",))
    whole, _, frac = body.partition(".")
    if "," in whole and not (_INDIAN.fullmatch(whole) or _WESTERN.fullmatch(whole)):
        return Reading(None, reasons=("INVALID_DIGIT_GROUPING",))
    digits = whole.replace(",", "")
    if negative and not signed:
        return Reading(None, reasons=("NEGATIVE_AMOUNT",))
    if len(digits.lstrip("0")) > 12:  # beyond any input bill; never stored as a value
        return Reading(None, reasons=("AMOUNT_OUT_OF_RANGE",))
    sign = -1 if negative else 1
    if len(frac) == 3:
        options: list[int] = [sign * int(digits + frac) * 100]  # '.' grouped thousands
        if frac.endswith("0"):
            options.append(sign * (int(digits) * 100 + int(frac[:2])))  # '.' as decimal point
        return Reading(None, tuple(sorted(set(options))), ("AMBIGUOUS_DECIMAL_SEPARATOR",))
    if len(frac) > 3:
        return Reading(None, reasons=("UNREADABLE_NUMBER",))
    paise = sign * (int(digits) * 100 + int((frac + "00")[:2]))
    reasons = ("AMOUNT_OUT_OF_RANGE",) if abs(paise) > MAX_PLAUSIBLE_PAISE else ()
    return Reading(paise, reasons=reasons)


_QTY = re.compile(r"^(-?[0-9]+(?:[.,][0-9]+)?)\s*([^\s0-9.,][^\s]*)?$")


def decimal_text(value: Decimal) -> str:
    return format(value.normalize(), "f")


def parse_quantity(text: str) -> tuple[Reading, Unit | None, bool]:
    """A positive decimal quantity with an optional attached unit word ("500g", "2 kg").

    Returns (quantity reading as a canonical decimal string, unit, unit_word_present). A comma in
    a quantity is ambiguous (1,5 vs 15) and is not chosen.
    """
    m = _QTY.fullmatch(normalize_text(text))
    if m is None:
        return Reading(None, reasons=("UNREADABLE_NUMBER",)), None, False
    number, word = m.group(1), m.group(2)
    unit = unit_word(word) if word else None
    if word and unit is None:
        return Reading(None, reasons=("UNREADABLE_NUMBER",)), None, False
    if number.startswith("-"):
        return Reading(None, reasons=("NON_POSITIVE_QUANTITY",)), unit, bool(word)
    if "," in number:
        a, b = number.split(",")
        alts = sorted({decimal_text(Decimal(f"{a}.{b}")), decimal_text(Decimal(a + b))})
        return Reading(None, tuple(alts), ("AMBIGUOUS_DECIMAL_SEPARATOR",)), unit, bool(word)
    try:
        value = exact_decimal(number)
    except ValueError:
        return Reading(None, reasons=("UNREADABLE_NUMBER",)), unit, bool(word)
    reasons = () if value > 0 else ("NON_POSITIVE_QUANTITY",)
    return Reading(decimal_text(value), reasons=reasons), unit, bool(word)


def is_quantity(text: str) -> bool:
    return parse_quantity(text)[0].reasons != ("UNREADABLE_NUMBER",)


# ---- dates -------------------------------------------------------------------------------------

_MONTHS = {
    m: i + 1
    for i, names in enumerate(
        (
            ("jan", "january"),
            ("feb", "february"),
            ("mar", "march"),
            ("apr", "april"),
            ("may",),
            ("jun", "june"),
            ("jul", "july"),
            ("aug", "august"),
            ("sep", "sept", "september"),
            ("oct", "october"),
            ("nov", "november"),
            ("dec", "december"),
        )
    )
    for m in names
}
_ISO = re.compile(r"^([0-9]{4})[-/.]([0-9]{1,2})[-/.]([0-9]{1,2})$")
_NUMERIC = re.compile(r"^([0-9]{1,2})[-/.]([0-9]{1,2})[-/.]([0-9]{2}|[0-9]{4})$")
_NAMED = re.compile(r"^([0-9]{1,2})[-/. ]?([a-z]{3,9})[-/., ]*([0-9]{2}|[0-9]{4})$")
_MONTH_NUM = re.compile(r"^([0-9]{1,2})[-/.]([0-9]{4})$")
_MONTH_NAMED = re.compile(r"^([a-z]{3,9})[-/., ]*([0-9]{2}|[0-9]{4})$")


def _year(text: str) -> int:
    return 2000 + int(text) if len(text) == 2 else int(text)


def _day(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def _month_end(y: int, m: int) -> date:
    return (date(y + m // 12, m % 12 + 1, 1)) - timedelta(days=1)


def date_shaped(text: str) -> bool:
    t = normalize_text(text).casefold()
    return any(p.fullmatch(t) for p in (_ISO, _NUMERIC, _NAMED, _MONTH_NUM, _MONTH_NAMED))


def parse_date(text: str, *, earliest: date, latest: date, months: bool = False) -> Reading:
    """A calendar date "YYYY-MM-DD" (or a month "YYYY-MM" when `months`) within [earliest, latest].

    Day-first (Indian) and month-first readings of dd/mm/yy are both tried. Two different
    in-range readings are AMBIGUOUS_DAY_MONTH (no value). One in-range reading is taken but marked
    DAY_MONTH_ORDER_INFERRED unless the other reading is not a calendar date at all. Out-of-range
    dates keep their value with DATE_IN_FUTURE / DATE_BEFORE_LOWER_BOUND.
    """
    t = normalize_text(text).casefold().rstrip(".")
    if months and (m := _MONTH_NUM.fullmatch(t) or _MONTH_NAMED.fullmatch(t)):
        a, y = m.group(1), _year(m.group(2))
        month = int(a) if a.isdigit() else _MONTHS.get(a)
        if month is None or not 1 <= month <= 12:
            return Reading(None, reasons=("INVALID_DATE",))
        start, end = date(y, month, 1), _month_end(y, month)
        return Reading(f"{y:04d}-{month:02d}", reasons=_range(start, end, earliest, latest))
    readings: list[date] = []
    inferred = False
    if m := _ISO.fullmatch(t):
        readings = [d for d in [_day(int(m[1]), int(m[2]), int(m[3]))] if d]
    elif m := _NAMED.fullmatch(t):
        month = _MONTHS.get(m[2])
        if month is not None and (d := _day(_year(m[3]), month, int(m[1]))):
            readings = [d]
    elif m := _NUMERIC.fullmatch(t):
        y = _year(m[3])
        day_first, month_first = _day(y, int(m[2]), int(m[1])), _day(y, int(m[1]), int(m[2]))
        readings = sorted({d for d in (day_first, month_first) if d})
        inferred = day_first is None and month_first is not None  # only month-first is a date
    if not readings:
        return Reading(None, reasons=("INVALID_DATE",))
    inside = [d for d in readings if earliest <= d <= latest]
    if len(readings) == 2 and len(inside) != 1:
        return Reading(None, tuple(d.isoformat() for d in readings), ("AMBIGUOUS_DAY_MONTH",))
    if len(readings) == 2:
        return Reading(inside[0].isoformat(), reasons=("DAY_MONTH_ORDER_INFERRED",))
    d = readings[0]
    reasons = _range(d, d, earliest, latest)
    return Reading(
        d.isoformat(), reasons=(*reasons, "DAY_MONTH_ORDER_INFERRED") if inferred else reasons
    )


def _range(start: date, end: date, earliest: date, latest: date) -> tuple[str, ...]:
    if start > latest:
        return ("DATE_IN_FUTURE",)
    if end < earliest:
        return ("DATE_BEFORE_LOWER_BOUND",)
    return ()


def period_bounds(value: str) -> tuple[date, date]:
    """First and last day of a stored "YYYY-MM-DD" or "YYYY-MM" value."""
    if len(value) == 7:
        y, m = int(value[:4]), int(value[5:])
        return date(y, m, 1), _month_end(y, m)
    d = date.fromisoformat(value)
    return d, d


def valid_period(value: str, *, months: bool) -> bool:
    if months and re.fullmatch(r"[0-9]{4}-(?:0[1-9]|1[0-2])", value):
        return True
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def canonical_quantity(text: str) -> str | None:
    try:
        value = exact_decimal(text)
    except ValueError:
        return None
    return decimal_text(value) if value > 0 else None
