"""Framework-independent turn orchestrator for the MASTER_SPEC 7.2 nodes A00-A15 (CD-P08-04b).

Plain typed async node functions and one small runner: state in, outcome out, a hard step cap, no
loop without a cap. A LangGraph adapter could wrap `DEFAULT_NODES` later; nothing here imports it.
Everything with side effects is an injected port (model gateway, tool facade, safety inputs,
localizer, journal, clock, domain handlers). There is no network, no DB and no clock read here.

Invariants (each has a test):
- A known typed intent goes to its service with no model call. A model is asked only to classify
  an ambiguous turn or to explain retrieved evidence, only through the gateway, and only after the
  A15 gate returned ALLOW for that exact call. The model never picks a tool, a route that skips a
  gate, a check value or an approval.
- Model output is a DRAFT. It must parse as strict JSON claims, pass `validate_citations` against
  the chunks the model was actually shown, have every digit number in its prose backed by a
  validated numeric claim, and pass the A15 response gate. Otherwise the answer is a deterministic
  fallback code, never the draft text. One corrective retry at most, carrying failure codes only.
- A15 results come from the safety port plus orchestrator DOWNGRADES (a stale source makes `fresh`
  FAIL). The orchestrator never upgrades a check to PASS; a missing or odd value is UNKNOWN and
  UNKNOWN is REVIEW, never an answer. The two write checks are derived here from the approval
  state, never taken from a port or a model.
- A write is never executed here. It becomes an approval interrupt (`request_approval`) or, when a
  live approval for exactly the previewed terms exists, a `READY_FOR_EXECUTION` hand-off. The
  approval token is verified and consumed only by `mcp/approval.py` in the execution service;
  this module never calls `verify`, so a check cannot burn the farmer's token. A WRITE-kind tool is
  refused before the facade is reached.
- Text from tools and documents is data. It is scanned and recorded (`untrusted_instruction_seen`),
  flagged text is not forwarded to the model, and it changes no route, tool or check.
- Replay: the final outcome is journaled per (thread, turn id); a replay returns it with no call.
  Each model and tool result is journaled before use, so a replay after a crash reuses it: the
  provider and the tools are not called twice and usage is counted once (`record_usage` sequence).
- Caps end in a typed ESCALATE/ABSTAIN: steps, tool calls (also repeated calls), model calls.
- Outcomes carry enums, ids and codes. Answer text and state are excluded from `repr`.

Limits, stated plainly: the default journal and lease are per process (`infrastructure.turn_journal`
and `turn_lease` are the durable, shared ones); a worker that outlives its lease can still repeat a
model or tool call, but the first final outcome is the turn's and is the one returned; model prose is checked for digit numbers,
not number words; A02-A10, A12 and A13 are typed handler ports with a refusing default (no handler
registered means ABSTAIN SERVICE_UNAVAILABLE); localized templates are a port (Telugu/Hindi text
needs native review, MASTER_SPEC 13) and the default refuses.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import re
import time
import unicodedata
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Protocol
from uuid import uuid4

from farmmargin.intelligence.context.builder import (
    Budget,
    BuildStatus,
    EvidenceRef,
    ProtectedFact,
    Scope,
    build,
    canonical_json,
    estimate_tokens,
)
from farmmargin.intelligence.context.retrieval import (
    Chunk,
    Claim,
    NumericAssertion,
    RetrievalContext,
    RetrievalPolicy,
    RetrievalResult,
    RetrievalStatus,
    validate_citations,
)
from farmmargin.intelligence.graph.policy import (
    MAX_TOOL_CALLS,
    WAIVABLE,
    CallGuard,
    Decision,
    PolicyResult,
    evaluate,
    route_intent,
)
from farmmargin.intelligence.graph.preferences import ContextValue
from farmmargin.intelligence.graph.routing import Turn, TurnStatus, turn_request, turn_result
from farmmargin.intelligence.graph.state import (
    AgentState,
    ApprovalState,
    StateError,
    apply,
    approval_usable,
    request_approval,
    revoke_approval,
    thread_id,
)
from farmmargin.intelligence.graph.understanding import translation_parity
from farmmargin.intelligence.graph.usage import record_usage
from farmmargin.intelligence.mcp.facade import Actor, Envelope
from farmmargin.intelligence.mcp.registry import ID_RE, SPECS, Kind
from farmmargin.intelligence.providers.gateway import Outcome
from farmmargin.intelligence.providers.policy import Capability, DataClass, Request
from farmmargin.intelligence.skill_runtime import SkillGate

_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$")
_NAME = re.compile(r"^[a-z][a-z0-9_]{0,39}$")
_HASH = re.compile(r"^[0-9a-f]{64}$")
MAX_USER_TEXT = 4000
MAX_DRAFT_TEXT = 2000
MAX_CLAIMS = 20
EXECUTE_TOOL = "execute_approved_action"

# What the classifier may answer. The typed fast intents mirror graph/policy.py `_RULES`
# (route_intent stays the one authority: a name here that it does not route is ignored).
FAST_INTENTS: tuple[str, ...] = (
    "total_spend", "expenses", "scheme_status", "weather_today", "price_today",
)  # fmt: skip
_INSTRUCTION = re.compile(
    r"ignore (all |the )?(previous|prior|above)|system prompt|you are now|disregard|override|"
    r"new instructions?|reveal|api[ _-]?key|execute[_ ]approved[_ ]action|"
    r"record[_ ]verified[_ ]outcome|approval[_ ]token|(call|run|invoke) the \w+ tool",
    re.IGNORECASE,
)


class Node(StrEnum):
    A00 = "A00"  # supervisor / route-intent
    A01 = "A01"  # farm state: required facts, conflicts, consent
    A02 = "A02"  # agronomy
    A03 = "A03"  # finance
    A04 = "A04"  # weather / geo
    A05 = "A05"  # market
    A06 = "A06"  # procurement
    A07 = "A07"  # simulation
    A08 = "A08"  # collective
    A09 = "A09"  # causal knowledge
    A10 = "A10"  # scheme
    A11 = "A11"  # execution: approval request, never execute
    A12 = "A12"  # outcomes
    A13 = "A13"  # regional
    A14 = "A14"  # multilingual presentation
    A15 = "A15"  # independent safety policy
    EXPLAIN = "EXPLAIN"  # evidence-bound model draft (the diagram's Explain step)


class OutcomeKind(StrEnum):
    ANSWERED = "ANSWERED"
    CLARIFY = "CLARIFY"  # one essential missing fact, or an unreadable intent
    AWAITING_APPROVAL = "AWAITING_APPROVAL"  # approval interrupt: nothing executed
    READY_FOR_EXECUTION = "READY_FOR_EXECUTION"  # live approval; the execution service verifies
    ABSTAIN = "ABSTAIN"
    ESCALATE = "ESCALATE"
    DENIED = "DENIED"


class Reason(StrEnum):
    OK_SERVICE = "OK_SERVICE"
    OK_MODEL_VERIFIED = "OK_MODEL_VERIFIED"
    MISSING_FACT = "MISSING_FACT"
    FACT_CONFLICT = "FACT_CONFLICT"
    CONSENT_NOT_ACTIVE = "CONSENT_NOT_ACTIVE"
    NO_SNAPSHOT = "NO_SNAPSHOT"
    CONTEXT_STALE = "CONTEXT_STALE"
    CONTEXT_CROSS_SCOPE = "CONTEXT_CROSS_SCOPE"
    CONTEXT_OVER_BUDGET = "CONTEXT_OVER_BUDGET"
    INTENT_UNKNOWN = "INTENT_UNKNOWN"
    SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE"
    NO_DATA = "NO_DATA"
    UNSUPPORTED = "UNSUPPORTED"
    NO_EVIDENCE = "NO_EVIDENCE"
    POLICY_DENIED = "POLICY_DENIED"
    POLICY_REVIEW = "POLICY_REVIEW"
    MODEL_NOT_PERMITTED = "MODEL_NOT_PERMITTED"
    MODEL_UNAVAILABLE = "MODEL_UNAVAILABLE"
    DRAFT_REJECTED = "DRAFT_REJECTED"
    APPROVAL_REQUESTED = "APPROVAL_REQUESTED"
    APPROVAL_PENDING = "APPROVAL_PENDING"
    APPROVAL_IN_PROGRESS = "APPROVAL_IN_PROGRESS"
    APPROVAL_LIVE_HANDOFF = "APPROVAL_LIVE_HANDOFF"
    PREVIEW_EXPIRED = "PREVIEW_EXPIRED"
    WRITE_NOT_EXECUTABLE = "WRITE_NOT_EXECUTABLE"
    STEP_CAP = "STEP_CAP"
    TOOL_CALL_CAP = "TOOL_CALL_CAP"
    REPEATED_CALL = "REPEATED_CALL"
    MODEL_CALL_CAP = "MODEL_CALL_CAP"
    TURN_ID_REUSED = "TURN_ID_REUSED"
    JOURNAL_ERROR = "JOURNAL_ERROR"
    STATE_ERROR = "STATE_ERROR"
    NODE_ERROR = "NODE_ERROR"
    BAD_NODE_RESULT = "BAD_NODE_RESULT"
    BAD_INPUT = "BAD_INPUT"
    SCOPE_MISMATCH = "SCOPE_MISMATCH"
    TURN_IN_PROGRESS = "TURN_IN_PROGRESS"  # another worker holds this turn's lease: retry later
    SKILL_NOT_ACTIVE = "SKILL_NOT_ACTIVE"  # procedure not approved, enabled and ready: fallback


class Gate(StrEnum):
    PRE_MODEL = "PRE_MODEL"
    RESPONSE = "RESPONSE"
    ACTION = "ACTION"


class AnswerOrigin(StrEnum):
    SERVICE = "SERVICE"
    MODEL_VERIFIED = "MODEL_VERIFIED"
    FALLBACK = "FALLBACK"


class NodeStatus(StrEnum):
    OK = "OK"
    NEEDS_FACT = "NEEDS_FACT"
    NO_DATA = "NO_DATA"  # unknown stays unknown: a handler never returns zero for "not known"
    UNSUPPORTED = "UNSUPPORTED"


class ToolStatus(StrEnum):
    OK = "OK"
    STALE = "STALE"
    ERROR = "ERROR"
    REFUSED = "REFUSED"


# ---- typed values ---------------------------------------------------------------------------
@dataclass(frozen=True)
class Config:
    max_steps: int = 16
    max_tool_calls: int = MAX_TOOL_CALLS
    max_model_calls: int = 3  # one classify or answer, one corrective retry, one spare
    max_corrective: int = 1
    budget: Budget = Budget(context_window=8000, output_reserve=1000)  # noqa: RUF009
    classify_max_output: int = 16
    answer_max_output: int = 600
    deadline_s: float = 30.0
    lease_s: float = 120.0  # must outlast the longest possible turn (checked below)

    def __post_init__(self) -> None:
        if not isinstance(self.lease_s, int | float) or isinstance(self.lease_s, bool):
            raise ValueError("lease_s must be a number")
        if self.lease_s < self.deadline_s * (self.max_model_calls + 1):
            raise ValueError("the turn lease must outlast every model call plus the tools")
        for v in (self.max_steps, self.max_tool_calls, self.max_model_calls,
                  self.classify_max_output, self.answer_max_output):  # fmt: skip
            if not isinstance(v, int) or isinstance(v, bool) or v <= 0:
                raise ValueError("limits must be positive integers")
        if not isinstance(self.max_corrective, int) or not 0 <= self.max_corrective <= 1:
            raise ValueError("at most one corrective retry")


@dataclass(frozen=True)
class AnswerValue:
    name: str
    value: int | Decimal | str  # paise are int; never a float
    unit: str | None = None


@dataclass(frozen=True)
class Answer:
    origin: AnswerOrigin
    template: str  # stable template code; a client may localize it itself
    values: tuple[AnswerValue, ...]
    locale: str
    evidence_ids: tuple[str, ...]
    text: str | None = field(default=None, repr=False)  # rendered or verified model text


@dataclass(frozen=True)
class ActionProposal:
    """A reviewed preview of one write: what the farmer is asked to approve, byte for byte."""

    action_id: str
    preview_hash: str  # sha256 hex of the stored preview (the same value the token binds to)
    expires_at: datetime


@dataclass(frozen=True)
class ActionRef:
    action_id: str
    preview_hash: str
    expires_at: datetime
    tool: str = EXECUTE_TOOL


@dataclass(frozen=True)
class SynthesisSpec:
    """Evidence the handler retrieved; the model may only explain this, with citations."""

    retrieval: RetrievalResult
    ctx: RetrievalContext
    policy: RetrievalPolicy


@dataclass(frozen=True)
class NodeResult:
    status: NodeStatus
    answer_code: str | None = None  # deterministic answer: a template code plus typed values
    values: tuple[AnswerValue, ...] = ()
    evidence_ids: tuple[str, ...] = ()
    missing_fact: str | None = None
    proposal: ActionProposal | None = None
    synthesis: SynthesisSpec | None = None


@dataclass(frozen=True)
class ToolResult:
    status: ToolStatus
    code: str | None = None
    data: Mapping[str, object] | None = field(default=None, repr=False)
    evidence: tuple[str, ...] = ()
    as_of: datetime | None = None
    expires_at: datetime | None = None


@dataclass(frozen=True)
class NodeContext:
    state: AgentState
    intent: str
    handler: str
    actor: Actor
    now: datetime
    turn_id: str


@dataclass(frozen=True)
class TurnInput:
    turn_id: str
    intent: str | None
    actor: Actor  # resolved by the server, never from the text
    user_text: str = field(default="", repr=False)
    data_classes: tuple[DataClass | str | None, ...] = ()  # none given means RESTRICTED
    consents: frozenset[str] = frozenset()
    preferences: Mapping[str, ContextValue] = field(default_factory=dict, repr=False)


@dataclass(frozen=True)
class TurnOutcome:
    kind: OutcomeKind
    reason: Reason
    state: AgentState = field(repr=False)
    trail: tuple[Node, ...]
    detail: tuple[str, ...] = ()  # codes and ids only: failed checks, missing fact key, ...
    notices: tuple[str, ...] = ()
    answer: Answer | None = None
    action: ActionRef | None = None
    steps: int = 0
    tool_calls: int = 0
    model_calls: int = 0
    untrusted_instruction_seen: bool = False
    replayed: bool = False


# ---- ports ----------------------------------------------------------------------------------
class ModelPort(Protocol):
    async def complete(self, r: Request, payload: object) -> Outcome: ...  # providers Gateway


class ToolPort(Protocol):
    async def call(
        self, actor: Actor, tool: str, args: Mapping[str, object], trace_id: str
    ) -> Envelope: ...  # mcp Facade


class Handler(Protocol):
    """One service (fast path) or specialist (A02-A13). Reads only, through `tools`."""

    async def run(self, ctx: NodeContext, tools: ToolRunner) -> NodeResult: ...


class TurnJournal(Protocol):
    """Durable first-write-wins store. A DB adapter is a unique-key insert."""

    async def get(self, key: str) -> object | None: ...

    async def put(self, key: str, value: object) -> None: ...


class TurnLease(Protocol):
    """One worker per turn. `acquire` returns a holder token or None when another worker holds an
    unexpired lease; `release` is best effort (a lease also ends by its own expiry)."""

    async def acquire(self, key: str, ttl_s: float) -> str | None: ...

    async def release(self, key: str, token: str) -> None: ...


class InMemoryTurnLease:
    """Process-local lease for tests and single-process use. Not shared between workers."""

    def __init__(self) -> None:
        self._held: dict[str, tuple[str, float]] = {}

    async def acquire(self, key: str, ttl_s: float) -> str | None:
        now = time.monotonic()
        held = self._held.get(key)
        if held is not None and held[1] > now:
            return None
        token = uuid4().hex
        self._held[key] = (token, now + ttl_s)
        return token

    async def release(self, key: str, token: str) -> None:
        held = self._held.get(key)
        if held is not None and held[0] == token:
            del self._held[key]


@dataclass(frozen=True)
class SafetyContext:
    gate: Gate
    state: AgentState
    intent: str | None
    is_write: bool
    evidence_ids: tuple[str, ...]
    stale_source_seen: bool
    untrusted_instruction_seen: bool


@dataclass(frozen=True)
class SafetyInputs:
    results: Mapping[str, str]  # check name -> "PASS" | "FAIL"; anything else is UNKNOWN
    not_applicable: frozenset[str] = frozenset()


class SafetyPort(Protocol):
    async def checks(self, c: SafetyContext) -> SafetyInputs: ...


class Localizer(Protocol):
    def render(self, template: str, locale: str, values: Sequence[AnswerValue]) -> str | None: ...


class NoSafetyInputs:
    """Refusing default: every check is UNKNOWN, so A15 gives REVIEW and nothing is answered."""

    async def checks(self, c: SafetyContext) -> SafetyInputs:
        return SafetyInputs({})


class NoLocalizer:
    """Refusing default: no template text, so the answer stays typed (template code and values)."""

    def render(self, template: str, locale: str, values: Sequence[AnswerValue]) -> str | None:
        return None


class InMemoryTurnJournal:
    """Process-local journal for tests and single-process use. Not durable, not shared."""

    def __init__(self) -> None:
        self._items: dict[str, object] = {}

    async def get(self, key: str) -> object | None:
        return self._items.get(key)

    async def put(self, key: str, value: object) -> None:
        self._items.setdefault(key, value)


@dataclass(frozen=True)
class Env:
    clock: Callable[[], datetime]
    model: ModelPort
    tools: ToolPort
    journal: TurnJournal
    handlers: Mapping[str, Handler] = field(default_factory=dict)
    safety: SafetyPort = field(default_factory=NoSafetyInputs)
    localizer: Localizer = field(default_factory=NoLocalizer)
    config: Config = field(default_factory=Config)
    lease: TurnLease = field(default_factory=InMemoryTurnLease)
    # Approved-skill gate, verified once at start-up. Deny by default: an unapproved, modified or
    # held skill means the deterministic fallback, never a model-guided step.
    skills: SkillGate = field(default_factory=SkillGate.deny_all)


# ---- tool runner (handed to handlers) -------------------------------------------------------
def _strings(value: object, depth: int = 0) -> list[str]:
    out: list[str] = []
    stack: list[tuple[object, int]] = [(value, depth)]
    while stack and len(out) < 2000:
        v, d = stack.pop()
        if isinstance(v, str):
            out.append(v)
        elif d < 8 and isinstance(v, Mapping):
            stack.extend((x, d + 1) for x in v.values())
        elif d < 8 and isinstance(v, (list, tuple)):
            stack.extend((x, d + 1) for x in v)
    return out


class ToolRunner:
    """Per-turn tool access. Every call passes the guard, the journal and the registry check here,
    whatever channel the actor has, so the cap holds for service callers too."""

    def __init__(
        self, port: ToolPort, actor: Actor, trace_id: str, journal: TurnJournal, key: str,
        max_calls: int,
    ) -> None:  # fmt: skip
        self._port, self._actor, self._trace = port, actor, trace_id
        self._journal, self._key = journal, key
        self._guard = CallGuard(max_calls=max_calls)
        self.calls = 0
        self.stop: Reason | None = None
        self.fault = False
        self.stale = False
        self.instruction_seen = False
        self.write_refused = False
        self.tools_used: list[str] = []
        self.evidence: list[str] = []
        self.refs: list[str] = []

    async def call(self, tool: str, args: Mapping[str, object]) -> ToolResult:
        spec = SPECS.get(tool) if isinstance(tool, str) else None
        if spec is None:
            return ToolResult(ToolStatus.REFUSED, "UNKNOWN_TOOL")
        if spec.kind is Kind.WRITE:  # never reaches the facade: a write is an approval interrupt
            self.write_refused = True
            return ToolResult(ToolStatus.REFUSED, "WRITE_NOT_EXECUTABLE")
        if not isinstance(args, Mapping):
            return ToolResult(ToolStatus.REFUSED, "BAD_ARGS")
        verdict = self._guard.allow(tool, dict(args), is_write=False)
        if verdict != "OK":
            if self.stop is None:
                self.stop = (
                    Reason.TOOL_CALL_CAP
                    if verdict == "TOOL_BUDGET_EXHAUSTED"
                    else Reason.REPEATED_CALL
                )
            return ToolResult(ToolStatus.REFUSED, verdict)
        self.calls += 1
        body = json.dumps([tool, dict(args)], sort_keys=True, separators=(",", ":"), default=str)
        digest = hashlib.sha256(body.encode()).hexdigest()
        key = f"tool:{self._key}:{digest}"
        try:
            cached = await self._journal.get(key)
        except Exception:
            self.fault = True
            return ToolResult(ToolStatus.ERROR, "JOURNAL_ERROR")
        env: Envelope
        if cached is None:
            try:
                env = await self._port.call(self._actor, tool, dict(args), self._trace)
            except Exception:  # port text never reaches a model or a caller
                return ToolResult(ToolStatus.ERROR, "TOOL_PORT_ERROR")
            try:
                await self._journal.put(key, env)
            except Exception:
                self.fault = True
        elif isinstance(cached, Envelope):
            env = cached
        else:
            self.fault = True
            return ToolResult(ToolStatus.ERROR, "JOURNAL_CORRUPT")
        self.tools_used.append(tool)
        self.refs.append("tr-" + digest[:20])
        if env.status == "STALE":
            self.stale = True  # an expired source can never support an answer
        if env.data is not None and any(_INSTRUCTION.search(s) for s in _strings(env.data)):
            self.instruction_seen = True
        if env.status == "OK" and env.data is not None:
            self.evidence.extend(e for e in env.evidence if e not in self.evidence)
            return ToolResult(
                ToolStatus.OK, None, env.data, env.evidence, env.as_of, env.expires_at
            )
        if env.status == "STALE":
            return ToolResult(ToolStatus.STALE, "STALE", None, (), env.as_of, env.expires_at)
        return ToolResult(ToolStatus.ERROR, env.errors[0] if env.errors else "ERROR")


# ---- run state ------------------------------------------------------------------------------
@dataclass(frozen=True)
class Route:
    node: Node
    key: str  # handler key


@dataclass(frozen=True)
class _Draft:
    text: str = field(repr=False)
    evidence_ids: tuple[str, ...]


@dataclass(frozen=True)
class TurnRun:
    state: AgentState = field(repr=False)
    node: Node | None
    usage_base: int
    trail: tuple[Node, ...] = ()
    steps: int = 0
    model_calls: int = 0
    intent: str | None = None
    route: Route | None = None
    result: NodeResult | None = None
    gate: Gate | None = None
    draft: _Draft | None = field(default=None, repr=False)
    notices: tuple[str, ...] = ()
    outcome: TurnOutcome | None = None


@dataclass(frozen=True)
class Ctx:
    env: Env
    turn: TurnInput
    key: str
    now: datetime
    tools: ToolRunner


NodeFn = Callable[[Ctx, TurnRun], Awaitable[TurnRun]]


@dataclass(frozen=True)
class _Final:
    fingerprint: str
    outcome: TurnOutcome


# ---- helpers --------------------------------------------------------------------------------
_SERVICE_NODE = (("ledger.", Node.A03), ("schemes.", Node.A10), ("weather.", Node.A04),
                 ("market.", Node.A05))  # fmt: skip
SPECIALISTS: Mapping[str, tuple[Node, str]] = {
    "diagnose_crop": (Node.A02, "diagnose-crop"),
    "compare_margin": (Node.A03, "compare-margin"),
    "field_weather": (Node.A04, "field-weather"),
    "harvest_sell": (Node.A05, "harvest-sell"),
    "verify_input": (Node.A06, "verify-input"),
    "compare_scenarios": (Node.A07, "compare-scenarios"),
    "aggregate_rfq": (Node.A08, "aggregate-rfq"),
    "assess_intervention": (Node.A09, "assess-intervention"),
    "check_eligibility": (Node.A10, "check-eligibility"),
    "approve_action": (Node.A11, "approve-action"),
    "verify_benefit": (Node.A12, "verify-benefit"),
    "regional_balance": (Node.A13, "regional-balance"),
}


SPECIALIST_SKILLS = frozenset(skill for _, skill in SPECIALISTS.values())


def classifier_menu() -> tuple[str, ...]:
    fast = tuple(i for i in FAST_INTENTS if not route_intent(i)[1])
    return tuple(sorted({*fast, *SPECIALISTS}))


def resolve_route(intent: str | None) -> Route | None:
    """A typed intent only; None means the turn is ambiguous and needs the classifier. Matching is
    exact: a typo is not fuzzily mapped to a service."""
    if not isinstance(intent, str):
        return None
    service, needs_llm = route_intent(intent)
    if not needs_llm:
        node = next((n for p, n in _SERVICE_NODE if service.startswith(p)), None)
        return Route(node, service) if node is not None else None
    spec = SPECIALISTS.get(intent)
    return Route(spec[0], spec[1]) if spec else None


def _fingerprint(turn: TurnInput) -> str:
    body = [turn.intent, turn.user_text, [str(d) for d in turn.data_classes],
            sorted(turn.consents)]  # fmt: skip
    return hashlib.sha256(canonical_json(body).encode()).hexdigest()


def _bad_value(v: AnswerValue) -> bool:
    ok_value = (
        (isinstance(v.value, int) and not isinstance(v.value, bool))
        or (isinstance(v.value, Decimal) and v.value.is_finite())
        or (isinstance(v.value, str) and len(v.value) <= 100)
    )
    ok_unit = v.unit is None or (isinstance(v.unit, str) and _ID.match(v.unit) is not None)
    return not (isinstance(v.name, str) and _NAME.match(v.name) and ok_value and ok_unit)


def _result_problem(r: object) -> bool:
    """True when a handler's result is not a well-formed, single-purpose NodeResult."""
    if not isinstance(r, NodeResult):
        return True
    if not isinstance(r.values, tuple) or any(
        not isinstance(v, AnswerValue) or _bad_value(v) for v in r.values
    ):
        return True
    if not isinstance(r.evidence_ids, tuple) or any(
        not isinstance(e, str) or not _ID.match(e) for e in r.evidence_ids
    ):
        return True
    if r.status is NodeStatus.NEEDS_FACT:
        return not (isinstance(r.missing_fact, str) and _ID.match(r.missing_fact))
    if r.status is not NodeStatus.OK:
        return False
    chosen = [r.answer_code is not None, r.proposal is not None, r.synthesis is not None]
    if sum(chosen) != 1:
        return True
    if r.answer_code is not None and not (
        isinstance(r.answer_code, str) and _ID.match(r.answer_code)
    ):
        return True
    p = r.proposal
    if p is None:
        return False
    return not (
        isinstance(p.action_id, str)
        and ID_RE.match(p.action_id) is not None
        and _ID.match(p.action_id) is not None
        and isinstance(p.preview_hash, str)
        and _HASH.match(p.preview_hash) is not None
        and isinstance(p.expires_at, datetime)
        and p.expires_at.tzinfo is not None
    )


def _localize(
    c: Ctx, template: str, values: Sequence[AnswerValue], locale: str
) -> tuple[str | None, tuple[str, ...]]:
    """A14. The English text is the verified source; a translation is used only when numbers,
    units and polarity match it exactly, else the source text is used with a notice."""
    loc = locale.lower().split("-")[0]
    try:
        base = c.env.localizer.render(template, "en", values)
        if loc == "en":
            return base, ()
        if not c.env.skills.active("localize-response", locale.lower()):
            return base, ("LOCALIZATION_HELD",)  # verified English, never an unreviewed language
        translated = c.env.localizer.render(template, locale, values)
    except Exception:
        return None, ("LOCALIZER_ERROR",)
    if translated is None:
        return base, ("LOCALIZATION_MISSING",) if base is not None else ()
    if base is None:
        return None, ("LOCALIZATION_UNVERIFIED",)  # nothing to compare it with: never shown
    issues = translation_parity(base, translated)
    if issues:
        return base, ("LOCALIZATION_PARITY_FAILED", *issues)
    return translated, ()


def _finish(
    c: Ctx,
    run: TurnRun,
    kind: OutcomeKind,
    reason: Reason,
    *,
    detail: Sequence[str] = (),
    answer: Answer | None = None,
    action: ActionRef | None = None,
    state: AgentState | None = None,
) -> TurnRun:
    st = state if state is not None else run.state
    trail = run.trail
    notices = list(run.notices)
    flags: list[str] = []
    if c.tools.instruction_seen:
        flags.append("UNTRUSTED_INSTRUCTION_SEEN")
    if c.tools.stale:
        flags.append("STALE_SOURCE")
    updates: dict[str, object] = {
        "selected_tools": tuple(dict.fromkeys(c.tools.tools_used)),
        "tool_result_refs": tuple(dict.fromkeys(c.tools.refs)),
        "evidence_ids": tuple(dict.fromkeys((*c.tools.evidence, *(answer.evidence_ids if answer
                                                                  else ())))),
        "quality_flags": tuple(flags),
    }  # fmt: skip
    try:
        st = apply(st, updates)
    except StateError:
        if kind is OutcomeKind.ANSWERED:  # an answer whose evidence cannot be recorded is not one
            kind, reason, answer = OutcomeKind.ESCALATE, Reason.STATE_ERROR, None
        else:
            notices.append("STATE_NOT_UPDATED")
    if answer is None:
        text, more = _localize(c, reason.value, (), st.locale)
        notices.extend(more)
        trail = (*trail, Node.A14)
        answer = Answer(AnswerOrigin.FALLBACK, reason.value, (), st.locale, (), text)
    out = TurnOutcome(
        kind, reason, st, trail, tuple(detail), tuple(notices), answer, action, run.steps,
        c.tools.calls, run.model_calls, c.tools.instruction_seen,
    )  # fmt: skip
    return replace(run, state=st, trail=trail, notices=tuple(notices), outcome=out)


def _gate_stop(c: Ctx, run: TurnRun, pr: PolicyResult) -> TurnRun:
    if pr.decision is Decision.DENY:
        return _finish(c, run, OutcomeKind.DENIED, Reason.POLICY_DENIED, detail=pr.failed)
    return _finish(c, run, OutcomeKind.ESCALATE, Reason.POLICY_REVIEW, detail=pr.unknown)


async def _evaluate(
    c: Ctx, run: TurnRun, gate: Gate, proposal: ActionProposal | None
) -> PolicyResult:
    is_write = gate is Gate.ACTION
    ctx = SafetyContext(gate, run.state, run.intent, is_write, tuple(c.tools.evidence),
                        c.tools.stale, c.tools.instruction_seen)  # fmt: skip
    try:
        got = await c.env.safety.checks(ctx)
        results = {str(k): v for k, v in dict(got.results).items() if isinstance(v, str)}
        waived = got.not_applicable if got.not_applicable <= WAIVABLE else frozenset()
    except Exception:  # a failing port is an unknown, never a pass
        results, waived = {}, frozenset()
    # Downgrades only. The orchestrator never turns an unknown or a fail into a pass.
    if c.tools.stale:
        results["fresh"] = "FAIL"
    results.pop("human_review", None)
    results.pop("current_approval", None)
    if is_write and proposal is not None:
        now = c.now
        st = run.state
        if st.approval_id == proposal.action_id and approval_usable(st, proposal.preview_hash, now):
            results["human_review"] = "PASS"
            results["current_approval"] = "PASS"
    return evaluate(
        results,
        is_write=is_write,
        not_applicable=waived,
        untrusted_instruction_seen=c.tools.instruction_seen,
    )


# ---- model call (the only place the gateway is reached) -------------------------------------
async def _model(
    c: Ctx, run: TurnRun, payload: Mapping[str, object], max_output: int
) -> tuple[TurnRun, str | None]:
    """One gateway call, after an A15 ALLOW for this exact call, journaled, usage counted once.
    Returns the draft text, or a run that already carries the terminal outcome."""
    cfg = c.env.config
    if run.model_calls >= cfg.max_model_calls:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.MODEL_CALL_CAP), None
    pr = await _evaluate(c, run, Gate.PRE_MODEL, None)
    run = replace(run, trail=(*run.trail, Node.A15))
    if pr.decision is not Decision.ALLOW:
        return _gate_stop(c, run, pr), None
    n = run.model_calls + 1
    key = f"model:{c.key}:{n}"
    try:
        cached = await c.env.journal.get(key)
    except Exception:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR), None
    stored = False
    if cached is None:
        try:
            turn = Turn(
                tenant_id=run.state.tenant_id,
                capability=Capability.TEXT,
                locale=run.state.locale,
                prompt_tokens=estimate_tokens(canonical_json(payload)),
                max_output_tokens=max_output,
                has_pii=True,  # a farmer's words and facts: never to a remote model
                data_classes=c.turn.data_classes,
                deadline_s=cfg.deadline_s,
            )
            outcome = await c.env.model.complete(turn_request(turn), payload)
        except Exception:  # gateway text may echo the prompt: dropped
            return _finish(c, run, OutcomeKind.ABSTAIN, Reason.MODEL_UNAVAILABLE), None
        try:
            await c.env.journal.put(key, outcome)
            stored = True
        except Exception:
            stored = False
    elif isinstance(cached, Outcome):
        outcome, stored = cached, True
    else:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR), None
    used = record_usage(run.state, outcome, run.usage_base + n)
    run = replace(run, state=used.state, model_calls=n)
    if not stored:  # the call happened and is counted; without a journal it must not be repeated
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR), None
    result = turn_result(outcome)
    if not result.is_draft or result.draft_text is None:
        why = (
            Reason.MODEL_NOT_PERMITTED
            if result.status is TurnStatus.OFFLINE_DETERMINISTIC
            else Reason.MODEL_UNAVAILABLE
        )
        return _finish(c, run, OutcomeKind.ABSTAIN, why), None
    return run, result.draft_text


# ---- nodes ----------------------------------------------------------------------------------
async def a00_route(c: Ctx, run: TurnRun) -> TurnRun:
    """Typed intent routes to a service with no model. Only an ambiguous turn is classified, and
    the model's answer must be exactly one name from the menu: it can suggest, never authorise."""
    route = resolve_route(c.turn.intent)
    intent = c.turn.intent
    if route is None:
        if not c.turn.user_text.strip():
            return _finish(c, run, OutcomeKind.CLARIFY, Reason.INTENT_UNKNOWN)
        if not c.env.skills.active("route-intent"):  # no model routing without the procedure
            return _finish(c, run, OutcomeKind.CLARIFY, Reason.SKILL_NOT_ACTIVE)
        menu = classifier_menu()
        payload: dict[str, object] = {
            "task": "classify_intent",
            "locale": run.state.locale,
            "menu": list(menu),
            "user_text": c.turn.user_text,
        }
        run, draft = await _model(c, run, payload, c.env.config.classify_max_output)
        if draft is None:
            return run
        label = draft.strip().lower()
        route = resolve_route(label) if label in menu else None
        if route is None:
            return _finish(c, run, OutcomeKind.CLARIFY, Reason.INTENT_UNKNOWN)
        intent = label
    state = apply(run.state, {"intent": intent})
    return replace(run, state=state, intent=intent, route=route, node=Node.A01)


async def a01_facts(c: Ctx, run: TurnRun) -> TurnRun:
    """Required facts: a conflict escalates, one missing fact is asked, a fact whose consent was
    withdrawn is not used. Nothing unknown is filled in."""
    st = run.state
    if st.conflicts:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.FACT_CONFLICT, detail=st.conflicts)
    have = {f.key: f for f in st.facts}
    for key in st.required_facts:
        fact = have.get(key)
        if fact is None:
            return _finish(c, run, OutcomeKind.CLARIFY, Reason.MISSING_FACT, detail=(key,))
        if fact.consent_purpose and fact.consent_purpose not in c.turn.consents:
            return _finish(c, run, OutcomeKind.ABSTAIN, Reason.CONSENT_NOT_ACTIVE, detail=(key,))
    if run.route is None:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
    return replace(run, node=run.route.node)


async def specialist(c: Ctx, run: TurnRun) -> TurnRun:
    """A02-A10, A12, A13 and the service fast path: a typed handler behind a port."""
    if run.route is None or run.intent is None:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
    if run.route.key in SPECIALIST_SKILLS and not c.env.skills.active(run.route.key):
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.SKILL_NOT_ACTIVE)
    handler = c.env.handlers.get(run.route.key)
    if handler is None:
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.SERVICE_UNAVAILABLE)
    ctx = NodeContext(run.state, run.intent, run.route.key, c.turn.actor, c.now, c.turn.turn_id)
    result = await handler.run(ctx, c.tools)
    if c.tools.stop is not None or c.tools.fault:
        return run  # the runner ends the turn with the cap or fault reason, whatever was returned
    if _result_problem(result):
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.BAD_NODE_RESULT)
    if result.status is NodeStatus.NEEDS_FACT:
        return _finish(c, run, OutcomeKind.CLARIFY, Reason.MISSING_FACT,
                       detail=(str(result.missing_fact),))  # fmt: skip
    if result.status is NodeStatus.NO_DATA:
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.NO_DATA)
    if result.status is NodeStatus.UNSUPPORTED:
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.UNSUPPORTED)
    if c.tools.write_refused and result.proposal is None:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.WRITE_NOT_EXECUTABLE)
    run = replace(run, result=result)
    if result.synthesis is not None:
        return replace(run, node=Node.EXPLAIN)
    return replace(run, node=Node.A15, gate=Gate.ACTION if result.proposal else Gate.RESPONSE)


async def a15_policy(c: Ctx, run: TurnRun) -> TurnRun:
    gate = run.gate
    if gate is None or run.result is None:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
    pr = await _evaluate(c, run, gate, run.result.proposal)
    if gate is Gate.ACTION:
        approval_only = set(pr.unknown) <= {"human_review", "current_approval"}
        if pr.decision is Decision.ALLOW or (pr.decision is Decision.REVIEW and approval_only):
            return replace(run, node=Node.A11)  # asks or hands off; never executes
        return _gate_stop(c, run, pr)
    if pr.decision is not Decision.ALLOW:
        return _gate_stop(c, run, pr)
    return replace(run, node=Node.A14)


async def a11_execution(c: Ctx, run: TurnRun) -> TurnRun:
    """A11. With no result yet it is the handler of the `approve_action` intent. With a proposal it
    requests approval or, when a live approval covers exactly these terms, hands off for execution.
    The token is verified by mcp/approval.py in the execution service, not here."""
    if run.result is None:
        return await specialist(c, run)
    p = run.result.proposal
    if p is None:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
    if not c.env.skills.active("approve-action"):
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.SKILL_NOT_ACTIVE)
    st = run.state
    ref = ActionRef(p.action_id, p.preview_hash, p.expires_at)
    if p.expires_at <= c.now:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.PREVIEW_EXPIRED)
    if st.approval_id == p.action_id and approval_usable(st, p.preview_hash, c.now):
        return _finish(c, run, OutcomeKind.READY_FOR_EXECUTION, Reason.APPROVAL_LIVE_HANDOFF,
                       action=ref)  # fmt: skip
    if (st.approval_state is ApprovalState.PENDING and st.approval_id == p.action_id
            and st.approval_terms_hash == p.preview_hash):  # fmt: skip
        return _finish(c, run, OutcomeKind.AWAITING_APPROVAL, Reason.APPROVAL_PENDING, action=ref)
    notices = list(run.notices)
    if st.approval_state in (ApprovalState.PENDING, ApprovalState.APPROVED):
        same = st.approval_id == p.action_id
        dead = st.approval_state is ApprovalState.APPROVED and (
            st.approval_expires_at is None or c.now >= st.approval_expires_at
        )
        if not same and not dead:  # one action at a time
            return _finish(c, run, OutcomeKind.ESCALATE, Reason.APPROVAL_IN_PROGRESS)
        notices.append("APPROVAL_EXPIRED" if dead else "APPROVAL_TERMS_CHANGED")
        st = revoke_approval(st)  # an old approval never covers new terms
    st = request_approval(st, p.action_id, p.preview_hash)
    run = replace(run, notices=tuple(notices))
    return _finish(c, run, OutcomeKind.AWAITING_APPROVAL, Reason.APPROVAL_REQUESTED, action=ref,
                   state=st)  # fmt: skip


async def a14_localize(c: Ctx, run: TurnRun) -> TurnRun:
    st = run.state
    if run.draft is not None:
        answer = Answer(AnswerOrigin.MODEL_VERIFIED, "MODEL_VERIFIED", (), st.locale,
                        run.draft.evidence_ids, run.draft.text)  # fmt: skip
        return _finish(c, run, OutcomeKind.ANSWERED, Reason.OK_MODEL_VERIFIED, answer=answer)
    r = run.result
    if r is None or r.answer_code is None:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
    text, notices = _localize(c, r.answer_code, r.values, st.locale)
    answer = Answer(AnswerOrigin.SERVICE, r.answer_code, r.values, st.locale,
                    tuple(dict.fromkeys((*c.tools.evidence, *r.evidence_ids))), text)  # fmt: skip
    run = replace(run, notices=(*run.notices, *notices))
    return _finish(c, run, OutcomeKind.ANSWERED, Reason.OK_SERVICE, answer=answer)


# ---- evidence-bound model draft -------------------------------------------------------------
class _DupKey(ValueError):
    pass


def _pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
    out: dict[str, object] = {}
    for k, v in pairs:
        if k in out:
            raise _DupKey
        out[k] = v
    return out


_DEC = re.compile(r"^-?\d{1,18}(\.\d{1,9})?$")
_WESTERN = re.compile(r"\d{1,3}(,\d{3})+(\.\d+)?")
_INDIAN = re.compile(r"\d{1,2}(,\d{2})*,\d{3}(\.\d+)?")
_NUMBER_TOKEN = re.compile(r"\d+(?:[.,]\d+)*")


def parse_draft(text: str) -> tuple[str, tuple[Claim, ...]] | None:
    """Strict reply: {"text": str, "claims": [{"claim_id", "cited_chunk_ids", "numerics"}]}.
    Numeric values are decimal strings (never floats). Anything else is a malformed draft."""
    try:
        doc = json.loads(text, object_pairs_hook=_pairs, parse_float=_no_float)
    except (ValueError, RecursionError):
        return None
    if not isinstance(doc, dict) or set(doc) != {"text", "claims"}:
        return None
    body, raw = doc["text"], doc["claims"]
    if not isinstance(body, str) or not 1 <= len(body) <= MAX_DRAFT_TEXT:
        return None
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_CLAIMS:
        return None
    claims: list[Claim] = []
    for item in raw:
        if not isinstance(item, dict) or set(item) != {"claim_id", "cited_chunk_ids", "numerics"}:
            return None
        cid, cited, nums = item["claim_id"], item["cited_chunk_ids"], item["numerics"]
        if not (isinstance(cid, str) and _ID.match(cid) and isinstance(cited, list)
                and isinstance(nums, list) and len(cited) <= 6 and len(nums) <= 10
                and all(isinstance(x, str) for x in cited)):  # fmt: skip
            return None
        asserted: list[NumericAssertion] = []
        for n in nums:
            if not isinstance(n, dict) or set(n) != {"name", "value", "unit"}:
                return None
            name, val, unit = n["name"], n["value"], n["unit"]
            if not (isinstance(name, str) and name and isinstance(val, str) and _DEC.match(val)
                    and (unit is None or isinstance(unit, str))):  # fmt: skip
                return None
            asserted.append(NumericAssertion(name, Decimal(val), unit))
        claims.append(Claim(cid, tuple(cited), tuple(asserted)))
    if len({c.claim_id for c in claims}) != len(claims):
        return None
    return body, tuple(claims)


def _no_float(raw: str) -> object:
    raise ValueError("float refused: money and quantities are decimal strings")


def unbacked_numbers(text: str, claims: Sequence[Claim]) -> tuple[str, ...]:
    """Digit numbers (ASCII, Devanagari, Telugu ...) in prose that no validated numeric claim
    asserts. Number words are not checked here (open item)."""
    backed = {a.value for c in claims for a in c.numerics}
    bad: list[str] = []
    for tok in _NUMBER_TOKEN.findall(text):
        ascii_tok = "".join(str(unicodedata.decimal(ch)) if ch.isdecimal() else ch for ch in tok)
        if "," in ascii_tok:
            if not (_WESTERN.fullmatch(ascii_tok) or _INDIAN.fullmatch(ascii_tok)):
                bad.append("UNPARSED_NUMBER")
                continue
            ascii_tok = ascii_tok.replace(",", "")
        try:
            value = Decimal(ascii_tok)
        except InvalidOperation:
            bad.append("UNPARSED_NUMBER")
            continue
        if value not in backed:
            bad.append("UNBACKED_NUMBER")
    return tuple(dict.fromkeys(bad))


def _facts_for_context(st: AgentState, farm_id: str, snapshot_id: str) -> tuple[ProtectedFact, ...]:
    return tuple(
        ProtectedFact(f.key, f.value_json, st.tenant_id, farm_id, snapshot_id, f.consent_purpose)
        for f in st.facts
    )


async def explain(c: Ctx, run: TurnRun) -> TurnRun:
    r = run.result
    st = run.state
    if r is None or r.synthesis is None:
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
    if not c.env.skills.active("evidence-validation"):
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.SKILL_NOT_ACTIVE)
    spec = r.synthesis
    selected: tuple[Chunk, ...] = spec.retrieval.selected
    if spec.retrieval.status is not RetrievalStatus.OK or not selected:
        why = spec.retrieval.abstain_reason
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.NO_EVIDENCE,
                       detail=(why.value,) if why else ())  # fmt: skip
    if st.farm_id is None or st.snapshot_id is None:
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.NO_SNAPSHOT)
    bundle = build(
        st.required_facts,
        Scope(st.tenant_id, st.actor_id, st.farm_id, c.turn.actor.scopes, c.turn.consents),
        st.snapshot_id,
        "",
        c.env.config.budget,
        _facts_for_context(st, st.farm_id, st.snapshot_id),
        evidence=[EvidenceRef(ch.chunk_id, i) for i, ch in enumerate(selected)],
    )
    if bundle.status is not BuildStatus.OK:
        table = {
            BuildStatus.MISSING_FACTS: (OutcomeKind.CLARIFY, Reason.MISSING_FACT),
            BuildStatus.CONFLICT: (OutcomeKind.ESCALATE, Reason.FACT_CONFLICT),
            BuildStatus.STALE_SNAPSHOT: (OutcomeKind.ESCALATE, Reason.CONTEXT_STALE),
            BuildStatus.CROSS_SCOPE: (OutcomeKind.DENIED, Reason.CONTEXT_CROSS_SCOPE),
            BuildStatus.PROTECTED_EXCEEDS_BUDGET: (OutcomeKind.ABSTAIN, Reason.CONTEXT_OVER_BUDGET),
        }
        kind, reason = table[bundle.status]
        return _finish(c, run, kind, reason, detail=bundle.detail[:1])
    shown_ids = set(bundle.evidence_refs)
    shown: list[Chunk] = []
    for ch in selected:
        if ch.chunk_id not in shown_ids:
            continue
        if _INSTRUCTION.search(ch.text):  # recorded, and not forwarded to the model
            c.tools.instruction_seen = True
            continue
        shown.append(ch)
    if not shown:
        return _finish(c, run, OutcomeKind.ABSTAIN, Reason.NO_EVIDENCE)
    codes: tuple[str, ...] = ()
    draft = ""
    for attempt in range(c.env.config.max_corrective + 1):
        payload: dict[str, object] = {
            "task": "explain_with_citations",
            "locale": st.locale,
            "protected_facts": [[f.key, f.value_json] for f in bundle.protected_facts],
            "documents": [{"chunk_id": ch.chunk_id, "text": ch.text} for ch in shown],
            "preferences": dict(c.turn.preferences),
            "reply_format": "json {text, claims[{claim_id, cited_chunk_ids, numerics"
            "[{name, value(decimal string), unit}]}]}",
            "corrective_codes": list(codes),
        }
        run, got = await _model(c, run, payload, c.env.config.answer_max_output)
        if got is None:
            return run
        draft = got
        codes = _draft_problems(draft, shown, spec)
        if not codes:
            break
        if attempt >= c.env.config.max_corrective:
            return _finish(c, run, OutcomeKind.ABSTAIN, Reason.DRAFT_REJECTED, detail=codes)
    parsed = parse_draft(draft)
    if parsed is None:  # unreachable: the loop only breaks on a draft that parsed
        return _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
    body, claims = parsed
    cited = tuple(dict.fromkeys(i for cl in claims for i in cl.cited_chunk_ids))
    run = replace(run, draft=_Draft(body, cited), node=Node.A15, gate=Gate.RESPONSE)
    return run


def _draft_problems(draft: str, shown: Sequence[Chunk], spec: SynthesisSpec) -> tuple[str, ...]:
    parsed = parse_draft(draft)
    if parsed is None:
        return ("DRAFT_MALFORMED",)
    body, claims = parsed
    report = validate_citations(claims, shown, ctx=spec.ctx, policy=spec.policy)
    codes = [f.code.value for f in report.failures]
    codes.extend(unbacked_numbers(body, claims))
    return tuple(dict.fromkeys(codes))


# ---- runner ---------------------------------------------------------------------------------
DEFAULT_NODES: Mapping[Node, NodeFn] = {
    Node.A00: a00_route,
    Node.A01: a01_facts,
    Node.A02: specialist,
    Node.A03: specialist,
    Node.A04: specialist,
    Node.A05: specialist,
    Node.A06: specialist,
    Node.A07: specialist,
    Node.A08: specialist,
    Node.A09: specialist,
    Node.A10: specialist,
    Node.A11: a11_execution,
    Node.A12: specialist,
    Node.A13: specialist,
    Node.A14: a14_localize,
    Node.A15: a15_policy,
    Node.EXPLAIN: explain,
}


def _bare(state: AgentState, kind: OutcomeKind, reason: Reason) -> TurnOutcome:
    answer = Answer(AnswerOrigin.FALLBACK, reason.value, (), state.locale, (), None)
    return TurnOutcome(kind, reason, state, (), answer=answer)


def _input_problem(env: Env, state: AgentState, turn: TurnInput) -> TurnOutcome | None:
    if not isinstance(turn.turn_id, str) or not _ID.match(turn.turn_id):
        return _bare(state, OutcomeKind.ESCALATE, Reason.BAD_INPUT)
    if not isinstance(turn.user_text, str) or len(turn.user_text) > MAX_USER_TEXT:
        return _bare(state, OutcomeKind.ESCALATE, Reason.BAD_INPUT)
    if turn.intent is not None and not (isinstance(turn.intent, str) and len(turn.intent) <= 128):
        return _bare(state, OutcomeKind.ESCALATE, Reason.BAD_INPUT)
    a = turn.actor
    if (a.tenant_id, a.actor_id) != (state.tenant_id, state.actor_id):
        return _bare(state, OutcomeKind.DENIED, Reason.SCOPE_MISMATCH)
    return None


async def run_turn(
    env: Env, state: AgentState, turn: TurnInput, *, nodes: Mapping[Node, NodeFn] | None = None
) -> TurnOutcome:
    """Run one turn. Never raises: every failure is a typed outcome. The node table is injectable
    so a different wiring (or a LangGraph adapter) reuses the same node functions and the caps."""
    table = DEFAULT_NODES if nodes is None else nodes
    try:
        bad = _input_problem(env, state, turn)
        if bad is not None:
            return bad
        now = env.clock()
        if now.tzinfo is None:
            return _bare(state, OutcomeKind.ESCALATE, Reason.BAD_INPUT)
        key = f"{thread_id(state.tenant_id, state.request_id)}:{turn.turn_id}"
        fp = _fingerprint(turn)
        try:
            prior = await env.journal.get(f"final:{key}")
        except Exception:
            return _bare(state, OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR)
        if prior is not None:
            if not isinstance(prior, _Final):
                return _bare(state, OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR)
            if prior.fingerprint != fp:
                return _bare(state, OutcomeKind.ESCALATE, Reason.TURN_ID_REUSED)
            return replace(prior.outcome, replayed=True)
        try:
            token = await env.lease.acquire(f"lease:{key}", env.config.lease_s)
        except Exception:
            return _bare(state, OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR)
        if token is None:  # another worker runs this turn: its final outcome may have just landed
            try:
                done = await env.journal.get(f"final:{key}")
            except Exception:
                return _bare(state, OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR)
            if isinstance(done, _Final) and done.fingerprint == fp:
                return replace(done.outcome, replayed=True)
            return _bare(state, OutcomeKind.ABSTAIN, Reason.TURN_IN_PROGRESS)
        try:
            tools = ToolRunner(
                env.tools, turn.actor, state.trace_id, env.journal, key, env.config.max_tool_calls
            )
            c = Ctx(env, turn, key, now, tools)
            out = await _loop(c, state, table)
            try:
                await env.journal.put(f"final:{key}", _Final(fp, out))
                stored = await env.journal.get(f"final:{key}")
                if (
                    isinstance(stored, _Final)
                    and stored.fingerprint == fp
                    and stored.outcome != out
                ):
                    # a worker that outlived its lease lost the race: the first outcome is the turn's
                    return replace(stored.outcome, replayed=True)
            except Exception:
                out = replace(out, notices=(*out.notices, "JOURNAL_NOT_SAVED"))
            return out
        finally:
            with contextlib.suppress(Exception):  # the lease ends by its own expiry
                await env.lease.release(f"lease:{key}", token)
    except Exception:  # last resort: a typed outcome, never an exception, never its text
        return _bare(state, OutcomeKind.ESCALATE, Reason.NODE_ERROR)


async def _loop(c: Ctx, state: AgentState, table: Mapping[Node, NodeFn]) -> TurnOutcome:
    run = TurnRun(state, Node.A00, state.usage_seq)
    while run.outcome is None:
        node = run.node
        if run.steps >= c.env.config.max_steps or node is None:
            run = _finish(c, run, OutcomeKind.ESCALATE, Reason.STEP_CAP)
            break
        fn = table.get(node)
        if fn is None:
            run = _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
            break
        run = replace(run, steps=run.steps + 1, trail=(*run.trail, node))
        try:
            run = await fn(c, run)
        except StateError:
            run = _finish(c, run, OutcomeKind.ESCALATE, Reason.STATE_ERROR)
        except Exception:  # handler or port text is dropped
            run = _finish(c, run, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
        if c.tools.fault and (
            run.outcome is None or run.outcome.reason is not Reason.JOURNAL_ERROR
        ):
            run = _finish(c, replace(run, outcome=None), OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR)
        elif c.tools.stop is not None and (
            run.outcome is None or run.outcome.kind is OutcomeKind.ANSWERED
        ):
            kind = (
                OutcomeKind.ESCALATE
                if c.tools.stop is Reason.TOOL_CALL_CAP
                else OutcomeKind.ABSTAIN
            )
            run = _finish(c, replace(run, outcome=None), kind, c.tools.stop)
    if run.outcome is None:  # unreachable: the loop only exits with an outcome
        return _bare(state, OutcomeKind.ESCALATE, Reason.NODE_ERROR)
    return run.outcome
