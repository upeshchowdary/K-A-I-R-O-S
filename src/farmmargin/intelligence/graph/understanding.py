"""F09 transcript safeguards (MASTER_SPEC §8 F09 steps 1-2, 4; F09-T02).

A transcript is a CANDIDATE. Nothing here commits anything; it decides what must be confirmed
with the farmer before any record or action. Rules:
- Spoken numbers: digits (ASCII, Devanagari, Telugu), English words and a small Hindi/Telugu word
  lexicon. The non-English lexicon is UNREVIEWED by native speakers (§13): its values are only
  ever read back for confirmation, and words outside it are UNPARSED, never guessed.
- Speech-to-text alternatives that disagree, or that sit on a known confusable pair (fifteen vs
  fifty, sixteen vs sixty ...), force confirmation. A single confident-looking reading is still
  confirmed for any money, quantity or date.
- Units: only an explicit canonical unit is a unit. "bag", "packet", "sack" have no weight: the
  unit stays AMBIGUOUS and no kg is ever assumed.
- Polarity and tense: negation and planned-versus-done are read from marker words. Anything not
  recognised is UNKNOWN (not "affirmed", not "done"), and UNKNOWN forces confirmation.
- Translation parity: numbers, units and polarity must match the source, else the original
  verified text is used with a notice; meaning is never changed to fit a translation.
"""

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from enum import StrEnum

_DIGIT_SETS = ("0123456789", "०१२३४५६७८९", "౦౧౨౩౪౫౬౭౮౯")
_DIGITS = {ch: str(i) for s in _DIGIT_SETS for i, ch in enumerate(s)}

_EN_ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"]  # fmt: skip
_EN_TENS = ["_", "_", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]
_WORDS: dict[str, int] = {w: i for i, w in enumerate(_EN_ONES)}
_WORDS.update({w: i * 10 for i, w in enumerate(_EN_TENS) if w != "_"})
# Unreviewed Hindi/Telugu lexicon (read-back only). Compound and rare forms are deliberately absent.
_WORDS.update(
    {
        "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "सात": 7, "आठ": 8,
        "नौ": 9, "दस": 10, "पंद्रह": 15, "बीस": 20, "तीस": 30, "चालीस": 40, "पचास": 50,
        "साठ": 60, "सत्तर": 70, "अस्सी": 80, "नब्बे": 90,
        "ఒకటి": 1, "రెండు": 2, "మూడు": 3, "నాలుగు": 4, "ఐదు": 5, "ఆరు": 6, "ఏడు": 7,
        "ఎనిమిది": 8, "తొమ్మిది": 9, "పది": 10, "పదిహేను": 15, "ఇరవై": 20, "ముప్పై": 30,
        "నలభై": 40, "యాభై": 50, "అరవై": 60, "డెబ్బై": 70, "ఎనభై": 80, "తొంభై": 90,
    }
)  # fmt: skip
_HUNDREDS = {"hundred", "सौ", "వంద"}
_THOUSANDS = {"thousand", "हज़ार", "हजार", "వెయ్యి"}
# Pairs a noisy recogniser swaps: teen vs ty.
_CONFUSABLE = {(13, 30), (14, 40), (15, 50), (16, 60), (17, 70), (18, 80), (19, 90)}

_UNITS = {
    "kg": "kg", "kilo": "kg", "kilogram": "kg", "కిలో": "kg", "किलो": "kg",
    "quintal": "quintal", "క్వింటాల్": "quintal", "क्विंटल": "quintal",
    "acre": "acre", "acres": "acre", "ఎకరం": "acre", "ఎకరాలు": "acre", "एकड़": "acre",
    "litre": "litre", "liter": "litre", "లీటర్": "litre", "लीटर": "litre",
}  # fmt: skip
_NEGATION = {
    "not", "no", "never", "dont", "don't", "cancel", "stop", "నో", "వద్దు", "లేదు", "కాదు",
    "नहीं", "मत",
}  # fmt: skip
_DONE = {
    "spent",
    "paid",
    "bought",
    "sold",
    "gave",
    "ఖర్చు",
    "కొన్నాను",
    "చెల్లించాను",
    "खर्च",
    "खरीदा",
    "दिया",
}
_PLANNED = {
    "will",
    "plan",
    "planning",
    "going",
    "want",
    "shall",
    "కొంటాను",
    "చేస్తాను",
    "ख़रीदूंगा",
    "खरीदूंगा",
}


class Polarity(StrEnum):
    AFFIRMED = "AFFIRMED"
    NEGATED = "NEGATED"


class Tense(StrEnum):
    DONE = "DONE"
    PLANNED = "PLANNED"
    UNKNOWN = "UNKNOWN"


class UnitKind(StrEnum):
    CANONICAL = "CANONICAL"
    AMBIGUOUS = "AMBIGUOUS"
    ABSENT = "ABSENT"


@dataclass(frozen=True)
class Reading:
    number: Decimal | None
    unit: str | None
    unit_kind: UnitKind
    polarity: Polarity
    tense: Tense


def _tokens(text: str) -> list[str]:
    # whitespace-based: Indic words carry combining marks that `\w` regexes would split apart
    text = unicodedata.normalize("NFC", "".join(_DIGITS.get(c, c) for c in text.casefold()))
    return re.findall(r"\d+(?:,\d+)*(?:\.\d+)?|[^\s\d.,;:!?()\"]+", text)


_NEG_SUFFIX = ("వద్దు", "లేదు", "కాదు")  # Telugu negation is often glued to the verb


def _negated(tok: str) -> bool:
    return tok in _NEGATION or tok.endswith(_NEG_SUFFIX)


_WESTERN = re.compile(r"\d{1,3}(,\d{3})*(\.\d+)?")
_INDIAN = re.compile(r"\d{1,2}(,\d{2})*,\d{3}(\.\d+)?")
_PLAIN = re.compile(r"\d+(\.\d+)?")


def _numeric(tok: str) -> Decimal | None:
    """A digit token as an exact Decimal. Plain, western (1,500) or Indian (1,50,000) grouping
    only; any other comma use ("1,5") is not guessed at and gives None."""
    if _PLAIN.fullmatch(tok) or _WESTERN.fullmatch(tok) or _INDIAN.fullmatch(tok):
        return Decimal(tok.replace(",", ""))
    return None


def parse_number(tokens: Sequence[str]) -> Decimal | None:
    """First number in the tokens (digits or words). None when there is none or it is not
    understood. Once a digit token is met it is the answer or UNPARSED: a later number is never
    taken instead."""
    total, current, seen = 0, 0, False
    for tok in tokens:
        if tok[:1].isdigit():
            if seen:
                break
            return _numeric(tok)
        if tok in _WORDS:
            v = _WORDS[tok]
            tail = current % 100
            if (v < 10 and 20 <= tail <= 90 and tail % 10 == 0) or tail == 0:  # "twenty" + "five"
                current += v
            else:
                break  # two numbers side by side are not one number
            seen = True
        elif tok in _HUNDREDS:
            current = (current or 1) * 100
            seen = True
        elif tok in _THOUSANDS:
            total, current = total + (current or 1) * 1000, 0
            seen = True
        elif tok == "and" and seen:
            continue
        elif seen:
            break
    return Decimal(total + current) if seen else None


def all_numbers(tokens: Sequence[str]) -> list[Decimal | None]:
    """Every number in order (None for one that could not be understood), for parity checks."""
    out: list[Decimal | None] = []
    run: list[str] = []

    def flush() -> None:
        if run:
            out.append(parse_number(run))
            run.clear()

    for i, tok in enumerate(tokens):
        numberish = tok[:1].isdigit() or tok in _WORDS or tok in _HUNDREDS or tok in _THOUSANDS
        if tok[:1].isdigit():
            flush()
            out.append(_numeric(tok))
        elif numberish or (
            tok == "and" and run and i + 1 < len(tokens) and tokens[i + 1] in _WORDS
        ):
            run.append(tok)
        else:
            flush()
    flush()
    return out


def read(text: str) -> Reading:
    toks = _tokens(text)
    number = parse_number(toks)
    unit = next((_UNITS[t] for t in toks if t in _UNITS), None)
    if unit:
        kind = UnitKind.CANONICAL
    elif any(
        t in {"bag", "bags", "sack", "packet", "packets", "బస్తా", "బస్తాలు", "बोरी"} for t in toks
    ):
        kind = UnitKind.AMBIGUOUS
    else:
        kind = UnitKind.ABSENT
    polarity = Polarity.NEGATED if any(_negated(t) for t in toks) else Polarity.AFFIRMED
    done = any(t in _DONE for t in toks)
    planned = any(t in _PLANNED for t in toks)
    tense = (
        Tense.DONE
        if done and not planned
        else Tense.PLANNED
        if planned and not done
        else Tense.UNKNOWN
    )
    return Reading(number, unit, kind, polarity, tense)


def confirmation_reasons(alternatives: Sequence[str], *, writes: bool) -> list[str]:
    """Why the farmer must confirm before anything is recorded or done. Empty list means none."""
    reads = [read(a) for a in alternatives]
    reasons: list[str] = []
    values = {r.number for r in reads}
    if len(values) > 1:
        reasons.append("ALTERNATIVES_DISAGREE")
    nums = sorted(int(v) for v in values if v is not None and v == v.to_integral_value())
    if any((a, b) in _CONFUSABLE for a in nums for b in nums):
        reasons.append("CONFUSABLE_NUMBERS")
    if any(r.number is None for r in reads) and writes:
        reasons.append("NUMBER_NOT_UNDERSTOOD")
    if any(r.unit_kind is UnitKind.AMBIGUOUS for r in reads):
        reasons.append("UNIT_AMBIGUOUS")
    if len({r.polarity for r in reads}) > 1:
        reasons.append("POLARITY_DISAGREES")
    if len({r.tense for r in reads}) > 1 or any(r.tense is Tense.UNKNOWN for r in reads):
        reasons.append("DONE_OR_PLANNED_UNCLEAR")
    if writes:
        reasons.append("WRITE_ALWAYS_CONFIRMED")  # a transcript alone never commits
    return reasons


def translation_parity(source: str, translated: str) -> list[str]:
    """Differences in critical facts between a source text and its translation. Empty means safe.
    Every number, every unit and the polarity must match, not just the first."""
    ta, tb = _tokens(source), _tokens(translated)
    problems = []
    na, nb = all_numbers(ta), all_numbers(tb)
    if None in na or None in nb or sorted(na, key=str) != sorted(nb, key=str):
        problems.append("NUMBER_CHANGED")
    if sorted(_UNITS[t] for t in ta if t in _UNITS) != sorted(_UNITS[t] for t in tb if t in _UNITS):
        problems.append("UNIT_CHANGED")
    if read(source).polarity != read(translated).polarity:
        problems.append("POLARITY_CHANGED")
    return problems
