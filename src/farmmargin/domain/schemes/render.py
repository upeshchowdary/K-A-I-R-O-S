"""Deterministic rule rendering (en / te / hi) that preserves thresholds, units and negation.

Numbers come straight from the AST (ASCII digits, exact Decimal text); comparisons are
symbols; only connectives, units and fact labels are localized. No LLM touches criteria.
"""

from datetime import date
from decimal import Decimal
from typing import Any

from farmmargin.domain.schemes.rules import (
    AndNode,
    CmpNode,
    ExistsNode,
    FactCatalog,
    InNode,
    NotNode,
    OrNode,
    RangeNode,
)

_WORDS: dict[str, dict[str, str]] = {
    "en": {
        "AND": "ALL of",
        "OR": "ANY of",
        "NOT": "NOT",
        "EXISTS": "is recorded",
        "TRUE": "true",
        "FALSE": "false",
        "ha": "ha",
        "kg": "kg",
    },
    "te": {
        "AND": "కింది అన్నీ",
        "OR": "కింది వాటిలో ఏదైనా ఒకటి",
        "NOT": "కాదు",
        "EXISTS": "నమోదైంది",
        "TRUE": "నిజం",
        "FALSE": "అబద్ధం",
        "ha": "హెక్టార్లు",
        "kg": "కిలోలు",
    },
    "hi": {
        "AND": "निम्न सभी",
        "OR": "निम्न में से कोई एक",
        "NOT": "नहीं",
        "EXISTS": "दर्ज है",
        "TRUE": "सत्य",
        "FALSE": "असत्य",
        "ha": "हेक्टेयर",
        "kg": "किलोग्राम",
    },
}
NEGATION_MARKER = {loc: w["NOT"] for loc, w in _WORDS.items()}
_SYM = {"EQ": "=", "LT": "<", "LTE": "≤", "GT": ">", "GTE": "≥"}


def _lit(v: Any, unit: str | None, w: dict[str, str]) -> str:
    if isinstance(v, bool):
        return w["TRUE"] if v else w["FALSE"]
    if isinstance(v, Decimal):
        text = format(v.normalize(), "f") if v != 0 else "0"
        return f"{text} {w[unit]}" if unit else text
    if isinstance(v, date):
        return v.isoformat()
    return f'"{v}"'


def render_rule(node: Any, catalog: FactCatalog, locale: str) -> str:
    if locale not in _WORDS:
        raise ValueError(f"Unsupported locale {locale!r}")
    w = _WORDS[locale]

    def r(n: Any) -> str:
        if isinstance(n, (AndNode, OrNode)):
            return f"{w[n.op]} [" + "; ".join(r(a) for a in n.args) + "]"
        if isinstance(n, NotNode):
            return f"{w['NOT']} ({r(n.arg)})"
        spec = catalog.spec(n.fact)
        label = spec.labels.get(locale, spec.labels["en"])
        unit = spec.canonical_unit
        if isinstance(n, ExistsNode):
            return f"{label} {w['EXISTS']}"
        if isinstance(n, CmpNode):
            return f"{label} {_SYM[n.op]} {_lit(n.value, unit, w)}"
        if isinstance(n, InNode):
            return f"{label} ∈ {{" + ", ".join(_lit(v, unit, w) for v in n.values) + "}"
        assert isinstance(n, RangeNode)
        lo = "≤" if n.low_inclusive else "<"
        hi = "≤" if n.high_inclusive else "<"
        return f"{_lit(n.low, unit, w)} {lo} {label} {hi} {_lit(n.high, unit, w)}"

    return r(node)
