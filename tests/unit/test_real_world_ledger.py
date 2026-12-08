"""Real-world farmer behaviour: credit bills, late trader payments, phone clocks, typos, AP units."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest

from farmmargin.application.farm_ledger import (
    MAX_ENTRY_PAISE,
    IntakeRejected,
    check_intake,
    outstanding_paise,
    similar_posting,
)
from farmmargin.core.money import Money
from farmmargin.core.units import normalize_quantity
from farmmargin.domain.farm import EventRejected, FarmDigitalTwin, FarmEventInput
from farmmargin.domain.outcomes import check_budget, compute_season_margin, season_cashflow

pytestmark = pytest.mark.unit
NOW = datetime(2025, 7, 10, 6, 0, tzinfo=UTC)  # 11:30 IST


class _Ledger:
    """One field, one paddy season; events appended through the real twin rules."""

    def __init__(self, budget: int | None = None) -> None:
        self.twin = FarmDigitalTwin(tenant_id="t", farm_id="f", farm_name="F")
        self.add(
            "FIELD_GEOMETRY_VERSIONED",
            {"field_id": "f1", "manual_area": "235", "manual_unit": "cent"},
            True,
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
        self.add("SEASON_STARTED", season, True)

    def add(self, kind: str, payload: dict[str, Any], edit: bool = False) -> str:
        n = self.twin.current_revision + 1
        at = datetime(2025, 6, 1, tzinfo=UTC) + timedelta(hours=n)
        ev, _ = self.twin.append(
            FarmEventInput(
                event_id=f"e{n}",
                tenant_id="t",
                farm_id="f",
                actor_id="m",
                kind=kind,  # type: ignore[arg-type]
                effective_at=at,
                recorded_at=at,
                available_at=at,
                source="farmer_api",
                quality="REPORTED",
                idempotency_key=f"k{n}",
                expected_revision=self.twin.current_revision if edit else None,
                payload=payload,
            )
        )
        return ev.event_id

    def money(self, kind: str, category: str, paise: int, on: str, **extra: Any) -> str:
        body = {"season_id": "s1", "amount_paise": paise, "category": category, "occurred_on": on}
        return self.add(kind, body | extra)

    def snap(self) -> Any:
        return self.twin.snapshot(tenant_id="t")


def _paise(m: Money | None) -> int:
    assert m is not None
    return m.amount_paise


def test_credit_bill_paid_in_instalments_counts_cost_once() -> None:
    led = _Ledger(budget=5_000_000)
    bill = led.money("EXPENSE_POSTED", "INPUTS", 1_000_000, "2025-07-05", settlement="PENDING")
    before = compute_season_margin(led.snap(), "s1")
    led.money("EXPENSE_POSTED", "INPUTS", 400_000, "2025-08-01", settles=bill)
    mid = season_cashflow(led.snap(), "s1")
    assert _paise(mid.payables_pending) == 600_000
    assert [(d.on.isoformat(), d.cash_costs_paise) for d in mid.days] == [("2025-08-01", 400_000)]
    led.money("EXPENSE_POSTED", "INPUTS", 600_000, "2025-11-01", settles=bill)
    after = compute_season_margin(led.snap(), "s1")
    flow = season_cashflow(led.snap(), "s1")
    assert _paise(flow.payables_pending) == 0 and "PAYABLES_OUTSTANDING" not in flow.gaps
    assert _paise(flow.operating_net) == -1_000_000
    assert after.cost_by_category == before.cost_by_category == {"INPUTS": 1_000_000}
    assert _paise(after.economic_net) == _paise(before.economic_net)  # paying is not a new cost
    spent = check_budget(led.snap(), "s1", Money(amount_paise=0))
    assert spent.spent_or_owed is not None and _paise(spent.spent_or_owed) == 1_000_000


def test_payment_rules_fail_closed() -> None:
    led = _Ledger()
    bill = led.money("EXPENSE_POSTED", "MACHINERY", 300_000, "2025-07-05", settlement="PENDING")
    paid = led.money("EXPENSE_POSTED", "INPUTS", 100_000, "2025-07-06")
    cases = [
        ("MACHINERY", 300_001, {"settles": bill}),  # above outstanding
        ("INPUTS", 100_000, {"settles": bill}),  # wrong category
        ("INPUTS", 100_000, {"settles": paid}),  # already settled, nothing owed
        ("MACHINERY", 100_000, {"settles": bill, "settlement": "PENDING"}),  # a payment is cash
        ("MACHINERY", 100_000, {"settles": "missing"}),
    ]
    for category, amount, extra in cases:
        with pytest.raises((EventRejected, ValueError)):
            led.money("EXPENSE_POSTED", category, amount, "2025-07-07", **extra)
    pay = led.money("EXPENSE_POSTED", "MACHINERY", 300_000, "2025-07-08", settles=bill)
    with pytest.raises(EventRejected, match="active payments"):
        led.add("EVENT_CORRECTED", {"target_event_id": bill})
    led.add("EVENT_CORRECTED", {"target_event_id": pay})  # undo payment first, then the bill
    led.add("EVENT_CORRECTED", {"target_event_id": bill})
    assert _paise(season_cashflow(led.snap(), "s1").payables_pending) == 0


def test_trader_pays_later_in_parts_and_quantity_stays_known() -> None:
    led = _Ledger()
    fees = [{"category": "MARKET_FEES", "amount_paise": 200_000}]
    sale = led.money(
        "SALE_POSTED",
        "CROP_SALE",
        8_000_000,
        "2025-11-20",
        settlement="PENDING",
        deductions=fees,
        quantity="40",
        quantity_unit="quintal",
    )
    unpaid = compute_season_margin(led.snap(), "s1")
    assert _paise(unpaid.receivables) == 8_000_000 and _paise(unpaid.cash_net) == 0
    led.money("SALE_POSTED", "CROP_SALE", 5_000_000, "2025-11-25", settles=sale)
    part = season_cashflow(led.snap(), "s1")
    assert _paise(part.receivables_pending) == 2_800_000
    assert _paise(part.operating_net) == 5_000_000
    with pytest.raises(EventRejected, match="outstanding"):
        led.money("SALE_POSTED", "CROP_SALE", 2_800_001, "2025-12-01", settles=sale)
    led.money("SALE_POSTED", "CROP_SALE", 2_800_000, "2025-12-01", settles=sale)
    done = compute_season_margin(led.snap(), "s1")
    assert _paise(done.cash_net) == 7_800_000 and _paise(done.receivables) == 0
    assert _paise(done.economic_net) == _paise(unpaid.economic_net)
    assert "RECEIVABLES_OUTSTANDING" not in done.gaps
    assert done.sold_kg == Decimal("4000")


def test_sanctioned_subsidy_counts_only_when_received() -> None:
    led = _Ledger()
    grant = led.money("SALE_POSTED", "SUBSIDY", 600_000, "2025-07-15", settlement="PENDING")
    assert _paise(compute_season_margin(led.snap(), "s1").cash_net) == 0
    led.money("SALE_POSTED", "SUBSIDY", 250_000, "2025-09-01", settles=grant)
    m = compute_season_margin(led.snap(), "s1")
    assert _paise(m.cash_net) == 250_000 and _paise(m.subsidy_not_received) == 350_000


def _intake(kind: str, payload: dict[str, object], at: datetime = NOW) -> None:
    check_intake(kind, payload, at, NOW)


def _code(kind: str, payload: dict[str, object], at: datetime = NOW) -> str:
    with pytest.raises(IntakeRejected) as err:
        _intake(kind, payload, at)
    return err.value.code


def test_dates_are_india_calendar_days_and_never_future() -> None:
    money = {"amount_paise": 100, "occurred_on": "2025-07-10"}
    _intake("EXPENSE_POSTED", money)
    _intake("EXPENSE_POSTED", money, NOW + timedelta(minutes=4))  # phone clock slightly fast
    assert _code("EXPENSE_POSTED", money, NOW + timedelta(minutes=6)) == "FUTURE_EFFECTIVE_AT"
    late = datetime(2025, 7, 9, 19, 0, tzinfo=UTC)  # 00:30 IST on 10 July
    _intake("EXPENSE_POSTED", money, late)
    assert _code("EXPENSE_POSTED", money | {"occurred_on": "2025-07-09"}, late) == "DATE_MISMATCH"
    assert _code("EXPENSE_POSTED", money | {"occurred_on": "2027-01-01"}) == "DATE_MISMATCH"
    fullwidth = "".join(map(chr, (0xFF12, 0xFF10, 0xFF12, 0xFF15))) + "-07-10"
    for bad in ("10-07-2025", "2025-7-10", fullwidth, "౨౦౨౫-07-10", 20250710, "2025-02-30"):
        assert _code("SALE_POSTED", money | {"occurred_on": bad}) == "INVALID_DATE"
    assert _code("SEASON_CLOSED", {"closed_at": "2025-07-11"}) == "DATE_MISMATCH"
    _intake("SEASON_CLOSED", {"closed_at": "2025-07-10"})
    _intake("SEASON_STARTED", {"sowing_date": "2025-09-01"})  # registered before sowing
    assert _code("SEASON_STARTED", {"sowing_date": "2026-07-01"}) == "SOWING_TOO_FAR"


def test_typo_amounts_are_refused() -> None:
    ok = {"amount_paise": MAX_ENTRY_PAISE, "occurred_on": "2025-07-10"}
    _intake("EXPENSE_POSTED", ok)
    assert (
        _code("EXPENSE_POSTED", ok | {"amount_paise": MAX_ENTRY_PAISE + 1}) == "AMOUNT_IMPLAUSIBLE"
    )
    big_budget: dict[str, object] = {"planned_budget_paise": MAX_ENTRY_PAISE * 10}
    assert _code("SEASON_STARTED", big_budget) == "AMOUNT_IMPLAUSIBLE"


def test_double_tap_is_flagged_not_blocked() -> None:
    led = _Ledger()
    first = led.money("EXPENSE_POSTED", "LABOR_HIRED", 250_000, "2025-07-05")
    same = {
        "season_id": "s1",
        "amount_paise": 250_000,
        "category": "LABOR_HIRED",
        "occurred_on": "2025-07-05",
    }
    assert similar_posting(led.snap(), "EXPENSE_POSTED", same) == first
    assert similar_posting(led.snap(), "EXPENSE_POSTED", same, exclude=first) is None
    assert similar_posting(led.snap(), "EXPENSE_POSTED", same | {"amount_paise": 250_001}) is None
    led.add("EVENT_CORRECTED", {"target_event_id": first})
    assert similar_posting(led.snap(), "EXPENSE_POSTED", same) is None


def test_ap_land_units_are_exact() -> None:
    acre = normalize_quantity(Decimal("1"), "acre", source="manual").value
    assert normalize_quantity(Decimal("100"), "cent", source="manual").value == acre
    assert normalize_quantity(Decimal("40"), "gunta", source="manual").value == acre
    two_35 = normalize_quantity(Decimal("235"), "cent", source="manual").value
    assert two_35 == normalize_quantity(Decimal("2.35"), "acre", source="manual").value


def test_what_is_still_owed_per_bill_and_as_of_is_what_was_recorded() -> None:
    led = _Ledger()
    shop = led.money("EXPENSE_POSTED", "INPUTS", 1_000_000, "2025-07-05", settlement="PENDING")
    tractor = led.money("EXPENSE_POSTED", "MACHINERY", 300_000, "2025-07-06", settlement="PENDING")
    fees = [{"category": "MARKET_FEES", "amount_paise": 200_000}]
    trader = led.money(
        "SALE_POSTED", "CROP_SALE", 8_000_000, "2025-11-20", settlement="PENDING", deductions=fees
    )
    cut = led.twin.events[-1].available_at
    led.money("EXPENSE_POSTED", "INPUTS", 400_000, "2025-08-01", settles=shop)
    led.money("EXPENSE_POSTED", "MACHINERY", 300_000, "2025-08-02", settles=tractor)
    led.money("SALE_POSTED", "CROP_SALE", 5_000_000, "2025-11-25", settles=trader)
    # Fully paid bills drop out; a sale is owed net of the mandi fees.
    assert outstanding_paise(led.snap()) == {shop: 600_000, trader: 2_800_000}
    then = led.twin.snapshot(tenant_id="t", as_of=cut)
    assert outstanding_paise(then) == {shop: 1_000_000, tractor: 300_000, trader: 7_800_000}
    assert then.revision == 5 and led.snap().revision == 8
    before_season = led.twin.snapshot(tenant_id="t", as_of=led.twin.events[0].available_at)
    assert before_season.seasons == {} and before_season.ledger == {}
    led.add("EVENT_CORRECTED", {"target_event_id": led.twin.events[-1].event_id})
    assert outstanding_paise(led.snap())[trader] == 7_800_000  # undone payment reopens the debt
