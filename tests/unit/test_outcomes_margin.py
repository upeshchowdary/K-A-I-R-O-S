"""F07 acceptance tests (P04 scope): F07-T01 actual margin, F07-T02 savings, F07-T03 ledger hygiene."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from farmmargin.core.units import normalize_quantity
from farmmargin.domain.farm import EventRejected, FarmDigitalTwin, FarmEventInput
from farmmargin.domain.outcomes import (
    AccountingPolicy,
    ActualPurchase,
    AttributionBook,
    DoubleAttribution,
    DraftField,
    DraftNotConfirmed,
    PriceBaseline,
    ReceiptDraft,
    compute_season_margin,
    measure_price_savings,
)

pytestmark = pytest.mark.unit
T0 = datetime(2025, 7, 1, 6, 0, tzinfo=UTC)
DOC_A = "a" * 64
DOC_B = "b" * 64
_seq = iter(range(1, 10_000))


def _cmd(
    kind: str, payload: dict[str, Any], *, quality: str = "REPORTED", **kw: Any
) -> FarmEventInput:
    n = next(_seq)
    eid = kw.pop("event_id", f"ev-{n}")
    return FarmEventInput(
        event_id=eid,
        tenant_id="t-1",
        farm_id="farm-1",
        actor_id="farmer-1",
        kind=kind,  # type: ignore[arg-type]
        effective_at=T0 + timedelta(days=n % 90),
        recorded_at=T0 + timedelta(days=n % 90),
        available_at=T0 + timedelta(days=n % 90),
        source="farmer_app",
        quality=quality,  # type: ignore[arg-type]
        idempotency_key=kw.pop("key", f"ik-{eid}"),
        payload=payload,
        **kw,
    )


def _twin(*, needs_review: bool = False) -> FarmDigitalTwin:
    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
    geom: dict[str, Any] = {"field_id": "f1", "manual_area": "2", "manual_unit": "acre"}
    if needs_review:  # ~1.18 ha polygon vs 2 acre (0.81 ha) manual -> mismatch flagged
        geom["polygon_geojson"] = {
            "type": "Polygon",
            "coordinates": [
                [[80.0, 16.0], [80.001, 16.0], [80.001, 16.001], [80.0, 16.001], [80.0, 16.0]]
            ],
        }
    twin.append(_cmd("FIELD_GEOMETRY_VERSIONED", geom, expected_revision=0))
    twin.append(
        _cmd(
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
            expected_revision=1,
        )
    )
    return twin


def _post(twin: FarmDigitalTwin, kind: str, category: str, amount: int, **extra: Any) -> str:
    quality = extra.pop("quality", "REPORTED")
    key = extra.pop("key", None)
    payload = {
        "season_id": "s1",
        "amount_paise": amount,
        "category": category,
        "occurred_on": "2025-08-01",
        **extra,
    }
    ev, _ = twin.append(_cmd(kind, payload, quality=quality, **({"key": key} if key else {})))
    return ev.event_id


def _close_and_harvest(twin: FarmDigitalTwin, harvested: str = "2500") -> None:
    twin.append(
        _cmd(
            "OUTCOME_VERIFIED",
            {"season_id": "s1", "harvested_quantity": harvested, "harvested_unit": "kg"},
            quality="VERIFIED",
        )
    )
    twin.append(
        _cmd(
            "SEASON_CLOSED",
            {"season_id": "s1", "closed_at": "2025-11-30"},
            expected_revision=twin.current_revision,
        )
    )


def _spec_season(twin: FarmDigitalTwin, *, transport_as_deduction: bool) -> None:
    if transport_as_deduction:
        _post(
            twin,
            "SALE_POSTED",
            "CROP_SALE",
            8_000_000,
            quantity="2500",
            quantity_unit="kg",
            deductions=[{"category": "TRANSPORT", "amount_paise": 600_000}],
        )
    else:
        _post(twin, "SALE_POSTED", "CROP_SALE", 8_000_000, quantity="2500", quantity_unit="kg")
        _post(twin, "EXPENSE_POSTED", "TRANSPORT", 600_000)
    _post(twin, "EXPENSE_POSTED", "INPUTS", 2_000_000)
    _post(twin, "EXPENSE_POSTED", "LABOR_HIRED", 1_000_000)
    _post(twin, "EXPENSE_POSTED", "IRRIGATION", 500_000)
    _post(twin, "EXPENSE_POSTED", "INTEREST", 400_000)
    _post(twin, "SALE_POSTED", "SUBSIDY", 1_000_000, settlement="PENDING")  # sanctioned only
    _post(twin, "SALE_POSTED", "LOAN_DISBURSEMENT", 5_000_000)  # financing, not revenue
    _post(twin, "EXPENSE_POSTED", "LOAN_PRINCIPAL_REPAYMENT", 2_000_000)  # financing, not cost


@pytest.mark.parametrize("transport_as_deduction", [False, True])
def test_f07_t01_spec_net_35000_exclusions_and_reversal(transport_as_deduction: bool) -> None:
    twin = _twin()
    _spec_season(twin, transport_as_deduction=transport_as_deduction)
    _close_and_harvest(twin)
    m = compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1")
    expected_net = 3_500_000  # ₹35,000 = 80,000 - (20,000+10,000+5,000+6,000+4,000)
    assert m.cash_net.amount_paise == expected_net
    assert m.subsidy_not_received.amount_paise == 1_000_000
    assert m.financing_in.amount_paise == 5_000_000 and m.financing_out.amount_paise == 2_000_000
    assert m.cost_by_category["TRANSPORT"] == 600_000  # counted once either way
    assert m.completeness == "COMPLETE" and m.gaps == ()
    assert m.cash_net_per_ha is not None and m.area_ha == Decimal("0.80937128448")

    # Reversal of a ₹1,000 cost increases net by exactly ₹1,000.
    cost = _post(twin, "EXPENSE_POSTED", "OTHER_CASH_COST", 100_000)
    before = compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1").cash_net.amount_paise
    twin.append(_cmd("EVENT_CORRECTED", {"target_event_id": cost}))
    after = compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1").cash_net.amount_paise
    assert after - before == 100_000 and after == expected_net


def test_f07_t01_economic_basis_and_area_withheld_when_under_review() -> None:
    twin = _twin(needs_review=True)
    _post(twin, "SALE_POSTED", "CROP_SALE", 1_000_000, quantity="10", quantity_unit="quintal")
    _post(
        twin,
        "SALE_POSTED",
        "CROP_SALE",
        300_000,
        settlement="PENDING",
        quantity="300",
        quantity_unit="kg",
    )
    _post(twin, "EXPENSE_POSTED", "INPUTS", 200_000)
    _post(twin, "EXPENSE_POSTED", "LABOR_HIRED", 50_000, settlement="PENDING")
    _post(twin, "EXPENSE_POSTED", "UNPAID_FAMILY_LABOR", 150_000)
    snap = twin.snapshot(tenant_id="t-1")
    m = compute_season_margin(snap, "s1")
    assert m.cash_net.amount_paise == 800_000
    assert m.economic_net.amount_paise == 1_300_000 - 250_000 - 150_000
    no_noncash = AccountingPolicy(include_noncash_costs=False)
    assert compute_season_margin(snap, "s1", no_noncash).economic_net.amount_paise == 1_050_000
    assert m.cash_net_per_ha is None and m.area_note is not None
    assert {
        "SEASON_OPEN",
        "NO_VERIFIED_HARVEST",
        "RECEIVABLES_OUTSTANDING",
        "PAYABLES_OUTSTANDING",
    } <= set(m.gaps)
    assert m.sold_kg == Decimal("1300") and m.completeness == "INCOMPLETE"


def test_f07_t02_direct_vs_estimated_savings_no_double_attribution() -> None:
    qty = normalize_quantity(Decimal("50"), "kg", source="manual")
    actual = ActualPurchase(
        ledger_event_id="ev-urea",
        product_id="urea-46n",
        quantity=qty,
        delivered_total_paise=480_000,
        purchased_on=date(2025, 7, 10),
        quality_grade="IS-standard",
        terms="cash-on-delivery",
    )
    real = PriceBaseline(
        baseline_id="q-dealer-2",
        kind="REAL_QUOTE",
        product_id="urea-46n",
        quantity=qty,
        delivered_total_paise=500_000,
        quoted_on=date(2025, 7, 8),
        quality_grade="IS-standard",
        terms="cash-on-delivery",
        evidence_ref="doc:quote-2",
    )
    measured = measure_price_savings(actual, real)
    assert measured.kind == "MEASURED" and measured.amount is not None
    assert measured.amount.amount_paise == 20_000  # ₹200

    modeled = measure_price_savings(actual, real.model_copy(update={"kind": "MODELED"}))
    assert modeled.kind == "ESTIMATED" and "MODELED_BASELINE" in modeled.reasons

    other_qty = real.model_copy(update={"quantity": normalize_quantity(Decimal("45"), "kg")})
    nc = measure_price_savings(actual, other_qty)
    assert nc.kind == "NOT_COMPARABLE" and nc.amount is None

    worse = measure_price_savings(
        actual, real.model_copy(update={"delivered_total_paise": 450_000})
    )
    assert worse.amount is not None and worse.amount.amount_paise == -30_000  # negative shown

    book = AttributionBook()
    book.claim("decision-A", measured)
    book.claim("decision-A", measured)  # idempotent
    with pytest.raises(DoubleAttribution):
        book.claim("decision-B", measured)
    assert book.total("decision-A", "MEASURED").amount_paise == 20_000
    assert book.total("decision-B", "MEASURED").amount_paise == 0


def test_f07_t03_duplicates_drafts_refunds_and_incomplete_flags() -> None:
    twin = _twin()
    first = _post(twin, "EXPENSE_POSTED", "INPUTS", 300_000, document_sha256=DOC_A, line_ref="1")
    _post(twin, "EXPENSE_POSTED", "TRANSPORT", 20_000, document_sha256=DOC_A, line_ref="2")
    with pytest.raises(EventRejected, match="already posted"):  # same receipt line, new key
        _post(twin, "EXPENSE_POSTED", "INPUTS", 300_000, document_sha256=DOC_A, line_ref="1")
    _post(
        twin, "EXPENSE_POSTED", "INPUTS", 500_000, counterparty_id="dealer-7", invoice_ref="INV-9"
    )
    with pytest.raises(EventRejected, match="already posted"):
        _post(
            twin,
            "EXPENSE_POSTED",
            "INPUTS",
            500_000,
            counterparty_id="dealer-7",
            invoice_ref="INV-9",
        )
    # Legitimate similar purchase without shared evidence is allowed.
    _post(twin, "EXPENSE_POSTED", "INPUTS", 300_000)

    # Outcome callback delivered twice posts once; a different second outcome is rejected.
    out = _cmd(
        "OUTCOME_VERIFIED",
        {"season_id": "s1", "harvested_quantity": "25", "harvested_unit": "quintal"},
        quality="VERIFIED",
    )
    assert twin.append(out)[1] and not twin.append(out)[1]
    with pytest.raises(EventRejected, match="already has a verified outcome"):
        twin.append(
            _cmd(
                "OUTCOME_VERIFIED",
                {"season_id": "s1", "harvested_quantity": "30", "harvested_unit": "quintal"},
                quality="VERIFIED",
            )
        )
    with pytest.raises(EventRejected):  # unverified outcome cannot claim verification
        twin.append(
            _cmd(
                "OUTCOME_VERIFIED",
                {"season_id": "s1", "harvested_quantity": "30", "harvested_unit": "kg"},
            )
        )
    with pytest.raises(EventRejected):  # estimates never post as actuals
        _post(twin, "EXPENSE_POSTED", "INPUTS", 1_000, quality="ESTIMATED")

    # Partial refunds reconcile exactly and can never exceed the original.
    before = compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1").cash_net.amount_paise
    refund = _post(
        twin, "EXPENSE_POSTED", "INPUTS", 120_000, refund_of=first, document_sha256=DOC_B
    )
    with pytest.raises(EventRejected, match="exceeds remaining"):
        _post(twin, "EXPENSE_POSTED", "INPUTS", 180_001, refund_of=first)
    with pytest.raises(EventRejected, match="active refunds"):
        twin.append(_cmd("EVENT_CORRECTED", {"target_event_id": first}))
    m = compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1")
    assert m.cash_net.amount_paise - before == 120_000 and m.refunds.amount_paise == 120_000
    twin.append(_cmd("EVENT_CORRECTED", {"target_event_id": refund}))
    twin.append(_cmd("EVENT_CORRECTED", {"target_event_id": first}))
    m2 = compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1")
    assert m2.cash_net.amount_paise == before + 300_000
    assert "NO_CROP_SALES" in m2.gaps and m2.completeness == "INCOMPLETE"

    # Partial sale is never full-season profit.
    _post(twin, "SALE_POSTED", "CROP_SALE", 2_000_000, quantity="1000", quantity_unit="kg")
    assert "PARTIAL_SALE" in compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1").gaps

    # Replay from evidence reproduces the identical state and margin.
    snap, rebuilt = twin.snapshot(tenant_id="t-1"), twin.rebuild(tenant_id="t-1")
    assert snap.state_sha256 == rebuilt.state_sha256
    assert compute_season_margin(snap, "s1") == compute_season_margin(rebuilt, "s1")


def test_f07_t03_unconfirmed_ocr_draft_never_posts() -> None:
    draft = ReceiptDraft(
        draft_id="d1",
        document_sha256=DOC_A,
        fields={
            "season_id": DraftField(value="s1", confidence="HIGH", confirmed=True),
            "amount_paise": DraftField(value=300_000, confidence="LOW"),
            "category": DraftField(value="INPUTS", confidence="HIGH", confirmed=True),
            "occurred_on": DraftField(value="2025-08-01", confidence="HIGH", confirmed=True),
        },
    )
    with pytest.raises(DraftNotConfirmed, match="amount_paise"):
        draft.posting_payload(confirmed_by="farmer-1")
    ok = draft.model_copy(
        update={
            "fields": {
                **draft.fields,
                "amount_paise": DraftField(value=300_000, confidence="LOW", confirmed=True),
            }
        }
    )
    twin = _twin()
    twin.append(_cmd("EXPENSE_POSTED", ok.posting_payload(confirmed_by="farmer-1")))
    assert twin.snapshot(tenant_id="t-1").totals.cash_outflows_settled == 300_000


@settings(max_examples=40, deadline=None)
@given(
    costs=st.lists(st.integers(min_value=1, max_value=10**9), min_size=1, max_size=8),
    sales=st.lists(st.integers(min_value=1, max_value=10**9), min_size=0, max_size=4),
    reverse_idx=st.integers(min_value=0, max_value=7),
)
def test_property_cash_net_identity_and_exact_reversal(
    costs: list[int], sales: list[int], reverse_idx: int
) -> None:
    twin = _twin()
    ids = [_post(twin, "EXPENSE_POSTED", "INPUTS", c) for c in costs]
    for s in sales:
        _post(twin, "SALE_POSTED", "CROP_SALE", s)
    m = compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1")
    assert m.cash_net.amount_paise == sum(sales) - sum(costs)
    target = reverse_idx % len(ids)
    twin.append(_cmd("EVENT_CORRECTED", {"target_event_id": ids[target]}))
    m2 = compute_season_margin(twin.snapshot(tenant_id="t-1"), "s1")
    assert m2.cash_net.amount_paise - m.cash_net.amount_paise == costs[target]


def test_f07_as_of_view_never_counts_a_refund_before_its_original() -> None:
    twin = _twin()
    orig = _post(twin, "EXPENSE_POSTED", "INPUTS", 300_000)
    target_avail = next(e for e in twin.events if e.event_id == orig).available_at
    refund_cmd = _cmd(
        "EXPENSE_POSTED",
        {
            "season_id": "s1",
            "amount_paise": 100_000,
            "category": "INPUTS",
            "occurred_on": "2025-08-02",
            "refund_of": orig,
        },
    )
    early = target_avail - timedelta(days=1)  # back-dated refund availability
    twin.append(
        refund_cmd.model_copy(
            update={"available_at": early, "recorded_at": early, "effective_at": early}
        )
    )
    view = twin.snapshot(tenant_id="t-1", as_of=early)
    assert view.totals.cash_outflows_settled == 0 and view.totals.refunds == 0
    assert twin.snapshot(tenant_id="t-1").totals.cash_outflows_settled == 200_000
