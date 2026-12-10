"""Typed agent state, declared-field reducer and tenant-scoped checkpoints (MASTER_SPEC 7.1, 7.5).

The state carries references and exact facts, never secrets, free text or reasoning. A reducer
merges only declared fields: identity is immutable, counters never go down, a different value for
the same fact at the same revision is a conflict that escalates instead of overwriting, and an
approval can only be granted by the approval service, never by an update. A checkpoint is signed
(HMAC) and bound to its tenant; resuming revalidates permission, consent, expiry, source versions,
snapshot revision and approval terms, and drops anything that is no longer current.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from enum import StrEnum

from farmmargin.intelligence.context.builder import canonical_json

_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$")
_LOCALE = re.compile(r"^[a-z]{2,3}(-[A-Za-z]{2,4})?$")
MAX_ITEMS = 50
MAX_FACTS = 60
MAX_FACT_BYTES = 4096
MAX_PAYLOAD_BYTES = 65_536
MAX_CHECKPOINT_AGE = timedelta(hours=24)
MAX_APPROVAL_TTL = timedelta(hours=24)


class StateError(ValueError):
    """Carries a short code only, never the offending value."""


class ApprovalState(StrEnum):
    NONE = "NONE"
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    EXPIRED = "EXPIRED"
    REVOKED = "REVOKED"


@dataclass(frozen=True)
class FactRef:
    key: str
    value_json: str  # canonical JSON, carried byte for byte
    revision: int  # snapshot revision the value was read at
    consent_purpose: str | None = None


@dataclass(frozen=True)
class AgentState:
    request_id: str
    tenant_id: str
    actor_id: str
    trace_id: str
    farm_id: str | None = None
    snapshot_id: str | None = None
    snapshot_revision: int = 0
    locale: str = "en"
    intent: str | None = None
    required_facts: tuple[str, ...] = ()
    facts: tuple[FactRef, ...] = ()
    conflicts: tuple[str, ...] = ()
    evidence_ids: tuple[str, ...] = ()
    selected_tools: tuple[str, ...] = ()
    tool_result_refs: tuple[str, ...] = ()
    source_versions: tuple[tuple[str, str], ...] = ()
    quality_flags: tuple[str, ...] = ()
    calls_used: int = 0
    tokens_used: int = 0
    usage_seq: int = 0  # last gateway outcome counted; survives a refresh so replays stay inert
    decision_id: str | None = None
    approval_state: ApprovalState = ApprovalState.NONE
    approval_id: str | None = None
    approval_terms_hash: str | None = None
    approval_expires_at: datetime | None = None

    def __post_init__(self) -> None:
        for name in ("request_id", "tenant_id", "actor_id", "trace_id"):
            _id(getattr(self, name), name)
        for name in ("farm_id", "snapshot_id", "intent", "decision_id", "approval_id",
                     "approval_terms_hash"):  # fmt: skip
            if getattr(self, name) is not None:
                _id(getattr(self, name), name)
        if not isinstance(self.locale, str) or not _LOCALE.match(self.locale):
            raise StateError("BAD_locale")
        for name in ("snapshot_revision", "calls_used", "tokens_used", "usage_seq"):
            v = getattr(self, name)
            if not isinstance(v, int) or isinstance(v, bool) or v < 0:
                raise StateError(f"BAD_{name}")
        for name in ("required_facts", "evidence_ids", "selected_tools", "tool_result_refs",
                     "quality_flags", "conflicts"):  # fmt: skip
            items = getattr(self, name)
            if len(items) > MAX_ITEMS or len(set(items)) != len(items):
                raise StateError(f"BAD_{name}")
            for x in items:
                _id(x, name)
        if len(self.facts) > MAX_FACTS or len({f.key for f in self.facts}) != len(self.facts):
            raise StateError("BAD_facts")
        for f in self.facts:
            _fact(f)
        if len(self.source_versions) > MAX_ITEMS:
            raise StateError("BAD_source_versions")
        for k, v in self.source_versions:
            _id(k, "source_versions")
            _id(v, "source_versions")
        if self.approval_expires_at is not None and self.approval_expires_at.tzinfo is None:
            raise StateError("BAD_approval_expires_at")

    @property
    def needs_escalation(self) -> bool:
        return bool(self.conflicts)


def _id(v: object, name: str) -> None:
    if not isinstance(v, str) or not _ID.match(v):
        raise StateError(f"BAD_{name}")  # free text can never be stored in state


def _fact(f: FactRef) -> None:
    _id(f.key, "fact_key")
    if not isinstance(f.revision, int) or isinstance(f.revision, bool) or f.revision < 0:
        raise StateError("BAD_fact_revision")
    if f.consent_purpose is not None:
        _id(f.consent_purpose, "fact_consent")
    if not isinstance(f.value_json, str) or len(f.value_json.encode()) > MAX_FACT_BYTES:
        raise StateError("BAD_fact_value")
    try:
        ok = canonical_json(json.loads(f.value_json)) == f.value_json
    except ValueError:
        ok = False
    if not ok:
        raise StateError("BAD_fact_value")  # only canonical JSON, so equality means same value


# ---- reducer --------------------------------------------------------------------------------
_REPLACE = {"locale", "intent"}
_ONCE = {"farm_id", "snapshot_id", "decision_id"}
_APPEND = {"evidence_ids", "selected_tools", "tool_result_refs", "quality_flags"}
_COUNTERS = {"calls_used", "tokens_used", "usage_seq"}
DECLARED = frozenset(
    _REPLACE | _ONCE | _APPEND | _COUNTERS
    | {"required_facts", "facts", "snapshot_revision", "source_versions"}
)  # fmt: skip


def apply(state: AgentState, update: Mapping[str, object]) -> AgentState:
    """Merge declared fields only. Undeclared names (identity, approval, anything else) refuse."""
    bad = sorted(set(update) - DECLARED)
    if bad:
        raise StateError("UNDECLARED:" + ",".join(bad))
    changes: dict[str, object] = {}
    for name, value in update.items():
        cur = getattr(state, name)
        if name in _REPLACE:
            changes[name] = value
        elif name in _ONCE:
            if cur is not None and value != cur:
                raise StateError(f"IMMUTABLE_{name}")  # a new snapshot needs a new request state
            changes[name] = value
        elif name in _APPEND:
            if not isinstance(value, (list, tuple)):
                raise StateError(f"BAD_{name}")
            changes[name] = (*cur, *(x for x in value if x not in cur))
        elif name in _COUNTERS:
            if not isinstance(value, int) or isinstance(value, bool) or value < cur:
                raise StateError(f"BAD_{name}")  # a counter never goes back
            changes[name] = value
        elif name == "snapshot_revision":
            if not isinstance(value, int) or isinstance(value, bool) or value < cur:
                raise StateError("STALE_snapshot_revision")
            changes[name] = value
        elif name == "required_facts":
            if not isinstance(value, (list, tuple)):
                raise StateError("BAD_required_facts")
            changes[name] = tuple(dict.fromkeys(value))
        elif name == "source_versions":
            if not isinstance(value, Mapping):
                raise StateError("BAD_source_versions")
            merged = dict(cur)
            merged.update(value)
            changes[name] = tuple(sorted(merged.items()))
    facts = update.get("facts")
    if facts is not None:
        changes.update(_merge_facts(state, facts))
    return replace(state, **changes)  # type: ignore[arg-type]


def _merge_facts(state: AgentState, incoming: object) -> dict[str, object]:
    if not isinstance(incoming, (list, tuple)) or not all(isinstance(f, FactRef) for f in incoming):
        raise StateError("BAD_facts")
    have = {f.key: f for f in state.facts}
    conflicts = list(state.conflicts)
    flags = list(state.quality_flags)
    for f in incoming:
        _fact(f)
        old = have.get(f.key)
        if old is None or f.revision > old.revision:
            have[f.key] = f  # newer reading of the same fact supersedes
        elif old.value_json != f.value_json or old.revision != f.revision:
            if f.key not in conflicts:
                conflicts.append(f.key)  # same or older revision, different value: escalate
            if "FACT_CONFLICT" not in flags:
                flags.append("FACT_CONFLICT")
    return {"facts": tuple(sorted(have.values(), key=lambda x: x.key)),
            "conflicts": tuple(conflicts), "quality_flags": tuple(flags)}  # fmt: skip


def resolve_conflict(state: AgentState, fact: FactRef) -> AgentState:
    """Trusted path only (reviewer or the DB reload): sets the verified value and clears the conflict."""
    _fact(fact)
    have = {f.key: f for f in state.facts}
    have[fact.key] = fact
    left = tuple(k for k in state.conflicts if k != fact.key)
    flags = (
        state.quality_flags
        if left
        else tuple(x for x in state.quality_flags if x != "FACT_CONFLICT")
    )
    return replace(state, facts=tuple(sorted(have.values(), key=lambda x: x.key)),
                   conflicts=left, quality_flags=flags)  # fmt: skip


# ---- approval (called by the approval service, never by a model update) ----------------------
def request_approval(state: AgentState, approval_id: str, terms_hash: str) -> AgentState:
    if state.approval_state in (ApprovalState.PENDING, ApprovalState.APPROVED):
        raise StateError("APPROVAL_IN_PROGRESS")
    return replace(state, approval_state=ApprovalState.PENDING, approval_id=approval_id,
                   approval_terms_hash=terms_hash, approval_expires_at=None)  # fmt: skip


def grant_approval(
    state: AgentState, approval_id: str, terms_hash: str, expires_at: datetime, now: datetime
) -> AgentState:
    if (state.approval_state is not ApprovalState.PENDING or state.approval_id != approval_id
            or state.approval_terms_hash != terms_hash):  # fmt: skip
        raise StateError("APPROVAL_MISMATCH")
    if now.tzinfo is None or expires_at.tzinfo is None:
        raise StateError("NAIVE_TIME")
    if not now < expires_at <= now + MAX_APPROVAL_TTL:
        raise StateError("APPROVAL_EXPIRY")
    return replace(state, approval_state=ApprovalState.APPROVED, approval_expires_at=expires_at)


def revoke_approval(state: AgentState) -> AgentState:
    if state.approval_state in (ApprovalState.NONE,):
        return state
    return replace(state, approval_state=ApprovalState.REVOKED, approval_expires_at=None)


def approval_usable(state: AgentState, terms_hash: str, now: datetime) -> bool:
    """True only for an APPROVED, unexpired approval whose terms are exactly the current terms."""
    return (state.approval_state is ApprovalState.APPROVED
            and state.approval_terms_hash == terms_hash
            and state.approval_expires_at is not None and now < state.approval_expires_at)  # fmt: skip


# ---- checkpoint -----------------------------------------------------------------------------
@dataclass(frozen=True)
class Checkpoint:
    thread_id: str
    seq: int
    saved_at: datetime
    payload: str
    mac: str


def thread_id(tenant_id: str, request_id: str) -> str:
    _id(tenant_id, "tenant_id")
    _id(request_id, "request_id")
    return "th-" + hashlib.sha256(f"{tenant_id}\0{request_id}".encode()).hexdigest()[:40]


def _mac(key: bytes, tid: str, seq: int, saved_at: datetime, payload: str) -> str:
    msg = f"{tid}\0{seq}\0{saved_at.astimezone(UTC).isoformat()}\0{payload}".encode()
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def _check_key(key: bytes) -> None:
    if not isinstance(key, bytes) or len(key) < 32:
        raise StateError("BAD_KEY")


def _dump(s: AgentState) -> str:
    d: dict[str, object] = {
        "request_id": s.request_id, "tenant_id": s.tenant_id, "actor_id": s.actor_id,
        "trace_id": s.trace_id, "farm_id": s.farm_id, "snapshot_id": s.snapshot_id,
        "snapshot_revision": s.snapshot_revision, "locale": s.locale, "intent": s.intent,
        "required_facts": list(s.required_facts), "conflicts": list(s.conflicts),
        "facts": [[f.key, f.value_json, f.revision, f.consent_purpose] for f in s.facts],
        "evidence_ids": list(s.evidence_ids), "selected_tools": list(s.selected_tools),
        "tool_result_refs": list(s.tool_result_refs), "quality_flags": list(s.quality_flags),
        "source_versions": [list(p) for p in s.source_versions],
        "calls_used": s.calls_used, "tokens_used": s.tokens_used, "usage_seq": s.usage_seq,
        "decision_id": s.decision_id,
        "approval_state": s.approval_state.value, "approval_id": s.approval_id,
        "approval_terms_hash": s.approval_terms_hash,
        "approval_expires_at": s.approval_expires_at.astimezone(UTC).isoformat()
        if s.approval_expires_at else None,
    }  # fmt: skip
    return canonical_json(d)


def _load(payload: str) -> AgentState:
    d = json.loads(payload)
    exp = d["approval_expires_at"]
    return AgentState(
        request_id=d["request_id"], tenant_id=d["tenant_id"], actor_id=d["actor_id"],
        trace_id=d["trace_id"], farm_id=d["farm_id"], snapshot_id=d["snapshot_id"],
        snapshot_revision=d["snapshot_revision"], locale=d["locale"], intent=d["intent"],
        required_facts=tuple(d["required_facts"]), conflicts=tuple(d["conflicts"]),
        facts=tuple(FactRef(*f) for f in d["facts"]), evidence_ids=tuple(d["evidence_ids"]),
        selected_tools=tuple(d["selected_tools"]), tool_result_refs=tuple(d["tool_result_refs"]),
        quality_flags=tuple(d["quality_flags"]),
        source_versions=tuple((a, b) for a, b in d["source_versions"]),
        calls_used=d["calls_used"], tokens_used=d["tokens_used"], usage_seq=d["usage_seq"],
        decision_id=d["decision_id"],
        approval_state=ApprovalState(d["approval_state"]), approval_id=d["approval_id"],
        approval_terms_hash=d["approval_terms_hash"],
        approval_expires_at=datetime.fromisoformat(exp) if exp else None,
    )  # fmt: skip


def save(state: AgentState, key: bytes, seq: int, now: datetime) -> Checkpoint:
    _check_key(key)
    if now.tzinfo is None:
        raise StateError("NAIVE_TIME")
    payload = _dump(state)
    if len(payload.encode()) > MAX_PAYLOAD_BYTES:
        raise StateError("TOO_LARGE")
    tid = thread_id(state.tenant_id, state.request_id)
    return Checkpoint(tid, seq, now, payload, _mac(key, tid, seq, now, payload))


class ResumeStatus(StrEnum):
    RESUMED = "RESUMED"
    REFRESH_REQUIRED = "REFRESH_REQUIRED"  # state kept, stale facts and approval dropped
    DENIED = "DENIED"
    EXPIRED = "EXPIRED"
    CORRUPT = "CORRUPT"


@dataclass(frozen=True)
class ResumeContext:
    """What is true now, from the server, never from the checkpoint."""

    tenant_id: str
    actor_id: str
    authorized: bool
    consents_ok: bool
    snapshot_revision: int
    source_versions: Mapping[str, str]
    now: datetime


@dataclass(frozen=True)
class ResumeResult:
    status: ResumeStatus
    state: AgentState | None
    reasons: tuple[str, ...] = ()


def resume(cp: Checkpoint, key: bytes, ctx: ResumeContext) -> ResumeResult:
    _check_key(key)
    if ctx.now.tzinfo is None:
        raise StateError("NAIVE_TIME")
    expect = _mac(key, cp.thread_id, cp.seq, cp.saved_at, cp.payload)
    if not hmac.compare_digest(expect, cp.mac):
        return ResumeResult(ResumeStatus.CORRUPT, None, ("MAC",))
    try:
        st = _load(cp.payload)
        if thread_id(st.tenant_id, st.request_id) != cp.thread_id:
            raise StateError("THREAD")
    except (StateError, ValueError, KeyError, TypeError):
        return ResumeResult(ResumeStatus.CORRUPT, None, ("PAYLOAD",))
    if st.tenant_id != ctx.tenant_id or st.actor_id != ctx.actor_id or not ctx.authorized:
        return ResumeResult(ResumeStatus.DENIED, None)  # same answer for every cause
    if not ctx.consents_ok:
        return ResumeResult(ResumeStatus.DENIED, None)
    if not timedelta(0) <= ctx.now - cp.saved_at <= MAX_CHECKPOINT_AGE:
        return ResumeResult(ResumeStatus.EXPIRED, None)
    reasons: list[str] = []
    cur = dict(st.source_versions)
    stale = ctx.snapshot_revision != st.snapshot_revision or any(
        cur.get(k) != v for k, v in ctx.source_versions.items()
    )
    if st.approval_state is ApprovalState.APPROVED and (
        st.approval_expires_at is None or ctx.now >= st.approval_expires_at
    ):
        st = replace(st, approval_state=ApprovalState.EXPIRED, approval_expires_at=None)
        reasons.append("APPROVAL_EXPIRED")
    if stale:
        # Facts, evidence and any approval were tied to an older world: re-read, never reuse.
        voided = st.approval_state in (ApprovalState.PENDING, ApprovalState.APPROVED)
        st = replace(
            st, facts=(), conflicts=(), required_facts=st.required_facts, evidence_ids=(),
            tool_result_refs=(), snapshot_revision=ctx.snapshot_revision,
            source_versions=tuple(sorted({**cur, **dict(ctx.source_versions)}.items())),
            quality_flags=tuple(x for x in st.quality_flags if x != "FACT_CONFLICT"),
            approval_state=ApprovalState.NONE if voided else st.approval_state,
            approval_id=None if voided else st.approval_id,
            approval_terms_hash=None if voided else st.approval_terms_hash,
            approval_expires_at=None,
        )  # fmt: skip
        reasons.append("STALE")
        return ResumeResult(ResumeStatus.REFRESH_REQUIRED, st, tuple(reasons))
    return ResumeResult(ResumeStatus.RESUMED, st, tuple(reasons))
