"""F01 persisted-log replay and farmer-route consent scope (synthetic fixtures only)."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from farmmargin.application.farm_ledger import TargetNotFound, canonical_uuid, write_scope
from farmmargin.domain.farm import ConsentGuard, EventRejected, FarmDigitalTwin, FarmEventInput
from farmmargin.domain.farm.events import ConsentRevokedError, FarmEvent, TenantIsolationError
from farmmargin.domain.outcomes import season_cashflow

pytestmark = pytest.mark.unit
T0 = datetime(2025, 7, 1, 6, 0, tzinfo=UTC)


def _log() -> FarmDigitalTwin:
    twin = FarmDigitalTwin(tenant_id="t", farm_id="f", farm_name="F")
    rows: list[tuple[str, dict[str, Any], bool]] = [
        (
            "FIELD_GEOMETRY_VERSIONED",
            {"field_id": "f1", "manual_area": "2", "manual_unit": "acre"},
            True,
        ),
        (
            "SEASON_STARTED",
            {
                "season_id": "s1",
                "field_id": "f1",
                "crop_id": "paddy-common",
                "region_id": "IN-AP",
                "season": "KHARIF",
                "sowing_date": "2025-07-01",
                "geometry_version": 1,
            },
            True,
        ),
        (
            "EXPENSE_POSTED",
            {
                "season_id": "s1",
                "amount_paise": 300_000,
                "category": "INPUTS",
                "occurred_on": "2025-07-05",
            },
            False,
        ),
        (
            "SALE_POSTED",
            {
                "season_id": "s1",
                "amount_paise": 900_000,
                "category": "CROP_SALE",
                "occurred_on": "2025-11-05",
            },
            False,
        ),
    ]
    for n, (kind, payload, edit) in enumerate(rows, start=1):
        at = T0 + timedelta(days=n)
        twin.append(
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
                expected_revision=twin.current_revision if edit else None,
                payload=payload,
            )
        )
    return twin


def _restore(events: list[FarmEvent], guard: ConsentGuard | None = None) -> FarmDigitalTwin:
    return FarmDigitalTwin.restore(
        tenant_id="t",
        farm_id="f",
        farm_name="F",
        events=events,
        consent=guard or ConsentGuard(granted_purposes=frozenset()),
    )


def test_restore_replays_to_identical_state_and_money() -> None:
    src = _log()
    back = _restore(list(src.events))
    assert back.snapshot(tenant_id="t").state_sha256 == src.snapshot(tenant_id="t").state_sha256
    a = season_cashflow(src.snapshot(tenant_id="t"), "s1")
    assert season_cashflow(back.snapshot(tenant_id="t"), "s1") == a
    assert back.find_by_idempotency("k3") == src.events[2]


def test_restore_fails_closed_on_gap_reorder_or_tamper() -> None:
    events = list(_log().events)
    with pytest.raises(EventRejected):
        _restore([events[0], events[2], events[3]])  # gap
    with pytest.raises(EventRejected):
        _restore([events[1], events[0], *events[2:]])  # reordered
    bad = events[2].model_copy(update={"sequence": 2})
    with pytest.raises(EventRejected):
        _restore([events[0], bad])  # state edit without its precondition
    with pytest.raises(TenantIsolationError):
        # restore never replays events from another tenant's log
        FarmDigitalTwin.restore(
            tenant_id="other", farm_id="f", farm_name="F", events=events, consent=ConsentGuard()
        )


def test_restored_consent_governs_only_new_appends() -> None:
    twin = _restore(list(_log().events), ConsentGuard(granted_purposes=frozenset()))
    at = T0 + timedelta(days=30)
    with pytest.raises(ConsentRevokedError):
        twin.append(
            FarmEventInput(
                event_id="e9",
                tenant_id="t",
                farm_id="f",
                actor_id="m",
                kind="EXPENSE_POSTED",
                effective_at=at,
                recorded_at=at,
                available_at=at,
                source="farmer_api",
                quality="REPORTED",
                idempotency_key="k9",
                payload={
                    "season_id": "s1",
                    "amount_paise": 1,
                    "category": "INPUTS",
                    "occurred_on": "2025-07-30",
                },
            )
        )
    assert twin.current_revision == 4


def test_write_scope_and_correction_inherits_target() -> None:
    log = _log().events
    assert write_scope("EXPENSE_POSTED", {}, log) == (frozenset({"margin_analysis"}), "expenses")
    assert write_scope("SEASON_STARTED", {}, log)[1] == "crop"
    assert write_scope("EVENT_CORRECTED", {"target_event_id": "e4"}, log)[1] == "sales"
    assert write_scope("EVENT_CORRECTED", {"target_event_id": "e1"}, log)[1] == "area"
    with pytest.raises(TargetNotFound):
        write_scope("EVENT_CORRECTED", {"target_event_id": "nope"}, log)


def test_canonical_uuid_is_exact() -> None:
    u = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e"
    assert canonical_uuid(u) == u
    for bad in (u.upper(), u.replace("-", ""), "{" + u + "}", 7, None, "s1"):
        assert canonical_uuid(bad) is None
