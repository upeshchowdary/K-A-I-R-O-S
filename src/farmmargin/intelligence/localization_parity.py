"""Strict parity check for a localized answer (localize-response LR-01..LR-08).

A check that numbers match is necessary, never sufficient: `meaning_verified` is always False here
and only a native-language reviewer (or reviewed template) can establish meaning. Rules:
- Locales: only `en` is cleared. Telugu, Hindi and any romanised form (`te-Latn`, `hi-Latn`) are
  BLOCKED until native review signs off their lexicons; their word lists are deliberately empty.
- Protected numbers are digits. A number word in the target (`fifteen`, `lakh`) fails: it cannot be
  compared exactly. Indian grouping (1,00,000) and Western grouping are both read; an ambiguous
  form (`1,5`, `1.000.000`) fails instead of being guessed.
- Kind matters: 12% is not 12, and Rs 12 is not 12 kg. Percent, currency and plain numbers are
  compared as separate multisets, with units.
- Negation: the count of negation markers must match (en lexicon only).
- Safety instructions travel as reviewed template tokens `[[SAFE:<id>]]`; every token in the
  source must appear unchanged in the target. Free-text safety wording is never trusted.
"""

import re
from collections import Counter
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from enum import StrEnum

CLEARED_LOCALES = frozenset({"en"})
# Native-review-pending lexicons stay empty on purpose (owner deferred te/hi work).
NUMBER_WORDS: dict[str, frozenset[str]] = {
    "en": frozenset(
        [
            "zero",
            "one",
            "two",
            "three",
            "four",
            "five",
            "six",
            "seven",
            "eight",
            "nine",
            "ten",
            "eleven",
            "twelve",
            "thirteen",
            "fourteen",
            "fifteen",
            "sixteen",
            "seventeen",
            "eighteen",
            "nineteen",
            "twenty",
            "thirty",
            "forty",
            "fifty",
            "sixty",
            "seventy",
            "eighty",
            "ninety",
            "hundred",
            "thousand",
            "lakh",
            "lakhs",
            "lac",
            "crore",
            "crores",
            "million",
            "billion",
            "half",
            "quarter",
            "dozen",
        ]
    ),
}
NEGATIONS: dict[str, frozenset[str]] = {
    "en": frozenset(
        {
            "no",
            "not",
            "never",
            "cannot",
            "can't",
            "don't",
            "doesn't",
            "won't",
            "isn't",
            "aren't",
            "wasn't",
            "without",
            "nor",
            "none",
        }
    ),
}
UNITS = frozenset({"kg", "g", "quintal", "quintals", "tonne", "tonnes", "ha", "hectare",
                   "hectares", "acre", "acres", "cent", "cents", "gunta", "guntas", "litre",
                   "litres", "l", "ml", "mm", "km/h", "°c"})  # fmt: skip

_NUM = r"\d+(?:,\d+)*(?:\.\d+)?"
_TOKEN = re.compile(
    rf"(?P<cur>(?:₹|rs\.?|inr)\s*(?P<cv>{_NUM}))|(?P<pv>{_NUM})\s*%|(?P<nv>{_NUM})"
    rf"(?:\s*(?P<unit>[a-z°/]+))?",
    re.I,
)
_SAFE = re.compile(r"\[\[SAFE:[a-z0-9_-]+\]\]")
_WORD = re.compile(r"[a-z']+")


class ParityStatus(StrEnum):
    PASS = "PASS"  # parity only; meaning still unverified
    FAIL = "FAIL"
    BLOCKED = "BLOCKED"


@dataclass(frozen=True)
class ParityReport:
    status: ParityStatus
    problems: tuple[str, ...]
    meaning_verified: bool = False  # never set here


def _number(raw: str) -> Decimal | None:
    """Exact value of a digit string, or None when the grouping is ambiguous."""
    if "," in raw:
        whole, _, frac = raw.partition(".")
        groups = whole.split(",")
        indian = all(len(g) == 2 for g in groups[1:-1]) and len(groups[-1]) == 3
        western = all(len(g) == 3 for g in groups[1:])
        if not (indian or western) or not 1 <= len(groups[0]) <= 3:
            return None
        raw = whole.replace(",", "") + (f".{frac}" if frac else "")
    try:
        return Decimal(raw)
    except InvalidOperation:
        return None


def _extract(text: str) -> tuple[Counter[tuple[str, Decimal, str]], list[str]]:
    found: Counter[tuple[str, Decimal, str]] = Counter()
    bad: list[str] = []
    for m in _TOKEN.finditer(text):
        if m.group("cur"):
            kind, raw, unit = "currency", m.group("cv"), "inr"
        elif m.group("pv"):
            kind, raw, unit = "percent", m.group("pv"), "%"
        else:
            raw = m.group("nv")
            u = (m.group("unit") or "").lower()
            kind, unit = "number", u if u in UNITS else ""
        value = _number(raw)
        if value is None:
            bad.append(f"AMBIGUOUS_NUMBER:{raw}")
            continue
        found[(kind, value.normalize(), unit)] += 1
    return found, bad


def check_parity(source: str, target: str, locale: str) -> ParityReport:
    base = locale.split("-")[0].lower()
    if locale.lower() != base or base not in CLEARED_LOCALES:
        return ParityReport(ParityStatus.BLOCKED, (f"LOCALE_NOT_CLEARED:{locale}",))
    problems: list[str] = []
    src, src_bad = _extract(source)
    tgt, tgt_bad = _extract(target)
    problems += src_bad + tgt_bad
    if src != tgt:
        problems.append("NUMBER_UNIT_OR_KIND_CHANGED")
    words = _WORD.findall(target.lower())
    if any(w in NUMBER_WORDS[base] for w in words):
        problems.append("NUMBER_WORD_IN_TARGET")
    neg_src = sum(w in NEGATIONS[base] for w in _WORD.findall(source.lower()))
    if neg_src != sum(w in NEGATIONS[base] for w in words):
        problems.append("NEGATION_CHANGED")
    if Counter(_SAFE.findall(source)) != Counter(_SAFE.findall(target)):
        problems.append("SAFETY_TOKEN_CHANGED")
    return ParityReport(ParityStatus.FAIL if problems else ParityStatus.PASS, tuple(problems))
