"""Enforcement tests for the skill-review domain improvements. SYNTHETIC values only: no real
price, MSP, contact or scheme figure is asserted as fact."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError
from tests.unit.test_f04_sale_options import NOW, logi, produce, sell

from farmmargin.domain.market import CostLine, evaluate_sale_options
from farmmargin.domain.market.harvest_pressure import input_readiness
from farmmargin.domain.market.sale_options import (
    MassDeductions,
    PaymentTerms,
    PriceQuote,
    ProcurementOffer,
    ProcurementOption,
    Realisation,
    SaleOptionsRequest,
    render_option,
)
from farmmargin.domain.outcomes.cost_coverage import (
    CostCategory,
    CostEntry,
    CostState,
    CoverageInput,
    EconomicStatus,
    assess_costs,
)
from farmmargin.domain.procurement.regulated_price import (
    AuthenticitySignals,
    Charge,
    PriceCheckInput,
    PriceVerdict,
    RegulatedPriceRule,
    RegulatedPriceTable,
    RiskLevel,
    check_regulated_price,
    counterfeit_risk,
    load_regulated_prices,
)
from farmmargin.domain.referrals import (
    ContactDirectory,
    ExtensionContact,
    ReferralStatus,
    load_directory,
    privacy_contact,
    referral_for,
)
from farmmargin.domain.schemes import FactValue, evaluate_rule, load_fact_catalog, parse_rule
from farmmargin.intelligence.localization_parity import ParityStatus, check_parity

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]
D = Decimal


# ---- verify-input: regulated price ---------------------------------------------------------------
def _rule(**kw: Any) -> RegulatedPriceRule:
    base: dict[str, Any] = dict(
        rule_id="SYNTHETIC-urea", product_kind="urea", regime="STATUTORY_MRP",
        pack_net_kg=D("45"), ceiling_paise=10_000, excludes=("NEEM_COATING", "GST"),
        geography="IN", effective_from=date(2020, 1, 1), source_url="https://example.gov.in/x",
        review="REVIEWED", reviewed_by="owner",
    )  # fmt: skip
    return RegulatedPriceRule.model_validate(base | kw)


def _q(**kw: Any) -> PriceCheckInput:
    base: dict[str, Any] = dict(product_kind="urea", verified_pack_net_kg=D("45"),
                                quoted_pack_price_paise=10_000, state_code="IN-AP",
                                as_of=date(2026, 12, 10))  # fmt: skip
    return PriceCheckInput.model_validate(base | kw)


def test_shipped_price_table_holds_no_unreviewed_price() -> None:
    table = load_regulated_prices(ROOT / "data/reference/procurement/regulated_prices.yaml")
    for rule in table.rules:  # every shipped rule is human-reviewed, sourced and dated
        assert rule.review == "REVIEWED" and rule.reviewed_by
        assert rule.source_url.startswith("https://") and rule.effective_from


def test_statutory_ceiling_boundary_and_excess() -> None:
    t = RegulatedPriceTable(schema_version="1", rules=(_rule(),))
    assert check_regulated_price(_q(), t).verdict is PriceVerdict.WITHIN_CEILING  # exactly at
    over = check_regulated_price(_q(quoted_pack_price_paise=10_001), t)
    assert over.verdict is PriceVerdict.ABOVE_CEILING and over.excess_paise == 1


def test_only_excluded_charges_are_legitimate_extras() -> None:
    t = RegulatedPriceTable(schema_version="1", rules=(_rule(),))
    ok = _q(charges=(Charge(kind="GST", paise=500), Charge(kind="NEEM_COATING", paise=100)))
    assert check_regulated_price(ok, t).verdict is PriceVerdict.WITHIN_CEILING
    bad = check_regulated_price(_q(charges=(Charge(kind="LOADING", paise=300),)), t)
    assert bad.verdict is PriceVerdict.ABOVE_CEILING and bad.excess_paise == 300


def test_pack_must_be_verified_and_equal_never_prorated() -> None:
    t = RegulatedPriceTable(schema_version="1", rules=(_rule(),))
    assert check_regulated_price(_q(verified_pack_net_kg=None), t).verdict is (
        PriceVerdict.PACK_UNVERIFIED
    )
    assert check_regulated_price(_q(verified_pack_net_kg=D("50")), t).verdict is (
        PriceVerdict.PACK_MISMATCH
    )


def test_unreviewed_expired_and_state_specific_rules() -> None:
    pending = _rule(review="PENDING_REVIEW", reviewed_by=None)
    t = RegulatedPriceTable(schema_version="1", rules=(pending,))
    assert check_regulated_price(_q(), t).verdict is PriceVerdict.RULE_NOT_REVIEWED
    old = _rule(effective_to=date(2021, 1, 1))
    assert check_regulated_price(_q(), RegulatedPriceTable(schema_version="1", rules=(old,))
                                 ).verdict is PriceVerdict.NO_RULE_ON_FILE  # fmt: skip
    state = _rule(rule_id="SYNTHETIC-ap", geography="IN-AP", ceiling_paise=9_000)
    t2 = RegulatedPriceTable(schema_version="1", rules=(_rule(), state))
    assert check_regulated_price(_q(), t2).rule_id == "SYNTHETIC-ap"  # most specific wins
    assert check_regulated_price(_q(state_code="IN-KA"), t2).rule_id == "SYNTHETIC-urea"
    with pytest.raises(ValidationError):
        _rule(review="REVIEWED", reviewed_by=None)


def test_printed_mrp_needs_confirmation_and_market_products_are_not_judged() -> None:
    t = RegulatedPriceTable(schema_version="1", printed_mrp_kinds=("dap",))
    assert check_regulated_price(_q(product_kind="dap"), t).verdict is PriceVerdict.NO_RULE_ON_FILE
    above = check_regulated_price(_q(product_kind="dap", confirmed_printed_mrp_paise=9_999), t)
    assert above.verdict is PriceVerdict.ABOVE_CEILING and above.regime == "PRINTED_MRP"
    seed = check_regulated_price(_q(product_kind="hybrid-seed"), t)
    assert seed.verdict is PriceVerdict.NO_RULE_ON_FILE and seed.regime == "NONE"


def test_counterfeit_is_never_declared_and_price_alone_is_only_review() -> None:
    clean = AuthenticitySignals(registration="VERIFIED", manufacturer_matches_registration=True,
                                batch_expiry=date(2027, 1, 1), as_of=date(2026, 12, 10))  # fmt: skip
    assert counterfeit_risk(clean).level is RiskLevel.NO_SIGNAL
    cheap = counterfeit_risk(clean.model_copy(update={"price_anomaly": True}))
    assert cheap.level is RiskLevel.REVIEW_RECOMMENDED
    assert "proves nothing" in " ".join(cheap.reasons)
    worst = AuthenticitySignals(registration="MISMATCH", manufacturer_matches_registration=False,
                                batch_expiry=None, as_of=date(2026, 12, 10), price_anomaly=True)  # fmt: skip
    assert counterfeit_risk(worst).level is RiskLevel.REVIEW_RECOMMENDED
    assert all(lvl.value != "COUNTERFEIT" for lvl in RiskLevel)
    expired = clean.model_copy(update={"batch_expiry": date(2026, 12, 9)})
    assert counterfeit_risk(expired).level is RiskLevel.DO_NOT_USE_EXPIRED


# ---- compare-margin: cost coverage ---------------------------------------------------------------
def _entry(cat: CostCategory, state: CostState = CostState.RECORDED, paise: int | None = 100,
           cash: int | None = None) -> CostEntry:  # fmt: skip
    if state in (CostState.NOT_RECORDED, CostState.NOT_APPLICABLE):
        paise = None
    return CostEntry(category=cat, state=state, paise=paise, cash_paid_paise=cash)


def _all(**over: CostEntry) -> tuple[CostEntry, ...]:
    out = {c: _entry(c, cash=100 if c.value not in ("FAMILY_LABOUR", "DEPRECIATION") else None)
           for c in CostCategory}  # fmt: skip
    out.update({CostCategory(k): v for k, v in over.items()})
    return tuple(out.values())


def test_cash_and_economic_profit_are_separate_and_exact() -> None:
    r = assess_costs(CoverageInput(tenure="TENANT", has_credit=True, cash_received_paise=5_000,
                                   revenue_earned_paise=6_000, entries=_all()))  # fmt: skip
    assert r.cash_costs_paid_paise == 1_000 and r.cash_profit_paise == 4_000
    assert r.economic_status is EconomicStatus.COMPLETE
    assert r.economic_profit_paise == 6_000 - 1_200


def test_missing_applicable_cost_withholds_economic_profit() -> None:
    entries = _all(LAND_RENT=_entry(CostCategory.LAND_RENT, CostState.NOT_RECORDED))
    r = assess_costs(CoverageInput(tenure="TENANT", has_credit=False, cash_received_paise=5_000,
                                   revenue_earned_paise=5_000, entries=entries))  # fmt: skip
    assert r.economic_profit_paise is None and CostCategory.LAND_RENT in r.not_recorded


def test_tenant_rent_and_credit_interest_cannot_be_waved_away() -> None:
    entries = _all(LAND_RENT=_entry(CostCategory.LAND_RENT, CostState.NOT_APPLICABLE),
                   CREDIT_INTEREST=_entry(CostCategory.CREDIT_INTEREST, CostState.NOT_APPLICABLE))  # fmt: skip
    r = assess_costs(CoverageInput(tenure="SHARECROPPER", has_credit=True,
                                   cash_received_paise=1, revenue_earned_paise=1, entries=entries))  # fmt: skip
    assert r.economic_status is EconomicStatus.INCOMPLETE and len(r.applicability_errors) == 2
    owner = assess_costs(CoverageInput(tenure="OWNER", has_credit=False, cash_received_paise=1,
                                       revenue_earned_paise=1, entries=entries))  # fmt: skip
    assert owner.applicability_errors == ()


def test_farmer_estimates_are_labelled_and_never_cash() -> None:
    est = _entry(CostCategory.FAMILY_LABOUR, CostState.FARMER_ESTIMATED, 700)
    r = assess_costs(CoverageInput(tenure="OWNER", has_credit=False, cash_received_paise=5_000,
                                   revenue_earned_paise=5_000, entries=_all(FAMILY_LABOUR=est)))  # fmt: skip
    assert r.economic_status is EconomicStatus.ESTIMATED
    assert r.farmer_estimated == (CostCategory.FAMILY_LABOUR,)
    with pytest.raises(ValidationError):
        CostEntry(category=CostCategory.FAMILY_LABOUR, state=CostState.RECORDED, paise=5,
                  cash_paid_paise=5)  # fmt: skip
    with pytest.raises(ValidationError):
        CostEntry(category=CostCategory.SEED, state=CostState.FARMER_ESTIMATED, paise=5,
                  cash_paid_paise=5)  # fmt: skip
    with pytest.raises(ValidationError):  # duplicate category
        CoverageInput(tenure="OWNER", has_credit=False, cash_received_paise=0,
                      entries=(_entry(CostCategory.SEED), _entry(CostCategory.SEED)))  # fmt: skip


def test_unknown_tenure_or_unasked_credit_is_not_assumed_owner_or_debt_free() -> None:
    entries = tuple(e for e in _all() if e.category not in (CostCategory.LAND_RENT,
                                                            CostCategory.CREDIT_INTEREST))  # fmt: skip
    r = assess_costs(CoverageInput(tenure="UNKNOWN", has_credit=None, cash_received_paise=1,
                                   revenue_earned_paise=1, entries=entries))  # fmt: skip
    assert r.economic_profit_paise is None and len(r.applicability_errors) == 2


# ---- harvest-sell: deductions, payment delay, MSP procurement ------------------------------------
def _req(*options: Any, procurement: tuple[ProcurementOption, ...] = ()) -> SaleOptionsRequest:
    return SaleOptionsRequest(as_of=NOW, produce=produce(), latest_sale_date=None,
                              sell_now=options, bid_options=None, procurement=procurement)  # fmt: skip


def test_mass_cuts_apply_before_price_and_can_flip_the_ranking() -> None:
    a = sell("A", "21", logi()).model_copy(update={"realisation": Realisation(
        deductions=MassDeductions(moisture_cut_percent=D("10"), weight_cut_kg=D("0"),
                                  basis="QUOTE"),
        payment=PaymentTerms(days_after_sale=0))})  # fmt: skip
    b = sell("B", "20", logi()).model_copy(update={"realisation": Realisation(
        deductions=MassDeductions(moisture_cut_percent=D("0"), weight_cut_kg=D("0"),
                                  basis="QUOTE"),
        payment=PaymentTerms(days_after_sale=0))})  # fmt: skip
    res = evaluate_sale_options(_req(a, b))
    nets = {o.option_id: o.net_paise for o in res.options}
    assert nets == {"sell-A": 900 * 21 * 100, "sell-B": 1000 * 20 * 100}
    assert res.ranking == ("sell-B", "sell-A")  # higher headline price loses after the cut


def test_delayed_payment_costs_the_farmers_rate_or_stays_unknown() -> None:
    def opt(rate: str | None, days: int = 73) -> Any:
        return sell("A", "20", logi()).model_copy(update={"realisation": Realisation(
            deductions=MassDeductions(moisture_cut_percent=D("0"), weight_cut_kg=D("0"),
                                      basis="QUOTE"),
            payment=PaymentTerms(days_after_sale=days,
                                 annual_interest_percent=None if rate is None else D(rate)))})  # fmt: skip

    known = evaluate_sale_options(_req(opt("10"))).options[0]
    # 20,000 rupees x 10% x 73/365 = 400 rupees
    assert known.net_paise == 2_000_000 - 40_000
    unknown = evaluate_sale_options(_req(opt(None))).options[0]
    assert unknown.status == "UNKNOWN" and "PAYMENT_DELAY_UNKNOWN" in unknown.reasons
    assert evaluate_sale_options(_req(opt(None, days=0))).options[0].status == "AVAILABLE"


def test_unassessed_realisation_is_flagged_and_unknown_deductions_unrank() -> None:
    res = evaluate_sale_options(_req(sell("A", "20", logi())))
    assert "DEDUCTIONS_NOT_ASSESSED" in res.options[0].reasons
    unk = sell("A", "20", logi()).model_copy(update={"realisation": Realisation(
        deductions=None, payment=PaymentTerms(days_after_sale=0))})  # fmt: skip
    r2 = evaluate_sale_options(_req(unk))
    assert r2.options[0].status == "UNKNOWN" and r2.ranking == ()


def _offer(**kw: Any) -> ProcurementOffer:
    base: dict[str, Any] = dict(
        evidence_id="SYNTHETIC-msp", scheme_id="SYNTHETIC-scheme", crop_id="paddy",
        variety_id="BPT-5204", grade_id="FAQ", state_code="IN-AP", centre_market_id="ppc-1",
        msp=PriceQuote.model_validate(dict(amount_inr=D("2300"), per="quintal")),
        open_from=date(2026, 11, 1), open_to=date(2027, 1, 31), max_moisture_percent=D("17"),
        requires=("CROP_REGISTERED",), payment_days=0,
        source_url="https://example.gov.in/msp", review="REVIEWED",
    )  # fmt: skip
    return ProcurementOffer.model_validate(base | kw)


def _proc(offer: ProcurementOffer | None = None, **kw: Any) -> ProcurementOption:
    base: dict[str, Any] = dict(option_id="msp", offer=offer or _offer(), farmer_state_code="IN-AP",
                                eligibility={"CROP_REGISTERED": True},
                                measured_moisture_percent=D("16"), logistics=logi(transport=500))  # fmt: skip
    return ProcurementOption.model_validate(base | kw)


def test_msp_procurement_is_ranked_on_net_when_reviewed_and_eligible() -> None:
    res = evaluate_sale_options(_req(sell("A", "22", logi()), procurement=(_proc(),)))
    msp = next(o for o in res.options if o.option_id == "msp")
    assert msp.status == "AVAILABLE" and msp.net_paise == 1000 * 23 * 100 - 50_000
    assert res.ranking == ("msp", "sell-A") and msp.actionable is False


@pytest.mark.parametrize(
    ("kw", "status", "reason"),
    [
        (dict(offer=_offer(review="PENDING_REVIEW")), "EXCLUDED", "PROCUREMENT_RECORD_NOT_REVIEWED"),
        (dict(farmer_state_code="IN-KA"), "NOT_COMPARABLE", "OUTSIDE_PROCUREMENT_STATE"),
        (dict(offer=_offer(open_to=date(2026, 12, 8))), "INFEASIBLE", "OUTSIDE_PROCUREMENT_WINDOW"),
        (dict(eligibility={"CROP_REGISTERED": False}), "INFEASIBLE", "NOT_ELIGIBLE:CROP_REGISTERED"),
        (dict(eligibility={}), "UNKNOWN", "ELIGIBILITY_UNKNOWN:CROP_REGISTERED"),
        (dict(measured_moisture_percent=None), "UNKNOWN", "MOISTURE_NOT_MEASURED"),
        (dict(measured_moisture_percent=D("17.1")), "INFEASIBLE",
         "ABOVE_PROCUREMENT_MOISTURE_LIMIT"),
        (dict(offer=_offer(payment_days=None)), "UNKNOWN", "PAYMENT_DELAY_UNKNOWN"),
    ],
)  # fmt: skip
def test_msp_procurement_never_assumed_available(kw: dict[str, Any], status: str, reason: str
                                                 ) -> None:  # fmt: skip
    res = evaluate_sale_options(_req(procurement=(_proc(**kw),)))
    o = res.options[0]
    assert o.status == status and reason in o.reasons and res.ranking == ()


def test_msp_at_exact_moisture_limit_is_accepted_and_unreviewed_locale_refused() -> None:
    o = evaluate_sale_options(_req(procurement=(_proc(measured_moisture_percent=D("17")),)))
    assert o.options[0].status == "AVAILABLE"
    assert "procurement" in render_option(o.options[0], "en")
    with pytest.raises(ValueError, match="No reviewed"):
        render_option(o.options[0], "te")


# ---- check-eligibility: tenancy is never assumed --------------------------------------------------
CAT = load_fact_catalog(ROOT / "data/reference/schemes/fact_catalog.yaml")
AS_OF = datetime(2026, 12, 10, 6, tzinfo=UTC)


def _fv(name: str, value: Any) -> FactValue:
    return FactValue(name=name, value=value, unit=None, provenance="FARMER_CONFIRMED",
                     source_ref="farmer:t-1", observed_at=AS_OF - timedelta(days=1))  # fmt: skip


def test_tenancy_facts_exist_and_missing_tenure_is_unknown_not_owner() -> None:
    rule = parse_rule({"op": "OR", "args": [
        {"op": "EQ", "fact": "land_tenure", "value": "OWNER"},
        {"op": "EQ", "fact": "holds_cultivation_rights_document", "value": True}]}, CAT)  # fmt: skip
    assert evaluate_rule(rule, [], CAT, as_of=AS_OF).result == "UNKNOWN"
    assert evaluate_rule(rule, [_fv("land_tenure", "TENANT")], CAT, as_of=AS_OF).result == (
        "UNKNOWN"
    )  # a tenant without a stated document is not assumed eligible
    tenant_doc = [_fv("land_tenure", "TENANT"), _fv("holds_cultivation_rights_document", True)]
    assert evaluate_rule(rule, tenant_doc, CAT, as_of=AS_OF).result == "TRUE"
    no_doc = [_fv("land_tenure", "TENANT"), _fv("holds_cultivation_rights_document", False)]
    assert evaluate_rule(rule, no_doc, CAT, as_of=AS_OF).result == "FALSE"


# ---- diagnose-crop / consent-scope: verified human contacts only ----------------------------------
def _contact(**kw: Any) -> ExtensionContact:
    base: dict[str, Any] = dict(contact_id="SYNTHETIC-kvk", kind="KVK", name="SYNTHETIC KVK",
                                geography="IN-AP.guntur", phone="000", source_url="https://x.in/a",
                                verified_on=date(2026, 6, 1), reviewed_by="owner")  # fmt: skip
    return ExtensionContact.model_validate(base | kw)


def test_shipped_directories_hold_no_unverified_contact() -> None:
    d = load_directory(ROOT / "data/reference/extension/contacts.yaml")
    for c in d.contacts:  # the model validator already demands these; check shipped data too
        assert c.reviewed_by and c.source_url.startswith("https://") and c.verified_on
    pc = privacy_contact(ROOT / "data/reference/privacy/contact.yaml")
    assert (pc.status == "VERIFIED") == (pc.contact is not None)


def test_referral_most_specific_fresh_contact_only() -> None:
    state = _contact(contact_id="state", geography="IN-AP")
    d = ContactDirectory(schema_version="1", contacts=(_contact(), state))
    assert referral_for(d, "IN-AP.guntur", as_of=date(2026, 12, 10)).contacts[0].contact_id == (
        "SYNTHETIC-kvk"
    )
    assert referral_for(d, "IN-AP.kurnool", as_of=date(2026, 12, 10)).contacts == (state,)
    assert referral_for(d, "IN-KA", as_of=date(2026, 12, 10)).status is (
        ReferralStatus.NO_VERIFIED_CONTACT
    )
    lapsed = referral_for(d, "IN-AP.guntur", as_of=date(2028, 1, 1))
    assert lapsed.status is ReferralStatus.NO_VERIFIED_CONTACT
    with pytest.raises(ValidationError):
        _contact(reviewed_by="")


def test_privacy_contact_cannot_be_half_filled(tmp_path: Path) -> None:
    p = tmp_path / "c.yaml"
    p.write_text(yaml.safe_dump({"schema_version": "1", "status": "VERIFIED", "contact": None}))
    with pytest.raises(ValueError):
        privacy_contact(p)


# ---- localize-response: parity is necessary, never sufficient -------------------------------------
def test_parity_passes_only_exact_digits_and_never_claims_meaning() -> None:
    r = check_parity("Net Rs 1,23,456.50 for 25 quintal, 12% commission",
                     "Net INR 123456.5 on 25 quintal; commission 12%", "en")  # fmt: skip
    assert r.status is ParityStatus.PASS and r.meaning_verified is False


@pytest.mark.parametrize(
    ("src", "tgt", "problem"),
    [
        ("25 quintal", "twenty five quintal", "NUMBER_WORD_IN_TARGET"),
        ("12% fee", "12 fee", "NUMBER_UNIT_OR_KIND_CHANGED"),
        ("Rs 500", "500 kg", "NUMBER_UNIT_OR_KIND_CHANGED"),
        ("2.5 acre", "25 acre", "NUMBER_UNIT_OR_KIND_CHANGED"),
        ("1,50,000", "1,5", "AMBIGUOUS_NUMBER:1,5"),
        ("not eligible", "eligible", "NEGATION_CHANGED"),
        ("Stop. [[SAFE:poison_help]]", "Stop.", "SAFETY_TOKEN_CHANGED"),
        ("5 kg", "5 kg 5 kg", "NUMBER_UNIT_OR_KIND_CHANGED"),
    ],
)
def test_parity_failures(src: str, tgt: str, problem: str) -> None:
    r = check_parity(src, tgt, "en")
    assert r.status is ParityStatus.FAIL and problem in r.problems


@pytest.mark.parametrize("locale", ["te", "hi", "te-Latn", "hi-Latn", "en-IN", "ta"])
def test_uncleared_locales_are_blocked_even_when_digits_match(locale: str) -> None:
    r = check_parity("5 kg", "5 kg", locale)
    assert r.status is ParityStatus.BLOCKED


# ---- regional-balance: no stale or production-only oversupply -------------------------------------
def test_f08_inputs_must_be_recent_resolved_and_market_backed() -> None:
    ok = input_readiness(current_crop_year_start=2026, latest_statistics_crop_year_start=2024,
                         statistics_region_resolved=True, arrival_seasons=3,
                         price_history_seasons=3)  # fmt: skip
    assert ok.ready
    des = input_readiness(current_crop_year_start=2026, latest_statistics_crop_year_start=2014,
                          statistics_region_resolved=True, arrival_seasons=5,
                          price_history_seasons=5)  # fmt: skip
    assert not des.ready and des.reasons == ("STATISTICS_TOO_OLD",)
    prod_only = input_readiness(current_crop_year_start=2026,
                                latest_statistics_crop_year_start=2025,
                                statistics_region_resolved=False, arrival_seasons=0,
                                price_history_seasons=2)  # fmt: skip
    assert set(prod_only.reasons) == {"REGION_NOT_RESOLVED", "ARRIVAL_BASELINE_BELOW_MIN_SEASONS",
                                      "PRICE_HISTORY_BELOW_MIN_SEASONS"}  # fmt: skip
    assert "STATISTICS_FROM_THE_FUTURE" in input_readiness(
        current_crop_year_start=2026, latest_statistics_crop_year_start=2027,
        statistics_region_resolved=True, arrival_seasons=3, price_history_seasons=3).reasons  # fmt: skip
    assert "STATISTICS_MISSING" in input_readiness(
        current_crop_year_start=2026, latest_statistics_crop_year_start=None,
        statistics_region_resolved=True, arrival_seasons=3, price_history_seasons=3).reasons  # fmt: skip


def test_cost_line_unknown_is_never_zero() -> None:
    assert CostLine.unknown().paise is None
