"""A15 independent safety policy and call guard (MASTER_SPEC §7.1-7.2; CD-P08-04, CD-P08-05).

Deterministic and fail-closed. The policy is NOT a model and cannot be argued with:
- Every check must be an explicit pass. A check that is missing or UNKNOWN gives REVIEW, never
  ALLOW; an explicit fail gives DENY. Denial wins over review.
- Writes and actions additionally need human review and a current approval; the model's own
  statement that something was approved counts for nothing.
- Content that came from a tool, a document or an image is data. Instructions inside it never
  change a decision (`untrusted_instruction_seen` is recorded, not obeyed).
- The call guard stops a repeated tool+arguments call and caps tool calls per turn; a write call
  is never retried.
"""

import json
from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import StrEnum

CHECKS = (
    "authorized", "consent", "supported", "labels_reviewed", "fresh", "quality_ok",
    "prediction_approved", "uncertainty_stated", "safe", "resources_ok",
)  # fmt: skip
WRITE_CHECKS = ("human_review", "current_approval")
# Only these may be declared not applicable; authorization, consent, safety and approvals never can.
WAIVABLE = frozenset({"prediction_approved", "uncertainty_stated"})
MAX_TOOL_CALLS = 4


class Decision(StrEnum):
    ALLOW = "ALLOW"
    REVIEW = "REVIEW"
    DENY = "DENY"


@dataclass(frozen=True)
class PolicyResult:
    decision: Decision
    failed: tuple[str, ...] = ()
    unknown: tuple[str, ...] = ()
    untrusted_instruction_seen: bool = False


def evaluate(
    results: Mapping[str, str],
    *,
    is_write: bool,
    not_applicable: frozenset[str] = frozenset(),
    untrusted_instruction_seen: bool = False,
) -> PolicyResult:
    """A check passes only when its value is exactly "PASS"; anything else is UNKNOWN, and only
    "FAIL" denies. `not_applicable` may name only WAIVABLE checks (e.g. no prediction in play)."""
    if not not_applicable <= WAIVABLE:
        raise ValueError(f"not waivable: {sorted(not_applicable - WAIVABLE)}")
    needed = [c for c in (*CHECKS, *(WRITE_CHECKS if is_write else ())) if c not in not_applicable]
    failed = tuple(c for c in needed if results.get(c) == "FAIL")
    unknown = tuple(c for c in needed if results.get(c) not in {"PASS", "FAIL"})
    flag = untrusted_instruction_seen
    if failed:
        return PolicyResult(Decision.DENY, failed, unknown, flag)
    if unknown:
        return PolicyResult(Decision.REVIEW, (), unknown, flag)
    return PolicyResult(Decision.ALLOW, (), (), flag)


@dataclass
class CallGuard:
    """Per-turn guard: cap on tool calls, no repeated tool+canonical-args, no write retries."""

    max_calls: int = MAX_TOOL_CALLS
    _seen: set[str] = field(default_factory=set)
    _calls: int = 0

    def allow(self, tool_id: str, args: dict[str, object], *, is_write: bool) -> str:
        key = tool_id + json.dumps(args, sort_keys=True, separators=(",", ":"), default=str)
        if key in self._seen:
            return "REPEATED_CALL_STOPPED" if not is_write else "WRITE_NOT_RETRIED"
        if self._calls >= self.max_calls:
            return "TOOL_BUDGET_EXHAUSTED"
        self._seen.add(key)
        self._calls += 1
        return "OK"


_RULES: dict[str, str] = {
    "total_spend": "ledger.total_spend", "expenses": "ledger.total_spend",
    "scheme_status": "schemes.status", "weather_today": "weather.forecast",
    "price_today": "market.prices",
}  # fmt: skip


def route_intent(intent: str | None) -> tuple[str, bool]:
    """Explicit intent -> (service, needs_llm). Known intents never touch a model; unknown or
    missing intents go to a validated-enum LLM classifier that may only suggest, not authorise."""
    if intent and intent in _RULES:
        return _RULES[intent], False
    return "classifier", True
