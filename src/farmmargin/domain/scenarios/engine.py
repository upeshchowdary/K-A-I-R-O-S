"""F02 Alternative Future Simulator core: exact cashflows, hard feasibility, paired Monte Carlo.

Accounting (cash basis, projected; no non-cash or opportunity cost):
``gross = round(area_ha * saleable_yield_kg_per_ha * price_paise_per_kg)``;
``net_sales = gross - sale_logistics``;
``net_margin = net_sales + verified_subsidy - production - finance`` where finance is loan
interest plus finance charges. Loan principal moves cash but is not margin. Every amount is
rounded half-up to integer paise once at its line.

Feasibility is a hard bound: the cumulative cash position is checked on a worst-case path
(every outflow at the upper end of its stated support, every inflow at the lower end; outflows
of a date before its inflows). Options below the approved floor, over land/labour/water, or not
calendar-admissible are INFEASIBLE and never ranked. Ranking is not a recommendation.

Monte Carlo: counter-based uniforms ``u = (2k + 1) / 2^65`` with ``k`` the first 64 bits of
SHA-256(seed, draw, stream key); exact Decimal, no floats, platform independent. Streams are
keyed by uncertainty role (``yield``, ``price``, ``cost:<line>`` or an explicit ``crn_key``), so
all options share common random numbers; roles are sampled independently (no dependence model).
"""

import hashlib
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, localcontext
from fractions import Fraction
from typing import Final, Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty, canonical_hash
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel
from farmmargin.domain.scenarios.inputs import (
    CostLine,
    Distribution,
    Estimate,
    FarmConstraints,
    InputSource,
    MaybeEstimate,
    Point,
    Provenance,
    QuantileTriple,
    ScenarioOption,
    ScenarioRequest,
    Triangular,
    Unavailable,
    Uniform,
    central_value,
    quantize_value,
    support_bounds,
)
from farmmargin.domain.scenarios.risk import (
    cvar_exact,
    empirical_quantile,
    mean_exact,
    round_half_up,
    standard_error,
)

POLICY_ID: Final = "fm-f02-scenario-2026-12"
RNG_ID: Final = "fm-f02-crn-sha256-v1"
SCIENTIFIC_NOTE = (
    "No crop model: DSSAT/crop simulation is out of scope until F02-T05 local field-trial "
    "validation. Yields are observed, approved-profile or farmer-assumed inputs, never predicted; "
    "weather is not represented."
)
DEPENDENCE_NOTE = (
    "Input distributions are the sources' stated uncertainty, uncalibrated; yield, price and "
    "each cost are sampled independently (no estimated correlation)."
)
_PROB = Decimal("0.000001")
_YIELD_OK: frozenset[str] = frozenset({"OBSERVED", "REVIEWED_PROFILE", "FARMER_ASSUMED"})
_PRICE_OK: frozenset[str] = frozenset({"OBSERVED", "FORECAST", "FARMER_ASSUMED"})
_COST_OK: frozenset[str] = frozenset({"OBSERVED", "REVIEWED_PROFILE", "FARMER_ASSUMED"})
_FACT_OK: frozenset[str] = frozenset({"OBSERVED", "FARMER_ASSUMED"})

OptionStatus = Literal["FEASIBLE", "INFEASIBLE", "UNSUPPORTED"]
ScientificSupport = Literal["UNKNOWN", "UNSUPPORTED", "NOT_MODELLED"]


class SimulationSettings(StrictModel):
    seed: int = Field(ge=0, le=2**63 - 1)
    iterations: int = Field(default=1000, ge=1, le=50_000)
    time_budget_ms: int = Field(default=10_000, ge=1, le=120_000)
    cvar_alpha: ExactDecimal = Field(default=Decimal("0.95"), ge=0, lt=1)
    # Risk aversion has no approved default (spec: stakeholder approval); 0 ranks by expectation.
    risk_lambda: ExactDecimal = Field(default=Decimal("0"), ge=0, le=10)


class CashPoint(StrictModel):
    on: date
    inflow_paise: int
    outflow_paise: int
    lowest_balance_paise: int  # after the date's outflows, before its inflows
    closing_balance_paise: int


class MarginBreakdown(StrictModel):
    basis: Literal["CASH_PROJECTED_CENTRAL"] = "CASH_PROJECTED_CENTRAL"
    saleable_kg: Decimal
    gross_sales_paise: int
    sale_logistics_paise: int
    net_sales_paise: int
    verified_other_revenue_paise: int
    production_costs_paise: int
    finance_costs_paise: int
    net_margin_paise: int


class OptionResult(StrictModel):
    option_id: NonEmpty
    label: NonEmpty
    kind: Literal["NO_CHANGE", "ALTERNATIVE"]
    status: OptionStatus
    missing: tuple[str, ...]
    infeasible_reasons: tuple[str, ...]
    scientific_support: ScientificSupport
    yield_provenance: Provenance | None
    assumptions: tuple[str, ...]
    provenance: dict[str, str]
    area_ha: Decimal
    central: MarginBreakdown | None
    timeline: tuple[CashPoint, ...]
    lowest_cash_central_paise: int | None
    lowest_cash_worst_case_paise: int | None
    excluded_subsidies: tuple[str, ...]


class RiskSummary(StrictModel):
    option_id: NonEmpty
    assumption_based: bool
    expected_margin_paise: int
    mean_standard_error_paise: Decimal | None
    p10_margin_paise: int
    p50_margin_paise: int
    p90_margin_paise: int
    loss_count: int
    probability_of_loss: Decimal
    cvar_alpha: Decimal
    cvar_loss_paise: int  # loss = -margin
    liquidity_breach_count: int
    probability_liquidity_breach: Decimal
    mean_delta_vs_baseline_paise: int | None
    probability_worse_than_baseline: Decimal | None
    score_paise: int  # expected margin - lambda * CVaR


class MonteCarloResult(StrictModel):
    status: Literal["COMPLETED", "TIMEOUT", "NOT_RUN"]
    rng: Literal["fm-f02-crn-sha256-v1"] = RNG_ID
    seed: int
    iterations_requested: int
    iterations_completed: int
    time_budget_ms: int
    summaries: tuple[RiskSummary, ...]
    note: NonEmpty


class ScenarioComparison(StrictModel):
    policy_id: Literal["fm-f02-scenario-2026-12"] = POLICY_ID
    policy_status: Literal["PROVISIONAL"] = "PROVISIONAL"
    data_label: Literal["SYNTHETIC", "FARM"]
    season_id: NonEmpty
    inputs_sha256: NonEmpty
    seed: int
    iterations: int
    scientific_model: Literal["NONE_ASSUMPTION_BASED"] = "NONE_ASSUMPTION_BASED"
    scientific_note: NonEmpty = SCIENTIFIC_NOTE
    calibration: Literal["UNCALIBRATED_STATED_INPUTS"] = "UNCALIBRATED_STATED_INPUTS"
    dependence_note: NonEmpty = DEPENDENCE_NOTE
    options: tuple[OptionResult, ...]
    ranking: tuple[str, ...]
    ranking_basis: NonEmpty
    unchecked_constraints: tuple[str, ...]
    provenance_summary: dict[str, int]
    monte_carlo: MonteCarloResult


@dataclass(frozen=True)
class _Resolved:
    option: ScenarioOption
    area_ha: Decimal
    yield_est: Estimate
    price_est: Estimate
    costs: tuple[tuple[CostLine, Estimate], ...]


@dataclass(frozen=True)
class _Values:
    yield_kg_ha: Decimal
    price: Decimal
    costs: dict[str, Decimal]
    cost_yield_kg_ha: Decimal  # quantity basis for per-kg costs


@dataclass(frozen=True)
class _Eval:
    breakdown: MarginBreakdown
    timeline: tuple[CashPoint, ...]
    lowest_cash: int


def _paise(value: Decimal) -> int:
    with localcontext(WORK_CONTEXT):
        return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _source_problem(source: InputSource, allowed: frozenset[str]) -> str | None:
    if source.provenance not in allowed:
        return f"PROVENANCE_{source.provenance}_NOT_ALLOWED"
    if source.provenance == "FARMER_ASSUMED" and not source.farmer_approved:
        return "ASSUMPTION_NOT_APPROVED"
    return None


def _check(
    name: str, value: MaybeEstimate, allowed: frozenset[str], missing: list[str]
) -> Estimate | None:
    if value is None:
        missing.append(f"{name}: MISSING")
        return None
    if isinstance(value, Unavailable):
        missing.append(f"{name}: {value.reason}")
        return None
    problem = _source_problem(value.source, allowed)
    if problem is not None:
        missing.append(f"{name}: {problem}")
        return None
    return value


def _resolve(
    option: ScenarioOption, constraints: FarmConstraints
) -> tuple[_Resolved | None, list[str], ScientificSupport]:
    missing: list[str] = []
    for name, source in (("area", option.area.source), ("opening_cash", constraints.cash_source)):
        problem = _source_problem(source, _FACT_OK)
        if problem is not None:
            missing.append(f"{name}: {problem}")
    if option.loan is not None:
        problem = _source_problem(option.loan.source, _FACT_OK)
        if problem is not None:
            missing.append(f"loan: {problem}")
    yield_est = _check(
        "saleable_yield_kg_per_ha", option.saleable_yield_kg_per_ha, _YIELD_OK, missing
    )
    science: ScientificSupport = "NOT_MODELLED" if yield_est is not None else "UNKNOWN"
    if (
        yield_est is not None
        and option.variety_id is None
        and yield_est.source.provenance != "FARMER_ASSUMED"
    ):
        missing.append(
            "variety_id: UNKNOWN_CULTIVAR (only a farmer-approved assumed yield applies)"
        )
        science = "UNSUPPORTED"
    price_est = _check(
        "sale_price_paise_per_kg", option.sale_price_paise_per_kg, _PRICE_OK, missing
    )
    if not any(c.category == "PRODUCTION" for c in option.costs):
        missing.append("production_costs: MISSING")
    costs: list[tuple[CostLine, Estimate]] = []
    for line in option.costs:
        est = _check(f"cost:{line.line_id}", line.amount_paise, _COST_OK, missing)
        if est is not None:
            costs.append((line, est))
    if constraints.labour_days_available is not None and option.labour_days is None:
        missing.append("labour_days: MISSING (labour constraint given)")
    if constraints.water_m3_available is not None and option.water_m3 is None:
        missing.append("water_m3: MISSING (water constraint given)")
    if missing or yield_est is None or price_est is None:
        return None, missing, science
    resolved = _Resolved(option, option.area.hectares, yield_est, price_est, tuple(costs))
    return resolved, missing, science


def _evaluate(r: _Resolved, v: _Values, opening_cash: int) -> _Eval:
    option = r.option
    with localcontext(WORK_CONTEXT):
        saleable_kg = r.area_ha * v.yield_kg_ha
        cost_kg = r.area_ha * v.cost_yield_kg_ha
        gross = _paise(saleable_kg * v.price)
        flows: list[tuple[date, int]] = [(option.sale_paid_on or option.sale_on, gross)]
        buckets = {"PRODUCTION": 0, "SALE_LOGISTICS": 0, "FINANCE_CHARGE": 0}
        for line, _ in r.costs:
            qty = {"TOTAL": Decimal(1), "PER_HA": r.area_ha, "PER_KG_SOLD": cost_kg}[line.basis]
            amount = _paise(v.costs[line.line_id] * qty)
            buckets[line.category] += amount
            flows.append((line.paid_on, -amount))
    finance = buckets["FINANCE_CHARGE"]
    if option.loan is not None:
        loan = option.loan
        finance += loan.interest_paise
        flows.append((loan.drawdown_on, loan.principal_paise))
        flows.append((loan.repay_on, -(loan.principal_paise + loan.interest_paise)))
    other = 0
    for subsidy in option.subsidies:
        if subsidy.status == "SANCTIONED_VERIFIED":
            other += subsidy.amount_paise
            flows.append((subsidy.expected_on, subsidy.amount_paise))
    net_sales = gross - buckets["SALE_LOGISTICS"]
    breakdown = MarginBreakdown(
        saleable_kg=saleable_kg,
        gross_sales_paise=gross,
        sale_logistics_paise=buckets["SALE_LOGISTICS"],
        net_sales_paise=net_sales,
        verified_other_revenue_paise=other,
        production_costs_paise=buckets["PRODUCTION"],
        finance_costs_paise=finance,
        net_margin_paise=net_sales + other - buckets["PRODUCTION"] - finance,
    )
    timeline: list[CashPoint] = []
    balance = lowest = opening_cash
    for day in sorted({d for d, _ in flows}):
        inflow = sum(a for d, a in flows if d == day and a > 0)
        outflow = -sum(a for d, a in flows if d == day and a < 0)
        after_out = balance - outflow
        balance = after_out + inflow
        lowest = min(lowest, after_out)
        timeline.append(
            CashPoint(
                on=day,
                inflow_paise=inflow,
                outflow_paise=outflow,
                lowest_balance_paise=after_out,
                closing_balance_paise=balance,
            )
        )
    return _Eval(breakdown, tuple(timeline), lowest)


def _fixed_values(r: _Resolved, pick: Callable[[Distribution, bool], Decimal]) -> _Values:
    """pick(dist, is_outflow) chooses the central value or the adverse support bound."""
    return _Values(
        yield_kg_ha=pick(r.yield_est.distribution, False),
        price=pick(r.price_est.distribution, False),
        costs={line.line_id: pick(est.distribution, True) for line, est in r.costs},
        cost_yield_kg_ha=pick(r.yield_est.distribution, True),
    )


def _central(dist: Distribution, _: bool) -> Decimal:
    return central_value(dist)


def _adverse(dist: Distribution, outflow: bool) -> Decimal:
    low, high = support_bounds(dist)
    return quantize_value(high if outflow else low)


def uniform_draw(seed: int, draw: int, key: str) -> Decimal:
    """Exact uniform in (0, 1): midpoint of one of 2^64 equal cells."""
    digest = hashlib.sha256(f"{RNG_ID}|{seed}|{draw}|{key}".encode()).digest()
    k = int.from_bytes(digest[:8], "big")
    with localcontext(WORK_CONTEXT):
        return Decimal(2 * k + 1) / Decimal(2**65)


def inverse_cdf(dist: Distribution, u: Decimal) -> Decimal:
    """Inverse CDF at u, quantized half-up to 6 places (the only sampling rounding step)."""
    with localcontext(WORK_CONTEXT):
        if isinstance(dist, Point):
            value = dist.value
        elif isinstance(dist, Uniform):
            value = dist.low + u * (dist.high - dist.low)
        elif isinstance(dist, Triangular):
            width = dist.high - dist.low
            if width == 0:
                value = dist.low
            elif u * width < dist.mode - dist.low:
                value = dist.low + (u * width * (dist.mode - dist.low)).sqrt()
            else:
                value = dist.high - ((1 - u) * width * (dist.high - dist.mode)).sqrt()
        else:
            value = _quantile_triple(dist, u)
        return quantize_value(value)


def _quantile_triple(dist: QuantileTriple, u: Decimal) -> Decimal:
    half, span = Decimal("0.5"), Decimal("0.4")
    slope = (dist.p50 - dist.p10) if u < half else (dist.p90 - dist.p50)
    return dist.p50 + (u - half) * slope / span


def _stream(est: Estimate, role: str) -> str:
    return est.crn_key or role


def _provenance(option: ScenarioOption) -> tuple[dict[str, str], tuple[str, ...]]:
    sources: list[tuple[str, InputSource]] = [("area", option.area.source)]
    for name, value in (
        ("saleable_yield_kg_per_ha", option.saleable_yield_kg_per_ha),
        ("sale_price_paise_per_kg", option.sale_price_paise_per_kg),
    ):
        if isinstance(value, Estimate):
            sources.append((name, value.source))
    sources += [
        (f"cost:{c.line_id}", c.amount_paise.source)
        for c in option.costs
        if isinstance(c.amount_paise, Estimate)
    ]
    if option.loan is not None:
        sources.append(("loan", option.loan.source))
    labels: dict[str, str] = {name: src.provenance for name, src in sources}
    assumed = tuple(
        f"{name} ASSUMED: {src.reference}"
        for name, src in sources
        if src.provenance == "FARMER_ASSUMED"
    )
    return labels, assumed


def _prob(count: int, n: int) -> Decimal:
    return round_half_up(Fraction(count, n), _PROB)


def compare_scenarios(
    request: ScenarioRequest,
    settings: SimulationSettings,
    *,
    clock_ns: Callable[[], int] = time.monotonic_ns,
) -> ScenarioComparison:
    constraints = request.constraints
    opening = constraints.opening_cash_paise
    results: list[OptionResult] = []
    simulate: list[tuple[_Resolved, OptionResult]] = []
    for option in request.options:
        resolved, missing, science = _resolve(option, constraints)
        labels, assumed = _provenance(option)
        yield_prov = (
            option.saleable_yield_kg_per_ha.source.provenance
            if isinstance(option.saleable_yield_kg_per_ha, Estimate)
            else None
        )
        excluded = tuple(
            f"{s.subsidy_id}: {s.status} not counted"
            for s in option.subsidies
            if s.status != "SANCTIONED_VERIFIED"
        )

        def build(
            status: OptionStatus,
            missing: tuple[str, ...] = (),
            reasons: tuple[str, ...] = (),
            central: _Eval | None = None,
            worst: _Eval | None = None,
            option: ScenarioOption = option,
            science: ScientificSupport = science,
            labels: dict[str, str] = labels,
            assumed: tuple[str, ...] = assumed,
            yield_prov: Provenance | None = yield_prov,
            excluded: tuple[str, ...] = excluded,
        ) -> OptionResult:
            return OptionResult(
                option_id=option.option_id,
                label=option.label,
                kind=option.kind,
                status=status,
                missing=missing,
                infeasible_reasons=reasons,
                scientific_support=science,
                yield_provenance=yield_prov,
                assumptions=assumed,
                provenance=labels,
                area_ha=option.area.hectares,
                central=central.breakdown if central else None,
                timeline=central.timeline if central else (),
                lowest_cash_central_paise=central.lowest_cash if central else None,
                lowest_cash_worst_case_paise=worst.lowest_cash if worst else None,
                excluded_subsidies=excluded,
            )

        if resolved is None:
            results.append(build("UNSUPPORTED", missing=tuple(missing)))
            continue
        central = _evaluate(resolved, _fixed_values(resolved, _central), opening)
        worst = _evaluate(resolved, _fixed_values(resolved, _adverse), opening)
        reasons: list[str] = []
        if worst.lowest_cash < constraints.cash_floor_paise:
            reasons.append(
                f"CASH_BELOW_APPROVED_FLOOR: worst-case lowest cash {worst.lowest_cash} paise "
                f"< floor {constraints.cash_floor_paise} paise"
            )
        for name, need, have in (
            ("LAND", resolved.area_ha, constraints.land_available_ha),
            ("LABOUR_DAYS", option.labour_days, constraints.labour_days_available),
            ("WATER_M3", option.water_m3, constraints.water_m3_available),
        ):
            if have is not None and need is not None and need > have:
                reasons.append(f"{name}_EXCEEDED: needs {need}, available {have}")
        if option.calendar_violation is not None:
            reasons.append(f"CALENDAR_NOT_ADMISSIBLE: {option.calendar_violation}")
        status: OptionStatus = "INFEASIBLE" if reasons else "FEASIBLE"
        result = build(status, reasons=tuple(reasons), central=central, worst=worst)
        results.append(result)
        simulate.append((resolved, result))

    mc = _monte_carlo(simulate, request, settings, clock_ns)
    feasible = [r for r in results if r.status == "FEASIBLE"]
    if mc.status == "COMPLETED":
        score = {s.option_id: s.score_paise for s in mc.summaries}
        ranked = sorted(feasible, key=lambda r: (-score[r.option_id], r.option_id))
        basis = (
            f"FEASIBLE_ONLY: expected margin - {settings.risk_lambda} x CVaR_{settings.cvar_alpha}"
            "(loss = -margin); not a recommendation"
        )
    else:
        ranked = sorted(
            feasible,
            key=lambda r: (-(r.central.net_margin_paise if r.central else 0), r.option_id),
        )
        basis = "FEASIBLE_ONLY: deterministic central margin (Monte Carlo not completed)"
    summary: dict[str, int] = {}
    for r in results:
        for prov in r.provenance.values():
            summary[prov] = summary.get(prov, 0) + 1
    unchecked = tuple(
        name
        for name, value in (
            ("land_available_ha", constraints.land_available_ha),
            ("labour_days_available", constraints.labour_days_available),
            ("water_m3_available", constraints.water_m3_available),
        )
        if value is None
    )
    inputs_hash = canonical_hash(
        {
            "policy": POLICY_ID,
            "rng": RNG_ID,
            "request": request.model_dump(mode="json"),
            "settings": settings.model_dump(mode="json"),
        }
    )
    return ScenarioComparison(
        data_label=request.data_label,
        season_id=request.season_id,
        inputs_sha256=inputs_hash,
        seed=settings.seed,
        iterations=settings.iterations,
        options=tuple(results),
        ranking=tuple(r.option_id for r in ranked),
        ranking_basis=basis,
        unchecked_constraints=unchecked,
        provenance_summary=summary,
        monte_carlo=mc,
    )


def _monte_carlo(
    simulate: list[tuple[_Resolved, OptionResult]],
    request: ScenarioRequest,
    settings: SimulationSettings,
    clock_ns: Callable[[], int],
) -> MonteCarloResult:
    def outcome(
        status: Literal["COMPLETED", "TIMEOUT", "NOT_RUN"],
        completed: int,
        summaries: tuple[RiskSummary, ...],
        note: str,
    ) -> MonteCarloResult:
        return MonteCarloResult(
            status=status,
            seed=settings.seed,
            iterations_requested=settings.iterations,
            iterations_completed=completed,
            time_budget_ms=settings.time_budget_ms,
            summaries=summaries,
            note=note,
        )

    if not simulate:
        return outcome("NOT_RUN", 0, (), "No supported option to simulate")
    opening = request.constraints.opening_cash_paise
    floor = request.constraints.cash_floor_paise
    margins: dict[str, list[int]] = {r.option.option_id: [] for r, _ in simulate}
    breaches: dict[str, int] = {r.option.option_id: 0 for r, _ in simulate}
    budget_ns = settings.time_budget_ms * 1_000_000
    start = clock_ns()
    for draw in range(settings.iterations):
        if clock_ns() - start > budget_ns:
            return outcome(
                "TIMEOUT", draw, (), "Time budget exhausted; no partial Monte Carlo statistics"
            )
        cache: dict[str, Decimal] = {}

        def sample(
            est: Estimate, role: str, draw: int = draw, cache: dict[str, Decimal] = cache
        ) -> Decimal:
            key = _stream(est, role)
            if key not in cache:
                cache[key] = uniform_draw(settings.seed, draw, key)
            return inverse_cdf(est.distribution, cache[key])

        for r, _ in simulate:
            y = sample(r.yield_est, "yield")
            values = _Values(
                yield_kg_ha=y,
                price=sample(r.price_est, "price"),
                costs={ln.line_id: sample(e, f"cost:{ln.line_id}") for ln, e in r.costs},
                cost_yield_kg_ha=y,
            )
            ev = _evaluate(r, values, opening)
            margins[r.option.option_id].append(ev.breakdown.net_margin_paise)
            breaches[r.option.option_id] += ev.lowest_cash < floor
    n = settings.iterations
    alpha = Fraction(settings.cvar_alpha)
    lam = Fraction(settings.risk_lambda)
    baseline = next((r.option.option_id for r, _ in simulate if r.option.kind == "NO_CHANGE"), None)
    summaries: list[RiskSummary] = []
    for r, res in simulate:
        oid = r.option.option_id
        xs = margins[oid]
        ordered = sorted(xs)
        mean = mean_exact(xs)
        cvar = cvar_exact([-x for x in xs], alpha)
        delta_mean: int | None = None
        worse: Decimal | None = None
        if baseline is not None:
            deltas = [a - b for a, b in zip(xs, margins[baseline], strict=True)]
            delta_mean = int(round_half_up(mean_exact(deltas)))
            worse = _prob(sum(d < 0 for d in deltas), n)
        losses = sum(x < 0 for x in xs)
        summaries.append(
            RiskSummary(
                option_id=oid,
                assumption_based=bool(res.assumptions),
                expected_margin_paise=int(round_half_up(mean)),
                mean_standard_error_paise=standard_error(xs),
                p10_margin_paise=empirical_quantile(ordered, Fraction(1, 10)),
                p50_margin_paise=empirical_quantile(ordered, Fraction(1, 2)),
                p90_margin_paise=empirical_quantile(ordered, Fraction(9, 10)),
                loss_count=losses,
                probability_of_loss=_prob(losses, n),
                cvar_alpha=settings.cvar_alpha,
                cvar_loss_paise=int(round_half_up(cvar)),
                liquidity_breach_count=breaches[oid],
                probability_liquidity_breach=_prob(breaches[oid], n),
                mean_delta_vs_baseline_paise=delta_mean,
                probability_worse_than_baseline=worse,
                score_paise=int(round_half_up(mean - lam * cvar)),
            )
        )
    return outcome(
        "COMPLETED",
        n,
        tuple(summaries),
        "Paired common random numbers; Monte Carlo error is mean_standard_error_paise",
    )
