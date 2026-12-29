"""A long farm log replays quickly and to exactly the same state; odd farmer input fails closed."""

import time
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from pydantic import ValidationError

from farmmargin.api.v1.farms import EventIn
from farmmargin.application.farm_ledger import IntakeRejected, check_intake
from farmmargin.domain.farm import (
    ConsentGuard,
    EventRejected,
    FarmDigitalTwin,
    FarmEvent,
    FarmEventInput,
)

pytestmark = pytest.mark.unit
T0 = datetime(2026, 6, 1, tzinfo=UTC)
FIELD, SEASON = "field-1", "season-1"


class Log:
    def __init__(self) -> None:
        self.twin = FarmDigitalTwin(tenant_id="t", farm_id="f", farm_name="x")
        self.at = T0

    def add(self, kind: str, payload: dict[str, Any], revision: int | None = None) -> str:
        self.at += timedelta(minutes=1)
        event, _ = self.twin.append(
            FarmEventInput.model_validate(
                dict(
                    event_id=str(uuid4()), tenant_id="t", farm_id="f", actor_id="a", kind=kind,
                    effective_at=self.at, recorded_at=self.at, available_at=self.at,
                    source="farmer_api", quality="REPORTED", idempotency_key=str(uuid4()),
                    expected_revision=revision, payload=payload,
                )
            )
        )  # fmt: skip
        return event.event_id

    def money(self, kind: str, paise: int, category: str, **more: object) -> str:
        day = str(self.at.date())
        return self.add(
            kind,
            dict(season_id=SEASON, amount_paise=paise, category=category, occurred_on=day, **more),
        )


def a_season() -> Log:
    log = Log()
    log.add(
        "FIELD_GEOMETRY_VERSIONED",
        dict(field_id=FIELD, manual_area="2.5", manual_unit="acre"),
        0,
    )
    log.add(
        "SEASON_STARTED",
        dict(
            season_id=SEASON, field_id=FIELD, crop_id="paddy", region_id="IN-AP", season="KHARIF",
            sowing_date="2026-06-01", geometry_version=1,
        ),
        1,
    )  # fmt: skip
    return log


def restored(events: list[FarmEvent]) -> FarmDigitalTwin:
    return FarmDigitalTwin.restore(
        tenant_id="t", farm_id="f", farm_name="x", events=events, consent=ConsentGuard()
    )


def test_replay_gives_the_same_state_as_writing_did() -> None:
    log = a_season()
    credit = log.money("EXPENSE_POSTED", 900_000, "INPUTS", settlement="PENDING")
    log.money("EXPENSE_POSTED", 400_000, "INPUTS", settles=credit)
    wrong = log.money("EXPENSE_POSTED", 7, "TRANSPORT")
    log.add("EVENT_CORRECTED", dict(target_event_id=wrong))
    bill = log.money("EXPENSE_POSTED", 50_000, "INPUTS", counterparty_id="shop", invoice_ref="9")
    log.money("EXPENSE_POSTED", 10_000, "INPUTS", refund_of=bill)
    log.money(
        "SALE_POSTED", 2_000_000, "CROP_SALE", quantity="8.5", quantity_unit="quintal",
        deductions=[dict(category="MARKET_FEES", amount_paise=20_000)],
    )  # fmt: skip
    written = log.twin.snapshot(tenant_id="t")
    again = restored(list(log.twin.events))
    assert again.snapshot(tenant_id="t") == written
    assert again.rebuild(tenant_id="t").state_sha256 == written.state_sha256
    assert written.totals.cash_net_paise == 2_000_000 - 20_000 - 400_000 - 50_000 + 10_000

    half = log.twin.events[4].available_at
    assert again.snapshot(tenant_id="t", as_of=half).revision == 5
    assert again.snapshot(tenant_id="t", as_of=half).totals.cash_net_paise == -400_007


def test_a_restored_log_still_refuses_what_the_ledger_refuses() -> None:
    log = a_season()
    bill = log.money("EXPENSE_POSTED", 50_000, "INPUTS", counterparty_id="shop", invoice_ref="9")
    log.twin = restored(list(log.twin.events))
    with pytest.raises(EventRejected, match="already posted"):
        log.money("EXPENSE_POSTED", 50_000, "INPUTS", counterparty_id="shop", invoice_ref="9")
    with pytest.raises(EventRejected, match="Refund exceeds"):
        log.money("EXPENSE_POSTED", 50_001, "INPUTS", refund_of=bill)
    swapped = list(log.twin.events)
    swapped[0], swapped[1] = swapped[1], swapped[0]
    with pytest.raises(EventRejected):
        restored(swapped)


def test_replay_time_grows_with_the_log_not_with_its_square() -> None:
    log = a_season()
    for n in range(800):
        log.money("EXPENSE_POSTED", 100 + n, "INPUTS")
    events = list(log.twin.events)

    def cost(count: int) -> float:
        best = float("inf")
        for _ in range(3):
            start = time.process_time()
            restored(events[:count])
            best = min(best, time.process_time() - start)
        return max(best, 1 / 64)  # one tick of the Windows clock

    assert cost(802) < 12 * cost(202)  # four times the entries; the square would be sixteen times


def body(**change: object) -> dict[str, object]:
    return {
        "consent_id": str(uuid4()), "kind": "EXPENSE_POSTED",
        "effective_at": "2026-06-01T00:00:00+05:30", "payload": {"category": "INPUTS"}, **change,
    }  # fmt: skip


def test_an_ordinary_event_is_taken() -> None:
    assert EventIn.model_validate(body(payload={"note": "ఎరువు 50 kg"})).kind == "EXPENSE_POSTED"


@pytest.mark.parametrize(
    "change",
    [
        {"payload": {"category": "IN\x00PUTS"}},
        {"payload": {"a": ["ok", {"b\x00": 1}]}},
        {"payload": {"category": "\ud800"}},
        {"expected_revision": 10**30},
        {"effective_at": "0001-01-01T00:00:00+05:30"},
        {"effective_at": "9999-12-31T23:59:59-05:30"},
    ],
)
def test_what_the_store_cannot_hold_is_refused_at_the_door(change: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        EventIn.model_validate(body(**change))


@pytest.mark.parametrize("day", ["0026-06-01", "1999-12-31"])
def test_a_mistyped_year_is_refused(day: str) -> None:
    at = datetime.combine(date.fromisoformat(day), datetime.min.time(), tzinfo=UTC)
    with pytest.raises(IntakeRejected) as refused:
        check_intake("EXPENSE_POSTED", {"amount_paise": 5, "occurred_on": day}, at, T0)
    assert refused.value.code == "INVALID_DATE"


def test_an_old_orchard_may_start_a_season_but_a_typo_may_not() -> None:
    check_intake("SEASON_STARTED", {"sowing_date": "1985-07-01"}, T0, T0)
    with pytest.raises(IntakeRejected):
        check_intake("SEASON_STARTED", {"sowing_date": "0026-07-01"}, T0, T0)
