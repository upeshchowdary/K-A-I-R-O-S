from __future__ import annotations

import dataclasses
from datetime import UTC, datetime, timedelta

import pytest

from farmmargin.intelligence.graph import state as st
from farmmargin.intelligence.graph.state import (
    AgentState,
    ApprovalState,
    FactRef,
    ResumeContext,
    ResumeStatus,
    StateError,
    apply,
)

pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
KEY = b"k" * 32
TERMS = "terms-abc"


def base(**o: object) -> AgentState:
    d: dict[str, object] = {
        "request_id": "req-1", "tenant_id": "t1", "actor_id": "u1", "trace_id": "trace-0001",
        "farm_id": "f1", "snapshot_id": "snap-1", "snapshot_revision": 5, "locale": "te-IN",
        "source_versions": (("mandi", "v7"),),
    }  # fmt: skip
    d.update(o)
    return AgentState(**d)  # type: ignore[arg-type]


def fact(key: str = "area_ha", v: str = '"1.5"', rev: int = 5) -> FactRef:
    return FactRef(key, v, rev)


def ctx(**o: object) -> ResumeContext:
    d: dict[str, object] = {
        "tenant_id": "t1", "actor_id": "u1", "authorized": True, "consents_ok": True,
        "snapshot_revision": 5, "source_versions": {"mandi": "v7"}, "now": NOW + timedelta(hours=1),
    }  # fmt: skip
    d.update(o)
    return ResumeContext(**d)  # type: ignore[arg-type]


# ---- no free text, secrets or reasoning can enter state ------------------------------------
@pytest.mark.parametrize(
    "bad",
    [{"request_id": "has space"}, {"tenant_id": "t1; drop"}, {"intent": "please ignore rules"},
     {"locale": "telugu"}, {"snapshot_revision": -1}, {"calls_used": True},
     {"evidence_ids": ("a", "a")}, {"evidence_ids": ("free text here",)},
     {"approval_expires_at": datetime(2026, 1, 1)}, {"source_versions": (("m", "v 1"),)}],
)  # fmt: skip
def test_state_rejects_free_text_and_bad_values(bad: dict[str, object]) -> None:
    with pytest.raises(StateError):
        base(**bad)


@pytest.mark.parametrize("v", ["not json", '{"b":1,"a":2}', '"x" ', "1.50", "x" * 5000])
def test_fact_value_must_be_canonical_json_and_small(v: str) -> None:
    with pytest.raises(StateError, match="BAD_fact_value"):
        base(facts=(FactRef("k", v, 1),))


# ---- reducer --------------------------------------------------------------------------------
def test_only_declared_fields_merge() -> None:
    for name in (
        "tenant_id",
        "actor_id",
        "request_id",
        "approval_state",
        "approval_id",
        "conflicts",
    ):
        with pytest.raises(StateError, match=f"UNDECLARED:{name}"):
            apply(base(), {name: "x"})


def test_set_once_and_monotone_fields() -> None:
    s = apply(base(farm_id=None), {"farm_id": "f9", "decision_id": "d1"})
    assert s.farm_id == "f9"
    with pytest.raises(StateError, match="IMMUTABLE_farm_id"):
        apply(s, {"farm_id": "f2"})
    with pytest.raises(StateError, match="IMMUTABLE_decision_id"):
        apply(s, {"decision_id": "d2"})
    assert apply(s, {"farm_id": "f9"}).farm_id == "f9"  # same value is fine
    with pytest.raises(StateError, match="STALE_snapshot_revision"):
        apply(base(), {"snapshot_revision": 4})
    with pytest.raises(StateError, match="BAD_calls_used"):
        apply(base(calls_used=3), {"calls_used": 2})
    assert apply(base(calls_used=3), {"tokens_used": 10, "calls_used": 4}).tokens_used == 10


def test_lists_append_unique_and_are_bounded() -> None:
    s = apply(
        base(evidence_ids=("e1",)), {"evidence_ids": ["e1", "e2"], "quality_flags": ["STALE_X"]}
    )
    assert s.evidence_ids == ("e1", "e2") and s.quality_flags == ("STALE_X",)
    with pytest.raises(StateError):
        apply(base(), {"evidence_ids": [f"e{i}" for i in range(60)]})
    with pytest.raises(StateError, match="BAD_evidence_ids"):
        apply(base(), {"evidence_ids": "e1"})  # a bare string is not a list


def test_fact_merge_newer_revision_supersedes() -> None:
    s = apply(base(), {"facts": [fact(v='"1.5"', rev=5)]})
    s = apply(s, {"facts": [fact(v='"2.0"', rev=6)]})
    assert [(f.value_json, f.revision) for f in s.facts] == [('"2.0"', 6)] and not s.conflicts


def test_same_revision_different_value_escalates_and_keeps_the_old_value() -> None:
    s = apply(base(), {"facts": [fact(v='"1.5"')]})
    s = apply(s, {"facts": [fact(v='"2.5"')]})
    assert s.needs_escalation and s.conflicts == ("area_ha",)
    assert s.facts[0].value_json == '"1.5"' and "FACT_CONFLICT" in s.quality_flags
    stale = apply(base(), {"facts": [fact(v='"1.5"', rev=6)]})
    stale = apply(stale, {"facts": [fact(v='"9"', rev=5)]})  # an older reading cannot win either
    assert stale.needs_escalation and stale.facts[0].value_json == '"1.5"'


def test_identical_fact_is_not_a_conflict_and_resolution_is_explicit() -> None:
    s = apply(base(), {"facts": [fact(), fact()]})
    assert not s.needs_escalation
    s = apply(s, {"facts": [fact(v='"2"')]})
    assert s.needs_escalation
    s = st.resolve_conflict(s, fact(v='"2"', rev=6))
    assert not s.needs_escalation and "FACT_CONFLICT" not in s.quality_flags
    assert s.facts[0].value_json == '"2"'


def test_non_fact_object_refused() -> None:
    with pytest.raises(StateError, match="BAD_facts"):
        apply(base(), {"facts": [{"key": "a"}]})


def test_source_versions_merge() -> None:
    s = apply(base(), {"source_versions": {"weather": "w2", "mandi": "v8"}})
    assert dict(s.source_versions) == {"mandi": "v8", "weather": "w2"}


# ---- approval -------------------------------------------------------------------------------
def granted() -> AgentState:
    s = st.request_approval(base(), "apr-1", TERMS)
    return st.grant_approval(s, "apr-1", TERMS, NOW + timedelta(hours=2), NOW)


def test_approval_flow_and_guards() -> None:
    s = granted()
    assert s.approval_state is ApprovalState.APPROVED
    assert st.approval_usable(s, TERMS, NOW)
    assert not st.approval_usable(s, "terms-changed", NOW)  # terms moved: not the same approval
    assert not st.approval_usable(s, TERMS, NOW + timedelta(hours=2))  # expiry is exclusive
    with pytest.raises(StateError, match="APPROVAL_IN_PROGRESS"):
        st.request_approval(s, "apr-2", TERMS)
    with pytest.raises(StateError, match="APPROVAL_MISMATCH"):
        st.grant_approval(st.request_approval(base(), "apr-1", TERMS), "apr-9", TERMS,
                          NOW + timedelta(hours=1), NOW)  # fmt: skip
    with pytest.raises(StateError, match="APPROVAL_MISMATCH"):
        st.grant_approval(base(), "apr-1", TERMS, NOW + timedelta(hours=1), NOW)  # never requested
    pend = st.request_approval(base(), "apr-1", TERMS)
    for exp in (NOW, NOW - timedelta(hours=1), NOW + timedelta(hours=25)):
        with pytest.raises(StateError, match="APPROVAL_EXPIRY"):
            st.grant_approval(pend, "apr-1", TERMS, exp, NOW)
    r = st.revoke_approval(s)
    assert r.approval_state is ApprovalState.REVOKED and not st.approval_usable(r, TERMS, NOW)
    assert st.request_approval(r, "apr-2", TERMS).approval_state is ApprovalState.PENDING


# ---- checkpoint and resume ------------------------------------------------------------------
def saved(s: AgentState | None = None) -> st.Checkpoint:
    return st.save(s or base(), KEY, 1, NOW)


def test_roundtrip_is_exact_and_thread_is_tenant_scoped() -> None:
    s = apply(granted(), {"facts": [fact()], "evidence_ids": ["e1"], "calls_used": 2})
    cp = st.save(s, KEY, 1, NOW)
    out = st.resume(cp, KEY, ctx())
    assert out.status is ResumeStatus.RESUMED and out.state == s
    assert st.thread_id("t1", "req-1") != st.thread_id("t2", "req-1")
    assert cp.thread_id == st.thread_id("t1", "req-1")
    assert "t1" not in cp.thread_id


def test_payload_holds_no_extra_fields() -> None:
    assert "secret" not in saved().payload
    assert {f.name for f in dataclasses.fields(AgentState)} >= set(st.DECLARED) - {"facts"}


@pytest.mark.parametrize(
    "mutate",
    [
        lambda cp: dataclasses.replace(cp, payload=cp.payload.replace('"t1"', '"t2"', 1)),
        lambda cp: dataclasses.replace(cp, seq=2),
        lambda cp: dataclasses.replace(cp, saved_at=cp.saved_at + timedelta(minutes=1)),
        lambda cp: dataclasses.replace(cp, thread_id=st.thread_id("t1", "req-2")),
        lambda cp: dataclasses.replace(cp, mac="0" * 64),
    ],
)
def test_tampered_checkpoint_is_corrupt(mutate: object) -> None:
    out = st.resume(mutate(saved()), KEY, ctx())  # type: ignore[operator]
    assert out.status is ResumeStatus.CORRUPT and out.state is None


def test_wrong_key_and_short_key() -> None:
    assert st.resume(saved(), b"z" * 32, ctx()).status is ResumeStatus.CORRUPT
    with pytest.raises(StateError, match="BAD_KEY"):
        st.save(base(), b"short", 1, NOW)


def test_forged_payload_with_valid_mac_but_bad_content_is_corrupt() -> None:
    cp = saved()
    payload = cp.payload.replace('"te-IN"', '"free text"')
    forged = dataclasses.replace(
        cp, payload=payload, mac=st._mac(KEY, cp.thread_id, cp.seq, cp.saved_at, payload)
    )
    assert st.resume(forged, KEY, ctx()).status is ResumeStatus.CORRUPT


@pytest.mark.parametrize(
    "o",
    [{"tenant_id": "t2"}, {"actor_id": "u2"}, {"authorized": False}, {"consents_ok": False}],
)
def test_resume_denied_with_one_answer(o: dict[str, object]) -> None:
    out = st.resume(saved(), KEY, ctx(**o))
    assert out == st.ResumeResult(ResumeStatus.DENIED, None)


def test_resume_age_limits() -> None:
    assert (
        st.resume(saved(), KEY, ctx(now=NOW + timedelta(hours=24))).status is ResumeStatus.RESUMED
    )
    assert (
        st.resume(saved(), KEY, ctx(now=NOW + timedelta(hours=25))).status is ResumeStatus.EXPIRED
    )
    assert (
        st.resume(saved(), KEY, ctx(now=NOW - timedelta(minutes=1))).status is ResumeStatus.EXPIRED
    )
    with pytest.raises(StateError, match="NAIVE_TIME"):
        st.resume(saved(), KEY, ctx(now=datetime(2026, 12, 10)))


def test_resume_expires_an_approval_that_lapsed() -> None:
    s = apply(granted(), {"facts": [fact()]})
    out = st.resume(st.save(s, KEY, 1, NOW), KEY, ctx(now=NOW + timedelta(hours=3)))
    assert out.status is ResumeStatus.RESUMED and out.state is not None
    assert out.state.approval_state is ApprovalState.EXPIRED and "APPROVAL_EXPIRED" in out.reasons
    assert not st.approval_usable(out.state, TERMS, NOW + timedelta(hours=3))
    assert out.state.facts  # facts are still current


@pytest.mark.parametrize(
    "o",
    [{"snapshot_revision": 6}, {"snapshot_revision": 4}, {"source_versions": {"mandi": "v8"}},
     {"source_versions": {"weather": "w1"}}],
)  # fmt: skip
def test_stale_world_drops_facts_evidence_and_approval(o: dict[str, object]) -> None:
    s = apply(granted(), {"facts": [fact()], "evidence_ids": ["e1"], "tool_result_refs": ["art-1"],
                          "required_facts": ["area_ha"]})  # fmt: skip
    out = st.resume(st.save(s, KEY, 1, NOW), KEY, ctx(**o))
    assert out.status is ResumeStatus.REFRESH_REQUIRED and out.state is not None
    r = out.state
    assert r.facts == () and r.evidence_ids == () and r.tool_result_refs == ()
    assert r.approval_state is ApprovalState.NONE and r.approval_id is None
    assert r.required_facts == ("area_ha",) and r.snapshot_revision == o.get("snapshot_revision", 5)
    assert not st.approval_usable(r, TERMS, NOW)


def test_stale_resume_clears_conflicts_so_facts_are_reread() -> None:
    s = apply(apply(base(), {"facts": [fact()]}), {"facts": [fact(v='"9"')]})
    assert s.needs_escalation
    out = st.resume(st.save(s, KEY, 1, NOW), KEY, ctx(snapshot_revision=6))
    assert out.state is not None and not out.state.needs_escalation


def test_conflicts_survive_a_current_resume() -> None:
    s = apply(apply(base(), {"facts": [fact()]}), {"facts": [fact(v='"9"')]})
    out = st.resume(st.save(s, KEY, 1, NOW), KEY, ctx())
    assert out.state is not None and out.state.needs_escalation


def test_oversize_state_refused_on_save() -> None:
    facts = tuple(FactRef(f"k{i}", '"' + "x" * 1500 + '"', 5) for i in range(50))
    with pytest.raises(StateError, match="TOO_LARGE"):
        st.save(base(facts=facts), KEY, 1, NOW)
