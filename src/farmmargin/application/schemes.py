"""F11 farmer scheme screening against reviewed, published scheme rule versions.

- Facts come from the farmer: the server stamps them FARMER_CONFIRMED at the time of the request.
  A client cannot claim VERIFIED. Names must be whitelisted, are typed by the fact catalog (a
  decimal stays a decimal, an area needs a convertible unit such as acre or cent), and may not repeat.
- The region is the farmer's `state_code` fact (ISO form `IN-AP`). Without it only national rules
  apply; a scheme that is live only in states answers UNKNOWN / STATE_NEEDED, not "no rule".
- Scheme dates are Indian calendar dates (IST), so a revision effective 1 April applies from
  midnight IST.
- Only the facts the selected rule reads (and the state) are kept with the screening.
- The result is rule-based screening. The issuing authority decides; no benefit is promised.
"""

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from farmmargin.application.reference_review import SCHEME_FACTS
from farmmargin.core.clock import local_india_date
from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.schemes import (
    FactValue,
    SchemeEligibility,
    SchemeRegistry,
    SchemeRuleVersion,
    SourceClause,
    check_eligibility,
    coerce_fact,
    render_rule,
    rule_facts,
)

Language = Literal["en", "te", "hi"]
MAX_FACTS = 32
STATE_CODE = re.compile(r"^IN-[A-Z]{2}$")
FARMER_SOURCE = "farmer-stated"


class ScreeningRejected(ValueError):
    def __init__(self, code: str, message: str, status: int = 422) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


class StatedFact(BaseModel):
    """What the farmer says. Decimals and dates are strings ("2.5", "2024-06-01")."""

    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=64)
    value: str | bool | None
    unit: str | None = Field(default=None, min_length=1, max_length=16)


class SchemeSummary(StrictModel):
    scheme_id: NonEmpty
    version: NonEmpty
    title: NonEmpty
    geography: tuple[str, ...]
    effective_from: str
    effective_to: str | None
    review_current: bool
    criteria: NonEmpty
    sources: tuple[SourceClause, ...]
    application_url: NonEmpty | None


class ScreeningRecord(StrictModel):
    check_id: NonEmpty
    scheme_id: NonEmpty
    region: NonEmpty
    language: Language
    title: NonEmpty | None
    criteria: NonEmpty | None  # the rule in the farmer's language, thresholds and negation kept
    facts_used: tuple[FactValue, ...]
    eligibility: SchemeEligibility
    checked_at: UTCInstant


def farmer_facts(stated: list[StatedFact], now: datetime) -> list[FactValue]:
    if len(stated) > MAX_FACTS:
        raise ScreeningRejected("TOO_MANY_FACTS", f"At most {MAX_FACTS} facts")
    names = [s.name for s in stated]
    if len(set(names)) != len(names):
        raise ScreeningRejected("DUPLICATE_FACT", "State each fact once")
    out = []
    for s in stated:
        try:
            fact = coerce_fact(
                dict(
                    name=s.name,
                    value=s.value,
                    unit=s.unit,
                    provenance="FARMER_CONFIRMED",
                    source_ref=FARMER_SOURCE,
                    observed_at=now,
                ),
                SCHEME_FACTS,
            )
        except ValueError as exc:
            raise ScreeningRejected("INVALID_FACT", f"{s.name}: {exc}"[:300]) from None
        if fact.name == "state_code" and not (
            isinstance(fact.value, str) and STATE_CODE.match(fact.value)
        ):
            raise ScreeningRejected("INVALID_FACT", "state_code is written like IN-AP")
        out.append(fact)
    return out


def _region(facts: list[FactValue]) -> str | None:
    return next((str(f.value) for f in facts if f.name == "state_code"), None)


def _live(registry: SchemeRegistry, scheme_id: str) -> list[SchemeRuleVersion]:
    return [
        v
        for v in registry.versions
        if v.scheme_id == scheme_id and v.status in ("PUBLISHED", "WITHDRAWN")
    ]


def screen(
    registry: SchemeRegistry,
    *,
    tenant_id: str,
    scheme_id: str,
    facts: list[FactValue],
    language: Language,
    check_id: str,
    now: datetime,
) -> ScreeningRecord:
    live = _live(registry, scheme_id)
    if not live:
        raise ScreeningRejected("UNKNOWN_SCHEME", "No reviewed rules for this scheme", 404)
    stated_region = _region(facts)
    region = stated_region or "IN"
    today = local_india_date(now)
    result = check_eligibility(
        registry, tenant_id=tenant_id, scheme_id=scheme_id, region=region, facts=facts, as_of=now
    )
    if (
        stated_region is None
        and result.reason == "NO_CURRENT_RULE_FOR_DATE_OR_GEOGRAPHY"
        and any(v.covers(today, g) for v in live for g in v.geography)
    ):
        result = result.model_copy(update={"reason": "STATE_NEEDED", "ask_for": ("state_code",)})
    v = registry.select(scheme_id, today, region)
    used = (rule_facts(v.rule) if v else set()) | {"state_code"}
    return ScreeningRecord(
        check_id=check_id,
        scheme_id=scheme_id,
        region=region,
        language=language,
        title=(v.titles.get(language) or v.titles["en"]) if v else None,
        criteria=render_rule(v.rule, SCHEME_FACTS, language) if v else None,
        facts_used=tuple(f for f in facts if f.name in used),
        eligibility=result,
        checked_at=now,
    )


def rule_still_current(registry: SchemeRegistry, record: ScreeningRecord, now: datetime) -> bool:
    """False once the rule behind a stored screening was amended, withdrawn or its review lapsed."""
    v = registry.select(record.scheme_id, local_india_date(now), record.region)
    if v is None:
        return record.eligibility.version is None
    return (
        v.status == "PUBLISHED"
        and v.version == record.eligibility.version
        and v.rule_sha256 == record.eligibility.rule_sha256
        and v.review_valid_until is not None
        and v.review_valid_until >= now
    )


def catalogue(
    registry: SchemeRegistry, *, state: str | None, language: Language, now: datetime
) -> list[SchemeSummary]:
    """Discovery, independent of eligibility: schemes with a published version for today."""
    today = local_india_date(now)
    out = []
    for scheme_id in sorted({v.scheme_id for v in registry.versions}):
        regions = (
            [state]
            if state
            else sorted({g for v in _live(registry, scheme_id) for g in v.geography})
        )
        seen: set[str] = set()
        for region in regions:
            v = registry.select(scheme_id, today, region)
            if v is None or v.status != "PUBLISHED" or v.version in seen:
                continue
            seen.add(v.version)
            out.append(
                SchemeSummary(
                    scheme_id=v.scheme_id,
                    version=v.version,
                    title=v.titles.get(language) or v.titles["en"],
                    geography=tuple(sorted(v.geography)),
                    effective_from=v.effective_from.isoformat(),
                    effective_to=v.effective_to.isoformat() if v.effective_to else None,
                    review_current=v.review_valid_until is not None and v.review_valid_until >= now,
                    criteria=render_rule(v.rule, SCHEME_FACTS, language),
                    sources=v.sources,
                    application_url=v.application_url,
                )
            )
    return out
