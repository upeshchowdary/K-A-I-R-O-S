"""F09 -> provider gateway bridge and usage reconciliation. Every entry and text here is SYNTHETIC."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime

import pytest

from farmmargin.intelligence.graph import state as st
from farmmargin.intelligence.graph.routing import (
    Turn,
    TurnResult,
    TurnStatus,
    answer_turn,
    turn_request,
    turn_result,
)
from farmmargin.intelligence.graph.state import AgentState, ResumeContext, ResumeStatus, StateError
from farmmargin.intelligence.graph.usage import (
    USAGE_UNKNOWN,
    UsageStatus,
    record_usage,
)
from farmmargin.intelligence.providers.gateway import (
    Attempt,
    Budgets,
    Completion,
    ErrKind,
    Gateway,
    Outcome,
    ProviderError,
    Status,
)
from farmmargin.intelligence.providers.policy import (
    Allowlist,
    Capability,
    Cost,
    DataClass,
    Location,
    ModelEntry,
)

pytestmark = pytest.mark.unit

T0 = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
PII = "SYNTHETIC-AADHAAR-123412341234"
ANSWER = "SYNTHETIC-ANSWER-echoing-" + PII


def local() -> ModelEntry:
    return ModelEntry(
        provider="synth-local",
        model_id="m-local",
        location=Location.LOCAL,
        cost=Cost.LOCAL,
        capabilities=frozenset({Capability.TEXT}),
        context_tokens=8000,
        max_output_tokens=1000,
        locales=frozenset({"te", "en"}),
        review_ref="SYNTHETIC-1",
    )


def remote(**o: object) -> ModelEntry:
    base: dict[str, object] = {
        "provider": "synth-cloud",
        "model_id": "m-cloud",
        "location": Location.REMOTE,
        "cost": Cost.FREE,
        "capabilities": frozenset({Capability.TEXT, Capability.VISION}),
        "context_tokens": 32000,
        "max_output_tokens": 2000,
        "locales": frozenset({"te", "en"}),
        "review_ref": "SYNTHETIC-2",
        "terms_ref": "SYNTHETIC-T",
        "remote_classes": frozenset({DataClass.PUBLIC, DataClass.SYNTHETIC}),
    }
    base.update(o)
    return ModelEntry(**base)  # type: ignore[arg-type]


class FakeTransport:
    """No network: records which model keys were called and replays a script."""

    def __init__(self, *script: object) -> None:
        self.script = list(script)
        self.calls: list[str] = []

    async def __call__(self, e: ModelEntry, payload: object) -> Completion:
        self.calls.append(e.key)
        step = self.script.pop(0) if self.script else Completion(ANSWER, 100, 50)
        if isinstance(step, BaseException):
            raise step
        return step  # type: ignore[return-value]


def gateway(t: FakeTransport, *entries: ModelEntry) -> Gateway:
    async def nosleep(_: float) -> None:
        return None

    return Gateway(
        Allowlist(entries),
        Budgets(10_000, 50, 100_000, 500),
        t,
        lambda: T0,
        sleep=nosleep,
        rng=lambda: 0.0,
    )


def turn(**o: object) -> Turn:
    base: dict[str, object] = {
        "tenant_id": "t1",
        "capability": Capability.TEXT,
        "locale": "te-IN",
        "prompt_tokens": 100,
        "max_output_tokens": 200,
        "has_pii": False,
        "data_classes": ("PUBLIC",),
    }
    base.update(o)
    return Turn(**base)  # type: ignore[arg-type]


def run(g: Gateway, t: Turn) -> tuple[TurnResult, Outcome]:
    return asyncio.run(answer_turn(g, t, "prompt " + PII))


def state(**o: object) -> AgentState:
    base: dict[str, object] = {
        "request_id": "r1",
        "tenant_id": "t1",
        "actor_id": "a1",
        "trace_id": "tr1",
    }
    base.update(o)
    return AgentState(**base)  # type: ignore[arg-type]


# ---- F09 turn -> request ----------------------------------------------------------------------
def test_request_class_is_highest_label_and_pii_forces_personal() -> None:
    assert turn_request(turn()).data_class is DataClass.PUBLIC
    assert turn_request(turn(has_pii=True)).data_class is DataClass.PERSONAL
    assert turn_request(turn(data_classes=("PUBLIC", "INTERNAL"))).data_class is DataClass.INTERNAL
    assert turn_request(turn(data_classes=("RESTRICTED",), has_pii=True)).data_class is (
        DataClass.RESTRICTED
    )


def test_unlabelled_or_unknown_turn_is_restricted() -> None:
    assert turn_request(turn(data_classes=())).data_class is DataClass.RESTRICTED
    assert turn_request(turn(data_classes=("public",))).data_class is DataClass.RESTRICTED
    assert turn_request(turn(data_classes=(None,))).data_class is DataClass.RESTRICTED


def test_invalid_turn_is_refused_not_defaulted() -> None:
    with pytest.raises(ValueError, match="invalid provider request"):
        turn_request(turn(prompt_tokens=-1))
    with pytest.raises(ValueError, match="invalid provider request"):
        turn_request(turn(locale=" "))


# ---- PII never remote -------------------------------------------------------------------------
@pytest.mark.parametrize(
    "kw",
    [
        {"has_pii": True},
        {"data_classes": ("PERSONAL",)},
        {"data_classes": ("RESTRICTED",)},
        {"data_classes": ()},
    ],
)
def test_personal_restricted_or_unlabelled_never_reach_a_remote_model(
    kw: dict[str, object],
) -> None:
    t = FakeTransport()
    res, outcome = run(gateway(t, remote()), turn(**kw))
    assert t.calls == []  # nothing left the device
    assert res.status is TurnStatus.OFFLINE_DETERMINISTIC
    assert res.queue_for_sync and res.draft_text is None
    assert outcome.status is Status.DETERMINISTIC_ONLY


def test_remote_entry_cannot_even_be_allowlisted_for_personal_data() -> None:
    with pytest.raises(ValueError, match="REMOTE_CLASSES"):
        Allowlist([remote(remote_classes=frozenset({DataClass.PERSONAL}))])


def test_pii_turn_is_served_by_a_local_model_when_one_fits() -> None:
    t = FakeTransport()
    res, _ = run(gateway(t, remote(), local()), turn(has_pii=True))
    assert t.calls == ["synth-local/m-local"]
    assert res.status is TurnStatus.MODEL_DRAFT
    assert res.model == "synth-local/m-local"


# ---- fallbacks and the draft-only OK path -----------------------------------------------------
def test_empty_allowlist_is_deterministic_fallback() -> None:
    t = FakeTransport()
    res, outcome = run(gateway(t), turn())
    assert t.calls == []
    assert res.status is TurnStatus.OFFLINE_DETERMINISTIC
    assert res.queue_for_sync and not res.is_draft
    assert res.model is None and res.draft_text is None
    assert outcome.attempts == ()


def test_ok_is_a_tagged_draft_with_audit_fields() -> None:
    t = FakeTransport()
    res, _ = run(gateway(t, remote()), turn())
    assert t.calls == ["synth-cloud/m-cloud"]
    assert res.status is TurnStatus.MODEL_DRAFT and res.is_draft
    assert res.draft_text == ANSWER
    assert res.model == "synth-cloud/m-cloud"
    assert res.attempts == (("synth-cloud/m-cloud", "OK"),)
    assert res.data_class == "PUBLIC" and not res.queue_for_sync


def test_unavailable_provider_is_an_offline_result_without_text() -> None:
    t = FakeTransport(ProviderError(ErrKind.TIMEOUT))
    res, outcome = run(gateway(t, remote()), turn())
    assert outcome.status is Status.UNAVAILABLE
    assert res.status is TurnStatus.OFFLINE_UNAVAILABLE
    assert res.queue_for_sync and res.draft_text is None and res.model is None
    assert res.attempts


def test_ok_outcome_missing_its_completion_fails_closed() -> None:
    broken = Outcome(
        Status.OK,
        None,
        "synth-cloud/m-cloud",
        (Attempt("synth-cloud/m-cloud", "OK"),),
        (),
        "PUBLIC",
    )
    res = turn_result(broken)
    assert res.status is TurnStatus.OFFLINE_UNAVAILABLE and res.draft_text is None


@pytest.mark.parametrize(
    "kw",
    [
        {"locale": "hi-IN"},  # no model for this language
        {"capability": Capability.ASR},  # no model with this skill
        {"prompt_tokens": 100_000},  # does not fit any context
    ],
)
def test_ineligible_turn_is_deterministic_and_never_called(kw: dict[str, object]) -> None:
    t = FakeTransport()
    res, outcome = run(gateway(t, local(), remote()), turn(**kw))
    assert t.calls == []
    assert res.status is TurnStatus.OFFLINE_DETERMINISTIC
    assert dict(res.reasons)
    assert outcome.status is Status.DETERMINISTIC_ONLY


def test_no_text_in_any_repr() -> None:
    t = FakeTransport()
    res, outcome = run(gateway(t, remote()), turn())
    for obj in (res, outcome, outcome.completion, outcome.audit()):
        assert PII not in repr(obj) and "SYNTHETIC-ANSWER" not in repr(obj)
    s = record_usage(state(), outcome, 1)
    assert PII not in repr(s) and "SYNTHETIC-ANSWER" not in repr(s)


# ---- usage reconciliation ---------------------------------------------------------------------
def _outcome(g: Gateway, t: Turn) -> Outcome:
    return run(g, t)[1]


def test_ok_outcome_counts_one_call_and_reported_tokens() -> None:
    o = _outcome(gateway(FakeTransport(), remote()), turn())
    r = record_usage(state(), o, 1)
    assert (r.state.calls_used, r.state.tokens_used) == (1, 150)
    assert (r.calls_added, r.tokens_added, r.unmetered_attempts) == (1, 150, 0)
    assert r.status is UsageStatus.APPLIED and r.state.usage_seq == 1
    assert USAGE_UNKNOWN not in r.state.quality_flags


def test_replay_of_the_same_outcome_does_not_double_count() -> None:
    o = _outcome(gateway(FakeTransport(), remote()), turn())
    first = record_usage(state(), o, 1)
    again = record_usage(first.state, o, 1)
    assert again.status is UsageStatus.REPLAY and again.state is first.state
    assert (again.calls_added, again.tokens_added) == (0, 0)
    second = record_usage(first.state, o, 2)  # the next sequence number is a new outcome
    assert (second.state.calls_used, second.state.tokens_used) == (2, 300)


def test_failed_attempts_count_as_calls_and_retry_then_ok_counts_tokens_once() -> None:
    t = FakeTransport(ProviderError(ErrKind.TRANSIENT), Completion("x", 40, 10))
    o = _outcome(gateway(t, remote()), turn(safe_to_retry=True))
    assert [a.code for a in o.attempts] == ["TRANSIENT", "OK"]
    r = record_usage(state(), o, 1)
    assert (r.state.calls_used, r.state.tokens_used) == (2, 50)
    assert r.unmetered_attempts == 1 and USAGE_UNKNOWN in r.state.quality_flags


def test_timeout_counts_the_call_but_not_invented_tokens_and_is_flagged() -> None:
    o = _outcome(gateway(FakeTransport(ProviderError(ErrKind.TIMEOUT)), remote()), turn())
    r = record_usage(state(calls_used=2, tokens_used=500), o, 1)
    assert (r.state.calls_used, r.state.tokens_used) == (3, 500)
    assert (r.calls_added, r.tokens_added, r.unmetered_attempts) == (1, 0, 1)
    assert USAGE_UNKNOWN in r.state.quality_flags


def test_definite_refusal_is_a_call_with_known_zero_tokens_not_flagged() -> None:
    t = FakeTransport(ProviderError(ErrKind.RATE_LIMITED, 5.0))
    o = _outcome(gateway(t, remote()), turn())
    r = record_usage(state(), o, 1)
    assert (r.state.calls_used, r.state.tokens_used, r.unmetered_attempts) == (1, 0, 0)
    assert USAGE_UNKNOWN not in r.state.quality_flags


def test_ok_without_reported_usage_is_unmetered_not_zero() -> None:
    o = Outcome(
        Status.OK,
        None,
        "synth-cloud/m-cloud",
        (Attempt("synth-cloud/m-cloud", "OK"),),
        (),
        "PUBLIC",
    )
    r = record_usage(state(), o, 1)
    assert (r.calls_added, r.tokens_added, r.unmetered_attempts) == (1, 0, 1)
    assert USAGE_UNKNOWN in r.state.quality_flags


def test_deterministic_outcome_changes_nothing_and_leaves_the_sequence_alone() -> None:
    o = _outcome(gateway(FakeTransport()), turn())
    s = state(calls_used=4, tokens_used=9)
    r = record_usage(s, o, 1)
    assert r.state is s and (r.calls_added, r.tokens_added) == (0, 0)
    assert s.usage_seq == 0


def test_counters_never_decrease_across_a_sequence() -> None:
    s = state()
    prev = (0, 0)
    scripts: list[tuple[object, ...]] = [
        (),
        (ProviderError(ErrKind.TIMEOUT),),
        (ProviderError(ErrKind.REJECTED),),
        (),
    ]
    for i, script in enumerate(scripts):
        o = _outcome(gateway(FakeTransport(*script), remote()), turn())
        s = record_usage(s, o, i + 1).state
        cur = (s.calls_used, s.tokens_used)
        assert cur[0] >= prev[0] and cur[1] >= prev[1]
        prev = cur
    assert prev == (4, 300)


@pytest.mark.parametrize("bad", [0, -1, True, 1.5, "1", 10**9 + 1, None])
def test_bad_sequence_is_refused_with_a_code_only(bad: object) -> None:
    o = _outcome(gateway(FakeTransport(), remote()), turn())
    with pytest.raises(StateError, match="BAD_usage_seq"):
        record_usage(state(), o, bad)  # type: ignore[arg-type]


def test_an_older_sequence_is_a_replay_but_a_gap_is_allowed() -> None:
    o = _outcome(gateway(FakeTransport(), remote()), turn())
    s = record_usage(state(), o, 5).state
    assert record_usage(s, o, 3).status is UsageStatus.REPLAY
    assert record_usage(s, o, 5).status is UsageStatus.REPLAY
    assert record_usage(s, o, 7).status is UsageStatus.APPLIED


def test_replay_after_a_refresh_does_not_double_count() -> None:
    """resume(REFRESH_REQUIRED) clears tool references but keeps the counters and usage_seq."""
    o = _outcome(gateway(FakeTransport(), remote()), turn())
    s = record_usage(state(), o, 1).state
    key, now = b"k" * 32, datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
    s = st.apply(s, {"tool_result_refs": ["art-1"], "snapshot_revision": 5})
    ctx = ResumeContext("t1", "a1", True, True, 6, {}, now)  # newer snapshot: stale world
    out = st.resume(st.save(s, key, 1, now), key, ctx)
    assert out.status is ResumeStatus.REFRESH_REQUIRED and out.state is not None
    refreshed = out.state
    assert refreshed.tool_result_refs == () and refreshed.usage_seq == 1
    again = record_usage(refreshed, o, 1)
    assert again.status is UsageStatus.REPLAY
    assert (again.state.calls_used, again.state.tokens_used) == (1, 150)
