"""CD-P08-03 context builder checks. All facts are SYNTHETIC."""

from datetime import UTC, datetime, timedelta

import pytest

from farmmargin.intelligence.context.builder import (
    Budget,
    BuildStatus,
    EvidenceRef,
    IntentClass,
    OptionalText,
    ProtectedFact,
    Scope,
    ToolSchema,
    build,
    cache_key,
    canonical_json,
    estimate_tokens,
    protected_digest,
    semantic_cache_allowed,
)

pytestmark = pytest.mark.unit

SCOPE = Scope(
    "T1", "u1", "F1", frozenset({"farm:read", "ledger:read"}), frozenset({"farm_records"})
)
SNAP = "v7"
BUDGET = Budget(context_window=2000, output_reserve=500)


def fact(
    key: str,
    value: object,
    *,
    tenant_id: str = "T1",
    farm_id: str = "F1",
    snapshot_version: str = SNAP,
    consent_purpose: str | None = None,
) -> ProtectedFact:
    return ProtectedFact(
        key, canonical_json(value), tenant_id, farm_id, snapshot_version, consent_purpose
    )


def test_protected_facts_are_carried_byte_for_byte() -> None:
    facts = [fact("spend_paise", {"value": 3_500_000, "unit": "paise"}), fact("negated", True)]
    b = build(["spend_paise"], SCOPE, SNAP, "m1", BUDGET, facts)
    assert b.status is BuildStatus.OK
    assert protected_digest(b.protected_facts) == protected_digest(facts)
    assert [f.value_json for f in b.protected_facts if f.key == "spend_paise"] == [
        '{"unit":"paise","value":3500000}'
    ]


def test_missing_and_conflicting_facts_never_guessed() -> None:
    assert build(["area_ha"], SCOPE, SNAP, "m1", BUDGET, [fact("x", 1)]).detail == ("area_ha",)
    conflict = build(
        [], SCOPE, SNAP, "m1", BUDGET, [fact("area_ha", "1.2"), fact("area_ha", "1.5")]
    )
    assert conflict.status is BuildStatus.CONFLICT and conflict.detail == ("area_ha",)
    same = build([], SCOPE, SNAP, "m1", BUDGET, [fact("a", 1), fact("a", 1)])
    assert same.status is BuildStatus.OK and len(same.protected_facts) == 1


def test_cross_tenant_farm_and_stale_snapshot_are_refused() -> None:
    other_tenant = fact("a", 1, tenant_id="T2")
    other_farm = fact("a", 1, farm_id="F2")
    stale = fact("a", 1, snapshot_version="v6")
    for bad, status in [
        (other_tenant, BuildStatus.CROSS_SCOPE), (other_farm, BuildStatus.CROSS_SCOPE),
        (stale, BuildStatus.STALE_SNAPSHOT),
    ]:  # fmt: skip
        assert build([], SCOPE, SNAP, "m1", BUDGET, [bad]).status is status


def test_revoked_consent_drops_the_fact_and_makes_it_missing() -> None:
    f = fact("prices_pool", 1, consent_purpose="price_benchmark")
    b = build([], SCOPE, SNAP, "m1", BUDGET, [f])
    assert b.status is BuildStatus.OK and b.omissions == ("CONSENT_NOT_ACTIVE:prices_pool",)
    assert (
        build(["prices_pool"], SCOPE, SNAP, "m1", BUDGET, [f]).status is BuildStatus.MISSING_FACTS
    )


def test_protected_over_budget_abstains_instead_of_truncating() -> None:
    big = fact("notes", "x" * 5000)
    b = build([], SCOPE, SNAP, "m1", Budget(1000, 200), [big])
    assert b.status is BuildStatus.PROTECTED_EXCEEDS_BUDGET and b.protected_facts == ()


def test_only_noncritical_items_are_trimmed_and_output_is_reserved() -> None:
    facts = [fact("a", 1)]
    optional = [
        OptionalText("hi", "p" * 200, 9),
        OptionalText("lo", "q" * 200, 1),
        OptionalText("dup", "p" * 200, 5),
    ]
    b = build([], SCOPE, SNAP, "m1", Budget(600, 300), facts, optional=optional)
    assert b.optional_text == ("p" * 200,) and b.token_estimate <= 500
    assert "OVER_BUDGET:lo" in b.omissions and "DUPLICATE:dup" in b.omissions
    assert protected_digest(b.protected_facts) == protected_digest(facts)


def test_tools_filtered_by_scope_and_model() -> None:
    tools = [
        ToolSchema("get_margin", "ledger:read", "{}"),
        ToolSchema("execute", "action:execute", "{}"),
        ToolSchema("small_only", "farm:read", "{}", frozenset({"tiny-model"})),
    ]
    b = build([], SCOPE, SNAP, "m1", BUDGET, [fact("a", 1)], tools=tools)
    assert b.allowed_tool_ids == ("get_margin",)
    assert {"TOOL_NOT_PERMITTED:execute", "TOOL_NOT_FOR_MODEL:small_only"} <= set(b.omissions)


def test_evidence_by_rank_and_dedup() -> None:
    ev = [EvidenceRef("e2", 2), EvidenceRef("e1", 1), EvidenceRef("e1", 3)]
    b = build([], SCOPE, SNAP, "m1", BUDGET, [fact("a", 1)], evidence=ev)
    assert b.evidence_refs == ("e1", "e2") and "DUPLICATE:e1" in b.omissions


def test_token_estimate_never_undercounts_telugu_or_english() -> None:
    for text in ("fertiliser", "ఎరువు", "खाद"):  # a byte-fallback tokenizer is one token per byte
        assert estimate_tokens(text) >= len(text.encode("utf-8"))


def test_cache_key_separates_every_dimension_and_blocks_semantic_cache() -> None:
    exp = datetime(2026, 12, 11, tzinfo=UTC)
    base = (SCOPE, "spend", SNAP, ["e1"], "m1", "r1", "te", exp)
    k = cache_key(*base)
    assert k == cache_key(*base)
    variants = [
        (Scope("T2", "u1", "F1", SCOPE.scopes), *base[1:]),
        (SCOPE, "spend", "v8", *base[3:]), (SCOPE, "spend", SNAP, ["e2"], *base[4:]),
        (*base[:4], "m2", *base[5:]), (*base[:5], "r2", *base[6:]), (*base[:6], "en", exp),
        (*base[:7], exp + timedelta(hours=1)),
    ]  # fmt: skip
    assert all(cache_key(*v) != k for v in variants)
    assert not semantic_cache_allowed(IntentClass.FINANCIAL)
    assert not semantic_cache_allowed(IntentClass.ACTION)
    assert not semantic_cache_allowed(IntentClass.AGRONOMY)
    assert semantic_cache_allowed(IntentClass.READ)


def test_a15_policy_fails_closed() -> None:
    from farmmargin.intelligence.graph.policy import CHECKS, Decision, evaluate

    allp = {c: "PASS" for c in CHECKS}
    assert evaluate(allp, is_write=False).decision is Decision.ALLOW
    unk = {**allp, "fresh": "UNKNOWN"}
    r = evaluate(unk, is_write=False)
    assert r.decision is Decision.REVIEW and r.unknown == ("fresh",)
    gone = {k: v for k, v in allp.items() if k != "consent"}
    assert evaluate(gone, is_write=False).decision is Decision.REVIEW
    bad = {**allp, "consent": "FAIL", "fresh": "UNKNOWN"}
    assert evaluate(bad, is_write=False).decision is Decision.DENY
    # a write also needs human review + a current approval; none is not enough
    assert evaluate(allp, is_write=True).decision is Decision.REVIEW
    full = {**allp, "human_review": "PASS", "current_approval": "PASS"}
    assert evaluate(full, is_write=True).decision is Decision.ALLOW
    na = evaluate(
        allp | {"prediction_approved": "UNKNOWN"},
        is_write=False,
        not_applicable=frozenset({"prediction_approved"}),
    )
    assert na.decision is Decision.ALLOW
    seen = evaluate(allp, is_write=False, untrusted_instruction_seen=True)
    assert seen.decision is Decision.ALLOW and seen.untrusted_instruction_seen


def test_call_guard_and_router() -> None:
    from farmmargin.intelligence.graph.policy import CallGuard, route_intent

    g = CallGuard()
    assert g.allow("get_margin", {"farm": "F1", "a": 1}, is_write=False) == "OK"
    assert g.allow("get_margin", {"a": 1, "farm": "F1"}, is_write=False) == "REPEATED_CALL_STOPPED"
    assert g.allow("preview_event", {"x": 1}, is_write=True) == "OK"
    assert g.allow("preview_event", {"x": 1}, is_write=True) == "WRITE_NOT_RETRIED"
    assert g.allow("t3", {}, is_write=False) == "OK" and g.allow("t4", {}, is_write=False) == "OK"
    assert g.allow("t5", {}, is_write=False) == "TOOL_BUDGET_EXHAUSTED"
    assert route_intent("total_spend") == ("ledger.total_spend", False)  # no LLM for a typed read
    assert route_intent("DROP TABLE farms") == ("classifier", True)
    assert route_intent(None) == ("classifier", True)


def test_a15_only_an_exact_pass_passes_and_core_checks_cannot_be_waived() -> None:
    from farmmargin.intelligence.graph.policy import CHECKS, Decision, evaluate

    allp = {c: "PASS" for c in CHECKS}
    for sloppy in ("pass", "OK", "true", "PASS ", "", "ok"):
        r = evaluate({**allp, "consent": sloppy}, is_write=False)
        assert r.decision is Decision.REVIEW and r.unknown == ("consent",), sloppy
    for core in ("authorized", "consent", "safe"):
        with pytest.raises(ValueError):
            evaluate(allp, is_write=False, not_applicable=frozenset({core}))
    with pytest.raises(ValueError):
        evaluate(allp, is_write=True, not_applicable=frozenset({"human_review"}))
