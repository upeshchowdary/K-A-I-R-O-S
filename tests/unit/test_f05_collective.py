"""F05-T01..T04 domain checks. All requests/offers here are SYNTHETIC test data."""

import dataclasses
from datetime import UTC, date, datetime, timedelta
from itertools import combinations

import pytest

from farmmargin.domain.collective.allocation import (
    SYNTHETIC,
    Approval,
    Intent,
    Offer,
    Status,
    apportion,
    check_approval,
    dispatch_blockers,
    order_blockers,
    solve,
    supplier_view,
    verify,
)
from farmmargin.domain.collective.negotiation import (
    Bounds,
    Ledger,
    apply_delivery,
    draft_counteroffer,
)

pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
D1, D2 = date(2026, 12, 15), date(2026, 12, 20)


def intent(ref: str, qty: int, cap: int = 10**9, **kw: object) -> Intent:
    base = dict(
        member_ref=ref, product_id="P-UREA", qty_units=qty, max_total_paise=cap,
        window_from=D1, window_to=D2, expires_at=NOW + timedelta(days=3),
    )  # fmt: skip
    return Intent(**{**base, **kw})  # type: ignore[arg-type]


def offer(oid: str = "O1", **kw: object) -> Offer:
    base = dict(
        offer_id=oid, supplier_id="S1", product_id="P-UREA", unit_price_paise=10_000,
        pack_units=1, min_units=50, max_units=500, delivery_paise=60_000, tax_bps=0,
        valid_until=NOW + timedelta(days=2), deliver_from=D1, deliver_to=D2,
        provenance=SYNTHETIC,
    )  # fmt: skip
    return Offer(**{**base, **kw})  # type: ignore[arg-type]


def run(intents: list[Intent], offers: list[Offer], **kw: object):  # type: ignore[no-untyped-def]
    return solve(intents, offers, NOW, allow_synthetic=True, **kw)  # type: ignore[arg-type]


def test_t01_toy_split_and_withdrawal() -> None:
    members = [intent("a", 10), intent("b", 20), intent("c", 30)]
    sol = run(members, [offer()])
    assert sol.status is Status.OPTIMAL and sol.chosen is not None
    totals = {s.member_ref: s.total_paise for s in sol.chosen.shares}
    assert totals == {"a": 110_000, "b": 220_000, "c": 330_000}  # Rs 1,100 / 2,200 / 3,300
    assert sol.chosen.invoice_paise == 660_000  # Rs 6,600
    assert verify(sol.chosen, offer(), members, NOW) == []
    members[2] = dataclasses.replace(members[2], withdrawn=True)  # third withdraws: 30 < 50
    after = run(members, [offer()])
    assert after.status is Status.INFEASIBLE and after.chosen is None  # no ghost order
    assert after.reasons["O1"] == "BELOW_MINIMUM_OR_NO_VALID_SIZE"
    assert after.excluded["O1/c"] == "WITHDRAWN"


@pytest.mark.parametrize(
    ("total", "weights"), [(100, [1, 1, 1]), (7, [3, 3, 1]), (0, [5]), (60_001, [10, 20, 30])]
)
def test_apportion_sums_exactly_and_is_deterministic(total: int, weights: list[int]) -> None:
    keys = [f"m{i}" for i in range(len(weights))]
    parts = apportion(total, weights, keys)
    assert sum(parts) == total and parts == apportion(total, weights, keys)
    assert all(abs(p - total * w / sum(weights)) < 1 for p, w in zip(parts, weights, strict=True))


def test_t02_odd_paise_and_tax_reconcile() -> None:
    members = [intent("a", 10), intent("b", 20), intent("c", 30)]
    o = offer(delivery_paise=60_001, tax_bps=500, unit_price_paise=10_003)
    sol = run(members, [o])
    assert sol.chosen is not None
    assert sum(s.total_paise for s in sol.chosen.shares) == sol.chosen.invoice_paise
    assert verify(sol.chosen, o, members, NOW) == []


def _brute(intents: list[Intent], o: Offer, min_members: int = 2) -> tuple[int, int] | None:
    """Independent enumeration: best (units, invoice) using simple per-member share math."""
    best: tuple[int, int] | None = None
    for r in range(min_members, len(intents) + 1):
        for subset in combinations(intents, r):
            units = sum(m.qty_units for m in subset)
            if not o.min_units <= units <= o.max_units:
                continue
            goods = units * o.unit_price_paise
            invoice = goods + o.delivery_paise
            # each member pays qty*price + delivery*qty/units (tax 0 here); check caps with ceil
            if any(
                m.qty_units * o.unit_price_paise + -(-o.delivery_paise * m.qty_units // units)
                > m.max_total_paise
                for m in subset
            ):
                continue
            cand = (-units, invoice)
            if best is None or cand < best:
                best = cand
    return None if best is None else (-best[0], best[1])


def test_t02_cap_forces_feasible_alternative_and_matches_brute_force() -> None:
    # a's cap (Rs 1,050) fails with all three (Rs 1,100), so a is dropped; b+c = 50 units still meet min
    members = [intent("a", 10, cap=105_000), intent("b", 20), intent("c", 30)]
    o = offer()
    sol = run(members, [o])
    expect = _brute(members, o)
    assert sol.chosen is not None and expect is not None
    assert (sol.chosen.units, sol.chosen.invoice_paise) == expect
    assert {s.member_ref for s in sol.chosen.shares} == {
        "b",
        "c",
    }  # a dropped: 50 units still meet min
    assert sol.chosen.units == 50


def test_t02_all_caps_too_low_is_infeasible_with_reason() -> None:
    members = [intent("a", 25, cap=1), intent("b", 30, cap=1)]
    sol = run(members, [offer()])
    assert sol.status is Status.INFEASIBLE and sol.reasons["O1"] == "MEMBER_CAP_EXCEEDED"


def test_t02_packs_are_whole_and_cheaper_cap_violating_offer_is_skipped() -> None:
    members = [intent("a", 25), intent("b", 30), intent("c", 20, cap=250_000)]
    cheap = offer(
        "O1", unit_price_paise=9_000, deliver_from=date(2027, 1, 1), deliver_to=date(2027, 1, 5)
    )
    packs = offer("O2", pack_units=10, unit_price_paise=10_000)
    sol = run(members, [cheap, packs])
    assert sol.excluded["O1/a"] == "WINDOW_NO_OVERLAP"
    assert sol.excluded["O2/a"] == "PACK_MISMATCH" and "O2/b" not in sol.excluded
    assert sol.chosen is None or all(s.qty_units % 10 == 0 for s in sol.chosen.shares)


def test_real_offers_only_and_expiry() -> None:
    members = [intent("a", 25), intent("b", 30)]
    real_needed = solve(members, [offer()], NOW)  # synthetic offer, not allowed outside tests
    assert real_needed.reasons["O1"] == "NOT_A_REAL_OFFER"
    late = run(members, [offer(valid_until=NOW)])
    assert late.reasons["O1"] == "OFFER_EXPIRED"


def test_non_consenting_expired_and_other_product_are_never_included() -> None:
    members = [
        intent("a", 25), intent("b", 30), intent("x", 99, opted_in=False),
        intent("y", 99, expires_at=NOW), intent("z", 99, product_id="P-DAP"),
    ]  # fmt: skip
    sol = run(members, [offer()])
    assert sol.chosen is not None
    assert {s.member_ref for s in sol.chosen.shares} == {"a", "b"}
    assert sol.excluded["O1/x"] == "NOT_OPTED_IN" and sol.excluded["O1/y"] == "INTENT_EXPIRED"
    assert sol.excluded["O1/z"] == "PRODUCT_MISMATCH"


def test_too_many_members_is_declared_not_guessed() -> None:
    members = [intent(f"m{i:02d}", 5) for i in range(17)]
    assert run(members, [offer(min_units=5)]).status is Status.TOO_LARGE


def test_t03_approvals_bind_to_revision_actor_and_expiry() -> None:
    members = [intent("a", 25), intent("b", 30)]
    sol = run(members, [offer()])
    opt = sol.chosen
    assert opt is not None
    appr_a, appr_b = Approval("a", opt.revision_hash), Approval("b", opt.revision_hash)
    assert check_approval(opt, appr_a, "b", NOW) == "WRONG_ACTOR"  # b cannot approve for a
    assert check_approval(opt, Approval("q", opt.revision_hash), "q", NOW) == "NOT_A_MEMBER"
    assert order_blockers(opt, [appr_a], NOW) == ["MISSING_APPROVAL:b"]
    assert order_blockers(opt, [appr_a, appr_b], NOW) == []
    assert order_blockers(opt, [appr_a, appr_b], opt.valid_until) == ["OFFER_EXPIRED"]
    # a rule change (price) or group revision (member withdraws) is a new hash: old approvals stale
    other = run(members, [offer(unit_price_paise=10_100)]).chosen
    assert other is not None and other.revision_hash != opt.revision_hash
    assert check_approval(other, appr_a, "a", NOW) == "STALE_REVISION"
    members[1] = dataclasses.replace(members[1], withdrawn=True)
    assert run(members, [offer()]).chosen is None  # 25 < 50: no order, approvals moot


def test_t03_supplier_sees_only_aggregate() -> None:
    members = [intent("farmer-ref-1", 25, cap=777_777), intent("farmer-ref-2", 30)]
    opt = run(members, [offer()]).chosen
    assert opt is not None
    seen = repr(supplier_view(opt))
    assert "farmer-ref" not in seen and "777777" not in seen and "55" in seen


def test_t04_counteroffer_real_bounded_never_binding() -> None:
    offers = {"O1": offer()}
    b = Bounds(min_unit_price_paise=9_000, max_rounds=2)
    ok = draft_counteroffer(offers, "O1", 9_500, b, 1, NOW)
    assert ok.draft is not None and ok.draft.binding is False and ok.draft.needs_approval
    cases = [
        ("NOPE", 9_500, 1, "UNKNOWN_OFFER"), ("O1", 10_000, 1, "NOT_A_REDUCTION"),
        ("O1", 8_999, 1, "BELOW_APPROVED_FLOOR"), ("O1", 9_500, 3, "ROUNDS_EXCEEDED"),
        ("O1", 0, 1, "NOT_A_REDUCTION"),
    ]  # fmt: skip
    for oid, price, rnd, why in cases:
        assert draft_counteroffer(offers, oid, price, b, rnd, NOW).refusal == why
    assert (
        draft_counteroffer(offers, "O1", 9_500, b, 1, offers["O1"].valid_until).refusal
        == "OFFER_EXPIRED"
    )


def test_t04_callbacks_dedupe_and_partial_delivery_reconcile() -> None:
    led = Ledger(ordered_units=55)
    led, r1 = apply_delivery(led, "evt-1", 30)
    led, r2 = apply_delivery(led, "evt-1", 30)  # duplicate callback
    assert (r1, r2, led.delivered_units) == ("APPLIED", "DUPLICATE_IGNORED", 30)
    led, r3 = apply_delivery(led, "evt-2", 26)
    assert r3 == "OVER_DELIVERY" and led.delivered_units == 30
    led, r4 = apply_delivery(led, "evt-3", 25)
    assert r4 == "APPLIED" and led.delivered_units == led.ordered_units
    assert apply_delivery(led, "evt-4", 0)[1] == "INVALID_UNITS"


def test_group_needs_one_common_delivery_date() -> None:
    early = intent("a", 25, window_from=D1, window_to=date(2026, 12, 16))
    late = intent("b", 30, window_from=date(2026, 12, 19), window_to=D2)
    both = run([early, late], [offer()])  # each overlaps the offer, but not each other
    assert both.status is Status.INFEASIBLE and both.reasons["O1"] == "NO_COMMON_DELIVERY_DATE"
    ok = run([early, intent("b", 30, window_from=date(2026, 12, 16), window_to=D2)], [offer()])
    assert ok.chosen is not None and ok.chosen.units == 55


def test_dispatch_gate_catches_late_withdrawal_expiry_and_changed_offer() -> None:
    members = [intent("a", 25), intent("b", 30)]
    opt = run(members, [offer()]).chosen
    assert opt is not None
    approvals = [Approval("a", opt.revision_hash), Approval("b", opt.revision_hash)]
    assert dispatch_blockers(opt, offer(), members, approvals, NOW) == []
    later = [
        dataclasses.replace(members[0], withdrawn=True),
        members[1],
    ]  # a withdraws after approving
    assert any(
        p.startswith("NOT_A_CONSENTING_MEMBER:a")
        for p in dispatch_blockers(opt, offer(), later, approvals, NOW)
    )
    lapsed = [dataclasses.replace(members[0], expires_at=NOW + timedelta(hours=1)), members[1]]
    assert dispatch_blockers(opt, offer(), lapsed, approvals, NOW + timedelta(hours=2)) != []
    repriced = offer(unit_price_paise=9_000)  # the supplier changed terms after approval
    assert "REVISION_HASH_MISMATCH" in dispatch_blockers(opt, repriced, members, approvals, NOW)
