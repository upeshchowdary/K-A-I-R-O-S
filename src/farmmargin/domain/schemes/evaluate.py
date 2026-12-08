"""F11 three-valued (Kleene) evaluation with rule trace and decisive missing facts.

AND: any FALSE -> FALSE; else any UNKNOWN -> UNKNOWN; else TRUE.
OR:  any TRUE -> TRUE; else any UNKNOWN -> UNKNOWN; else FALSE.
NOT: UNKNOWN stays UNKNOWN. A missing, unconfirmed, stale or conflicting fact is UNKNOWN —
never defaulted. Missing facts are reported only from subtrees that decided the UNKNOWN
(a FALSE conjunct or TRUE disjunct makes its siblings' gaps irrelevant: ask nothing there).
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel
from farmmargin.core.units import normalize_quantity
from farmmargin.domain.schemes.rules import (
    AndNode,
    CmpNode,
    ExistsNode,
    FactCatalog,
    FactSpec,
    InNode,
    NotNode,
    OrNode,
    RangeNode,
)

Tri = Literal["TRUE", "FALSE", "UNKNOWN"]
Provenance = Literal["VERIFIED", "FARMER_CONFIRMED", "REPORTED", "INFERRED"]
USABLE_PROVENANCE = frozenset({"VERIFIED", "FARMER_CONFIRMED"})


class FactValue(StrictModel):
    """A farm fact with provenance. ``value=None`` means the farmer confirmed 'none'."""

    name: NonEmpty
    value: Decimal | str | bool | date | None
    unit: NonEmpty | None = None
    provenance: Provenance
    source_ref: NonEmpty
    observed_at: UTCInstant
    valid_until: UTCInstant | None = None


def _instant(raw: Any) -> datetime:
    v = datetime.fromisoformat(raw) if isinstance(raw, str) else raw
    if not isinstance(v, datetime) or v.tzinfo is None:
        raise ValueError("Instants must be timezone-aware")
    return v


def coerce_fact(raw: dict[str, Any], catalog: FactCatalog) -> FactValue:
    """Type a JSON fact against the whitelist: a decimal stays a decimal, units must convert.

    JSON cannot tell "2" (decimal) from "2" (text), so the catalog decides; floats are refused.
    Every malformed input raises ValueError.
    """
    try:
        return _coerce(raw, catalog)
    except (ArithmeticError, KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"Invalid fact: {type(exc).__name__}") from None


def _coerce(raw: dict[str, Any], catalog: FactCatalog) -> FactValue:
    extra = set(raw) - {"name", "value", "unit", "provenance", "source_ref", "observed_at"}
    if extra - {"valid_until"}:
        raise ValueError(f"Unexpected fact keys {sorted(extra)}")
    spec = catalog.spec(str(raw.get("name")))
    v, unit = raw.get("value"), raw.get("unit")
    if v is not None:
        if spec.kind == "DECIMAL":
            if isinstance(v, (bool, float)) or not isinstance(v, (str, int, Decimal)):
                raise ValueError(f"{spec.name} needs a decimal string")
            v = Decimal(str(v))
            if not v.is_finite() or v < 0:
                raise ValueError(f"{spec.name} must be a finite, non-negative number")
        elif spec.kind == "BOOL" and not isinstance(v, bool):
            raise ValueError(f"{spec.name} needs true or false")
        elif spec.kind == "DATE":
            v = date.fromisoformat(v) if isinstance(v, str) else v
            if not isinstance(v, date) or isinstance(v, datetime):
                raise ValueError(f"{spec.name} needs a date")
        elif spec.kind == "TEXT" and (not isinstance(v, str) or not v.strip() or len(v) > 128):
            raise ValueError(f"{spec.name} needs short text")
    if spec.canonical_unit is not None and isinstance(v, Decimal):
        if not isinstance(unit, str):
            raise ValueError(f"{spec.name} needs a unit")
        dim: Literal["area", "mass"] = "area" if spec.canonical_unit == "ha" else "mass"
        normalize_quantity(v, unit, expected_dimension=dim)  # unknown or wrong-kind unit raises
    elif unit is not None:
        raise ValueError(f"{spec.name} takes no unit")
    until = raw.get("valid_until")
    return FactValue(
        name=spec.name,
        value=v,
        unit=unit,
        provenance=raw["provenance"],
        source_ref=raw["source_ref"],
        observed_at=_instant(raw["observed_at"]),
        valid_until=None if until is None else _instant(until),
    )


class TraceStep(StrictModel):
    path: str
    op: str
    result: Tri
    detail: str = ""


class Evaluation(StrictModel):
    result: Tri
    trace: tuple[TraceStep, ...]
    decisive_missing: tuple[str, ...]
    unknown_reasons: dict[str, str] = Field(default_factory=dict)


def _resolve(
    name: str, spec: FactSpec, facts: list[FactValue], as_of: datetime
) -> tuple[Any, str | None]:
    """Return (canonical value, None) or (None, unknown-reason)."""
    found = [f for f in facts if f.name == name]
    if not found:
        return None, "MISSING"
    usable = [f for f in found if f.provenance in USABLE_PROVENANCE]
    if not usable:
        return None, "UNCONFIRMED"
    fresh = [f for f in usable if f.valid_until is None or f.valid_until >= as_of]
    fresh = [f for f in fresh if f.observed_at <= as_of]
    if not fresh:
        return None, "STALE"
    values = set()
    for f in fresh:
        v = f.value
        if spec.kind == "DECIMAL" and v is not None:
            if not isinstance(v, Decimal):
                return None, "TYPE_MISMATCH"
            if spec.canonical_unit is not None:
                if f.unit is None:
                    return None, "UNIT_MISSING"
                dim: Literal["area", "mass"] = "area" if spec.canonical_unit == "ha" else "mass"
                v = normalize_quantity(v, f.unit, expected_dimension=dim).value
            elif f.unit is not None:
                return None, "UNIT_UNEXPECTED"
        elif (
            (spec.kind == "BOOL" and v is not None and not isinstance(v, bool))
            or (spec.kind == "DATE" and v is not None and not isinstance(v, date))
            or (spec.kind == "TEXT" and v is not None and not isinstance(v, str))
        ):
            return None, "TYPE_MISMATCH"
        values.add(v)
    if len(values) > 1:
        return None, "CONFLICTING"
    return values.pop(), None


_CMP = {
    "EQ": lambda a, b: a == b,
    "LT": lambda a, b: a < b,
    "LTE": lambda a, b: a <= b,
    "GT": lambda a, b: a > b,
    "GTE": lambda a, b: a >= b,
}


def evaluate_rule(
    node: Any, facts: list[FactValue], catalog: FactCatalog, *, as_of: datetime
) -> Evaluation:
    trace: list[TraceStep] = []
    reasons: dict[str, str] = {}

    def ev(n: Any, path: str) -> tuple[Tri, tuple[str, ...]]:
        if isinstance(n, (AndNode, OrNode)):
            kids = [ev(a, f"{path}.{i}") for i, a in enumerate(n.args)]
            dominant: Tri = "FALSE" if isinstance(n, AndNode) else "TRUE"
            if any(r == dominant for r, _ in kids):
                res: Tri = dominant
                missing: tuple[str, ...] = ()
            elif any(r == "UNKNOWN" for r, _ in kids):
                res = "UNKNOWN"
                missing = tuple(dict.fromkeys(m for r, ms in kids if r == "UNKNOWN" for m in ms))
            else:
                res = "TRUE" if isinstance(n, AndNode) else "FALSE"
                missing = ()
            trace.append(TraceStep(path=path, op=n.op, result=res))
            return res, missing
        if isinstance(n, NotNode):
            r, ms = ev(n.arg, f"{path}.0")
            res = {"TRUE": "FALSE", "FALSE": "TRUE", "UNKNOWN": "UNKNOWN"}[r]  # type: ignore[assignment]
            trace.append(TraceStep(path=path, op="NOT", result=res))
            return res, ms
        spec = catalog.spec(n.fact)
        value, why = _resolve(n.fact, spec, facts, as_of)
        if isinstance(n, ExistsNode) and why is None:
            res = "TRUE" if value is not None else "FALSE"
        elif why is not None or value is None:
            reason = why or "CONFIRMED_NONE"
            reasons[n.fact] = reason
            trace.append(
                TraceStep(path=path, op=n.op, result="UNKNOWN", detail=f"{n.fact}: {reason}")
            )
            return "UNKNOWN", (n.fact,)
        elif isinstance(n, CmpNode):
            res = "TRUE" if _CMP[n.op](value, n.value) else "FALSE"
        elif isinstance(n, InNode):
            res = "TRUE" if value in n.values else "FALSE"
        else:
            assert isinstance(n, RangeNode)
            lo_ok = value >= n.low if n.low_inclusive else value > n.low
            hi_ok = value <= n.high if n.high_inclusive else value < n.high
            res = "TRUE" if lo_ok and hi_ok else "FALSE"
        trace.append(TraceStep(path=path, op=n.op, result=res, detail=n.fact))
        return res, ()

    result, missing = ev(node, "0")
    return Evaluation(
        result=result,
        trace=tuple(trace),
        decisive_missing=missing if result == "UNKNOWN" else (),
        unknown_reasons={k: reasons[k] for k in missing} if result == "UNKNOWN" else {},
    )
