"""F02 scenario inputs: typed, unit-exact and provenance-labelled (MASTER_SPEC §8 F02).

Every uncertain input is an ``Estimate``: a distribution stated by its source plus the source.
Provenance is one of OBSERVED (farm ledger / sanction letter), FORECAST (M01 contract with its
support), REVIEWED_PROFILE (hash-intact APPROVED crop profile only) or FARMER_ASSUMED (explicit,
farmer-approved, labelled assumption). An input that cannot be supplied is ``Unavailable`` with a
reason; unknown is never zero.
"""

from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, localcontext
from typing import Annotated, Literal, Protocol

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel
from farmmargin.core.units import FACTORS
from farmmargin.domain.agronomy.profiles import CropCultivationProfile

Provenance = Literal["OBSERVED", "FORECAST", "REVIEWED_PROFILE", "FARMER_ASSUMED"]
ShortId = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9._:-]+$")]

# Sampled and central quantities (kg/ha, paise/kg, paise per cost unit) are held to 6 places,
# half-up, before any amount is formed; each amount is then rounded once to integer paise.
VALUE_QUANTUM = Decimal("1e-6")
# Linear extrapolation of the P10-P50 / P50-P90 segments to u=0 / u=1 (slope over 0.4 of mass).
_TAIL = Decimal("1.25")


def quantize_value(value: Decimal) -> Decimal:
    with localcontext(WORK_CONTEXT):
        return value.quantize(VALUE_QUANTUM, rounding=ROUND_HALF_UP)


class Point(StrictModel):
    kind: Literal["POINT"] = "POINT"
    value: ExactDecimal = Field(ge=0)


class Uniform(StrictModel):
    kind: Literal["UNIFORM"] = "UNIFORM"
    low: ExactDecimal = Field(ge=0)
    high: ExactDecimal = Field(ge=0)

    @model_validator(mode="after")
    def ordered(self) -> "Uniform":
        if self.high < self.low:
            raise ValueError("Uniform high must be >= low")
        return self


class Triangular(StrictModel):
    kind: Literal["TRIANGULAR"] = "TRIANGULAR"
    low: ExactDecimal = Field(ge=0)
    mode: ExactDecimal = Field(ge=0)
    high: ExactDecimal = Field(ge=0)

    @model_validator(mode="after")
    def ordered(self) -> "Triangular":
        if not self.low <= self.mode <= self.high:
            raise ValueError("Triangular requires low <= mode <= high")
        return self


class QuantileTriple(StrictModel):
    """P10/P50/P90 read as a two-segment piecewise-linear quantile function.

    Q(u) = P50 + (u - 0.5) * (P50 - P10) / 0.4 for u < 0.5, and P50 + (u - 0.5) * (P90 - P50) / 0.4
    for u >= 0.5: it passes exactly through the three stated quantiles and extends each segment
    linearly to u=0 and u=1. A lower end below zero is refused, never clipped.
    """

    kind: Literal["P10_P50_P90"] = "P10_P50_P90"
    p10: ExactDecimal = Field(ge=0)
    p50: ExactDecimal = Field(ge=0)
    p90: ExactDecimal = Field(ge=0)

    @model_validator(mode="after")
    def ordered(self) -> "QuantileTriple":
        if not self.p10 <= self.p50 <= self.p90:
            raise ValueError("Quantiles must satisfy P10 <= P50 <= P90")
        if self.support()[0] < 0:
            raise ValueError("Extrapolated lower tail is negative; input has no valid support")
        return self

    def support(self) -> tuple[Decimal, Decimal]:
        with localcontext(WORK_CONTEXT):
            return (
                self.p50 - _TAIL * (self.p50 - self.p10),
                self.p50 + _TAIL * (self.p90 - self.p50),
            )


Distribution = Annotated[Point | Uniform | Triangular | QuantileTriple, Field(discriminator="kind")]


def support_bounds(dist: Distribution) -> tuple[Decimal, Decimal]:
    if isinstance(dist, Point):
        return dist.value, dist.value
    if isinstance(dist, QuantileTriple):
        return dist.support()
    return dist.low, dist.high


def central_value(dist: Distribution) -> Decimal:
    """Deterministic central value: point, uniform midpoint, triangular mode, or P50."""
    if isinstance(dist, Point):
        return dist.value
    if isinstance(dist, Uniform):
        with localcontext(WORK_CONTEXT):
            return quantize_value((dist.low + dist.high) / 2)
    if isinstance(dist, Triangular):
        return dist.mode
    return dist.p50


class InputSource(StrictModel):
    provenance: Provenance
    reference: NonEmpty
    farmer_approved: bool = False


class Estimate(StrictModel):
    distribution: Distribution
    source: InputSource
    # Common-random-number stream; inputs sharing a key share every draw across options.
    crn_key: ShortId | None = None


class Unavailable(StrictModel):
    reason: NonEmpty


MaybeEstimate = Estimate | Unavailable | None


class AreaInput(StrictModel):
    value: ExactDecimal = Field(gt=0)
    unit: Literal["ha", "acre"]
    source: InputSource

    @property
    def hectares(self) -> Decimal:
        with localcontext(WORK_CONTEXT):
            return self.value * FACTORS[self.unit][2]


CostCategory = Literal["PRODUCTION", "SALE_LOGISTICS", "FINANCE_CHARGE"]


class CostLine(StrictModel):
    """Planned dated outflow; ``amount_paise`` is per basis unit (total, per hectare, per kg sold)."""

    line_id: ShortId
    category: CostCategory
    basis: Literal["TOTAL", "PER_HA", "PER_KG_SOLD"]
    amount_paise: Estimate | Unavailable
    paid_on: date


class Loan(StrictModel):
    """Simple interest, ACT/365 fixed; interest rounded half-up to paise once."""

    principal_paise: int = Field(gt=0, le=10**15)
    annual_rate: ExactDecimal = Field(ge=0, le=1)
    drawdown_on: date
    repay_on: date
    source: InputSource

    @model_validator(mode="after")
    def dated(self) -> "Loan":
        if self.repay_on <= self.drawdown_on:
            raise ValueError("Loan repayment must fall after drawdown")
        return self

    @property
    def interest_paise(self) -> int:
        days = (self.repay_on - self.drawdown_on).days
        with localcontext(WORK_CONTEXT):
            raw = Decimal(self.principal_paise) * self.annual_rate * days / 365
            return int(raw.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


class Subsidy(StrictModel):
    """Only SANCTIONED_VERIFIED with evidence counts as cash; others are listed, never counted."""

    subsidy_id: ShortId
    amount_paise: int = Field(gt=0, le=10**15)
    expected_on: date
    status: Literal["SANCTIONED_VERIFIED", "CLAIMED_UNVERIFIED", "PROJECTED"]
    evidence_ref: NonEmpty | None = None

    @model_validator(mode="after")
    def evidenced(self) -> "Subsidy":
        if self.status == "SANCTIONED_VERIFIED" and self.evidence_ref is None:
            raise ValueError("A verified subsidy requires its sanction evidence reference")
        return self


class ScenarioOption(StrictModel):
    option_id: ShortId
    label: NonEmpty
    kind: Literal["NO_CHANGE", "ALTERNATIVE"]
    crop_id: ShortId
    variety_id: ShortId | None  # None = cultivar unknown
    area: AreaInput
    saleable_yield_kg_per_ha: MaybeEstimate
    sale_price_paise_per_kg: MaybeEstimate
    sale_on: date
    sale_paid_on: date | None = None  # traders often pay later; None = paid on sale_on
    costs: tuple[CostLine, ...] = Field(default=(), max_length=64)
    loan: Loan | None = None
    subsidies: tuple[Subsidy, ...] = Field(default=(), max_length=16)
    labour_days: ExactDecimal | None = Field(default=None, ge=0)
    water_m3: ExactDecimal | None = Field(default=None, ge=0)
    # Set by the reviewed crop calendar/stage check when the option is not admissible.
    calendar_violation: NonEmpty | None = None

    @model_validator(mode="after")
    def unique_lines(self) -> "ScenarioOption":
        ids = [c.line_id for c in self.costs]
        if len(ids) != len(set(ids)):
            raise ValueError("Cost line ids must be unique within an option")
        if self.sale_paid_on is not None and self.sale_paid_on < self.sale_on:
            raise ValueError("Sale payment cannot precede the sale")
        return self


class FarmConstraints(StrictModel):
    """Liquidity floor is the farmer-approved lowest cumulative cash; None resources are unchecked."""

    opening_cash_paise: int = Field(ge=-(10**15), le=10**15)
    cash_floor_paise: int = Field(ge=-(10**15), le=10**15)
    cash_source: InputSource
    land_available_ha: ExactDecimal | None = Field(default=None, ge=0)
    labour_days_available: ExactDecimal | None = Field(default=None, ge=0)
    water_m3_available: ExactDecimal | None = Field(default=None, ge=0)


class ScenarioRequest(StrictModel):
    season_id: NonEmpty
    data_label: Literal["SYNTHETIC", "FARM"]
    options: tuple[ScenarioOption, ...] = Field(min_length=1, max_length=20)
    constraints: FarmConstraints

    @model_validator(mode="after")
    def one_baseline(self) -> "ScenarioRequest":
        ids = [o.option_id for o in self.options]
        if len(ids) != len(set(ids)):
            raise ValueError("Option ids must be unique")
        if sum(o.kind == "NO_CHANGE" for o in self.options) != 1:
            raise ValueError("Exactly one NO_CHANGE baseline option is required (never hidden)")
        return self


class ForecastLike(Protocol):
    """Structural view of the M01 ``PriceForecast`` contract (INR/kg) used by F02."""

    @property
    def unit(self) -> str: ...
    @property
    def support(self) -> str: ...
    @property
    def reason(self) -> str | None: ...
    @property
    def p10(self) -> Decimal | None: ...
    @property
    def p50(self) -> Decimal | None: ...
    @property
    def p90(self) -> Decimal | None: ...
    @property
    def target_date(self) -> date: ...
    @property
    def expires_at(self) -> datetime: ...
    @property
    def model_version(self) -> str: ...
    @property
    def inputs_sha256(self) -> str | None: ...


def forecast_price_estimate(
    forecast: ForecastLike, *, sale_on: date, as_of: datetime
) -> Estimate | Unavailable:
    """M01 price forecast -> paise/kg estimate; abstentions, stale or intervalless forecasts refuse."""
    if forecast.unit != "INR/kg":
        return Unavailable(reason=f"FORECAST_UNIT_{forecast.unit}")
    if forecast.support != "SUPPORTED":
        return Unavailable(reason=f"FORECAST_{forecast.support}:{forecast.reason or 'NO_REASON'}")
    if as_of >= forecast.expires_at:
        return Unavailable(reason="FORECAST_EXPIRED")
    if forecast.target_date != sale_on:
        return Unavailable(reason="FORECAST_TARGET_DATE_MISMATCH")
    if forecast.p10 is None or forecast.p50 is None or forecast.p90 is None:
        return Unavailable(reason="FORECAST_INTERVAL_MISSING")
    with localcontext(WORK_CONTEXT):
        p10, p50, p90 = (
            quantize_value(v * 100) for v in (forecast.p10, forecast.p50, forecast.p90)
        )
    try:
        dist = QuantileTriple(p10=p10, p50=p50, p90=p90)
    except ValueError:
        return Unavailable(reason="FORECAST_LOWER_TAIL_NEGATIVE")
    ref = f"m01:{forecast.model_version}:{forecast.inputs_sha256 or 'NO_INPUT_HASH'}"
    return Estimate(
        distribution=dist,
        source=InputSource(provenance="FORECAST", reference=ref),
        crn_key="price",
    )


def _profile_gate(profile: CropCultivationProfile) -> Unavailable | None:
    if not profile.is_approved_intact():
        return Unavailable(reason=f"PROFILE_NOT_APPROVED:{profile.approval.status}")
    return None


def profile_yield_estimate(profile: CropCultivationProfile) -> Estimate | Unavailable:
    """Approved reviewed yield range as UNIFORM(low, high) kg/ha (no shape is claimed)."""
    refused = _profile_gate(profile)
    if refused is not None:
        return refused
    bounds = profile.expected_yield.canonical_kg_per_ha() if profile.expected_yield else None
    if bounds is None:
        return Unavailable(reason="PROFILE_YIELD_MISSING")
    return Estimate(
        distribution=Uniform(low=quantize_value(bounds[0]), high=quantize_value(bounds[1])),
        source=InputSource(
            provenance="REVIEWED_PROFILE",
            reference=f"{profile.profile_id}@{profile.profile_sha256}",
        ),
        crn_key="yield",
    )


def profile_cost_estimate(profile: CropCultivationProfile) -> Estimate | Unavailable:
    """Approved reviewed cultivation cost range as UNIFORM paise/ha (use with basis PER_HA)."""
    refused = _profile_gate(profile)
    if refused is not None:
        return refused
    bounds = profile.cultivation_cost.canonical_paise_per_ha() if profile.cultivation_cost else None
    if bounds is None:
        return Unavailable(reason="PROFILE_COST_MISSING")
    return Estimate(
        distribution=Uniform(low=Decimal(bounds[0]), high=Decimal(bounds[1])),
        source=InputSource(
            provenance="REVIEWED_PROFILE",
            reference=f"{profile.profile_id}@{profile.profile_sha256}",
        ),
        crn_key="cost:profile",
    )
