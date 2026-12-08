"""F11 typed rule AST over a whitelisted fact catalog (no eval, no regex, explicit units).

Rules are data: a reviewer encodes official clauses as this AST. Parsing rejects unknown
operators, non-whitelisted facts, kind/operator mismatches and unit mismatches. Decimal
literals with units are converted once to the fact's canonical unit (e.g. acre -> ha).
"""

from datetime import date
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import Field, TypeAdapter, model_validator

from farmmargin.core.contracts import NonEmpty, canonical_hash
from farmmargin.core.numeric import StrictModel
from farmmargin.core.units import normalize_quantity

FactKind = Literal["DECIMAL", "TEXT", "BOOL", "DATE"]
Literal_ = Decimal | str | bool | date
MAX_DEPTH = 12
MAX_NODES = 200


class FactSpec(StrictModel):
    name: NonEmpty = Field(pattern=r"^[a-z][a-z0-9_]{1,63}$")
    kind: FactKind
    canonical_unit: Literal["ha", "kg"] | None = None
    sensitive: bool = False
    labels: dict[str, NonEmpty] = Field(default_factory=dict)  # locale -> label

    @model_validator(mode="after")
    def unit_only_for_decimal(self) -> "FactSpec":
        if self.canonical_unit is not None and self.kind != "DECIMAL":
            raise ValueError("Only DECIMAL facts carry a unit")
        if "en" not in self.labels:
            raise ValueError("Every fact needs an English label")
        return self


class FactCatalog(StrictModel):
    version: NonEmpty
    facts: dict[str, FactSpec]

    @model_validator(mode="after")
    def keys_match(self) -> "FactCatalog":
        for k, f in self.facts.items():
            if k != f.name:
                raise ValueError(f"Fact key {k!r} != name {f.name!r}")
        return self

    def spec(self, name: str) -> FactSpec:
        if name not in self.facts:
            raise ValueError(f"Fact {name!r} is not whitelisted")
        return self.facts[name]


class _Node(StrictModel):
    pass


class AndNode(_Node):
    op: Literal["AND"]
    args: tuple["RuleNode", ...] = Field(min_length=2)


class OrNode(_Node):
    op: Literal["OR"]
    args: tuple["RuleNode", ...] = Field(min_length=2)


class NotNode(_Node):
    op: Literal["NOT"]
    arg: "RuleNode"


class CmpNode(_Node):
    op: Literal["EQ", "LT", "LTE", "GT", "GTE"]
    fact: NonEmpty
    value: Literal_


class InNode(_Node):
    op: Literal["IN"]
    fact: NonEmpty
    values: tuple[Decimal | str, ...] = Field(min_length=1)


class RangeNode(_Node):
    op: Literal["RANGE"]
    fact: NonEmpty
    low: Decimal | date
    high: Decimal | date
    low_inclusive: bool = True
    high_inclusive: bool = True


class ExistsNode(_Node):
    op: Literal["EXISTS"]
    fact: NonEmpty


RuleNode = Annotated[
    AndNode | OrNode | NotNode | CmpNode | InNode | RangeNode | ExistsNode,
    Field(discriminator="op"),
]
for _m in (AndNode, OrNode, NotNode):
    _m.model_rebuild()
_ADAPTER: TypeAdapter[Any] = TypeAdapter(RuleNode)
_OPS = {"AND", "OR", "NOT", "EQ", "LT", "LTE", "GT", "GTE", "IN", "RANGE", "EXISTS"}


def _decimal_literal(raw: Any, spec: FactSpec) -> Decimal:
    """Accept {"value": "2", "unit": "acre"} or a bare decimal string for unitless facts."""
    if isinstance(raw, dict):
        if set(raw) != {"value", "unit"}:
            raise ValueError("Decimal literal must be {value, unit}")
        if spec.canonical_unit is None:
            raise ValueError(f"Fact {spec.name!r} is unitless; literal must not carry a unit")
        dim: Literal["area", "mass"] = "area" if spec.canonical_unit == "ha" else "mass"
        return normalize_quantity(
            Decimal(str(raw["value"])), str(raw["unit"]), expected_dimension=dim
        ).value
    if spec.canonical_unit is not None:
        raise ValueError(f"Fact {spec.name!r} requires an explicit unit ({spec.canonical_unit})")
    if not isinstance(raw, str):
        raise ValueError("Decimal literals must be strings (no floats)")
    return Decimal(raw)


def _typed_literal(raw: Any, spec: FactSpec) -> Any:
    if spec.kind == "DECIMAL":
        return _decimal_literal(raw, spec)
    if spec.kind == "BOOL":
        if not isinstance(raw, bool):
            raise ValueError(f"Fact {spec.name!r} needs a boolean literal")
        return raw
    if spec.kind == "DATE":
        return date.fromisoformat(str(raw))
    if not isinstance(raw, str) or not raw:
        raise ValueError(f"Fact {spec.name!r} needs a text literal")
    return raw


def _normalize(raw: Any, catalog: FactCatalog, depth: int, count: list[int]) -> dict[str, Any]:
    count[0] += 1
    if depth > MAX_DEPTH or count[0] > MAX_NODES:
        raise ValueError("Rule exceeds depth/size limits")
    if not isinstance(raw, dict) or raw.get("op") not in _OPS:
        raise ValueError(
            f"Unsupported rule operator {raw.get('op') if isinstance(raw, dict) else raw!r}"
        )
    op = raw["op"]
    if op in ("AND", "OR"):
        return {
            "op": op,
            "args": tuple(_normalize(a, catalog, depth + 1, count) for a in raw.get("args", [])),
        }
    if op == "NOT":
        return {"op": op, "arg": _normalize(raw.get("arg"), catalog, depth + 1, count)}
    spec = catalog.spec(str(raw.get("fact")))
    out: dict[str, Any] = {"op": op, "fact": spec.name}
    if op == "EXISTS":
        return out
    if op in ("LT", "LTE", "GT", "GTE", "RANGE") and spec.kind not in ("DECIMAL", "DATE"):
        raise ValueError(f"{op} needs a DECIMAL or DATE fact, {spec.name!r} is {spec.kind}")
    if op == "IN":
        if spec.kind not in ("DECIMAL", "TEXT"):
            raise ValueError("IN needs a DECIMAL or TEXT fact")
        out["values"] = tuple(_typed_literal(v, spec) for v in raw.get("values", []))
    elif op == "RANGE":
        out.update(
            low=_typed_literal(raw.get("low"), spec),
            high=_typed_literal(raw.get("high"), spec),
            low_inclusive=raw.get("low_inclusive", True),
            high_inclusive=raw.get("high_inclusive", True),
        )
        if out["low"] > out["high"]:
            raise ValueError("RANGE low exceeds high")
    else:
        out["value"] = _typed_literal(raw.get("value"), spec)
    extra = set(raw) - {
        "op",
        "fact",
        "value",
        "values",
        "low",
        "high",
        "low_inclusive",
        "high_inclusive",
    }
    if extra:
        raise ValueError(f"Unexpected rule keys {sorted(extra)}")
    return out


def parse_rule(raw: dict[str, Any], catalog: FactCatalog) -> Any:
    """Parse reviewed rule JSON into a typed AST; any unsupported construct is rejected."""
    return _ADAPTER.validate_python(_normalize(raw, catalog, 0, [0]))


def rule_sha256(node: Any) -> str:
    return canonical_hash(node.model_dump(mode="json"))


def rule_facts(node: Any) -> set[str]:
    if isinstance(node, (AndNode, OrNode)):
        return set().union(*(rule_facts(a) for a in node.args))
    if isinstance(node, NotNode):
        return rule_facts(node.arg)
    return {node.fact}
