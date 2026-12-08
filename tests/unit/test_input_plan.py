"""F03 need inputs: reviewed plans and stock counts. Every product, plan and farm is SYNTHETIC."""

from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from pydantic import ValidationError
from test_purchase_check import (  # type: ignore[import-not-found]
    NOW,
    UREA_GTIN,
    _catalog,
    _labels,
)

from farmmargin.application.input_plan import (
    STOCK_COUNT_MAX_AGE,
    ApprovedPlan,
    NeedEvidence,
    PlanProposalIn,
    PlanRejected,
    StockCountIn,
    assess_farm_need,
    build_count,
    build_plan,
)
from farmmargin.application.purchase_check import PurchaseFacts, run_check
from farmmargin.core.contracts import canonical_json
from farmmargin.core.units import normalize_quantity
from farmmargin.domain.farm import FarmDigitalTwin, FarmEventInput

pytestmark = pytest.mark.unit


def _snap(close_s2: bool = False) -> Any:
    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
    n = 0

    def add(kind: str, payload: dict[str, Any]) -> None:
        nonlocal n
        n += 1
        at = NOW - timedelta(days=40 - n)
        twin.append(
            FarmEventInput(
                event_id=f"ev-{n}",
                tenant_id="t-1",
                farm_id="farm-1",
                actor_id="farmer-1",
                kind=kind,  # type: ignore[arg-type]
                effective_at=at,
                recorded_at=at,
                available_at=at,
                source="farmer_app",
                quality="REPORTED",
                idempotency_key=f"ik-{n}",
                payload=payload,
                expected_revision=twin.current_revision,
            )
        )

    for field, sid in (("f1", "s1"), ("f2", "s2")):
        add(
            "FIELD_GEOMETRY_VERSIONED",
            {"field_id": field, "manual_area": "2", "manual_unit": "acre"},
        )
        add(
            "SEASON_STARTED",
            dict(
                season_id=sid,
                field_id=field,
                crop_id="paddy-common",
                region_id="IN-AP",
                season="KHARIF",
                sowing_date="2026-06-15",
                geometry_version=1,
            ),
        )
    if close_s2:
        add(
            "SEASON_CLOSED",
            {"season_id": "s2", "closed_at": (NOW - timedelta(days=2)).date().isoformat()},
        )
    return twin.snapshot(tenant_id="t-1")


def _proposal(lines: list[tuple[str, str, str]]) -> PlanProposalIn:
    doc = dict(lines=[dict(product_id=p, quantity=dict(value=v, unit=u)) for p, v, u in lines])
    return PlanProposalIn.model_validate_json(canonical_json(doc))


def _plan(season: str, lines: list[tuple[str, str, str]], snap: Any = None) -> ApprovedPlan | None:
    doc = build_plan(_proposal(lines), snap or _snap(), season, _catalog())
    return ApprovedPlan(season_id=season, revision=2, document=doc)


def _count(
    on_hand: str,
    on_order: str = "0",
    applied: dict[str, str] | None = None,
    age: timedelta = timedelta(0),
) -> Any:
    doc: dict[str, Any] = dict(
        product_id="syn-urea",
        on_hand=dict(value=on_hand, unit="kg"),
        on_order=dict(value=on_order, unit="kg"),
        applied=[
            dict(season_id=s, quantity=dict(value=v, unit="kg")) for s, v in (applied or {}).items()
        ],
    )
    stated = StockCountIn.model_validate_json(canonical_json(doc))
    return build_count(stated, _snap(), _catalog(), "count-1", NOW - age)


def _kg(v: str) -> Any:
    return normalize_quantity(Decimal(v), "kg", source="manual")


def _need(ev: NeedEvidence, kg: str = "45") -> Any:
    return assess_farm_need("syn-urea", _kg(kg), ev, NOW)


def test_plan_is_pinned_to_the_season_area_and_catalog_units() -> None:
    doc = build_plan(_proposal([("syn-urea", "90", "kg")]), _snap(), "s1", _catalog())
    assert doc.crop_id == "paddy-common" and str(doc.area_ha).startswith("0.80937")
    assert doc.lines[0].quantity.unit == "kg" and doc.lines[0].quantity.value == 90
    assert build_plan(_proposal([]), _snap(), "s2", _catalog()).lines == ()  # no inputs: explicit
    for lines, code in (
        ([("syn-unknown", "1", "kg")], "UNKNOWN_PRODUCT"),
        ([("syn-urea", "90", "L")], "UNIT_MISMATCH"),  # urea is sold by weight
        ([("syn-urea", "0", "kg")], "ZERO_LINE"),
        ([("syn-urea", "100001", "kg")], "QUANTITY_TOO_LARGE"),
    ):
        with pytest.raises(PlanRejected) as bad:
            build_plan(_proposal(lines), _snap(), "s1", _catalog())
        assert bad.value.code == code
    with pytest.raises(PlanRejected) as closed:
        build_plan(_proposal([]), _snap(close_s2=True), "s2", _catalog())
    assert closed.value.code == "SEASON_CLOSED"
    with pytest.raises(ValidationError):
        _proposal([("syn-urea", "45", "kg"), ("syn-urea", "45", "kg")])


def test_need_is_the_shared_shed_against_every_active_seasons_plan() -> None:
    plans = {
        "s1": _plan("s1", [("syn-urea", "90", "kg")]),
        "s2": _plan("s2", [("syn-urea", "45", "kg")]),
    }
    # 135 planned, 20 already applied on s1, 45 in the shed, 25 on order: 45 more needed.
    ev = NeedEvidence(plans=plans, count=_count("45", "25", {"s1": "20", "s2": "0"}))
    need = _need(ev, "45")
    assert need.status == "KNOWN" and need.additional_need == 45 and need.flag == "WITHIN_NEED"
    assert _need(ev, "90").flag == "EXCEEDS_NEED"
    # Over-applied on one season never lends need to another.
    over = NeedEvidence(plans=plans, count=_count("0", "0", {"s1": "120", "s2": "0"}))
    assert _need(over).additional_need == 45
    covered = NeedEvidence(plans=plans, count=_count("135", "0", {"s1": "0", "s2": "0"}))
    assert _need(covered).flag == "UNNECESSARY_PURCHASE"


def test_missing_or_doubtful_evidence_is_unknown_never_zero() -> None:
    p1 = _plan("s1", [("syn-urea", "90", "kg")])
    s2 = _plan("s2", [])
    one = {"s1": p1, "s2": s2}
    assert _need(NeedEvidence(plans={"s1": p1, "s2": None}, count=None)).reasons == (
        "NO_APPROVED_PLAN:s2",
    )
    assert _need(NeedEvidence(plans={}, count=None)).reasons == ("NO_ACTIVE_SEASON",)
    assert _need(NeedEvidence(plans=one, count=None)).reasons == ("INVENTORY_NOT_RECORDED",)
    stale = _count("0", applied={"s1": "0"}, age=STOCK_COUNT_MAX_AGE + timedelta(minutes=1))
    assert _need(NeedEvidence(plans=one, count=stale)).reasons == ("STOCK_COUNT_STALE",)
    fresh = _count("0", applied={"s1": "0"})
    after = NeedEvidence(plans=one, count=fresh, checks_since_count=("chk-9",))
    assert _need(after).reasons == ("RECOUNT_AFTER_CHECK:chk-9",)  # it may have been bought
    no_applied = _count("0")
    assert _need(NeedEvidence(plans=one, count=no_applied)).reasons == (
        "APPLICATIONS_NOT_RECORDED:s1",
    )
    # s2's plan has no urea, so its applied total is not asked for.
    assert _need(NeedEvidence(plans=one, count=fresh)).status == "KNOWN"


def test_unplanned_product_asks_for_review_and_counts_check_units() -> None:
    plans = {"s1": _plan("s1", []), "s2": _plan("s2", [])}
    need = _need(NeedEvidence(plans=plans, count=None))
    assert need.status == "KNOWN" and need.flag == "EXCEEDS_NEED"
    assert need.reasons == ("NOT_IN_APPROVED_PLANS",)
    with pytest.raises(PlanRejected) as litres:
        doc: dict[str, Any] = dict(
            product_id="syn-urea",
            on_hand=dict(value="5", unit="L"),
            on_order=dict(value="0", unit="kg"),
        )
        build_count(
            StockCountIn.model_validate_json(canonical_json(doc)), _snap(), _catalog(), "c", NOW
        )
    assert litres.value.code == "UNIT_MISMATCH"
    with pytest.raises(PlanRejected) as closed:
        doc2: dict[str, Any] = dict(
            product_id="syn-urea",
            on_hand=dict(value="5", unit="kg"),
            on_order=dict(value="0", unit="kg"),
            applied=[dict(season_id="s2", quantity=dict(value="1", unit="kg"))],
        )
        build_count(
            StockCountIn.model_validate_json(canonical_json(doc2)),
            _snap(close_s2=True),
            _catalog(),
            "c",
            NOW,
        )
    assert closed.value.code == "SEASON_CLOSED"


def test_purchase_check_with_a_reviewed_plan_and_fresh_count() -> None:
    plans = {"s1": _plan("s1", [("syn-urea", "90", "kg")]), "s2": _plan("s2", [])}
    ev = NeedEvidence(plans=plans, count=_count("45", applied={"s1": "0"}))

    def run(count: int) -> Any:
        facts = PurchaseFacts.model_validate_json(
            canonical_json(
                dict(
                    product=dict(source="BARCODE_SCAN", gtin=UREA_GTIN),
                    pack=dict(value="45", unit="kg"),
                    pack_count=count,
                )
            )
        )
        return run_check(
            facts,
            _snap(),
            "s1",
            _catalog(),
            _labels(),
            NOW,
            budget_consented=False,
            need_evidence=ev,
        )

    ok = run(1)
    assert ok.need.flag == "WITHIN_NEED" and ok.decision.primary == "PASS_CHECKS"
    assert (
        ok.evidence.plan_revisions == ("s1@2", "s2@2") and ok.evidence.stock_count_id == "count-1"
    )
    extra = run(2)  # the dealer's second bag
    assert extra.decision.primary == "REVIEW_REQUIRED"  # proceed only after acknowledging it
    assert "need:REQUEST_EXCEEDS_ADDITIONAL_NEED" in extra.decision.reasons
