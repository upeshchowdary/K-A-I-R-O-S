"""F03 purchase check at the shop counter. Every product, label and farm here is SYNTHETIC."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from pydantic import ValidationError

from farmmargin.application.purchase_check import (
    CHECK_VALIDITY,
    PurchaseCheckOutcome,
    PurchaseCheckRejected,
    PurchaseFacts,
    run_check,
)
from farmmargin.core.contracts import canonical_json
from farmmargin.domain.farm import FarmDigitalTwin, FarmEventInput
from farmmargin.domain.procurement import (
    CatalogProduct,
    LabelRuleRegistry,
    LabelRuleVersion,
    ProductCatalog,
)

pytestmark = pytest.mark.unit
NOW = datetime(2026, 7, 20, 5, 0, tzinfo=UTC)  # 10:30 IST, 20 July
UREA_GTIN, CHLOR_GTIN = "8900000000029", "8900000000036"


def _pack(v: str, unit: str) -> dict[str, Any]:
    factor = {"kg": ("mass", "kg", v), "ml": ("volume", "L", str(int(v) / 1000))}[unit]
    return dict(
        original_value=v,
        original_unit=unit,
        value=factor[2],
        unit=factor[1],
        dimension=factor[0],
        source="observed",
        package_weight=None,
    )


def _catalog() -> ProductCatalog:
    reviewed = dict(status="APPROVED", reviewed_by="m-rev", reviewed_at="2026-07-01T00:00:00Z")
    urea = dict(
        product_id="syn-urea",
        brand="SynFert",
        name="Syn Urea 46",
        category="FERTILIZER",
        gtins=[UREA_GTIN],
        pack_sizes=[_pack("45", "kg")],
        **reviewed,
    )
    chlor = dict(
        product_id="syn-chlor",
        brand="SynCrop",
        name="Syn Chlor 20",
        category="PESTICIDE",
        formulation="EC",
        active_ingredients=[dict(name="synthetin", concentration="20", unit="PCT_W_V")],
        registration_no="CIR-SYN-0002",
        gtins=[CHLOR_GTIN],
        pack_sizes=[_pack("500", "ml")],
        **reviewed,
    )
    return ProductCatalog(
        [CatalogProduct.model_validate_json(canonical_json(p)) for p in (urea, chlor)]
    )


def _labels(review_days: int = 100) -> LabelRuleRegistry:
    doc = dict(
        registration_no="CIR-SYN-0002",
        label_version="L1",
        regulatory_status="REGISTERED",
        effective_from="2026-01-01",
        status="PUBLISHED",
        reviewed_by="m-rev",
        reviewed_at="2026-07-01T00:00:00Z",
        review_valid_until=(NOW + timedelta(days=review_days)).isoformat(),
        sources=[
            dict(
                url="https://ppqs.gov.in/syn-label",
                authority="CIB&RC",
                document_sha256="a" * 64,
                retrieved_at="2026-07-01T00:00:00Z",
            )
        ],
        uses=[
            dict(
                crop_id="paddy-common",
                targets=["stem_borer"],
                pre_harvest_interval_days=30,
                max_applications_per_season=2,
            )
        ],
    )
    return LabelRuleRegistry([LabelRuleVersion.model_validate_json(canonical_json(doc))])


def _snap(budget: int | None = 3_000_000, spent: int = 0, closed: bool = False) -> Any:
    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
    n = 0

    def add(kind: str, payload: dict[str, Any], edit: bool = True) -> None:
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
                expected_revision=twin.current_revision if edit else None,
            )
        )

    add("FIELD_GEOMETRY_VERSIONED", {"field_id": "f1", "manual_area": "2", "manual_unit": "acre"})
    season: dict[str, Any] = dict(
        season_id="s1",
        field_id="f1",
        crop_id="paddy-common",
        region_id="IN-AP",
        season="KHARIF",
        sowing_date="2026-06-15",
        geometry_version=1,
    )
    if budget is not None:
        season["planned_budget_paise"] = budget
    add("SEASON_STARTED", season)
    if spent:
        day = (NOW - timedelta(days=37)).date().isoformat()
        payload = dict(season_id="s1", amount_paise=spent, category="INPUTS", occurred_on=day)
        add("EXPENSE_POSTED", payload, edit=False)
    if closed:
        day = (NOW - timedelta(days=2)).date().isoformat()
        add("SEASON_CLOSED", {"season_id": "s1", "closed_at": day})
    return twin.snapshot(tenant_id="t-1")


def facts(**kw: Any) -> PurchaseFacts:
    doc: dict[str, Any] = (
        dict(
            product=dict(source="BARCODE_SCAN", gtin=UREA_GTIN),
            pack=dict(value="45", unit="kg"),
            pack_count=2,
        )
        | kw
    )
    return PurchaseFacts.model_validate_json(canonical_json(doc))


def check(f: PurchaseFacts, *, snap: Any = None, labels: Any = None, budget: bool = True) -> Any:
    return run_check(
        f,
        snap if snap is not None else _snap(),
        "s1",
        _catalog(),
        labels or _labels(),
        NOW,
        budget_consented=budget,
        need_evidence=None,
    )


def test_urea_at_the_listed_bag_is_checked_but_never_approved_without_a_plan() -> None:
    out = check(facts(quoted_total_paise=53_400, available_cash_paise=100_000, payment="CASH"))
    d = out.decision
    assert out.identity_status == "EXACT" and out.pack_listed is True
    assert out.label.verdict == "NOT_APPLICABLE"
    assert str(out.requested.value) == "90" and out.requested.unit == "kg"
    # No need evidence loaded: necessity is unknown, not zero.
    assert out.need.status == "UNKNOWN" and d.primary == "INSUFFICIENT_EVIDENCE"
    assert not d.approvable
    # Rs 534 for 90 kg; no comparable prices stored, so no verdict on the price.
    assert out.unit_cost_inr is not None and str(out.unit_cost_inr).startswith("5.9333")
    assert out.price.status == "INSUFFICIENT_EVIDENCE" and out.price.sample_size == 0
    assert "PRICE_ALERT" not in d.results
    assert out.budget.status == "WITHIN_BUDGET" and out.budget.cash_status == "COVERED"
    assert out.expires_at == NOW + CHECK_VALIDITY and out.evidence.crop_id == "paddy-common"
    assert out.evidence.farmer_reported == (
        "product",
        "pack",
        "pack_count",
        "quoted_total_paise",
        "available_cash_paise",
        "payment",
    )
    # Cash or credit not stated: the price is not judged against either.
    terms = check(facts(quoted_total_paise=53_400))
    assert terms.price is None and "price:PAYMENT_TERMS_NOT_STATED" in terms.not_assessed
    # The stored JSON reads back to the same answer.
    again = PurchaseCheckOutcome.model_validate_json(canonical_json(out.model_dump(mode="json")))
    assert again == out


def test_a_50_kg_bag_of_a_45_kg_product_asks_for_review() -> None:
    out = check(facts(pack=dict(value="50", unit="kg")))
    assert out.pack_listed is False
    assert "REVIEW_REQUIRED" in out.decision.results
    assert "pack:PACK_SIZE_NOT_IN_CATALOG" in out.decision.reasons


def test_pesticide_off_label_or_close_to_harvest_is_blocked() -> None:
    bottle = dict(
        product=dict(source="BARCODE_SCAN", gtin=CHLOR_GTIN),
        pack=dict(value="500", unit="ml"),
        pack_count=1,
    )
    wrong_pest = check(facts(**bottle, target_id="leaf_folder"))
    assert wrong_pest.pack_listed is True and wrong_pest.requested.unit == "L"
    assert wrong_pest.decision.primary == "BLOCKED_RESTRICTION"
    assert not wrong_pest.decision.approvable
    harvest = (NOW + timedelta(days=10)).date().isoformat()  # PHI is 30 days
    late = check(facts(**bottle, target_id="stem_borer", planned_harvest_date=harvest))
    assert "label:pre_harvest_interval:DENY:INSIDE_PRE_HARVEST_INTERVAL" in late.decision.reasons
    # Unstated application count is unknown, never "zero so far".
    open_count = check(facts(**bottle, target_id="stem_borer"))
    reasons = open_count.decision.reasons
    assert "label:application_count:UNKNOWN:APPLICATIONS_NOT_RECORDED" in reasons
    assert open_count.decision.primary == "INSUFFICIENT_EVIDENCE"
    maxed = check(facts(**bottle, target_id="stem_borer", applications_this_season=2))
    assert maxed.decision.primary == "BLOCKED_RESTRICTION"
    # The answer cannot outlive the label review behind it.
    short = check(facts(**bottle, target_id="stem_borer"), labels=_labels(review_days=1))
    assert short.expires_at == NOW + timedelta(days=1)
    assert short.evidence.label_version_sha256 is not None


def test_name_only_is_a_candidate_and_is_not_priced() -> None:
    out = check(
        facts(
            product=dict(source="MANUAL_ENTRY", name_text="syn urea 46"),
            quoted_total_paise=53_400,
        )
    )
    assert out.identity_status == "CANDIDATE" and out.product_id is None
    assert out.decision.primary == "UNKNOWN_IDENTITY" and out.pack_listed is None
    assert out.price is None and "price:IDENTITY_NOT_EXACT" in out.not_assessed
    assert out.budget is not None  # the money still counts against the season budget


def test_budget_needs_a_quote_and_expense_consent_and_never_blocks() -> None:
    assert check(facts()).not_assessed == ("price:NO_QUOTED_TOTAL", "budget:NO_QUOTED_TOTAL")
    no_consent = check(facts(quoted_total_paise=53_400), budget=False)
    assert no_consent.budget is None and "budget:NO_EXPENSE_CONSENT" in no_consent.not_assessed
    over = check(facts(quoted_total_paise=53_400), snap=_snap(budget=3_000_000, spent=2_990_000))
    assert over.budget.status == "OVER_BUDGET" and over.budget.cash_status == "UNKNOWN"
    assert "REVIEW_REQUIRED" in over.decision.results
    assert over.need.status == "UNKNOWN"  # a small budget never shrinks the agronomic need


def test_crop_comes_from_the_season_and_bad_facts_are_refused() -> None:
    with pytest.raises(ValidationError):
        facts(crop_id="cotton")  # the farmer cannot swap the crop the label is checked for
    with pytest.raises(ValidationError):
        facts(quoted_total_paise=1_000_000_001)  # above Rs 1 crore: a typo backstop
    with pytest.raises(ValidationError):
        facts(pack=dict(value="1", unit="bag"))  # bag weight is never guessed
    with pytest.raises(PurchaseCheckRejected) as closed:
        check(facts(), snap=_snap(closed=True))
    assert closed.value.code == "SEASON_CLOSED"
    yesterday = (NOW - timedelta(days=1)).date().isoformat()
    with pytest.raises(PurchaseCheckRejected) as past:
        check(facts(planned_harvest_date=yesterday))
    assert past.value.code == "HARVEST_DATE_INVALID"
