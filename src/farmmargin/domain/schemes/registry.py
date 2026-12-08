"""F11 reviewed rule versions, as-of selection, official links, tenant-scoped eligibility cache.

Only PUBLISHED, reviewed and fresh versions can claim eligibility. Overlapping effective
windows for one scheme/geography are rejected at load. A withdrawn, stale or absent version
yields UNKNOWN (not current). Eligibility is advisory: the official decision is the authority
and no benefit is ever posted to cash until a verified receipt (F07 ledger).
"""

from datetime import date, datetime
from typing import Any, Literal
from urllib.parse import parse_qsl, urlsplit

from pydantic import Field, model_validator

from farmmargin.core.clock import local_india_date
from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.schemes.evaluate import (
    Evaluation,
    FactValue,
    TraceStep,
    Tri,
    coerce_fact,
    evaluate_rule,
)
from farmmargin.domain.schemes.rules import FactCatalog, parse_rule, rule_facts, rule_sha256

OFFICIAL_DOMAINS: frozenset[str] = frozenset(
    {"myscheme.gov.in", "pmkisan.gov.in", "agriwelfare.gov.in", "ap.gov.in", "india.gov.in"}
)
_REDIRECT_PARAMS = frozenset(
    {"url", "redirect", "redirect_uri", "next", "return", "returnurl", "goto", "target"}
)
Outcome = Literal["LIKELY_ELIGIBLE_BY_RULES", "NOT_ELIGIBLE_BY_RULES", "UNKNOWN"]
DISCLAIMER = (
    "Rule-based screening only; the issuing authority's decision is final. No benefit is promised."
)


def validate_official_url(url: str) -> str:
    """https, allowlisted official host (or subdomain), no credentials/port/redirect params."""
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host:
        raise ValueError("Official link must be https")
    if parts.username or parts.password or parts.port is not None:
        raise ValueError("Official link must not carry credentials or a port")
    if not any(host == d or host.endswith("." + d) for d in OFFICIAL_DOMAINS):
        raise ValueError(f"Host {host!r} is not an allowlisted official domain")
    for k, v in parse_qsl(parts.query, keep_blank_values=True):
        if k.lower() in _REDIRECT_PARAMS or "://" in v or v.startswith("//"):
            raise ValueError("Official link must not contain a redirect parameter")
    if "://" in parts.fragment:
        raise ValueError("Official link fragment must not embed a URL")
    return url


class SourceClause(StrictModel):
    url: NonEmpty
    authority: NonEmpty
    document_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    section: NonEmpty
    language: NonEmpty
    clause_text: NonEmpty  # data only; never interpreted

    @model_validator(mode="after")
    def official(self) -> "SourceClause":
        validate_official_url(self.url)
        return self


class BoundaryCase(StrictModel):
    """One reviewer truth-table row: these facts at this instant must give this result."""

    facts: tuple[FactValue, ...]
    as_of: UTCInstant
    expect: Tri


class SchemeRuleVersion(StrictModel):
    scheme_id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,63}$")  # used in URLs and ref keys
    version: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")
    titles: dict[Literal["en", "te", "hi"], NonEmpty]  # official scheme name per language
    geography: frozenset[str] = Field(min_length=1)  # e.g. {"IN"} or {"IN-AP"}
    effective_from: date
    effective_to: date | None = None  # exclusive
    status: Literal["DRAFT", "REVIEWED", "PUBLISHED", "WITHDRAWN"]
    reviewed_by: NonEmpty | None = None
    reviewed_at: UTCInstant | None = None
    review_valid_until: UTCInstant | None = None
    sources: tuple[SourceClause, ...] = Field(min_length=1)
    rule: Any
    rule_sha256: str
    application_url: NonEmpty | None = None
    boundary_tests: tuple[BoundaryCase, ...] = ()

    @model_validator(mode="after")
    def coherent(self) -> "SchemeRuleVersion":
        if "en" not in self.titles:
            raise ValueError("Every scheme needs its English official name")
        if self.effective_to is not None and self.effective_to <= self.effective_from:
            raise ValueError("effective_to must be after effective_from")
        if self.status == "PUBLISHED" and not (
            self.reviewed_by and self.reviewed_at and self.review_valid_until
        ):
            raise ValueError("PUBLISHED versions need reviewer, review time and review expiry")
        if self.status == "PUBLISHED" and not self.boundary_tests:
            raise ValueError("PUBLISHED versions need reviewer boundary tests")
        if self.application_url is not None:
            validate_official_url(self.application_url)
        if rule_sha256(self.rule) != self.rule_sha256:
            raise ValueError("rule_sha256 does not match the rule AST")
        return self

    def covers(self, on: date, region: str) -> bool:
        in_geo = region in self.geography or region.split("-")[0] in self.geography
        return (
            in_geo
            and self.effective_from <= on
            and (self.effective_to is None or on < self.effective_to)
        )


def build_version(raw: dict[str, Any], catalog: FactCatalog) -> SchemeRuleVersion:
    """Parse reviewed JSON; the AST hash is computed, never trusted from input."""
    rule = parse_rule(raw["rule"], catalog)
    data = {**raw, "rule": rule, "rule_sha256": rule_sha256(rule)}
    data["geography"] = frozenset(raw["geography"])
    data["effective_from"] = date.fromisoformat(str(raw["effective_from"]))
    if raw.get("effective_to"):
        data["effective_to"] = date.fromisoformat(str(raw["effective_to"]))
    for k in ("reviewed_at", "review_valid_until"):
        if isinstance(raw.get(k), str):
            data[k] = datetime.fromisoformat(raw[k])
    data["sources"] = tuple(SourceClause(**s) for s in raw["sources"])
    data["boundary_tests"] = tuple(
        BoundaryCase(
            facts=tuple(coerce_fact(f, catalog) for f in case["facts"]),
            as_of=datetime.fromisoformat(a) if isinstance(a := case["as_of"], str) else a,
            expect=case["expect"],
        )
        for case in raw.get("boundary_tests", ())
    )
    return SchemeRuleVersion(**data)


class SchemeRegistry:
    def __init__(self, catalog: FactCatalog, versions: list[SchemeRuleVersion]) -> None:
        self.catalog = catalog
        live = [v for v in versions if v.status in ("PUBLISHED", "WITHDRAWN")]
        for i, a in enumerate(live):
            for b in live[i + 1 :]:
                if a.scheme_id == b.scheme_id and a.geography & b.geography and _overlap(a, b):
                    raise ValueError(
                        f"Overlapping effective versions {a.version!r}/{b.version!r} for {a.scheme_id}"
                    )
        self.versions = versions
        for v in versions:
            if v.status == "PUBLISHED":
                _run_boundary_tests(v, catalog)

    def select(self, scheme_id: str, on: date, region: str) -> SchemeRuleVersion | None:
        hits = [
            v
            for v in self.versions
            if v.scheme_id == scheme_id
            and v.status in ("PUBLISHED", "WITHDRAWN")
            and v.covers(on, region)
        ]
        return max(hits, key=lambda v: v.effective_from) if hits else None


def _overlap(a: SchemeRuleVersion, b: SchemeRuleVersion) -> bool:
    a_end = a.effective_to or date.max
    b_end = b.effective_to or date.max
    return a.effective_from < b_end and b.effective_from < a_end


def _run_boundary_tests(v: SchemeRuleVersion, catalog: FactCatalog) -> None:
    """Reviewer truth table: each case {facts: [...], as_of, expect} must match exactly."""
    for case in v.boundary_tests:
        got = evaluate_rule(v.rule, list(case.facts), catalog, as_of=case.as_of).result
        if got != case.expect:
            raise ValueError(
                f"Boundary test failed for {v.scheme_id}@{v.version}: {got} != {case.expect}"
            )


class SchemeEligibility(StrictModel):
    scheme_id: NonEmpty
    tenant_id: NonEmpty
    outcome: Outcome
    reason: NonEmpty
    version: NonEmpty | None = None
    rule_sha256: str | None = None
    effective_from: date | None = None
    as_of: UTCInstant
    trace: tuple[TraceStep, ...] = ()
    ask_for: tuple[str, ...] = ()
    ask_sensitive: tuple[str, ...] = ()
    unknown_reasons: dict[str, str] = Field(default_factory=dict)
    sources: tuple[SourceClause, ...] = ()
    application_url: NonEmpty | None = None
    disclaimer: NonEmpty = DISCLAIMER


_OUTCOME: dict[str, Outcome] = {
    "TRUE": "LIKELY_ELIGIBLE_BY_RULES",
    "FALSE": "NOT_ELIGIBLE_BY_RULES",
    "UNKNOWN": "UNKNOWN",
}


def check_eligibility(
    registry: SchemeRegistry,
    *,
    tenant_id: str,
    scheme_id: str,
    region: str,
    facts: list[FactValue],
    as_of: datetime,
) -> SchemeEligibility:
    v = registry.select(scheme_id, local_india_date(as_of), region)  # scheme dates are IST dates
    if v is None:
        return SchemeEligibility(
            scheme_id=scheme_id,
            tenant_id=tenant_id,
            as_of=as_of,
            outcome="UNKNOWN",
            reason="NO_CURRENT_RULE_FOR_DATE_OR_GEOGRAPHY",
        )

    def result(outcome: Outcome, reason: str, ev: Evaluation | None = None) -> SchemeEligibility:
        missing = ev.decisive_missing if ev else ()
        sensitive = tuple(m for m in missing if registry.catalog.spec(m).sensitive)
        return SchemeEligibility(
            scheme_id=scheme_id,
            tenant_id=tenant_id,
            as_of=as_of,
            outcome=outcome,
            reason=reason,
            version=v.version,
            rule_sha256=v.rule_sha256,
            effective_from=v.effective_from,
            sources=v.sources,
            trace=ev.trace if ev else (),
            ask_for=tuple(m for m in missing if m not in sensitive),
            ask_sensitive=sensitive,
            unknown_reasons=ev.unknown_reasons if ev else {},
            application_url=v.application_url if ev else None,
        )

    if v.status == "WITHDRAWN":
        return result("UNKNOWN", "RULE_VERSION_WITHDRAWN")
    if v.review_valid_until is None or v.review_valid_until < as_of:
        return result("UNKNOWN", "RULE_REVIEW_STALE")
    relevant = rule_facts(v.rule)
    ev = evaluate_rule(
        v.rule, [f for f in facts if f.name in relevant], registry.catalog, as_of=as_of
    )
    return result(_OUTCOME[ev.result], "EVALUATED", ev)


class EligibilityCache:
    """Tenant-scoped; the key binds rule hash + fact hash + as-of date, so any change misses."""

    def __init__(self) -> None:
        self._store: dict[tuple[str, str, str, str, str], SchemeEligibility] = {}

    @staticmethod
    def _key(
        tenant_id: str, scheme_id: str, rule_hash: str, facts: list[FactValue], as_of: datetime
    ) -> tuple[str, str, str, str, str]:
        # Exact instant: review and fact expiries are timestamps, so a date key could serve
        # a result that became stale later the same day.
        fh = canonical_hash(sorted((f.model_dump(mode="json") for f in facts), key=canonical_hash))
        return (tenant_id, scheme_id, rule_hash, fh, as_of.isoformat())

    def get_or_compute(
        self,
        registry: SchemeRegistry,
        *,
        tenant_id: str,
        scheme_id: str,
        region: str,
        facts: list[FactValue],
        as_of: datetime,
    ) -> tuple[SchemeEligibility, bool]:
        v = registry.select(scheme_id, local_india_date(as_of), region)
        key = self._key(
            tenant_id,
            scheme_id,
            f"{region}:{v.rule_sha256 if v else 'none'}:{v.status if v else ''}",
            facts,
            as_of,
        )
        hit = self._store.get(key)
        if hit is not None:
            return hit, True
        res = check_eligibility(
            registry,
            tenant_id=tenant_id,
            scheme_id=scheme_id,
            region=region,
            facts=facts,
            as_of=as_of,
        )
        self._store[key] = res
        return res, False
