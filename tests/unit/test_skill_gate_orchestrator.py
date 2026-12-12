"""Runtime skill gate in the orchestrator: an unapproved or held skill never guides a model or a
specialist; the typed deterministic fast path keeps working. SYNTHETIC rigs only."""

from dataclasses import fields, replace

import pytest
from tests.unit.test_p08_orchestrator import (
    Fixed,
    Rig,
    approve_turn,
    ask,
    draft,
    explain_rig,
    proposer,
    spend,
    turn,
)

from farmmargin.intelligence.graph.orchestrator import (
    SPECIALIST_SKILLS,
    SPECIALISTS,
    Env,
    OutcomeKind,
    Reason,
)
from farmmargin.intelligence.graph.state import ApprovalState
from farmmargin.intelligence.skill_runtime import SkillGate
from farmmargin.intelligence.skills import PRODUCTION_SKILLS

pytestmark = pytest.mark.unit
ALL = tuple(PRODUCTION_SKILLS)


def _gate(rig: Rig, gate: SkillGate) -> Rig:
    rig.env = replace(rig.env, skills=gate)
    return rig


def _all_but(*names: str) -> SkillGate:
    return SkillGate.for_tests([n for n in ALL if n not in names])


def test_production_default_is_deny_all() -> None:
    field = next(f for f in fields(Env) if f.name == "skills")
    assert field.default_factory == SkillGate.deny_all
    assert SkillGate.deny_all().statuses == {}


def test_typed_fast_path_needs_no_skill_and_still_answers() -> None:
    rig = _gate(Rig(), SkillGate.deny_all())
    out = rig.go()
    assert (out.kind, out.reason) == (OutcomeKind.ANSWERED, Reason.OK_SERVICE)
    assert rig.transport.calls == 0


def test_no_classification_without_route_intent_and_no_model_call() -> None:
    rig = _gate(Rig(script=["total_spend"]), _all_but("route-intent"))
    out = rig.go(t=turn(intent=None, user_text="kharcha entha"))
    assert (out.kind, out.reason) == (OutcomeKind.CLARIFY, Reason.SKILL_NOT_ACTIVE)
    assert rig.transport.calls == 0


@pytest.mark.parametrize("intent", sorted(SPECIALISTS))
def test_every_specialist_abstains_when_its_skill_is_inactive(intent: str) -> None:
    _node, skill = SPECIALISTS[intent]
    h = Fixed()
    rig = _gate(Rig(handlers={skill: h}), _all_but(skill))
    out = rig.go(t=turn(intent=intent))
    assert (out.kind, out.reason) == (OutcomeKind.ABSTAIN, Reason.SKILL_NOT_ACTIVE)
    assert h.calls == 0 and rig.transport.calls == 0 and rig.tools.calls == []


def test_specialist_gate_keys_are_the_route_keys() -> None:
    assert {skill for _, skill in SPECIALISTS.values()} == SPECIALIST_SKILLS
    assert set(PRODUCTION_SKILLS) >= SPECIALIST_SKILLS


def test_active_specialist_runs_normally() -> None:
    h = Fixed()
    rig = _gate(Rig(handlers={"harvest-sell": h}), SkillGate.for_tests(["harvest-sell"]))
    out = rig.go(t=turn(intent="harvest_sell"))
    assert out.kind is OutcomeKind.ANSWERED and h.calls == 1


def test_no_model_explanation_without_evidence_validation() -> None:
    rig = _gate(explain_rig(draft()), _all_but("evidence-validation"))
    out = rig.go(t=ask())
    assert (out.kind, out.reason) == (OutcomeKind.ABSTAIN, Reason.SKILL_NOT_ACTIVE)
    assert rig.transport.calls == 0


def test_no_approval_request_without_approve_action() -> None:
    # approve-action inactive: the approval handler itself is a gated specialist
    rig = _gate(Rig(handlers={"approve-action": proposer()}), _all_but("approve-action"))
    out = rig.go(t=approve_turn())
    assert (out.kind, out.reason) == (OutcomeKind.ABSTAIN, Reason.SKILL_NOT_ACTIVE)
    assert out.state.approval_state is not ApprovalState.PENDING and out.action is None


def test_a_proposal_from_any_specialist_needs_approve_action() -> None:
    rig = _gate(Rig(handlers={"verify-input": proposer()}), _all_but("approve-action"))
    out = rig.go(t=turn(intent="verify_input"))
    assert (out.kind, out.reason) == (OutcomeKind.ABSTAIN, Reason.SKILL_NOT_ACTIVE)
    assert out.state.approval_state is not ApprovalState.PENDING and out.action is None
    ok = _gate(Rig(handlers={"verify-input": proposer()}), SkillGate.for_tests(ALL))
    assert ok.go(t=turn(intent="verify_input")).reason is Reason.APPROVAL_REQUESTED


def test_held_localization_returns_verified_english_never_an_unreviewed_language() -> None:
    rig = _gate(spend({("TOTAL_SPEND", "en"): "Spent 50 kg urea",
                       ("TOTAL_SPEND", "te"): "ఖర్చు ౫౦ కిలో యూరియా"}),
                SkillGate.for_tests([n for n in ALL if n != "localize-response"]))  # fmt: skip
    out = rig.go()
    assert out.answer is not None and out.answer.text == "Spent 50 kg urea"
    assert "LOCALIZATION_HELD" in out.notices


def test_locale_scope_of_an_approval_is_enforced() -> None:
    gate = SkillGate.for_tests(ALL, {"localize-response": ("hi",)})
    rig = _gate(spend({("TOTAL_SPEND", "en"): "Spent 50 kg urea",
                       ("TOTAL_SPEND", "te"): "ఖర్చు ౫౦ కిలో యూరియా"}), gate)  # fmt: skip
    out = rig.go()
    assert out.answer is not None and out.answer.text == "Spent 50 kg urea"
