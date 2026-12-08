"""F11 government scheme eligibility: typed rule AST, Kleene evaluation, reviewed versions."""

from pathlib import Path

import yaml

from farmmargin.domain.schemes.evaluate import (
    Evaluation,
    FactValue,
    TraceStep,
    coerce_fact,
    evaluate_rule,
)
from farmmargin.domain.schemes.registry import (
    OFFICIAL_DOMAINS,
    BoundaryCase,
    EligibilityCache,
    SchemeEligibility,
    SchemeRegistry,
    SchemeRuleVersion,
    SourceClause,
    build_version,
    check_eligibility,
    validate_official_url,
)
from farmmargin.domain.schemes.render import NEGATION_MARKER, render_rule
from farmmargin.domain.schemes.rules import (
    FactCatalog,
    FactSpec,
    parse_rule,
    rule_facts,
    rule_sha256,
)


def load_fact_catalog(path: Path) -> FactCatalog:
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    return FactCatalog(
        version=str(raw["version"]),
        facts={k: FactSpec(name=k, **v) for k, v in raw["facts"].items()},
    )


__all__ = [
    "NEGATION_MARKER",
    "OFFICIAL_DOMAINS",
    "BoundaryCase",
    "EligibilityCache",
    "Evaluation",
    "FactCatalog",
    "FactSpec",
    "FactValue",
    "SchemeEligibility",
    "SchemeRegistry",
    "SchemeRuleVersion",
    "SourceClause",
    "TraceStep",
    "build_version",
    "check_eligibility",
    "coerce_fact",
    "evaluate_rule",
    "load_fact_catalog",
    "parse_rule",
    "render_rule",
    "rule_facts",
    "rule_sha256",
    "validate_official_url",
]
