"""Reconcile provider usage into the agent state (CD-P08-02 gateway -> MASTER_SPEC 7.1 counters).

Pure: takes a state and a gateway outcome, returns a new state. Only `Outcome.audit()` is read, so
no prompt or response text can reach the state or any repr here.

Rules:
- Every attempt is a call and is counted, failed or not: the provider was asked.
- Tokens are counted only from usage the provider reported (an OK completion). An attempt that
  failed in a way that may still have cost tokens (timeout, dropped call, unknown error) has
  unknown usage: it adds no tokens, but it is never treated as a known zero. The result says how
  many such attempts there were and the state gets the `USAGE_UNKNOWN` quality flag, so a budget
  check knows the token counter is a lower bound. A definite refusal (rate limit, auth, rejected)
  cost nothing and is not flagged.
- Replay: the caller numbers the gateway outcomes of one thread 1, 2, 3, ... and `usage_seq` in the
  state is the last one counted. A number at or below it is a replay and changes nothing. The
  counter is a state counter, so it never goes back and survives a `resume` refresh, which clears
  tool references but keeps calls_used, tokens_used and usage_seq: a replay after a refresh is
  still inert. A sequence may skip numbers; it may not go back.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from farmmargin.intelligence.graph.state import MAX_ITEMS, AgentState, StateError, apply
from farmmargin.intelligence.providers.gateway import DEFINITE_REFUSAL, Outcome

USAGE_UNKNOWN = "USAGE_UNKNOWN"
MAX_SEQ = 10**9


class UsageStatus(StrEnum):
    APPLIED = "APPLIED"
    REPLAY = "REPLAY"  # this outcome id was already counted; state returned unchanged


@dataclass(frozen=True)
class UsageResult:
    state: AgentState
    status: UsageStatus
    calls_added: int
    tokens_added: int
    unmetered_attempts: int  # attempts whose token cost is unknown (tokens_added is a lower bound)


def _count(v: object) -> int:
    if not isinstance(v, int) or isinstance(v, bool) or v < 0:
        raise StateError("BAD_usage")
    return v


def record_usage(state: AgentState, outcome: Outcome, seq: int) -> UsageResult:
    """Count one gateway outcome into the state exactly once per sequence number."""
    if not isinstance(seq, int) or isinstance(seq, bool) or not 1 <= seq <= MAX_SEQ:
        raise StateError("BAD_usage_seq")
    if seq <= state.usage_seq:
        return UsageResult(state, UsageStatus.REPLAY, 0, 0, 0)

    audit = outcome.audit()
    raw_attempts = audit["attempts"]
    tokens = audit["tokens"]
    if not isinstance(raw_attempts, list) or not (tokens is None or isinstance(tokens, list)):
        raise StateError("BAD_usage")
    codes = [str(a[1]) for a in raw_attempts]
    calls = len(codes)
    reported = 0
    if tokens is not None:
        if len(tokens) != 2:
            raise StateError("BAD_usage")
        reported = _count(tokens[0]) + _count(tokens[1])
    # Unknown cost: an attempt that did not report usage and was not a definite refusal, or an
    # OK attempt whose usage is missing.
    unmetered = sum(1 for c in codes if c != "OK" and c not in DEFINITE_REFUSAL)
    if "OK" in codes and tokens is None:
        unmetered += codes.count("OK")

    if calls == 0 and reported == 0:
        return UsageResult(state, UsageStatus.APPLIED, 0, 0, 0)  # nothing was asked
    flags: list[str] = []
    if unmetered and len(state.quality_flags) < MAX_ITEMS:
        flags.append(USAGE_UNKNOWN)
    update: dict[str, object] = {
        "calls_used": state.calls_used + calls,
        "tokens_used": state.tokens_used + reported,
        "usage_seq": seq,
        "quality_flags": flags,
    }
    return UsageResult(apply(state, update), UsageStatus.APPLIED, calls, reported, unmetered)
