"""C09 ContextBuilder (MASTER_SPEC §7.5; CD-P08-03). Pure: typed inputs in, a typed bundle out.

Protected facts (exact values, units, currency, ids, dates, negations, conditions, consent,
citations, uncertainty) are carried byte-for-byte and are NEVER trimmed, summarised or
reordered in value. If they cannot fit, the build says so and abstains; it does not truncate.
Rules, in order:
1. Scope: a fact from another tenant or farm is refused (CROSS_SCOPE); a fact from a snapshot other
   than the current one is refused (STALE_SNAPSHOT); a fact needing a consent purpose the actor
   no longer holds is dropped (CONSENT_NOT_ACTIVE). History never overrides the current snapshot.
2. Two protected facts with the same key but different values are a CONFLICT; nothing picks one.
   A key the intent requires but that is absent is MISSING_FACTS. Unknown is never filled in.
3. Tokens are bounded by the utf-8 byte count (a byte-fallback tokenizer's worst case, so never
   an under-count for English or Telugu), plus an output reserve. Provider usage reconciles later.
4. After protected facts, only noncritical items are added, in a fixed order: tool schemas the
   actor's scopes and the model allow, then evidence references by rank, then optional text by
   priority. Anything left out is listed in `omissions` with a reason; duplicates are dropped.
5. The cache key covers tenant, actor, farm, intent, snapshot, evidence, model, rules, locale
   and expiry, so nothing is shared across scopes. Financial, action and agronomy answers never use a
   semantic cache.
"""

import json
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum
from hashlib import sha256


class IntentClass(StrEnum):
    FINANCIAL = "FINANCIAL"
    ACTION = "ACTION"
    AGRONOMY = "AGRONOMY"
    READ = "READ"


class BuildStatus(StrEnum):
    OK = "OK"
    MISSING_FACTS = "MISSING_FACTS"
    CONFLICT = "CONFLICT"
    STALE_SNAPSHOT = "STALE_SNAPSHOT"
    CROSS_SCOPE = "CROSS_SCOPE"
    PROTECTED_EXCEEDS_BUDGET = "PROTECTED_EXCEEDS_BUDGET"


@dataclass(frozen=True)
class Scope:
    tenant_id: str
    actor_id: str
    farm_id: str
    scopes: frozenset[str]
    consents: frozenset[str] = frozenset()


@dataclass(frozen=True)
class ProtectedFact:
    key: str
    value_json: str  # canonical JSON text, carried as-is
    tenant_id: str
    farm_id: str
    snapshot_version: str
    consent_purpose: str | None = None


@dataclass(frozen=True)
class ToolSchema:
    tool_id: str
    required_scope: str
    schema_text: str
    models: frozenset[str] = frozenset()  # empty = any model


@dataclass(frozen=True)
class OptionalText:
    chunk_id: str
    text: str
    priority: int  # higher is kept first


@dataclass(frozen=True)
class EvidenceRef:
    evidence_id: str
    rank: int  # lower is better


@dataclass(frozen=True)
class Budget:
    context_window: int
    output_reserve: int


@dataclass(frozen=True)
class ContextBundle:
    status: BuildStatus
    protected_facts: tuple[ProtectedFact, ...]
    evidence_refs: tuple[str, ...]
    optional_text: tuple[str, ...]
    allowed_tool_ids: tuple[str, ...]
    token_estimate: int
    budget: Budget
    omissions: tuple[str, ...] = ()
    detail: tuple[str, ...] = field(default=())  # conflicting or missing keys


def estimate_tokens(text: str) -> int:
    return len(text.encode("utf-8"))  # worst case: a byte-fallback tokenizer, one token per byte


def canonical_json(value: object) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def protected_digest(facts: Sequence[ProtectedFact]) -> str:
    body = [[f.key, f.value_json] for f in sorted(facts, key=lambda f: f.key)]
    return sha256(canonical_json(body).encode()).hexdigest()


def _fail(status: BuildStatus, budget: Budget, detail: Sequence[str]) -> ContextBundle:
    return ContextBundle(status, (), (), (), (), 0, budget, (), tuple(detail))


def build(
    intent_required_keys: Sequence[str],
    scope: Scope,
    snapshot_version: str,
    model_id: str,
    budget: Budget,
    facts: Sequence[ProtectedFact],
    tools: Sequence[ToolSchema] = (),
    evidence: Sequence[EvidenceRef] = (),
    optional: Sequence[OptionalText] = (),
) -> ContextBundle:
    omissions: list[str] = []
    kept: list[ProtectedFact] = []
    for f in facts:
        if (f.tenant_id, f.farm_id) != (scope.tenant_id, scope.farm_id):
            return _fail(BuildStatus.CROSS_SCOPE, budget, [f.key])
        if f.snapshot_version != snapshot_version:
            return _fail(BuildStatus.STALE_SNAPSHOT, budget, [f.key])
        if f.consent_purpose and f.consent_purpose not in scope.consents:
            omissions.append(f"CONSENT_NOT_ACTIVE:{f.key}")
            continue
        kept.append(f)
    by_key: dict[str, set[str]] = defaultdict(set)
    for f in kept:
        by_key[f.key].add(f.value_json)
    conflicts = sorted(k for k, v in by_key.items() if len(v) > 1)
    if conflicts:
        return _fail(BuildStatus.CONFLICT, budget, conflicts)
    missing = sorted(k for k in intent_required_keys if k not in by_key)
    if missing:
        return _fail(BuildStatus.MISSING_FACTS, budget, missing)
    unique = list({f.key: f for f in kept}.values())  # identical duplicates collapse
    available = budget.context_window - budget.output_reserve
    used = sum(estimate_tokens(f.key) + estimate_tokens(f.value_json) for f in unique)
    if used > available:
        return _fail(
            BuildStatus.PROTECTED_EXCEEDS_BUDGET, budget, [f"need {used} have {available}"]
        )
    allowed: list[str] = []
    for t in tools:
        if t.required_scope not in scope.scopes:
            omissions.append(f"TOOL_NOT_PERMITTED:{t.tool_id}")
        elif t.models and model_id not in t.models:
            omissions.append(f"TOOL_NOT_FOR_MODEL:{t.tool_id}")
        elif used + estimate_tokens(t.schema_text) > available:
            omissions.append(f"OVER_BUDGET:{t.tool_id}")
        else:
            used += estimate_tokens(t.schema_text)
            allowed.append(t.tool_id)
    refs: list[str] = []
    for e in sorted(evidence, key=lambda e: (e.rank, e.evidence_id)):
        cost = estimate_tokens(e.evidence_id)
        if e.evidence_id in refs:
            omissions.append(f"DUPLICATE:{e.evidence_id}")
        elif used + cost > available:
            omissions.append(f"OVER_BUDGET:{e.evidence_id}")
        else:
            used += cost
            refs.append(e.evidence_id)
    texts: list[str] = []
    seen: set[str] = set()
    for o in sorted(optional, key=lambda o: (-o.priority, o.chunk_id)):
        digest = sha256(o.text.encode()).hexdigest()
        cost = estimate_tokens(o.text)
        if digest in seen:
            omissions.append(f"DUPLICATE:{o.chunk_id}")
        elif used + cost > available:
            omissions.append(f"OVER_BUDGET:{o.chunk_id}")
        else:
            seen.add(digest)
            used += cost
            texts.append(o.text)
    return ContextBundle(
        BuildStatus.OK, tuple(sorted(unique, key=lambda f: f.key)), tuple(refs), tuple(texts),
        tuple(allowed), used, budget, tuple(omissions),
    )  # fmt: skip


def cache_key(
    scope: Scope,
    intent: str,
    snapshot_version: str,
    evidence_ids: Sequence[str],
    model_id: str,
    rules_version: str,
    locale: str,
    expires_at: datetime,
) -> str:
    body = [
        scope.tenant_id, scope.actor_id, scope.farm_id, intent, snapshot_version,
        sorted(evidence_ids), model_id, rules_version, locale, expires_at.isoformat(),
    ]  # fmt: skip
    return sha256(canonical_json(body).encode()).hexdigest()


def semantic_cache_allowed(intent_class: IntentClass) -> bool:
    return intent_class is IntentClass.READ
