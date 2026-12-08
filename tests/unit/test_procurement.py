"""F03 P04 acceptance tests. Every product, registration, label rule and price here is SYNTHETIC
(test-only); none is a real catalog entry, CIB&RC registration or label."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from farmmargin.core.money import Money
from farmmargin.core.units import NormalizedQuantity, normalize_quantity
from farmmargin.domain.procurement import (
    ActiveIngredient,
    ApprovedRequirement,
    ApprovedUse,
    CatalogProduct,
    Commitment,
    IdentityMatch,
    IdentityObservation,
    InventoryLot,
    LabelCheck,
    LabelRuleRegistry,
    LabelRuleVersion,
    LabelSource,
    PriceObservation,
    ProductCatalog,
    Quote,
    UseRequest,
    assess_need,
    assess_price,
    build_preview,
    check_label,
    compare_quotes,
    decide,
    delivered_unit_cost,
    gtin_valid,
    preview_still_valid,
    validate_label_url,
)

pytestmark = pytest.mark.unit

NOW = datetime(2026, 7, 10, 9, 0, tzinfo=UTC)
SHA = "a" * 64


def gtin(body: str) -> str:
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return body + str((10 - total % 10) % 10)


G1, G2 = gtin("890000000001"), gtin("890000000002")


def kg(v: str, unit: str = "kg") -> NormalizedQuantity:
    return normalize_quantity(Decimal(v), unit, source="observed")


def pesticide(**kw: Any) -> CatalogProduct:
    base: dict[str, Any] = dict(
        product_id="syn-pest-1",
        brand="SynBrand",
        name="Synthocide 5 EC",
        aliases=frozenset({"synthocide"}),
        category="PESTICIDE",
        formulation="EC",
        active_ingredients=(
            ActiveIngredient(name="synthetrin", concentration=Decimal("5"), unit="PCT_W_W"),
        ),
        registration_no="CIR-SYN-0001",
        gtins=frozenset({G1}),
        pack_sizes=(kg("1", "L"),),
        status="APPROVED",
        reviewed_by="reviewer-1",
        reviewed_at=NOW - timedelta(days=30),
    )
    base.update(kw)
    return CatalogProduct.model_validate(base)


def fertilizer() -> CatalogProduct:
    return CatalogProduct(
        product_id="syn-fert-1",
        brand="SynFert",
        name="Syn Urea 46",
        category="FERTILIZER",
        gtins=frozenset({G2}),
        pack_sizes=(kg("45"),),
        status="APPROVED",
        reviewed_by="r",
        reviewed_at=NOW,
    )


def label(**kw: Any) -> LabelRuleVersion:
    base: dict[str, Any] = dict(
        registration_no="CIR-SYN-0001",
        label_version="L1",
        regulatory_status="REGISTERED",
        effective_from=date(2026, 1, 1),
        status="PUBLISHED",
        reviewed_by="reviewer-1",
        reviewed_at=NOW - timedelta(days=10),
        review_valid_until=NOW + timedelta(days=180),
        sources=(
            LabelSource(
                url="https://ppqs.gov.in/syn-label",
                authority="CIB&RC",
                document_sha256=SHA,
                retrieved_at=NOW,
            ),
        ),
        uses=(
            ApprovedUse(
                crop_id="paddy",
                targets=frozenset({"stem_borer"}),
                stages=frozenset({"tillering"}),
                pre_harvest_interval_days=21,
                max_applications_per_season=2,
                label_dose_text="As per label table 3",
            ),
        ),
    )
    base.update(kw)
    return LabelRuleVersion.model_validate(base)


REQ = UseRequest(
    crop_id="paddy",
    target_id="stem_borer",
    stage="tillering",
    days_to_planned_harvest=60,
    applications_this_season=0,
)


def exact() -> IdentityMatch:
    return ProductCatalog([pesticide(), fertilizer()]).identify(
        IdentityObservation(source="BARCODE_SCAN", gtin=G1)
    )


def quote(qid: str, pack: str, unit: str, price_paise: int, delivery: int = 0, **kw: Any) -> Quote:
    base: dict[str, Any] = dict(
        quote_id=qid,
        supplier_id=f"sup-{qid}",
        supplier_verified=True,
        product_id="syn-fert-1",
        status="RESPONDED",
        received_at=NOW - timedelta(hours=1),
        valid_until=NOW + timedelta(days=2),
        pack_net_content=kg(pack, unit),
        net_content_verified=True,
        pack_count=1,
        price_per_pack=Money(amount_paise=price_paise),
        tax_included=True,
        delivery_fee=Money(amount_paise=delivery),
    )
    base.update(kw)
    return Quote.model_validate(base)


# ---------------------------------------------------------------- F03-T01 delivered unit cost
def test_t01_delivered_unit_cost_not_pack_price() -> None:
    a, b, c = (
        quote("a", "500", "g", 30000),
        quote("b", "1", "kg", 55000),
        quote("c", "1", "kg", 55000, delivery=10000),
    )
    cmp_ = compare_quotes("syn-fert-1", [a, b, c], NOW)
    costs = {r.quote_id: r.unit_cost_inr for r in cmp_.ranked}
    assert costs == {"a": Decimal(600), "b": Decimal(550), "c": Decimal(650)}
    assert [r.quote_id for r in cmp_.ranked] == ["b", "a", "c"]  # 1 kg + ₹100 delivery loses


def test_t01_zero_or_missing_net_content_rejected() -> None:
    with pytest.raises(ValidationError):
        quote("z", "0", "kg", 1000)
    with pytest.raises(ValidationError):
        Quote(
            quote_id="m",
            supplier_id="s",
            supplier_verified=True,
            product_id="syn-fert-1",
            status="RESPONDED",
            received_at=NOW,
            valid_until=NOW + timedelta(days=1),
            pack_count=1,
            price_per_pack=Money(amount_paise=100),
            tax_included=True,
        )
    with pytest.raises(ValueError):
        delivered_unit_cost(Money(amount_paise=100), kg("0"), 1)
    unverified = quote("u", "1", "kg", 50000, net_content_verified=False)
    assert compare_quotes("syn-fert-1", [unverified], NOW).excluded == (
        ("u", "UNVERIFIED_NET_CONTENT"),
    )


def test_t01_only_same_product_and_unit_compared() -> None:
    other = quote("o", "1", "kg", 100, product_id="syn-other")
    litre = quote("v", "1", "L", 40000)
    cmp_ = compare_quotes("syn-fert-1", [quote("b", "1", "kg", 55000), other, litre], NOW)
    assert [r.quote_id for r in cmp_.ranked] == ["b"]
    assert dict(cmp_.excluded) == {"o": "DIFFERENT_PRODUCT", "v": "DIFFERENT_UNIT"}


def test_t01_taxes_fees_and_discount_enter_the_total() -> None:
    q = quote(
        "t",
        "1",
        "kg",
        50000,
        delivery=2000,
        tax_included=False,
        tax=Money(amount_paise=2500),
        other_fees=Money(amount_paise=500),
        discount=Money(amount_paise=1000),
        pack_count=2,
    )
    assert q.total_delivered().amount_paise == 100000 + 2500 + 2000 + 500 - 1000
    with pytest.raises(ValidationError):
        quote("x", "1", "kg", 100, tax_included=False)  # tax neither stated nor included
    with pytest.raises(ValueError):
        quote("d", "1", "kg", 100, discount=Money(amount_paise=500)).total_delivered()


@given(st.integers(1, 10**9), st.integers(1, 1000), st.integers(1, 50))
def test_t01_unit_cost_times_quantity_recovers_total(paise: int, grams: int, packs: int) -> None:
    uc = delivered_unit_cost(Money(amount_paise=paise), kg(str(grams), "g"), packs)
    back = uc * Decimal(grams) / 1000 * packs
    assert abs(back - Decimal(paise) / 100) <= Decimal("1e-12")


# ---------------------------------------------------------------- identity (T02/T03 parts)
def test_identity_exact_only_from_identifier_on_approved_entry() -> None:
    m = exact()
    assert (
        m.status == "EXACT"
        and m.product
        and m.product.product_id == "syn-pest-1"
        and m.catalog_entry_sha256
    )
    draft = ProductCatalog([pesticide(status="REVIEWED")]).identify(
        IdentityObservation(source="BARCODE_SCAN", gtin=G1)
    )
    assert draft.status == "CANDIDATE"


def test_t03_product_name_similarity_not_enough() -> None:
    cat = ProductCatalog([pesticide(), fertilizer()])
    m = cat.identify(
        IdentityObservation(
            source="OCR",
            name_text="SYNTHOCIDE!",
            confirmed_by_user=True,
            formulation="EC",
            active_ingredients=pesticide().active_ingredients,
        )
    )
    assert m.status == "CANDIDATE" and m.product is None  # regulated: a name never becomes exact
    assert (
        cat.identify(IdentityObservation(source="OCR", name_text="Synthocide Plus")).status
        == "NOT_FOUND"
    )


def test_t02_fake_label_text_cannot_override_verified_registration() -> None:
    cat = ProductCatalog([pesticide()])
    m = cat.identify(IdentityObservation(source="OCR", gtin=G1, registration_no="CIR-FAKE-9"))
    assert m.status == "CONFLICT" and "OBSERVED_REGISTRATION_CONTRADICTS_CATALOG" in m.reasons
    wrong_conc = cat.identify(
        IdentityObservation(
            source="OCR",
            gtin=G1,
            active_ingredients=(
                ActiveIngredient(name="synthetrin", concentration=Decimal("10"), unit="PCT_W_W"),
            ),
        )
    )
    assert wrong_conc.status == "CONFLICT"
    two = ProductCatalog([pesticide(), fertilizer()]).identify(
        IdentityObservation(source="MANUAL_ENTRY", gtin=G2, product_id="syn-pest-1")
    )
    assert two.status == "CONFLICT"


def test_gtin_and_catalog_integrity() -> None:
    assert gtin_valid(G1) and not gtin_valid(G1[:-1] + str((int(G1[-1]) + 1) % 10))
    with pytest.raises(ValidationError):
        pesticide(registration_no=None)
    with pytest.raises(ValidationError):
        pesticide(gtins=frozenset({G1[:-1] + str((int(G1[-1]) + 1) % 10)}))
    with pytest.raises(ValueError):
        ProductCatalog(
            [pesticide(), pesticide(product_id="syn-pest-2", gtins=frozenset())]
        )  # same registration


def test_nonregulated_name_match_needs_confirmation() -> None:
    cat = ProductCatalog([fertilizer()])
    assert (
        cat.identify(IdentityObservation(source="MANUAL_ENTRY", name_text="syn urea 46")).status
        == "CANDIDATE"
    )
    assert (
        cat.identify(
            IdentityObservation(
                source="MANUAL_ENTRY", name_text="syn urea 46", confirmed_by_user=True
            )
        ).status
        == "EXACT"
    )


# ---------------------------------------------------------------- F03-T03 label rules
def test_t03_allow_carries_verbatim_label_reference_only() -> None:
    r = check_label(exact(), REQ, LabelRuleRegistry([label()]), NOW)
    assert (
        r.verdict == "ALLOW"
        and r.label_dose_text == "As per label table 3"
        and r.label_version_sha256
    )


@pytest.mark.parametrize(
    ("req", "reason"),
    [
        (REQ.model_copy(update={"crop_id": "groundnut"}), "CROP_NOT_ON_LABEL"),
        (REQ.model_copy(update={"target_id": "leaf_folder"}), "TARGET_NOT_ON_LABEL"),
        (REQ.model_copy(update={"stage": "flowering"}), "STAGE_NOT_ON_LABEL"),
        (REQ.model_copy(update={"days_to_planned_harvest": 10}), "INSIDE_PRE_HARVEST_INTERVAL"),
        (REQ.model_copy(update={"applications_this_season": 2}), "MAX_APPLICATIONS_REACHED"),
    ],
)
def test_t03_mismatch_denies(req: UseRequest, reason: str) -> None:
    r = check_label(exact(), req, LabelRuleRegistry([label()]), NOW)
    assert (
        r.verdict == "DENY"
        and any(c.reason == reason for c in r.checks)
        and r.label_dose_text is None
    )


@pytest.mark.parametrize("status", ["WITHDRAWN", "BANNED", "SUSPENDED"])
def test_t03_withdrawn_or_banned_registration_denies(status: str) -> None:
    r = check_label(exact(), REQ, LabelRuleRegistry([label(regulatory_status=status)]), NOW)
    assert r.verdict == "DENY"


def test_t03_expired_registration_and_unknown_registration() -> None:
    expired = label(registration_valid_until=date(2026, 6, 30))
    assert check_label(exact(), REQ, LabelRuleRegistry([expired]), NOW).verdict == "DENY"
    assert (
        check_label(exact(), REQ, LabelRuleRegistry([]), NOW).checks[0].reason
        == "UNKNOWN_REGISTRATION"
    )
    ended = label(effective_to=date(2026, 7, 1))
    assert check_label(exact(), REQ, LabelRuleRegistry([ended]), NOW).verdict == "UNKNOWN"
    withdrawn_rule = label(status="WITHDRAWN")
    assert (
        check_label(exact(), REQ, LabelRuleRegistry([withdrawn_rule]), NOW).checks[0].reason
        == "LABEL_VERSION_WITHDRAWN"
    )


def test_t03_stale_review_and_missing_facts() -> None:
    stale = label(review_valid_until=NOW - timedelta(days=1))
    assert check_label(exact(), REQ, LabelRuleRegistry([stale]), NOW).verdict == "REVIEW_REQUIRED"
    missing = REQ.model_copy(update={"stage": None, "days_to_planned_harvest": None})
    assert check_label(exact(), missing, LabelRuleRegistry([label()]), NOW).verdict == "UNKNOWN"
    expert = label(
        uses=(
            ApprovedUse(
                crop_id="paddy", targets=frozenset({"stem_borer"}), expert_review_required=True
            ),
        )
    )
    assert check_label(exact(), REQ, LabelRuleRegistry([expert]), NOW).verdict == "REVIEW_REQUIRED"


def test_label_registry_and_source_governance() -> None:
    with pytest.raises(ValueError):
        LabelRuleRegistry([label(), label(label_version="L2", effective_from=date(2026, 3, 1))])
    with pytest.raises(ValidationError):
        label(reviewed_by=None)
    for bad in (
        "http://ppqs.gov.in/x",
        "https://ppqs.gov.in.evil.com/x",
        "https://u:p@ppqs.gov.in/x",
    ):
        with pytest.raises(ValueError):
            validate_label_url(bad)


def test_identity_unknown_makes_label_unknown_and_fertilizer_not_applicable() -> None:
    cat = ProductCatalog([pesticide(), fertilizer()])
    cand = cat.identify(IdentityObservation(source="OCR", name_text="synthocide"))
    assert check_label(cand, REQ, LabelRuleRegistry([label()]), NOW).verdict == "UNKNOWN"
    fert = cat.identify(IdentityObservation(source="BARCODE_SCAN", gtin=G2))
    assert check_label(fert, REQ, LabelRuleRegistry([]), NOW).verdict == "NOT_APPLICABLE"


# ---------------------------------------------------------------- F03-T04 need and price cohort
def _req(v: str = "90") -> ApprovedRequirement:
    return ApprovedRequirement(
        product_id="syn-fert-1", quantity=kg(v), plan_id="plan-1", plan_status="APPROVED"
    )


def lot(lid: str, v: str, prov: str = "VERIFIED", **kw: Any) -> InventoryLot:
    return InventoryLot.model_validate(
        dict(
            lot_id=lid,
            product_id=kw.pop("product_id", "syn-fert-1"),
            quantity=kg(v),
            provenance=prov,
            **kw,
        )
    )


def test_t04_sufficient_inventory_flags_unnecessary_purchase() -> None:
    r = assess_need(
        "syn-fert-1", kg("45"), _req(), [lot("l1", "45"), lot("l2", "50")], [], date(2026, 7, 10)
    )
    assert r.status == "KNOWN" and r.additional_need == 0 and r.flag == "UNNECESSARY_PURCHASE"
    d = decide(exact_fert(), na_label(), r, None)
    assert d.primary == "POTENTIALLY_DUPLICATE" and d.approvable


def test_t04_unknown_inventory_is_unknown_not_zero() -> None:
    r = assess_need("syn-fert-1", kg("45"), _req(), None, [], date(2026, 7, 10))
    assert (
        r.status == "UNKNOWN"
        and r.additional_need is None
        and "INVENTORY_NOT_RECORDED" in r.reasons
    )
    reported = assess_need(
        "syn-fert-1", kg("45"), _req(), [lot("l1", "45", "REPORTED")], [], date(2026, 7, 10)
    )
    assert reported.status == "UNKNOWN" and reported.reasons == ("UNCONFIRMED_LOT:l1",)
    assert assess_need("syn-fert-1", kg("45"), None, [], [], date(2026, 7, 10)).status == "UNKNOWN"
    draft = _req().model_copy(update={"plan_status": "DRAFT"})
    assert assess_need("syn-fert-1", kg("45"), draft, [], [], date(2026, 7, 10)).status == "UNKNOWN"


def test_t04_need_excludes_other_products_expired_lots_and_counts_commitments() -> None:
    lots = [
        lot("a", "20"),
        lot("other", "500", product_id="syn-x"),
        lot("old", "40", expires_on=date(2026, 7, 1)),
        lot("bad", "40", usable=False),
    ]
    com = [
        Commitment(
            commitment_id="c1",
            product_id="syn-fert-1",
            quantity=kg("25"),
            provenance="FARMER_CONFIRMED",
        )
    ]
    r = assess_need("syn-fert-1", kg("50"), _req(), lots, com, date(2026, 7, 10))
    assert (r.usable_on_hand, r.committed, r.additional_need) == (
        Decimal(20),
        Decimal(25),
        Decimal(45),
    )
    assert r.flag == "EXCEEDS_NEED"
    assert r.counted_lots == ("a",)


def obs(i: int, cost: str, days_ago: int = 1, **kw: Any) -> PriceObservation:
    t = NOW - timedelta(days=days_ago)
    return PriceObservation(
        observation_id=f"o{i}",
        product_id=kw.get("product_id", "syn-fert-1"),
        unit="kg",
        unit_cost_inr=Decimal(cost),
        observed_at=t,
        available_at=kw.get("available_at", t),
        kind="OBSERVED_PURCHASE",
        contributor=kw.get("farm", f"farm{i}"),
        source_key=kw.get("shop", "shop"),
    )


def test_t04_price_anomaly_needs_sufficient_comparable_sample() -> None:
    few = [obs(i, c) for i, c in enumerate(["10", "11", "12"])]
    assert (
        assess_price("syn-fert-1", "kg", Decimal("40"), few, NOW).status == "INSUFFICIENT_EVIDENCE"
    )
    stale_or_future = [obs(i, "10", days_ago=60) for i in range(10)] + [
        obs(100 + i, "10", available_at=NOW + timedelta(hours=1)) for i in range(10)
    ]
    assert assess_price("syn-fert-1", "kg", Decimal("40"), stale_or_future, NOW).sample_size == 0
    cohort = [
        obs(i, c) for i, c in enumerate(["10", "10.5", "11", "11.5", "12", "12.5", "11", "10.8"])
    ]
    assert assess_price("syn-fert-1", "kg", Decimal("11.2"), cohort, NOW).status == "WITHIN_RANGE"
    hi = assess_price("syn-fert-1", "kg", Decimal("40"), cohort, NOW)
    assert hi.status == "HIGH_PRICE_ALERT" and hi.robust_z and hi.robust_z > Decimal("3.5")
    assert assess_price("syn-fert-1", "kg", Decimal("2"), cohort, NOW).status == "LOW_PRICE_REVIEW"
    # Every shop at one fixed price (an MRP): above it is overcharging, not "no evidence".
    flat = [obs(i, "10") for i in range(9)]
    over = assess_price("syn-fert-1", "kg", Decimal("12"), flat, NOW)
    assert over.status == "HIGH_PRICE_ALERT" and over.reasons == ("UNIFORM_COHORT_PRICE",)
    assert assess_price("syn-fert-1", "kg", Decimal("10.05"), flat, NOW).status == "WITHIN_RANGE"
    # Most at the MRP, a few dearer: MAD is 0, the mean absolute deviation decides.
    most = [*flat, obs(20, "11"), obs(21, "11.5")]
    hi2 = assess_price("syn-fert-1", "kg", Decimal("13"), most, NOW)
    assert hi2.status == "HIGH_PRICE_ALERT" and hi2.reasons == ("MEAN_ABSOLUTE_DEVIATION_USED",)


def test_t04_one_farmer_cannot_make_the_cohort() -> None:
    # One farm types 12 shops: capped at 3 readings, and 1 farm is below the privacy floor of 5.
    solo = [obs(i, str(10 + i % 3), farm="f1", shop=f"s{i}") for i in range(12)]
    r = assess_price("syn-fert-1", "kg", Decimal("40"), solo, NOW)
    assert r.status == "INSUFFICIENT_EVIDENCE" and (r.sample_size, r.contributors) == (3, 1)
    assert r.median is None and "FEWER_THAN_5_CONTRIBUTORS" in r.reasons
    # A shop's revised price is one reading: the earlier one from the same farm and shop drops.
    revised = [obs(i, "10", farm=f"f{i % 4}", shop=f"s{i}") for i in range(8)] + [
        obs(50, "99", days_ago=3, farm="f9", shop="x"),
        obs(51, "10.5", days_ago=1, farm="f9", shop="x"),
    ]
    r2 = assess_price("syn-fert-1", "kg", Decimal("10"), revised, NOW)
    assert (r2.sample_size, r2.contributors) == (9, 5) and r2.status == "WITHIN_RANGE"
    assert r2.cohort_sha256 and len(r2.cohort_sha256) == 64


# ---------------------------------------------------------------- F03-T05 quotes after preview
def test_t05_quote_expired_after_preview_invalidates_approval() -> None:
    q = quote("b", "1", "kg", 55000, valid_until=NOW + timedelta(hours=2))
    pv = build_preview("pv-1", compare_quotes("syn-fert-1", [q], NOW), ["b"])
    assert preview_still_valid(pv, NOW + timedelta(hours=1)) == (True, "VALID")
    later = preview_still_valid(pv, NOW + timedelta(hours=3))
    assert later == (False, "QUOTE_EXPIRED_AFTER_PREVIEW")
    need = assess_need("syn-fert-1", kg("45"), _req(), [], [], date(2026, 7, 10))
    d = decide(exact_fert(), na_label(), need, None, later)
    assert not d.approvable and "quote:QUOTE_EXPIRED_AFTER_PREVIEW" in d.reasons
    with pytest.raises(ValueError):
        build_preview("pv-2", compare_quotes("syn-fert-1", [q], NOW + timedelta(hours=3)), ["b"])


def test_t05_missing_supplier_response_never_fabricates_price() -> None:
    nr = Quote(
        quote_id="n",
        supplier_id="s",
        supplier_verified=True,
        product_id="syn-fert-1",
        status="NO_RESPONSE",
        received_at=NOW,
    )
    assert compare_quotes("syn-fert-1", [nr], NOW).excluded == (("n", "NO_RESPONSE"),)
    with pytest.raises(ValidationError):
        Quote(
            quote_id="n",
            supplier_id="s",
            supplier_verified=True,
            product_id="syn-fert-1",
            status="NO_RESPONSE",
            received_at=NOW,
            price_per_pack=Money(amount_paise=100),
        )
    with pytest.raises(ValueError):
        nr.total_delivered()


# ---------------------------------------------------------------- decision
def exact_fert() -> IdentityMatch:
    return ProductCatalog([fertilizer()]).identify(
        IdentityObservation(source="BARCODE_SCAN", gtin=G2)
    )


def na_label() -> LabelCheck:
    return check_label(exact_fert(), REQ, LabelRuleRegistry([]), NOW)


def test_hard_restriction_cannot_be_bypassed_and_reasons_accumulate() -> None:
    deny = check_label(
        exact(), REQ.model_copy(update={"crop_id": "groundnut"}), LabelRuleRegistry([label()]), NOW
    )
    need = assess_need("syn-fert-1", kg("1"), None, None, None, date(2026, 7, 10))
    d = decide(exact(), deny, need, None)
    assert d.primary == "BLOCKED_RESTRICTION" and not d.approvable
    assert d.results == ("BLOCKED_RESTRICTION", "INSUFFICIENT_EVIDENCE")
    assert not hasattr(d, "override") and "PASS_CHECKS" not in d.results


def test_pass_checks_only_when_everything_known() -> None:
    need = assess_need("syn-fert-1", kg("45"), _req(), [], [], date(2026, 7, 10))
    d = decide(exact_fert(), na_label(), need, None)
    assert d.primary == "PASS_CHECKS" and d.approvable and "guarantee" in d.disclaimer
    unknown_id = ProductCatalog([fertilizer()]).identify(
        IdentityObservation(source="OCR", name_text="urea")
    )
    assert decide(unknown_id, na_label(), need, None).primary == "UNKNOWN_IDENTITY"
