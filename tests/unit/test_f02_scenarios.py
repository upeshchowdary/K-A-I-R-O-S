"""F02-T01..T04 acceptance tests for the scenario simulator core. All data are SYNTHETIC."""

from datetime import UTC, date, datetime
from decimal import Decimal
from fractions import Fraction
from itertools import count
from pathlib import Path
from typing import Literal

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from farmmargin.domain.agronomy.profiles import (
    CitedSource,
    CropApproval,
    YieldRange,
    load_crop_profiles,
)
from farmmargin.domain.scenarios import (
    AreaInput,
    CostLine,
    Estimate,
    FarmConstraints,
    InputSource,
    Loan,
    OptionResult,
    Point,
    QuantileTriple,
    RiskSummary,
    ScenarioComparison,
    ScenarioOption,
    ScenarioRequest,
    SimulationSettings,
    Subsidy,
    Triangular,
    Unavailable,
    Uniform,
    compare_scenarios,
    cvar_exact,
    forecast_price_estimate,
    inverse_cdf,
    profile_yield_estimate,
    uniform_draw,
)
from farmmargin.domain.scenarios.engine import MarginBreakdown
from farmmargin.intelligence.ml.forecast.baselines import PriceForecast
from farmmargin.intelligence.ml.forecast.series import SeriesKey

pytestmark = pytest.mark.unit

ROOT = Path(__file__).resolve().parents[2]
SYN = InputSource(provenance="OBSERVED", reference="SYNTHETIC-ledger")
ASSUMED = InputSource(
    provenance="FARMER_ASSUMED", reference="SYNTHETIC: farmer says 2000 kg/ha", farmer_approved=True
)
SOW, SALE = date(2026, 6, 1), date(2026, 9, 9)


def est(dist: Point | Uniform | Triangular | QuantileTriple, source: InputSource = SYN) -> Estimate:
    return Estimate(distribution=dist, source=source)


def pt(value: int | str) -> Estimate:
    return est(Point(value=Decimal(value)))


def cost(
    line_id: str, category: str, paise: int | Estimate, *, basis: str = "TOTAL", on: date = SOW
) -> CostLine:
    amount = paise if isinstance(paise, Estimate) else pt(paise)
    return CostLine.model_validate(
        {
            "line_id": line_id,
            "category": category,
            "basis": basis,
            "amount_paise": amount,
            "paid_on": on,
        },
        strict=False,
    )


def option(
    option_id: str,
    *,
    kind: str = "ALTERNATIVE",
    variety: str | None = "BPT-5204",
    area: str = "1",
    unit: Literal["ha", "acre"] = "ha",
    yield_: Estimate | Unavailable | None = None,
    price: Estimate | Unavailable | None = None,
    costs: tuple[CostLine, ...] = (),
    **extra: object,
) -> ScenarioOption:
    return ScenarioOption.model_validate(
        {
            "option_id": option_id,
            "label": f"SYNTHETIC {option_id}",
            "kind": kind,
            "crop_id": "paddy-common",
            "variety_id": variety,
            "area": AreaInput(value=Decimal(area), unit=unit, source=SYN),
            "saleable_yield_kg_per_ha": yield_ if yield_ is not None else pt(2000),
            "sale_price_paise_per_kg": price if price is not None else pt(2500),
            "sale_on": SALE,
            "costs": costs or (cost("prod", "PRODUCTION", 2_000_000),),
            **extra,
        },
        strict=False,
    )


def request(
    *options: ScenarioOption,
    opening: int = 3_000_000,
    floor: int = 0,
    water: Decimal | None = None,
    labour: Decimal | None = None,
) -> ScenarioRequest:
    return ScenarioRequest(
        season_id="SYNTHETIC-KHARIF-2026",
        data_label="SYNTHETIC",
        options=options,
        constraints=FarmConstraints(
            opening_cash_paise=opening,
            cash_floor_paise=floor,
            cash_source=SYN,
            water_m3_available=water,
            labour_days_available=labour,
        ),
    )


def run(req: ScenarioRequest, seed: int = 7, iterations: int = 200) -> ScenarioComparison:
    return compare_scenarios(req, SimulationSettings(seed=seed, iterations=iterations))


def by_id(result: ScenarioComparison, option_id: str) -> OptionResult:
    return next(o for o in result.options if o.option_id == option_id)


def summary(result: ScenarioComparison, option_id: str) -> RiskSummary:
    return next(s for s in result.monte_carlo.summaries if s.option_id == option_id)


def margin(result: ScenarioComparison, option_id: str) -> MarginBreakdown:
    central = by_id(result, option_id).central
    assert central is not None
    return central


# --- F02-T01 -------------------------------------------------------------------------------


def test_f02_t01_spec_example_exact_paise_and_cash_timeline() -> None:
    # A: 2,000 kg x Rs 25 = Rs 50,000; production 20,000; logistics 3,000; finance 2,000 (loan
    # Rs 73,000 at 10% simple ACT/365 for 100 days) -> Rs 25,000.
    loan = Loan(
        principal_paise=7_300_000,
        annual_rate=Decimal("0.10"),
        drawdown_on=SOW,
        repay_on=SALE,
        source=SYN,
    )
    assert loan.interest_paise == 200_000
    a = option(
        "A",
        kind="NO_CHANGE",
        costs=(
            cost("prod", "PRODUCTION", 2_000_000, on=date(2026, 6, 5)),
            cost("truck", "SALE_LOGISTICS", 300_000, on=SALE),
        ),
        loan=loan,
    )
    # B: same yield x Rs 26; production 22,000; logistics 4,000; finance charge 2,000 -> 24,000.
    b = option(
        "B",
        price=pt(2600),
        costs=(
            cost("prod", "PRODUCTION", 2_200_000, on=date(2026, 6, 5)),
            cost("truck", "SALE_LOGISTICS", 400_000, on=SALE),
            cost("fee", "FINANCE_CHARGE", 200_000),
        ),
    )
    result = run(request(a, b))
    ra, ca, cb = by_id(result, "A"), margin(result, "A"), margin(result, "B")
    assert ca.gross_sales_paise == 5_000_000
    assert ca.net_margin_paise == 2_500_000
    assert cb.gross_sales_paise == 5_200_000
    assert cb.net_margin_paise == 2_400_000
    assert (ca.finance_costs_paise, cb.finance_costs_paise) == (200_000, 200_000)
    assert result.ranking == ("A", "B")  # A wins although B's price is higher
    assert summary(result, "A").expected_margin_paise == 2_500_000
    assert summary(result, "B").mean_delta_vs_baseline_paise == -100_000
    # Dated cash: loan in, production out, then sale/logistics/repayment on one day.
    assert [
        (p.on, p.inflow_paise, p.outflow_paise, p.closing_balance_paise) for p in ra.timeline
    ] == [
        (SOW, 7_300_000, 0, 10_300_000),
        (date(2026, 6, 5), 0, 2_000_000, 8_300_000),
        (SALE, 5_000_000, 7_800_000, 5_500_000),
    ]
    assert ra.lowest_cash_central_paise == 500_000  # outflows of a day precede its inflows
    for oid in ("A", "B"):  # cash basis closes the loop: closing - opening == margin
        closing = by_id(result, oid).timeline[-1].closing_balance_paise
        assert closing - 3_000_000 == margin(result, oid).net_margin_paise


def test_acre_to_hectare_is_exact_and_rounding_happens_once() -> None:
    assert AreaInput(value=Decimal(1), unit="acre", source=SYN).hectares == Decimal("0.40468564224")
    res = run(request(option("A", kind="NO_CHANGE", area="2.5", unit="acre")), iterations=5)
    assert by_id(res, "A").area_ha == Decimal("1.011714105600")
    assert margin(res, "A").saleable_kg == Decimal("2023.4282112")
    assert margin(res, "A").gross_sales_paise == 5_058_571  # 5,058,570.528 rounded half-up once


# --- F02-T02 -------------------------------------------------------------------------------


def test_f02_t02_infeasible_options_shown_but_never_ranked() -> None:
    a = option(
        "A",
        kind="NO_CHANGE",
        yield_=pt(1000),
        price=pt(2000),
        costs=(cost("prod", "PRODUCTION", 800_000),),
        water_m3=Decimal(1000),
    )
    richer = option(
        "B",
        yield_=pt(3000),
        price=pt(2000),
        costs=(cost("prod", "PRODUCTION", 3_000_000),),
        water_m3=Decimal(1000),
    )
    thirsty = option("C", water_m3=Decimal(5000), costs=(cost("prod", "PRODUCTION", 100_000),))
    off_stage = option(
        "D",
        water_m3=Decimal(10),
        calendar_violation="SYNTHETIC: past sowing",
        costs=(cost("prod", "PRODUCTION", 100_000),),
    )
    # Central cost Rs 8,500 fits Rs 10,000 cash; the stated upper cost Rs 12,000 does not.
    ranged = option(
        "E",
        water_m3=Decimal(10),
        costs=(
            cost("prod", "PRODUCTION", est(Uniform(low=Decimal(500_000), high=Decimal(1_200_000)))),
        ),
    )
    res = run(
        request(a, richer, thirsty, off_stage, ranged, opening=1_000_000, water=Decimal(3000))
    )
    assert margin(res, "B").net_margin_paise > margin(res, "A").net_margin_paise
    assert by_id(res, "B").status == "INFEASIBLE"
    assert by_id(res, "B").infeasible_reasons[0].startswith("CASH_BELOW_APPROVED_FLOOR")
    assert summary(res, "B").probability_liquidity_breach == Decimal(1)
    assert by_id(res, "C").infeasible_reasons == ("WATER_M3_EXCEEDED: needs 5000, available 3000",)
    assert by_id(res, "D").infeasible_reasons[0].startswith("CALENDAR_NOT_ADMISSIBLE")
    assert by_id(res, "E").lowest_cash_central_paise == 150_000
    assert by_id(res, "E").status == "INFEASIBLE"
    assert res.ranking == ("A",)
    assert res.options[0].option_id == "A"  # baseline shown, not hidden
    assert res.unchecked_constraints == ("land_available_ha", "labour_days_available")


def test_resource_requirement_unknown_when_constraint_given_is_unsupported() -> None:
    res = run(request(option("A", kind="NO_CHANGE"), labour=Decimal(30)))
    ra = by_id(res, "A")
    assert ra.status == "UNSUPPORTED" and ra.central is None
    assert ra.missing == ("labour_days: MISSING (labour constraint given)",)
    assert res.ranking == () and res.monte_carlo.status == "NOT_RUN"


def test_unknown_is_never_zero_and_unverified_subsidy_not_counted() -> None:
    no_costs = option("A", kind="NO_CHANGE", costs=(cost("truck", "SALE_LOGISTICS", 1),))
    unpriced = option("B", price=Unavailable(reason="FORECAST_ABSTAINED:SPARSE_HISTORY"))
    subsidy = option(
        "C",
        subsidies=(
            Subsidy(subsidy_id="pm-x", amount_paise=500_000, expected_on=SALE, status="PROJECTED"),
            Subsidy(
                subsidy_id="ap-y",
                amount_paise=100_000,
                expected_on=SALE,
                status="SANCTIONED_VERIFIED",
                evidence_ref="SYNTHETIC-sanction",
            ),
        ),
    )
    res = run(request(no_costs, unpriced, subsidy), iterations=5)
    assert by_id(res, "A").missing == ("production_costs: MISSING",)
    assert by_id(res, "B").missing == (
        "sale_price_paise_per_kg: FORECAST_ABSTAINED:SPARSE_HISTORY",
    )
    rc = by_id(res, "C")
    assert margin(res, "C").verified_other_revenue_paise == 100_000
    assert margin(res, "C").net_margin_paise == 5_000_000 - 2_000_000 + 100_000
    assert rc.excluded_subsidies == ("pm-x: PROJECTED not counted",)


# --- F02-T03 -------------------------------------------------------------------------------


def test_f02_t03_toy_cvar_exact() -> None:
    assert cvar_exact([0, 10, 20, 30], Fraction(3, 4)) == 30
    assert cvar_exact([30, 0, 20, 10], Fraction(1, 2)) == 25
    assert cvar_exact([0, 10, 20, 30], Fraction(3, 5)) == Fraction(105, 4)  # (30 + 0.6*20)/1.6
    assert cvar_exact([0, 10, 20, 30], Fraction(0)) == 15
    with pytest.raises(ValueError):
        cvar_exact([0, 10], Fraction(1))


def test_quantile_and_triangular_inverse_cdf_hit_stated_points() -> None:
    triple = QuantileTriple(p10=Decimal(2000), p50=Decimal(2400), p90=Decimal(3000))
    for u, expected in (("0.1", 2000), ("0.5", 2400), ("0.9", 3000), ("0", 1900), ("1", 3150)):
        assert inverse_cdf(triple, Decimal(u)) == expected
    tri = Triangular(low=Decimal(0), mode=Decimal(25), high=Decimal(100))
    assert inverse_cdf(tri, Decimal("0.25")) == 25
    with pytest.raises(ValueError):
        QuantileTriple(p10=Decimal(100), p50=Decimal(1000), p90=Decimal(1200))  # Q(0) < 0
    draw = uniform_draw(1, 0, "yield")
    assert 0 < draw < 1 and draw == uniform_draw(1, 0, "yield") != uniform_draw(2, 0, "yield")


def _uncertain(
    option_id: str, kind: str, y: tuple[int, int, int], p: tuple[int, int, int], c: tuple[int, int]
) -> ScenarioOption:
    return option(
        option_id,
        kind=kind,
        yield_=est(Triangular(low=Decimal(y[0]), mode=Decimal(y[1]), high=Decimal(y[2]))),
        price=est(QuantileTriple(p10=Decimal(p[0]), p50=Decimal(p[1]), p90=Decimal(p[2]))),
        costs=(cost("prod", "PRODUCTION", est(Uniform(low=Decimal(c[0]), high=Decimal(c[1])))),),
    )


@pytest.mark.property
@settings(max_examples=25, deadline=None)
@given(
    y=st.tuples(st.integers(0, 3000), st.integers(0, 3000), st.integers(0, 3000)).map(sorted),
    p=st.tuples(st.integers(2000, 3000), st.integers(0, 400), st.integers(0, 2000)),
    c=st.tuples(st.integers(0, 10**6), st.integers(0, 10**6)).map(sorted),
    seed=st.integers(0, 2**63 - 1),
)
def test_f02_t03_controlled_equal_alternatives_have_zero_paired_effect(
    y: list[int], p: tuple[int, int, int], c: list[int], seed: int
) -> None:
    price = (p[0], p[0] + p[1], p[0] + p[1] + p[2])
    yy, cc = (y[0], y[1], y[2]), (c[0], c[1])
    res = run(
        request(
            _uncertain("A", "NO_CHANGE", yy, price, cc),
            _uncertain("B", "ALTERNATIVE", yy, price, cc),
            opening=10**9,
        ),
        seed=seed,
        iterations=30,
    )
    sa, sb = summary(res, "A"), summary(res, "B")
    assert sb.mean_delta_vs_baseline_paise == 0
    assert sb.probability_worse_than_baseline == 0
    assert sa.model_dump(exclude={"option_id"}) == sb.model_dump(exclude={"option_id"})


def test_f02_t03_seeded_replay_identical_and_seed_matters() -> None:
    req = request(
        _uncertain(
            "A", "NO_CHANGE", (1500, 2000, 2600), (2000, 2400, 3000), (1_500_000, 2_500_000)
        ),
        opening=10**8,
    )
    first, again, other = run(req, seed=11), run(req, seed=11), run(req, seed=12)
    assert first == again  # bit-identical: exact Decimal sampling, tolerance zero
    assert len(first.inputs_sha256) == 64 and first.seed == 11 and first.iterations == 200
    assert first.inputs_sha256 != other.inputs_sha256
    sa, so = summary(first, "A"), summary(other, "A")
    assert sa.expected_margin_paise != so.expected_margin_paise
    assert sa.p10_margin_paise <= sa.p50_margin_paise <= sa.p90_margin_paise
    assert sa.mean_standard_error_paise is not None and sa.mean_standard_error_paise > 0
    assert first.provenance_summary == {"OBSERVED": 4}


# --- F02-T04 -------------------------------------------------------------------------------


def test_f02_t04_unknown_cultivar_and_missing_yield_never_fabricated() -> None:
    unknown = option("A", kind="NO_CHANGE", variety=None)
    no_yield = option("B", yield_=Unavailable(reason="NO_YIELD_BASIS: no crop model, no weather"))
    forecast_yield = option(
        "C",
        yield_=est(Point(value=Decimal(2000)), InputSource(provenance="FORECAST", reference="x")),
    )
    unapproved = option(
        "D",
        variety=None,
        yield_=est(
            Point(value=Decimal(2000)), ASSUMED.model_copy(update={"farmer_approved": False})
        ),
    )
    res = run(request(unknown, no_yield, forecast_yield, unapproved), iterations=5)
    ra = by_id(res, "A")
    assert ra.status == "UNSUPPORTED" and ra.scientific_support == "UNSUPPORTED"
    assert ra.missing[0].startswith("variety_id: UNKNOWN_CULTIVAR") and ra.central is None
    rb = by_id(res, "B")
    assert rb.scientific_support == "UNKNOWN" and rb.central is None
    assert by_id(res, "C").missing == ("saleable_yield_kg_per_ha: PROVENANCE_FORECAST_NOT_ALLOWED",)
    assert by_id(res, "D").missing == ("saleable_yield_kg_per_ha: ASSUMPTION_NOT_APPROVED",)
    assert res.ranking == () and res.monte_carlo.summaries == ()


def test_f02_t04_approved_assumed_yield_is_used_and_labelled() -> None:
    a = option("A", kind="NO_CHANGE", variety=None, yield_=est(Point(value=Decimal(2000)), ASSUMED))
    res = run(request(a), iterations=10)
    ra = by_id(res, "A")
    assert ra.status == "FEASIBLE" and ra.scientific_support == "NOT_MODELLED"
    assert ra.yield_provenance == "FARMER_ASSUMED"
    assert ra.assumptions == (
        "saleable_yield_kg_per_ha ASSUMED: SYNTHETIC: farmer says 2000 kg/ha",
    )
    assert summary(res, "A").assumption_based
    assert res.scientific_model == "NONE_ASSUMPTION_BASED" and "DSSAT" in res.scientific_note
    assert res.provenance_summary == {"OBSERVED": 3, "FARMER_ASSUMED": 1}


def test_f02_t04_timeout_is_typed_without_partial_statistics() -> None:
    ticks = count(0, 1_000_000_000)  # each clock read advances one second
    res = compare_scenarios(
        request(option("A", kind="NO_CHANGE")),
        SimulationSettings(seed=1, iterations=1000, time_budget_ms=1000),
        clock_ns=lambda: next(ticks),
    )
    mc = res.monte_carlo
    assert mc.status == "TIMEOUT" and mc.summaries == () and mc.iterations_completed == 1
    assert margin(res, "A").net_margin_paise == 3_000_000  # exact part stays available
    assert res.ranking_basis.startswith("FEASIBLE_ONLY: deterministic central margin")


def test_reviewed_profile_only_when_approved_and_forecast_contract_gates() -> None:
    registry, _ = load_crop_profiles(
        ROOT / "data/reference/agronomy/crop_profiles.yaml", ROOT / "data/reference/crops.yaml"
    )
    repo = registry.profiles[0]
    assert profile_yield_estimate(repo) == Unavailable(reason="PROFILE_NOT_APPROVED:REVIEWED")
    with_yield = repo.model_copy(
        update={
            "expected_yield": YieldRange(
                low=Decimal(20),
                high=Decimal(25),
                unit="quintal/acre",
                year="SYNTHETIC",
                uncertainty="SYNTHETIC",
                citation=CitedSource(
                    source_id="synthetic",
                    title="SYNTHETIC",
                    reference="SYNTHETIC",
                    published_year=2025,
                ),
            )
        }
    )
    approved = with_yield.model_copy(
        update={
            "approval": CropApproval(
                status="APPROVED",
                ai_review="SYNTHETIC",
                approved_by="owner",
                approved_at=datetime(2026, 12, 9, tzinfo=UTC),
                profile_sha256=with_yield.profile_sha256,
            )
        }
    )
    got = profile_yield_estimate(approved)
    assert isinstance(got, Estimate) and got.source.provenance == "REVIEWED_PROFILE"
    assert got.distribution == Uniform(low=Decimal("4942.107629"), high=Decimal("6177.634537"))

    issued = datetime(2026, 9, 1, 3, 30, tzinfo=UTC)
    fc = PriceForecast(
        key=SeriesKey(
            market_id="SYN", crop_id="paddy-common", variety_id="UNSPECIFIED", grade_id="FAQ"
        ),
        method="ROLLING_MEDIAN_28",
        model_version="m01-baseline-v1",
        issue_time=issued,
        issue_date=date(2026, 9, 1),
        horizon_days=8,
        target_date=SALE,
        expires_at=datetime(2026, 9, 2, 3, 30, tzinfo=UTC),
        support="SUPPORTED",
        reason=None,
        p10=Decimal("22.5"),
        p50=Decimal("24"),
        p90=Decimal("26.25"),
        uncertainty="EMPIRICAL_RESIDUAL_QUANTILES",
        residual_count=40,
        data_cutoff=issued,
        inputs_sha256="ab" * 32,
    )
    price = forecast_price_estimate(fc, sale_on=SALE, as_of=issued)
    assert isinstance(price, Estimate) and price.source.provenance == "FORECAST"
    assert price.distribution == QuantileTriple(
        p10=Decimal(2250), p50=Decimal(2400), p90=Decimal(2625)
    )
    assert forecast_price_estimate(fc, sale_on=date(2026, 9, 10), as_of=issued) == Unavailable(
        reason="FORECAST_TARGET_DATE_MISMATCH"
    )
    late = datetime(2026, 9, 3, tzinfo=UTC)
    assert forecast_price_estimate(fc, sale_on=SALE, as_of=late) == Unavailable(
        reason="FORECAST_EXPIRED"
    )
    abstained = fc.model_copy(
        update={
            "support": "ABSTAINED",
            "reason": "NO_RECENT_PRICE",
            "p10": None,
            "p50": None,
            "p90": None,
        }
    )
    assert forecast_price_estimate(abstained, sale_on=SALE, as_of=issued) == Unavailable(
        reason="FORECAST_ABSTAINED:NO_RECENT_PRICE"
    )
