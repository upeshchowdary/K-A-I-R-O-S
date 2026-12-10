"""Reviewed-evidence hybrid retrieval core (MASTER_SPEC §7.4 items 2 and 4). Pure and deterministic.

No database, embedding model or network lives here. A lexical searcher and a vector searcher
(both UNTRUSTED) hand over ordered candidate lists; this module decides what may be used.
Pipeline, in this order:
1. Eligibility, re-checked for every candidate no matter what the searcher claims: tenant/public
   scope, crop, stage, state, effective-from/expiry against the IST as-of date (`expires_on` is the
   first day the chunk is NOT usable, so an expiry day fails closed), rights (UNKNOWN never passes),
   source-authority allowlist, review status (REVIEWED only), allowed language, and, when the
   catalog's current versions are supplied, version currency. A chunk id presented twice with
   different content is dropped (CONFLICTING_DUPLICATE). A tag set that does not name the asked
   crop/stage/state (or the explicit wildcard "*") fails; a dimension the caller leaves None is
   not filtered.
2. Version dedupe: per parent document only the newest eligible version survives; older versions are
   SUPERSEDED. Two versions of one document never meet in one answer.
3. Condition groups: chunks sharing a `condition_group_id` (a restriction and the product/eligibility
   condition it belongs to) are all-or-none. If any member is missing or ineligible the whole group
   is dropped, so a restriction is never shown without its condition or the reverse.
4. Reciprocal rank fusion, score = sum over lists of 1 / (RRF_K + rank), rank 1-based among the
   surviving candidates of that list (first 20 per list; a repeat inside a list keeps its best
   rank). Exact `Fraction` arithmetic; ties break on chunk id. A chunk in one list still ranks.
5. Optional local rerank of the top 10. The scores are validated; anything invalid falls back to
   fusion order and is flagged. The reranker can reorder those 10 but never add a candidate.
6. Selection of at most 6 chunks inside the token budget, whole chunks only. A group is taken whole
   or not at all. Minimum evidence rule: the selected unit must contain a chunk whose fused score
   is at least `min_fused_score` (default 1/70, i.e. rank 10 in one list), and at least
   `min_chunks` chunks must be selected, else the result abstains instead of returning a weak match.

Chunk text is data. This module never parses, executes or branches on it; only its utf-8 length
(the builder's worst-case token estimate) and the optional local reranker see it. Logs carry ids and
versions, never text. Query normalisation (Telugu/Hindi/English) happens before this module.
"""

import math
import unicodedata
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from enum import StrEnum
from fractions import Fraction

from farmmargin.intelligence.context.builder import estimate_tokens

IST = timezone(timedelta(hours=5, minutes=30), "IST")  # India has no DST

RRF_K = 60  # fixed; Cormack et al. default, tuned by recall@k evals, never per request
MAX_PER_LIST = 20
RERANK_TOP = 10
MAX_SELECTED = 6
WILDCARD = "*"
LANGUAGES = frozenset({"te", "hi", "en"})
DEFAULT_MIN_FUSED_SCORE = Fraction(1, RRF_K + RERANK_TOP)


class RetrievalError(ValueError):
    """Caller misconfiguration (never raised for bad candidate data, which is excluded)."""


class Visibility(StrEnum):
    PUBLIC = "PUBLIC"
    TENANT = "TENANT"


class Rights(StrEnum):
    UNKNOWN = "UNKNOWN"
    RESTRICTED_NO_REUSE = "RESTRICTED_NO_REUSE"
    OPEN_LICENSE = "OPEN_LICENSE"
    OFFICIAL_PUBLIC = "OFFICIAL_PUBLIC"
    LICENSED_COMMERCIAL = "LICENSED_COMMERCIAL"


DEFAULT_RIGHTS = frozenset(
    {Rights.OPEN_LICENSE, Rights.OFFICIAL_PUBLIC, Rights.LICENSED_COMMERCIAL}
)


class ReviewStatus(StrEnum):
    PENDING = "PENDING"
    REVIEWED = "REVIEWED"
    REJECTED = "REJECTED"


class ExclusionReason(StrEnum):
    TENANT_SCOPE = "TENANT_SCOPE"
    CROP = "CROP"
    STAGE = "STAGE"
    STATE = "STATE"
    NOT_YET_EFFECTIVE = "NOT_YET_EFFECTIVE"
    EXPIRED = "EXPIRED"
    RIGHTS = "RIGHTS"
    AUTHORITY = "AUTHORITY"
    NOT_REVIEWED = "NOT_REVIEWED"
    LANGUAGE = "LANGUAGE"
    SUPERSEDED = "SUPERSEDED"
    VERSION_UNVERIFIED = "VERSION_UNVERIFIED"
    INCOMPLETE_CONDITION_GROUP = "INCOMPLETE_CONDITION_GROUP"
    CONFLICTING_DUPLICATE = "CONFLICTING_DUPLICATE"


# A candidate whose only failures are these is "stale": evidence existed but is not current.
_STALE_ONLY = frozenset(
    {ExclusionReason.NOT_YET_EFFECTIVE, ExclusionReason.EXPIRED, ExclusionReason.SUPERSEDED}
)


class RetrievalStatus(StrEnum):
    OK = "OK"
    ABSTAIN = "ABSTAIN"


class AbstainReason(StrEnum):
    NO_ELIGIBLE_EVIDENCE = "NO_ELIGIBLE_EVIDENCE"
    INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE"
    STALE_EVIDENCE = "STALE_EVIDENCE"


class RerankOutcome(StrEnum):
    NOT_USED = "NOT_USED"
    APPLIED = "APPLIED"
    FALLBACK_EXCEPTION = "FALLBACK_EXCEPTION"
    FALLBACK_BAD_SHAPE = "FALLBACK_BAD_SHAPE"
    FALLBACK_NON_FINITE = "FALLBACK_NON_FINITE"


class OmissionReason(StrEnum):
    BELOW_MIN_SCORE = "BELOW_MIN_SCORE"
    OVER_TOKEN_BUDGET = "OVER_TOKEN_BUDGET"
    OVER_CHUNK_LIMIT = "OVER_CHUNK_LIMIT"


@dataclass(frozen=True)
class NumericFact:
    name: str
    value: Decimal
    unit: str | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.value, Decimal) or not self.value.is_finite():
            raise RetrievalError("numeric fact value must be a finite Decimal")


@dataclass(frozen=True)
class Chunk:
    """One reviewed knowledge chunk (a knowledge_chunks row plus its document tags)."""

    chunk_id: str
    doc_id: str
    version: int
    visibility: Visibility
    tenant_id: str | None
    crops: frozenset[str]
    stages: frozenset[str]
    states: frozenset[str]
    effective_from: date
    expires_on: date | None
    rights: Rights
    authority: str
    review_status: ReviewStatus
    language: str
    text: str = field(repr=False)
    source: str
    source_date: date
    applicability: str
    page: str | None = None
    section: str | None = None
    condition_group_id: str | None = None
    condition_group_size: int | None = None
    numeric_facts: tuple[NumericFact, ...] = ()

    def __post_init__(self) -> None:
        if self.version < 1:
            raise RetrievalError("chunk version must be >= 1")
        if (self.condition_group_id is None) != (self.condition_group_size is None):
            raise RetrievalError("condition_group_id and condition_group_size go together")
        if self.condition_group_size is not None and self.condition_group_size < 2:
            raise RetrievalError("a condition group has at least two chunks")


@dataclass(frozen=True)
class RetrievalContext:
    tenant_id: str
    as_of: datetime  # timezone-aware; compared as an IST calendar date
    locale: str  # carried for logging and the caller; e.g. "te", "hi-IN", "en"
    allowed_languages: frozenset[str]
    crop: str | None = None
    stage: str | None = None
    state: str | None = None

    def __post_init__(self) -> None:
        if not self.tenant_id:
            raise RetrievalError("tenant_id is required")
        if self.as_of.tzinfo is None or self.as_of.utcoffset() is None:
            raise RetrievalError("as_of must be timezone-aware")
        if _tag(self.locale).split("-")[0] not in LANGUAGES:
            raise RetrievalError("locale must be Telugu, Hindi or English")
        langs = {_tag(x) for x in self.allowed_languages}
        if not langs or not langs <= LANGUAGES:
            raise RetrievalError("allowed_languages must be a non-empty subset of te, hi, en")

    @property
    def as_of_ist(self) -> date:
        return self.as_of.astimezone(IST).date()


@dataclass(frozen=True)
class RetrievalPolicy:
    allowed_authorities: frozenset[str]
    token_budget: int
    allowed_rights: frozenset[Rights] = DEFAULT_RIGHTS
    min_chunks: int = 1
    max_chunks: int = MAX_SELECTED
    min_fused_score: Fraction = DEFAULT_MIN_FUSED_SCORE
    # Catalog truth: doc_id -> current version. When given, only that exact version is usable.
    current_versions: Mapping[str, int] | None = None

    def __post_init__(self) -> None:
        if self.token_budget <= 0:
            raise RetrievalError("token_budget must be positive")
        if not 1 <= self.min_chunks <= self.max_chunks <= MAX_SELECTED:
            raise RetrievalError("need 1 <= min_chunks <= max_chunks <= 6")
        if Rights.UNKNOWN in self.allowed_rights:
            raise RetrievalError("unknown rights can never be allowed")
        if self.min_fused_score < 0:
            raise RetrievalError("min_fused_score must not be negative")


@dataclass(frozen=True)
class Citation:
    chunk_id: str
    doc_id: str
    version: int
    source: str
    page: str | None
    section: str | None
    source_date: date
    applicability: str


@dataclass(frozen=True)
class Exclusion:
    chunk_id: str
    reasons: tuple[ExclusionReason, ...]


@dataclass(frozen=True)
class Omission:
    chunk_ids: tuple[str, ...]
    reason: OmissionReason


@dataclass(frozen=True)
class RetrievalRef:
    chunk_id: str
    doc_id: str
    version: int
    fused_score: str  # exact fraction, e.g. "1/61"; '0' for a group companion that was not ranked


@dataclass(frozen=True)
class RetrievalLog:
    """What may be logged: ids, versions and counts. Never chunk text."""

    as_of_ist: date
    locale: str
    rrf_k: int
    lexical_ids: tuple[str, ...]
    vector_ids: tuple[str, ...]
    selected: tuple[RetrievalRef, ...]
    rerank: RerankOutcome
    rerank_clamped: bool
    candidate_lists_truncated: bool
    tokens_used: int
    abstain_reason: AbstainReason | None


@dataclass(frozen=True)
class RetrievalResult:
    status: RetrievalStatus
    abstain_reason: AbstainReason | None
    selected: tuple[Chunk, ...]
    citations: tuple[Citation, ...]
    log: RetrievalLog
    exclusions: tuple[Exclusion, ...] = ()
    omissions: tuple[Omission, ...] = ()


Reranker = Callable[[Sequence[Chunk]], Sequence[float]]


def _id(value: str) -> str:
    return unicodedata.normalize("NFC", value)


def _tag(value: str) -> str:
    return unicodedata.normalize("NFC", value).casefold()


def _tag_ok(wanted: str | None, tags: frozenset[str]) -> bool:
    if wanted is None:
        return True
    normal = {_tag(t) for t in tags}
    return WILDCARD in normal or _tag(wanted) in normal


def _reasons(chunk: Chunk, ctx: RetrievalContext, policy: RetrievalPolicy) -> set[ExclusionReason]:
    out: set[ExclusionReason] = set()
    if chunk.visibility is Visibility.PUBLIC:
        if chunk.tenant_id is not None:
            out.add(ExclusionReason.TENANT_SCOPE)
    elif chunk.visibility is Visibility.TENANT:
        if chunk.tenant_id is None or _id(chunk.tenant_id) != _id(ctx.tenant_id):
            out.add(ExclusionReason.TENANT_SCOPE)
    else:  # pragma: no cover - StrEnum is closed; kept so an unexpected value fails closed
        out.add(ExclusionReason.TENANT_SCOPE)
    if not _tag_ok(ctx.crop, chunk.crops):
        out.add(ExclusionReason.CROP)
    if not _tag_ok(ctx.stage, chunk.stages):
        out.add(ExclusionReason.STAGE)
    if not _tag_ok(ctx.state, chunk.states):
        out.add(ExclusionReason.STATE)
    today = ctx.as_of_ist
    if chunk.effective_from > today:
        out.add(ExclusionReason.NOT_YET_EFFECTIVE)
    if chunk.expires_on is not None and chunk.expires_on <= today:
        out.add(ExclusionReason.EXPIRED)
    if chunk.rights is Rights.UNKNOWN or chunk.rights not in policy.allowed_rights:
        out.add(ExclusionReason.RIGHTS)
    if _tag(chunk.authority) not in {_tag(a) for a in policy.allowed_authorities}:
        out.add(ExclusionReason.AUTHORITY)
    if chunk.review_status is not ReviewStatus.REVIEWED:
        out.add(ExclusionReason.NOT_REVIEWED)
    if _tag(chunk.language) not in {_tag(x) for x in ctx.allowed_languages}:
        out.add(ExclusionReason.LANGUAGE)
    if policy.current_versions is not None:
        current = {_id(k): v for k, v in policy.current_versions.items()}.get(_id(chunk.doc_id))
        if current is None or chunk.version > current:
            out.add(ExclusionReason.VERSION_UNVERIFIED)
        elif chunk.version < current:
            out.add(ExclusionReason.SUPERSEDED)
    return out


def _clean_scores(raw: object, count: int) -> tuple[RerankOutcome, tuple[float, ...], bool]:
    if isinstance(raw, str | bytes) or not isinstance(raw, Sequence) or len(raw) != count:
        return RerankOutcome.FALLBACK_BAD_SHAPE, (), False
    scores: list[float] = []
    clamped = False
    for item in raw:
        if isinstance(item, bool) or not isinstance(item, int | float):
            return RerankOutcome.FALLBACK_NON_FINITE, (), False
        try:
            value = float(item)
        except OverflowError:
            return RerankOutcome.FALLBACK_NON_FINITE, (), False
        if not math.isfinite(value):
            return RerankOutcome.FALLBACK_NON_FINITE, (), False
        if value < 0.0 or value > 1.0:
            clamped = True
            value = min(1.0, max(0.0, value))
        scores.append(value)
    return RerankOutcome.APPLIED, tuple(scores), clamped


def _rerank(
    top: list[str], pool: Mapping[str, Chunk], reranker: Reranker | None
) -> tuple[list[str], RerankOutcome, bool]:
    if reranker is None or not top:
        return top, RerankOutcome.NOT_USED, False
    try:
        raw = reranker(tuple(pool[k] for k in top))
    except Exception:  # a local model may fail in any way; fusion order is always a safe answer
        return top, RerankOutcome.FALLBACK_EXCEPTION, False
    outcome, scores, clamped = _clean_scores(raw, len(top))
    if outcome is not RerankOutcome.APPLIED:
        return top, outcome, False
    order = sorted(range(len(top)), key=lambda i: (-scores[i], i))  # ties keep fusion order
    return [top[i] for i in order], outcome, clamped


def _log(
    ctx: RetrievalContext,
    lexical: Sequence[Chunk],
    vector: Sequence[Chunk],
    selected: tuple[RetrievalRef, ...],
    rerank: RerankOutcome,
    clamped: bool,
    truncated: bool,
    tokens: int,
    reason: AbstainReason | None,
) -> RetrievalLog:
    return RetrievalLog(
        as_of_ist=ctx.as_of_ist,
        locale=ctx.locale,
        rrf_k=RRF_K,
        lexical_ids=tuple(_id(c.chunk_id) for c in lexical),
        vector_ids=tuple(_id(c.chunk_id) for c in vector),
        selected=selected,
        rerank=rerank,
        rerank_clamped=clamped,
        candidate_lists_truncated=truncated,
        tokens_used=tokens,
        abstain_reason=reason,
    )


def _group_key(chunk: Chunk) -> tuple[str, int, str] | None:
    if chunk.condition_group_id is None:
        return None
    return (_id(chunk.doc_id), chunk.version, _id(chunk.condition_group_id))


def retrieve(
    ctx: RetrievalContext,
    policy: RetrievalPolicy,
    lexical: Sequence[Chunk],
    vector: Sequence[Chunk],
    *,
    companions: Sequence[Chunk] = (),
    reranker: Reranker | None = None,
) -> RetrievalResult:
    """Pick the evidence for one query, or abstain. `companions` are group siblings the store
    hydrated; they complete condition groups but are never ranked or selected on their own."""
    truncated = len(lexical) > MAX_PER_LIST or len(vector) > MAX_PER_LIST
    lex = tuple(lexical[:MAX_PER_LIST])
    vec = tuple(vector[:MAX_PER_LIST])

    seen: dict[str, Chunk] = {}
    conflicts: set[str] = set()
    for chunk in (*lex, *vec, *companions):
        key = _id(chunk.chunk_id)
        if key in seen and seen[key] != chunk:
            conflicts.add(key)
        seen.setdefault(key, chunk)

    reasons: dict[str, set[ExclusionReason]] = {}
    for key, chunk in seen.items():
        reasons[key] = (
            {ExclusionReason.CONFLICTING_DUPLICATE}
            if key in conflicts
            else _reasons(chunk, ctx, policy)
        )
    pool = {k: seen[k] for k, r in reasons.items() if not r}

    newest: dict[str, int] = {}
    for chunk in pool.values():
        doc = _id(chunk.doc_id)
        newest[doc] = max(newest.get(doc, 0), chunk.version)
    for key in [k for k, c in pool.items() if c.version < newest[_id(c.doc_id)]]:
        reasons[key].add(ExclusionReason.SUPERSEDED)
        del pool[key]

    groups: dict[tuple[str, int, str], list[str]] = {}
    for key, chunk in pool.items():
        gkey = _group_key(chunk)
        if gkey is not None:
            groups.setdefault(gkey, []).append(key)
    for members in groups.values():
        sizes = {pool[m].condition_group_size for m in members}
        if sizes != {len(members)}:
            for m in members:
                reasons[m].add(ExclusionReason.INCOMPLETE_CONDITION_GROUP)
                del pool[m]
    groups = {g: [m for m in ms if m in pool] for g, ms in groups.items()}
    groups = {g: sorted(ms) for g, ms in groups.items() if ms}

    fused: dict[str, Fraction] = {}
    for lst in (lex, vec):
        listed: set[str] = set()
        for chunk in lst:
            key = _id(chunk.chunk_id)
            if key not in pool or key in listed:
                continue
            listed.add(key)  # first occurrence is the best rank
            fused[key] = fused.get(key, Fraction(0)) + Fraction(1, RRF_K + len(listed))
    ranked = sorted(fused, key=lambda k: (-fused[k], k))

    exclusions = tuple(Exclusion(k, tuple(sorted(r))) for k, r in sorted(reasons.items()) if r)

    def abstain(
        reason: AbstainReason,
        rerank: RerankOutcome = RerankOutcome.NOT_USED,
        clamped: bool = False,
        omissions: tuple[Omission, ...] = (),
    ) -> RetrievalResult:
        log = _log(ctx, lex, vec, (), rerank, clamped, truncated, 0, reason)
        return RetrievalResult(RetrievalStatus.ABSTAIN, reason, (), (), log, exclusions, omissions)

    if not ranked:
        candidate_reasons = [
            reasons[_id(c.chunk_id)] for c in (*lex, *vec) if reasons[_id(c.chunk_id)]
        ]
        if candidate_reasons and all(r <= _STALE_ONLY for r in candidate_reasons):
            return abstain(AbstainReason.STALE_EVIDENCE)
        return abstain(AbstainReason.NO_ELIGIBLE_EVIDENCE)

    top, rerank, clamped = _rerank(ranked[:RERANK_TOP], pool, reranker)

    selected_keys: list[str] = []
    tokens = 0
    omitted: dict[OmissionReason, list[str]] = {}
    done: set[str] = set()
    for key in top:
        if key in done:
            continue
        gkey = _group_key(pool[key])
        members = groups[gkey] if gkey is not None else [key]
        done.update(members)
        if max((fused.get(m, Fraction(0)) for m in members), default=Fraction(0)) < (
            policy.min_fused_score
        ):
            omitted.setdefault(OmissionReason.BELOW_MIN_SCORE, []).extend(members)
            continue
        cost = sum(estimate_tokens(pool[m].text) for m in members)
        if len(selected_keys) + len(members) > policy.max_chunks:
            omitted.setdefault(OmissionReason.OVER_CHUNK_LIMIT, []).extend(members)
        elif tokens + cost > policy.token_budget:
            omitted.setdefault(OmissionReason.OVER_TOKEN_BUDGET, []).extend(members)
        else:
            selected_keys.extend(members)
            tokens += cost
    omissions = tuple(Omission(tuple(ids), r) for r, ids in sorted(omitted.items()))

    if len(selected_keys) < policy.min_chunks:
        return abstain(AbstainReason.INSUFFICIENT_EVIDENCE, rerank, clamped, omissions)

    chunks = tuple(pool[k] for k in selected_keys)
    refs = tuple(
        RetrievalRef(k, pool[k].doc_id, pool[k].version, str(fused.get(k, Fraction(0))))
        for k in selected_keys
    )
    citations = tuple(
        Citation(
            c.chunk_id,
            c.doc_id,
            c.version,
            c.source,
            c.page,
            c.section,
            c.source_date,
            c.applicability,
        )
        for c in chunks
    )
    log = _log(ctx, lex, vec, refs, rerank, clamped, truncated, tokens, None)
    return RetrievalResult(RetrievalStatus.OK, None, chunks, citations, log, exclusions, omissions)


class CitationFailureCode(StrEnum):
    NO_CITATION = "NO_CITATION"
    UNKNOWN_CITATION = "UNKNOWN_CITATION"
    UNAUTHORIZED_CITATION = "UNAUTHORIZED_CITATION"
    INVALID_NUMERIC = "INVALID_NUMERIC"
    NUMERIC_FACT_MISSING = "NUMERIC_FACT_MISSING"
    AMBIGUOUS_NUMERIC_FACT = "AMBIGUOUS_NUMERIC_FACT"
    NUMERIC_MISMATCH = "NUMERIC_MISMATCH"


@dataclass(frozen=True)
class NumericAssertion:
    name: str
    value: Decimal
    unit: str | None = None


@dataclass(frozen=True)
class Claim:
    claim_id: str
    cited_chunk_ids: tuple[str, ...]
    numerics: tuple[NumericAssertion, ...] = ()


@dataclass(frozen=True)
class CitationFailure:
    claim_id: str
    code: CitationFailureCode
    detail: str


@dataclass(frozen=True)
class CitationReport:
    ok: bool
    failures: tuple[CitationFailure, ...]


def _unit(value: str | None) -> str | None:
    return None if value is None else _tag(value)


def validate_citations(
    claims: Sequence[Claim],
    selected: Sequence[Chunk],
    *,
    ctx: RetrievalContext | None = None,
    policy: RetrievalPolicy | None = None,
) -> CitationReport:
    """Deterministic citation gate. Every claim must cite at least one chunk, every cited id must be
    in `selected` (and, when `ctx` and `policy` are given, still authorized now), and each numeric
    assertion must equal, exactly as a Decimal with the same unit, one structured fact of a cited
    chunk. Prose support is not judged here; that is the evaluation and human-review step."""
    if (ctx is None) != (policy is None):
        raise RetrievalError("ctx and policy must be given together")
    available: dict[str, Chunk] = {}
    ambiguous: set[str] = set()
    for chunk in selected:
        key = _id(chunk.chunk_id)
        if key in available and available[key] != chunk:
            ambiguous.add(key)
        available.setdefault(key, chunk)
    authorized = {
        k: c
        for k, c in available.items()
        if k not in ambiguous and (ctx is None or policy is None or not _reasons(c, ctx, policy))
    }

    failures: list[CitationFailure] = []
    for claim in claims:
        if not claim.cited_chunk_ids:
            failures.append(
                CitationFailure(claim.claim_id, CitationFailureCode.NO_CITATION, "no chunk cited")
            )
            continue
        cited: list[Chunk] = []
        for raw_id in claim.cited_chunk_ids:
            key = _id(raw_id)
            if key in authorized:
                cited.append(authorized[key])
            elif key in available:
                failures.append(
                    CitationFailure(claim.claim_id, CitationFailureCode.UNAUTHORIZED_CITATION, key)
                )
            else:
                failures.append(
                    CitationFailure(claim.claim_id, CitationFailureCode.UNKNOWN_CITATION, key)
                )
        for assertion in claim.numerics:
            if not isinstance(assertion.value, Decimal) or not assertion.value.is_finite():
                failures.append(
                    CitationFailure(
                        claim.claim_id, CitationFailureCode.INVALID_NUMERIC, assertion.name
                    )
                )
                continue
            facts = [
                f
                for chunk in cited
                for f in chunk.numeric_facts
                if _tag(f.name) == _tag(assertion.name) and _unit(f.unit) == _unit(assertion.unit)
            ]
            if not facts:
                code = CitationFailureCode.NUMERIC_FACT_MISSING
            elif len({f.value for f in facts}) > 1:
                code = CitationFailureCode.AMBIGUOUS_NUMERIC_FACT
            elif facts[0].value != assertion.value:
                code = CitationFailureCode.NUMERIC_MISMATCH
            else:
                continue
            failures.append(CitationFailure(claim.claim_id, code, assertion.name))
    return CitationReport(not failures, tuple(failures))
