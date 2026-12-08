"""C02 actual cashflow and F03 step-5 budget check (synthetic fixtures only)."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from farmmargin.core.money import Money
from farmmargin.domain.farm import EventRejected, FarmDigitalTwin, FarmEventInput
from farmmargin.domain.farm.ledger import active_entries, ledger_totals
from farmmargin.domain.outcomes import check_budget, compute_season_margin, season_cashflow
from farmmargin.domain.procurement import IdentityMatch, LabelCheck, NeedResult, decide

pytestmark = pytest.mark.unit
T0 = datetime(2025, 7, 1, 6, 0, tzinfo=UTC)


class _Ledger:
    def __init__(self, budget: int | None = None) -> None:
        self.n = 0
        self.twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
        self.add(
            "FIELD_GEOMETRY_VERSIONED",
            {"field_id": "f1", "manual_area": "2", "manual_unit": "acre"},
            state_edit=True,
        )
        season: dict[str, Any] = {
            "season_id": "s1",
            "field_id": "f1",
            "crop_id": "paddy-common",
            "region_id": "IN-AP",
            "season": "KHARIF",
            "sowing_date": "2025-07-01",
            "geometry_version": 1,
        }
        if budget is not None:
            season["planned_budget_paise"] = budget
        self.add("SEASON_STARTED", season, state_edit=True)

    def add(self, kind: str, payload: dict[str, Any], state_edit: bool = False) -> str:
        self.n += 1
        at = T0 + timedelta(days=self.n)
        ev, _ = self.twin.append(
            FarmEventInput(
                event_id=f"ev-{self.n}",
                tenant_id="t-1",
                farm_id="farm-1",
                actor_id="farmer-1",
                kind=kind,  # type: ignore[arg-type]
                effective_at=at,
                recorded_at=at,
                available_at=at,
                source="farmer_app",
                quality="REPORTED",
                idempotency_key=f"ik-{self.n}",
                payload=payload,
                expected_revision=self.twin.current_revision if state_edit else None,
            )
        )
        return ev.event_id

    def money(self, kind: str, category: str, paise: int, on: str, **extra: Any) -> str:
        payload = {
            "season_id": "s1",
            "amount_paise": paise,
            "category": category,
            "occurred_on": on,
            **extra,
        }
        return self.add(kind, payload)

    def snap(self) -> Any:
        return self.twin.snapshot(tenant_id="t-1")


def test_cashflow_dated_by_settlement_with_financing_separate() -> None:
    lg = _Ledger()
    lg.money("SALE_POSTED", "LOAN_DISBURSEMENT", 5_000_000, "2025-07-02")
    cost = lg.money("EXPENSE_POSTED", "INPUTS", 3_000_000, "2025-07-10")
    lg.money("EXPENSE_POSTED", "INPUTS", 500_000, "2025-07-12", refund_of=cost)
    lg.money("EXPENSE_POSTED", "LABOR_HIRED", 1_000_000, "2025-07-10")
    lg.money("EXPENSE_POSTED", "UNPAID_FAMILY_LABOR", 900_000, "2025-07-15")  # non-cash
    lg.money("EXPENSE_POSTED", "MACHINERY", 400_000, "2025-08-01", settlement="PENDING")
    lg.money(
        "SALE_POSTED",
        "CROP_SALE",
        8_000_000,
        "2025-11-20",
        deductions=[{"category": "MARKET_FEES", "amount_paise": 200_000}],
    )
    lg.money("SALE_POSTED", "SUBSIDY", 600_000, "2025-11-25", settlement="PENDING")
    lg.money("EXPENSE_POSTED", "LOAN_PRINCIPAL_REPAYMENT", 5_000_000, "2025-11-30")

    cf = season_cashflow(lg.snap(), "s1")
    assert [d.on.isoformat() for d in cf.days] == [
        "2025-07-02",
        "2025-07-10",
        "2025-07-12",
        "2025-11-20",
        "2025-11-30",
    ]
    assert [d.cumulative_paise for d in cf.days] == [
        5_000_000,
        1_000_000,
        1_500_000,
        9_300_000,
        4_300_000,
    ]
    assert cf.operating_net.amount_paise == 7_800_000 - 4_000_000 + 500_000
    assert cf.financing_net.amount_paise == 0
    assert cf.lowest_cumulative == Money(amount_paise=1_000_000)
    assert cf.payables_pending.amount_paise == 400_000
    assert cf.subsidy_not_received.amount_paise == 600_000
    assert {"SEASON_OPEN", "PAYABLES_OUTSTANDING", "SUBSIDY_NOT_RECEIVED"} <= set(cf.gaps)
    margin = compute_season_margin(lg.snap(), "s1")
    assert cf.operating_net == margin.cash_net  # one money engine


def test_cashflow_empty_season_is_reported_not_zero_filled() -> None:
    cf = season_cashflow(_Ledger().snap(), "s1")
    assert cf.days == () and cf.lowest_cumulative is None
    assert "NO_SETTLED_CASH_MOVEMENT" in cf.gaps
    with pytest.raises(KeyError):
        season_cashflow(_Ledger().snap(), "nope")


@settings(max_examples=60, deadline=None)
@given(
    flows=st.lists(
        st.tuples(
            st.sampled_from(
                ["INPUTS", "CROP_SALE", "LOAN_DISBURSEMENT", "LOAN_PRINCIPAL_REPAYMENT"]
            ),
            st.integers(min_value=1, max_value=10**9),
            st.integers(min_value=1, max_value=28),
        ),
        min_size=1,
        max_size=10,
    ),
    reverse=st.integers(min_value=0, max_value=9),
)
def test_property_cashflow_parity_and_exact_reversal(
    flows: list[tuple[str, int, int]], reverse: int
) -> None:
    lg = _Ledger()
    ids = []
    for cat, paise, day in flows:
        kind = "SALE_POSTED" if cat in ("CROP_SALE", "LOAN_DISBURSEMENT") else "EXPENSE_POSTED"
        ids.append(lg.money(kind, cat, paise, f"2025-08-{day:02d}"))
    snap = lg.snap()
    cf = season_cashflow(snap, "s1")
    totals = ledger_totals(active_entries(snap.ledger, snap.corrected_event_ids))
    assert cf.operating_net.amount_paise == totals.cash_net_paise
    assert cf.days[-1].cumulative_paise == cf.net.amount_paise
    assert sum(d.net_paise for d in cf.days) == cf.net.amount_paise
    before = cf.net.amount_paise
    target = ids[reverse % len(ids)]
    gone = snap.ledger[target]
    sign = 1 if gone.flow in ("RECEIPT", "FINANCING_IN") else -1
    lg.add("EVENT_CORRECTED", {"target_event_id": target})
    after = season_cashflow(lg.snap(), "s1").net.amount_paise
    assert before - after == sign * gone.amount_paise


def test_budget_not_recorded_is_not_zero() -> None:
    lg = _Ledger()
    lg.money("EXPENSE_POSTED", "INPUTS", 100_000, "2025-07-10")
    b = check_budget(lg.snap(), "s1", Money(amount_paise=50_000))
    assert b.status == "NOT_ASSESSED" and b.budget is None
    assert b.reasons == ("BUDGET_NOT_RECORDED", "AVAILABLE_CASH_NOT_RECORDED")
    assert b.cash_status == "UNKNOWN"
    zero = check_budget(_Ledger(budget=0).snap(), "s1", Money(amount_paise=1))
    assert zero.status == "OVER_BUDGET"  # a recorded zero budget is a real budget


def test_budget_counts_cash_costs_net_of_refunds_only() -> None:
    lg = _Ledger(budget=5_000_000)
    cost = lg.money("EXPENSE_POSTED", "INPUTS", 3_000_000, "2025-07-10")
    lg.money("EXPENSE_POSTED", "INPUTS", 1_000_000, "2025-07-12", refund_of=cost)
    lg.money("EXPENSE_POSTED", "MACHINERY", 500_000, "2025-07-20", settlement="PENDING")
    lg.money("EXPENSE_POSTED", "UNPAID_FAMILY_LABOR", 9_000_000, "2025-07-20")
    lg.money("SALE_POSTED", "LOAN_DISBURSEMENT", 9_000_000, "2025-07-01")
    lg.money("EXPENSE_POSTED", "LOAN_PRINCIPAL_REPAYMENT", 9_000_000, "2025-07-30")
    snap = lg.snap()
    within = check_budget(snap, "s1", Money(amount_paise=2_500_000), Money(amount_paise=2_500_000))
    assert within.spent_or_owed == Money(amount_paise=2_500_000)
    assert within.remaining_after_purchase == Money(amount_paise=0)
    assert (within.status, within.cash_status) == ("WITHIN_BUDGET", "COVERED")
    over = check_budget(snap, "s1", Money(amount_paise=2_500_001), Money(amount_paise=100))
    assert (over.status, over.cash_status) == ("OVER_BUDGET", "SHORTFALL")
    assert over.reasons == ("PURCHASE_EXCEEDS_REMAINING_BUDGET", "PURCHASE_EXCEEDS_AVAILABLE_CASH")
    with pytest.raises(ValueError):
        check_budget(snap, "s1", Money(amount_paise=-1))


def test_negative_budget_payload_rejected() -> None:
    with pytest.raises((EventRejected, ValueError)):
        _Ledger(budget=-1)


def _pass_inputs() -> tuple[IdentityMatch, LabelCheck, NeedResult]:
    return (
        IdentityMatch(status="EXACT", candidates=("p1",)),
        LabelCheck(verdict="NOT_APPLICABLE", checks=()),
        NeedResult(status="KNOWN", flag="WITHIN_NEED"),
    )


def test_decision_budget_signals_review_but_never_block() -> None:
    ident, label, need = _pass_inputs()
    lg = _Ledger(budget=1_000)
    no_budget = decide(ident, label, need, None)
    assert no_budget.primary == "PASS_CHECKS" and "budget:NOT_ASSESSED" in no_budget.reasons
    ok = check_budget(lg.snap(), "s1", Money(amount_paise=1_000), Money(amount_paise=1_000))
    assert decide(ident, label, need, None, budget=ok).primary == "PASS_CHECKS"
    over = check_budget(lg.snap(), "s1", Money(amount_paise=1_001))
    r = decide(ident, label, need, None, budget=over)
    assert r.primary == "REVIEW_REQUIRED" and r.approvable
    assert "budget:PURCHASE_EXCEEDS_REMAINING_BUDGET" in r.reasons
    short = check_budget(lg.snap(), "s1", Money(amount_paise=10), Money(amount_paise=9))
    assert decide(ident, label, need, None, budget=short).primary == "REVIEW_REQUIRED"
