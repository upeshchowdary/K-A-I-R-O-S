"""F04 net sale options: sell now vs wait (MASTER_SPEC §8 F04 steps 1-4; F04-T01..T04).

`net = saleable_kg x price_per_kg - transport - loading - commission - market fee - storage`, in
integer paise. Rules:
- Quantity is verified mass in kg; a price per quintal becomes INR/kg by an exact division by 100.
  Gross is rounded half-up once, at the line; a percentage cost is rounded half-up once, on gross.
- Every cost is stated: a flat amount, a percentage of gross, or UNKNOWN. Unknown is never zero:
  any unknown cost leaves the net unknown and the option unranked. A free item is stated as 0.
- Spoilage/shrink reduces the mass before it is multiplied by a price. Unknown spoilage abstains.
- SELL_NOW evidence is actual: a reported mandi modal price (indicative; never a confirmed sale)
  or an authorized buyer bid valid at `as_of` (the only executable offer). A price for another
  crop, variety or grade is not comparable; a grade the source or farmer did not state is never
  matched (UNSPECIFIED is not imputed). Missing arrivals stay missing. A price older than the
  policy's age limit is STALE: its last observation and date are shown, not ranked.
- WAIT evidence is an M01 forecast only. It is never actionable and never a quote. It must be
  SUPPORTED, issued at or before `as_of`, unexpired, carry a P10..P90 interval, match the produce
  and market, and target a date no later than the farmer's latest safe sale date (maturity, storage
  window, cash due). Otherwise it is UNKNOWN/INFEASIBLE/NOT_COMPARABLE with the reason.
- Wait net band (documented sensitivity, not a joint quantile): P10 = P10 price at the upper
  spoilage bound, P50 = P50 price at the upper bound, P90 = P90 price at the lower bound.
- Ranking: only AVAILABLE SELL_NOW options (actual evidence, all costs known) are ranked, by net
  descending then option id. A wait option is never ranked. It is flagged `p10_beats_best_actual`
  only when even its P10 net exceeds the best actual net: a farmer who holds stock carries the
  downside (cash due, distress sale, storage loss), and a P50 above today's price is a coin flip
  with storage and spoilage already paid. Expected gain is shown as `p50_minus_best_actual_paise`.
- A missing bid feed (`bid_options=None`) leaves the read-only comparison of reported prices
  working, with `bids_unavailable=true`.
"""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal, localcontext
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.money import line_total_paise
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel
from farmmargin.core.units import NormalizedQuantity
from farmmargin.intelligence.ml.forecast import IST, PriceForecast

POLICY_VERSION = "fm-f04-sale-options-provisional-2026-12"
UNSPECIFIED = "UNSPECIFIED"
_KG_PER_UNIT = {"kg": Decimal(1), "quintal": Decimal(100)}

Status = Literal[
    "AVAILABLE", "UNKNOWN", "STALE", "INFEASIBLE", "NOT_COMPARABLE", "EXPIRED", "EXCLUDED"
]
_PRECEDENCE: tuple[Status, ...] = (
    "EXCLUDED",
    "EXPIRED",
    "NOT_COMPARABLE",
    "INFEASIBLE",
    "STALE",
    "UNKNOWN",
)
CostKind = Literal["TRANSPORT", "LOADING", "COMMISSION", "MARKET_FEE", "STORAGE", "PAYMENT_DELAY"]
EvidenceKind = Literal["REPORTED_MODAL", "BUYER_BID", "FORECAST", "MSP_PROCUREMENT"]


class SaleOptionsPolicy(StrictModel):
    version: NonEmpty = POLICY_VERSION
    # Mandi prices publish the next morning; 3 days covers one closed day. Older is not "now".
    max_price_age_days: int = Field(default=3, ge=0, le=14)


class CostLine(StrictModel):
    """One stated cost: flat paise, percent of gross, or explicitly unknown."""

    state: Literal["FLAT", "PERCENT_OF_GROSS", "UNKNOWN"]
    paise: int | None = Field(default=None, ge=0)
    percent: ExactDecimal | None = Field(default=None, ge=0, le=100)
    basis: Literal["QUOTE", "VERIFIED_ROUTE", "SCHEDULE", "USER_ASSUMPTION"] | None = None

    @model_validator(mode="after")
    def consistent(self) -> "CostLine":
        want = (self.state == "FLAT", self.state == "PERCENT_OF_GROSS")
        if (self.paise is not None, self.percent is not None) != want:
            raise ValueError("A cost line carries exactly the value its state names")
        if (self.state == "UNKNOWN") != (self.basis is None):
            raise ValueError("A stated cost needs a basis; an unknown cost has none")
        return self

    @classmethod
    def flat(cls, paise: int, basis: str = "USER_ASSUMPTION") -> "CostLine":
        return cls.model_validate(dict(state="FLAT", paise=paise, basis=basis))

    @classmethod
    def pct(cls, percent: Decimal, basis: str = "SCHEDULE") -> "CostLine":
        return cls.model_validate(dict(state="PERCENT_OF_GROSS", percent=percent, basis=basis))

    @classmethod
    def unknown(cls) -> "CostLine":
        return cls(state="UNKNOWN")


class Logistics(StrictModel):
    """All four are required: an omitted cost is not a zero cost."""

    transport: CostLine
    loading: CostLine
    commission: CostLine
    market_fee: CostLine


class Spoilage(StrictModel):
    """Mass lost while waiting, percent of stored kg; a point is low == high."""

    low_percent: ExactDecimal = Field(ge=0, le=100)
    high_percent: ExactDecimal = Field(ge=0, le=100)
    basis: Literal["REVIEWED_ASSUMPTION", "VALIDATED_MODEL", "USER_ASSUMPTION"]

    @model_validator(mode="after")
    def ordered(self) -> "Spoilage":
        if self.low_percent > self.high_percent:
            raise ValueError("Spoilage low bound exceeds high bound")
        return self


class MassDeductions(StrictModel):
    """Mandi/centre cuts applied to the weighed mass before price: moisture and weight/tare."""

    moisture_cut_percent: ExactDecimal = Field(ge=0, lt=100)
    weight_cut_kg: ExactDecimal = Field(ge=0)
    basis: Literal["QUOTE", "SCHEDULE", "USER_ASSUMPTION"]


class PaymentTerms(StrictModel):
    """When the money arrives. A delay costs the farmer's own stated cost of money; unknown rate
    with a real delay leaves the net unknown (never treated as free)."""

    days_after_sale: int = Field(ge=0, le=365)
    annual_interest_percent: ExactDecimal | None = Field(default=None, ge=0, le=100)


class Realisation(StrictModel):
    """Net-realisable adjustments. A None field is UNKNOWN and leaves the option unranked."""

    deductions: MassDeductions | None
    payment: PaymentTerms | None


class PriceQuote(StrictModel):
    amount_inr: ExactDecimal = Field(gt=0)
    per: Literal["kg", "quintal"]

    def inr_per_kg(self) -> Decimal:
        with localcontext(WORK_CONTEXT):
            return self.amount_inr / _KG_PER_UNIT[self.per]


class Produce(StrictModel):
    crop_id: NonEmpty
    variety_id: NonEmpty  # UNSPECIFIED when the farmer does not know it
    grade_id: NonEmpty  # UNSPECIFIED is never matched to a graded price
    quantity: NormalizedQuantity

    @model_validator(mode="after")
    def mass(self) -> "Produce":
        if self.quantity.unit != "kg" or self.quantity.value <= 0:
            raise ValueError("Produce quantity must be a positive mass in kg")
        return self


class ReportedPrice(StrictModel):
    evidence_id: NonEmpty
    source_id: NonEmpty
    market_id: NonEmpty
    crop_id: NonEmpty
    variety_id: NonEmpty
    grade_id: NonEmpty
    market_date: date
    available_at: UTCInstant
    modal: PriceQuote
    min_price: PriceQuote | None = None
    max_price: PriceQuote | None = None
    arrivals_tonnes: ExactDecimal | None = Field(default=None, ge=0)  # None: not reported

    @model_validator(mode="after")
    def ordered(self) -> "ReportedPrice":
        lo = self.min_price.inr_per_kg() if self.min_price else self.modal.inr_per_kg()
        hi = self.max_price.inr_per_kg() if self.max_price else self.modal.inr_per_kg()
        if not lo <= self.modal.inr_per_kg() <= hi:
            raise ValueError("Reported min <= modal <= max does not hold")
        return self


class BuyerBid(StrictModel):
    evidence_id: NonEmpty
    buyer_id: NonEmpty
    authorized: bool  # an authorized partner offer, not hearsay
    market_id: NonEmpty  # delivery point
    crop_id: NonEmpty
    variety_id: NonEmpty
    grade_id: NonEmpty
    price: PriceQuote
    received_at: UTCInstant
    valid_until: UTCInstant
    max_quantity_kg: ExactDecimal | None = Field(default=None, gt=0)  # None: no stated cap


class SellNowOption(StrictModel):
    option_id: NonEmpty
    price: ReportedPrice
    logistics: Logistics
    realisation: Realisation | None = None  # None: not assessed (flagged, not ranked lower)


class BidOption(StrictModel):
    option_id: NonEmpty
    bid: BuyerBid
    logistics: Logistics
    realisation: Realisation | None = None


class ProcurementOffer(StrictModel):
    """A reviewed government procurement (MSP) record for one crop, grade, state and window."""

    evidence_id: NonEmpty
    scheme_id: NonEmpty
    crop_id: NonEmpty
    variety_id: NonEmpty
    grade_id: NonEmpty  # the procurement grade (e.g. FAQ common / grade A)
    state_code: NonEmpty = Field(pattern=r"^IN-[A-Z]{2}$")
    centre_market_id: NonEmpty
    msp: PriceQuote
    open_from: date
    open_to: date
    max_moisture_percent: ExactDecimal = Field(gt=0, lt=100)
    requires: tuple[NonEmpty, ...] = ()  # eligibility fact keys, e.g. CROP_REGISTERED
    payment_days: int | None = Field(default=None, ge=0, le=365)
    source_url: NonEmpty = Field(pattern=r"^https://")
    review: Literal["PENDING_REVIEW", "REVIEWED"]


class ProcurementOption(StrictModel):
    option_id: NonEmpty
    offer: ProcurementOffer
    farmer_state_code: NonEmpty
    eligibility: dict[str, bool | None]  # fact key -> confirmed True/False, None unknown
    measured_moisture_percent: ExactDecimal | None = Field(default=None, ge=0, lt=100)
    logistics: Logistics
    interest_percent: ExactDecimal | None = Field(default=None, ge=0, le=100)  # farmer's own rate


class WaitOption(StrictModel):
    option_id: NonEmpty
    market_id: NonEmpty
    forecast: PriceForecast
    forecast_evidence_id: NonEmpty
    storage: CostLine
    spoilage: Spoilage | None  # None: unknown, the option abstains
    logistics: Logistics

    @model_validator(mode="after")
    def flat_storage(self) -> "WaitOption":
        if self.storage.state == "PERCENT_OF_GROSS":
            raise ValueError("Storage is a flat amount or unknown, not a share of the sale")
        return self


class SaleOptionsRequest(StrictModel):
    as_of: UTCInstant
    produce: Produce
    latest_sale_date: date | None  # India date: maturity/storage window or cash due; None unknown
    sell_now: tuple[SellNowOption, ...] = ()
    bid_options: tuple[BidOption, ...] | None  # None: bid partner unavailable
    wait: tuple[WaitOption, ...] = ()
    procurement: tuple[ProcurementOption, ...] = ()

    @model_validator(mode="after")
    def unique_ids(self) -> "SaleOptionsRequest":
        ids = [o.option_id for o in self.sell_now]
        ids += [o.option_id for o in self.bid_options or ()]
        ids += [o.option_id for o in self.wait]
        ids += [o.option_id for o in self.procurement]
        if len(ids) != len(set(ids)):
            raise ValueError("Option ids must be unique")
        return self


class CostOutcome(StrictModel):
    kind: CostKind
    state: Literal["FLAT", "PERCENT_OF_GROSS", "UNKNOWN"]
    paise_p10: int | None  # same value at every band point for a flat cost
    paise_p50: int | None
    paise_p90: int | None


class OptionResult(StrictModel):
    option_id: NonEmpty
    kind: Literal["SELL_NOW", "WAIT_N_DAYS"]
    market_id: NonEmpty
    status: Status
    reasons: tuple[str, ...]
    evidence_kind: EvidenceKind
    evidence_id: NonEmpty
    source_date: date  # market day, bid receipt day (India) or forecast issue day
    sale_date: date
    wait_days: int = Field(ge=0)
    price_inr_per_kg: Decimal | None = None  # actual evidence only
    price_band_inr_per_kg: tuple[Decimal, Decimal, Decimal] | None = None  # forecast P10/P50/P90
    arrivals_tonnes: Decimal | None = None
    quantity_kg: Decimal
    saleable_kg_low: Decimal | None = None
    saleable_kg_high: Decimal | None = None
    costs: tuple[CostOutcome, ...] = ()
    gross_paise: int | None = None
    net_paise: int | None = None  # SELL_NOW, AVAILABLE only
    net_p10_paise: int | None = None  # WAIT, AVAILABLE only
    net_p50_paise: int | None = None
    net_p90_paise: int | None = None
    forecast_support: str | None = None
    forecast_model_version: str | None = None
    forecast_registry_status: str | None = None
    actionable: bool
    requires_farmer_confirmation: Literal[True] = True
    rank: int | None = None
    p10_beats_best_actual: bool | None = None
    p50_minus_best_actual_paise: int | None = None


class SaleOptionsResult(StrictModel):
    policy_version: NonEmpty
    inputs_sha256: NonEmpty
    as_of: UTCInstant
    quantity_kg: Decimal
    bids_unavailable: bool
    options: tuple[OptionResult, ...]
    ranking: tuple[str, ...]  # AVAILABLE SELL_NOW option ids, best first
    best_actual_option_id: str | None
    wait_rule: Literal["WAIT_FLAGGED_ONLY_IF_P10_NET_BEATS_BEST_ACTUAL"] = (
        "WAIT_FLAGGED_ONLY_IF_P10_NET_BEATS_BEST_ACTUAL"
    )
    evidence_ids: tuple[str, ...]


def _half_up(value: Decimal) -> int:
    return int(value.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def _saleable_kg(kg: Decimal, spoil_percent: Decimal) -> Decimal:
    with localcontext(WORK_CONTEXT):
        return kg * (100 - spoil_percent) / 100


def _cost(line: CostLine, gross: int) -> int | None:
    if line.state == "FLAT":
        return line.paise
    if line.state == "PERCENT_OF_GROSS":
        assert line.percent is not None
        with localcontext(WORK_CONTEXT):
            return _half_up(Decimal(gross) * line.percent / 100)
    return None


def _lines(logistics: Logistics, storage: CostLine | None) -> list[tuple[CostKind, CostLine]]:
    out: list[tuple[CostKind, CostLine]] = [
        ("TRANSPORT", logistics.transport),
        ("LOADING", logistics.loading),
        ("COMMISSION", logistics.commission),
        ("MARKET_FEE", logistics.market_fee),
    ]
    if storage is not None:
        out.append(("STORAGE", storage))
    return out


def _band_costs(
    lines: list[tuple[CostKind, CostLine]], grosses: tuple[int, int, int]
) -> tuple[tuple[CostOutcome, ...], list[str], tuple[int, int, int] | None]:
    outcomes: list[CostOutcome] = []
    missing: list[str] = []
    totals = [0, 0, 0]
    for kind, line in lines:
        values = [_cost(line, g) for g in grosses]
        outcomes.append(
            CostOutcome(
                kind=kind,
                state=line.state,
                paise_p10=values[0],
                paise_p50=values[1],
                paise_p90=values[2],
            )
        )
        if line.state == "UNKNOWN":
            missing.append(f"{kind}_UNKNOWN")
        else:
            totals = [t + (v or 0) for t, v in zip(totals, values, strict=True)]
    if missing:
        return tuple(outcomes), missing, None
    nets = tuple(g - t for g, t in zip(grosses, totals, strict=True))
    return tuple(outcomes), missing, (nets[0], nets[1], nets[2])


def _status(reasons: dict[Status, list[str]]) -> tuple[Status, tuple[str, ...]]:
    flat = tuple(r for s in _PRECEDENCE for r in reasons.get(s, []))
    for s in _PRECEDENCE:
        if reasons.get(s):
            return s, flat
    return "AVAILABLE", flat


def _match(produce: Produce, crop: str, variety: str, grade: str) -> list[str]:
    out = []
    if crop != produce.crop_id:
        out.append("DIFFERENT_CROP")
    if variety != produce.variety_id:
        out.append("DIFFERENT_VARIETY")
    if UNSPECIFIED in (grade, produce.grade_id):
        out.append("GRADE_NOT_STATED")
    elif grade != produce.grade_id:
        out.append("DIFFERENT_GRADE")
    return out


def _actual(
    req: SaleOptionsRequest,
    option_id: str,
    kind: Literal["REPORTED_MODAL", "BUYER_BID", "MSP_PROCUREMENT"],
    evidence_id: str,
    market_id: str,
    keys: tuple[str, str, str],
    price: PriceQuote,
    source_date: date,
    logistics: Logistics,
    reasons: dict[Status, list[str]],
    arrivals: Decimal | None,
    realisation: Realisation | None = None,
) -> OptionResult:
    kg = req.produce.quantity.value
    reasons["NOT_COMPARABLE"] = reasons.get("NOT_COMPARABLE", []) + _match(req.produce, *keys)
    status, flat = _status(reasons)
    if kind == "REPORTED_MODAL" and arrivals is None:
        flat += ("ARRIVALS_NOT_REPORTED",)  # shown as missing, never imputed
    per_kg = price.inr_per_kg()
    base = dict(
        option_id=option_id,
        kind="SELL_NOW",
        market_id=market_id,
        evidence_kind=kind,
        evidence_id=evidence_id,
        source_date=source_date,
        sale_date=req.as_of.astimezone(IST).date(),
        wait_days=0,
        price_inr_per_kg=per_kg,
        arrivals_tonnes=arrivals,
        quantity_kg=kg,
    )
    if status not in ("AVAILABLE", "UNKNOWN"):
        return OptionResult.model_validate(
            base | dict(status=status, reasons=flat, actionable=False)
        )
    sale_kg, extra = _realise(kg, realisation)
    if sale_kg is not None and sale_kg <= 0:
        return OptionResult.model_validate(
            base | dict(status="INFEASIBLE", reasons=(*flat, "DEDUCTIONS_EXCEED_MASS"),
                        actionable=False)
        )  # fmt: skip
    gross = line_total_paise(sale_kg if sale_kg is not None else kg, per_kg)
    delay = _delay_line(realisation, gross)
    all_lines = _lines(logistics, None) + ([("PAYMENT_DELAY", delay)] if delay else [])
    costs, missing, nets = _band_costs(all_lines, (gross, gross, gross))
    missing = list(extra) + missing
    if missing:
        status, flat = "UNKNOWN", flat + tuple(missing)
    if realisation is None:
        flat += ("DEDUCTIONS_NOT_ASSESSED", "PAYMENT_TERMS_NOT_ASSESSED")
    shown_kg = sale_kg if sale_kg is not None else kg
    return OptionResult.model_validate(
        base
        | dict(
            status=status,
            reasons=flat,
            saleable_kg_low=shown_kg,
            saleable_kg_high=shown_kg,
            costs=costs,
            gross_paise=gross,
            net_paise=None if nets is None else nets[1],
            actionable=status == "AVAILABLE" and kind == "BUYER_BID",
        )
    )


def _realise(kg: Decimal, r: Realisation | None) -> tuple[Decimal | None, tuple[str, ...]]:
    """Saleable kg after stated cuts (None = no cuts assessed), and unknown-reason codes."""
    if r is None:
        return None, ()
    if r.deductions is None:
        return None, ("DEDUCTIONS_UNKNOWN",)
    with localcontext(WORK_CONTEXT):
        after_weight = kg - r.deductions.weight_cut_kg
        return after_weight * (100 - r.deductions.moisture_cut_percent) / 100, ()


def _delay_line(r: Realisation | None, gross: int) -> CostLine | None:
    """Cost of waiting for payment at the farmer's own rate, rounded half-up once."""
    if r is None:
        return None
    if r.payment is None:
        return CostLine.unknown()
    days, rate = r.payment.days_after_sale, r.payment.annual_interest_percent
    if days == 0:
        return None
    if rate is None:
        return CostLine.unknown()
    with localcontext(WORK_CONTEXT):
        return CostLine.flat(_half_up(Decimal(gross) * rate * days / Decimal(36500)))


def _procurement(req: SaleOptionsRequest, o: ProcurementOption) -> OptionResult:
    f, today = o.offer, req.as_of.astimezone(IST).date()
    reasons: dict[Status, list[str]] = {}
    if f.review != "REVIEWED":
        reasons["EXCLUDED"] = ["PROCUREMENT_RECORD_NOT_REVIEWED"]
    if o.farmer_state_code != f.state_code:
        reasons["NOT_COMPARABLE"] = ["OUTSIDE_PROCUREMENT_STATE"]
    infeasible, unknown = [], []
    if not f.open_from <= today <= f.open_to:
        infeasible.append("OUTSIDE_PROCUREMENT_WINDOW")
    for key in f.requires:
        v = o.eligibility.get(key)
        if v is False:
            infeasible.append(f"NOT_ELIGIBLE:{key}")
        elif v is None:
            unknown.append(f"ELIGIBILITY_UNKNOWN:{key}")
    if o.measured_moisture_percent is None:
        unknown.append("MOISTURE_NOT_MEASURED")
    elif o.measured_moisture_percent > f.max_moisture_percent:
        infeasible.append("ABOVE_PROCUREMENT_MOISTURE_LIMIT")
    if infeasible:
        reasons["INFEASIBLE"] = infeasible
    if unknown:
        reasons["UNKNOWN"] = unknown
    pay = (
        None
        if f.payment_days is None
        else PaymentTerms(
            days_after_sale=f.payment_days, annual_interest_percent=o.interest_percent
        )
    )
    real = Realisation(
        deductions=MassDeductions(moisture_cut_percent=Decimal(0), weight_cut_kg=Decimal(0),
                                  basis="SCHEDULE"),
        payment=pay,
    )  # fmt: skip
    return _actual(req, o.option_id, "MSP_PROCUREMENT", f.evidence_id, f.centre_market_id,
                   (f.crop_id, f.variety_id, f.grade_id), f.msp, f.open_from, o.logistics,
                   reasons, None, real)  # fmt: skip


def _sell_now(req: SaleOptionsRequest, pol: SaleOptionsPolicy, o: SellNowOption) -> OptionResult:
    p, today = o.price, req.as_of.astimezone(IST).date()
    reasons: dict[Status, list[str]] = {}
    if p.available_at > req.as_of or p.market_date > today:
        reasons["EXCLUDED"] = ["PUBLISHED_AFTER_DECISION_TIME"]
    elif (today - p.market_date).days > pol.max_price_age_days:
        reasons["STALE"] = ["LAST_OBSERVATION_TOO_OLD"]
    return _actual(
        req,
        o.option_id,
        "REPORTED_MODAL",
        p.evidence_id,
        p.market_id,
        (p.crop_id, p.variety_id, p.grade_id),
        p.modal,
        p.market_date,
        o.logistics,
        reasons,
        p.arrivals_tonnes,
        o.realisation,
    )


def _bid(req: SaleOptionsRequest, o: BidOption) -> OptionResult:
    b = o.bid
    reasons: dict[Status, list[str]] = {}
    if b.received_at > req.as_of:
        reasons["EXCLUDED"] = ["RECEIVED_AFTER_DECISION_TIME"]
    elif not b.authorized:
        reasons["EXCLUDED"] = ["UNAUTHORIZED_BID"]
    if b.valid_until <= req.as_of:
        reasons["EXPIRED"] = ["BID_EXPIRED"]
    if b.max_quantity_kg is not None and b.max_quantity_kg < req.produce.quantity.value:
        reasons["INFEASIBLE"] = ["BID_QUANTITY_BELOW_PRODUCE"]
    return _actual(
        req,
        o.option_id,
        "BUYER_BID",
        b.evidence_id,
        b.market_id,
        (b.crop_id, b.variety_id, b.grade_id),
        b.price,
        b.received_at.astimezone(IST).date(),
        o.logistics,
        reasons,
        None,
        o.realisation,
    )


def _wait(req: SaleOptionsRequest, o: WaitOption) -> OptionResult:
    f, today, kg = o.forecast, req.as_of.astimezone(IST).date(), req.produce.quantity.value
    reasons: dict[Status, list[str]] = {}
    if f.issue_time > req.as_of:
        reasons["EXCLUDED"] = ["FORECAST_PUBLISHED_AFTER_DECISION_TIME"]
    elif f.target_date <= today:
        reasons["EXCLUDED"] = ["FORECAST_TARGET_NOT_IN_FUTURE"]
    if f.expires_at <= req.as_of:
        reasons["EXPIRED"] = ["FORECAST_EXPIRED"]
    nc = _match(req.produce, f.key.crop_id, f.key.variety_id, f.key.grade_id)
    if f.key.market_id != o.market_id:
        nc.append("FORECAST_FOR_DIFFERENT_MARKET")
    reasons["NOT_COMPARABLE"] = nc
    if req.latest_sale_date is None:
        reasons["UNKNOWN"] = ["SAFE_SALE_DATE_UNKNOWN"]
    elif f.target_date > req.latest_sale_date:
        reasons["INFEASIBLE"] = ["BEYOND_MATURITY_OR_CASH_DEADLINE"]
    unknown = reasons.setdefault("UNKNOWN", [])
    if f.support != "SUPPORTED":
        unknown.append(f"FORECAST_{f.support}" + (f":{f.reason}" if f.reason else ""))
    elif f.p10 is None or f.p50 is None or f.p90 is None:
        unknown.append("FORECAST_HAS_NO_INTERVAL")
    if o.spoilage is None:
        unknown.append("SPOILAGE_UNKNOWN")
    status, flat = _status(reasons)
    base = dict(
        option_id=o.option_id,
        kind="WAIT_N_DAYS",
        market_id=o.market_id,
        evidence_kind="FORECAST",
        evidence_id=o.forecast_evidence_id,
        source_date=f.issue_date,
        sale_date=f.target_date,
        wait_days=max(0, (f.target_date - today).days),
        quantity_kg=kg,
        forecast_support=f.support,
        forecast_model_version=f.model_version,
        forecast_registry_status=f.registry_status,
        actionable=False,  # never execute on a forecast alone
    )
    if status not in ("AVAILABLE", "UNKNOWN") or unknown:
        return OptionResult.model_validate(base | dict(status=status, reasons=flat))
    assert f.p10 is not None and f.p50 is not None and f.p90 is not None and o.spoilage
    worst = _saleable_kg(kg, o.spoilage.high_percent)
    best = _saleable_kg(kg, o.spoilage.low_percent)
    grosses = (
        line_total_paise(worst, f.p10),
        line_total_paise(worst, f.p50),
        line_total_paise(best, f.p90),
    )
    costs, missing, nets = _band_costs(_lines(o.logistics, o.storage), grosses)
    if missing:
        status, flat = "UNKNOWN", flat + tuple(missing)
    return OptionResult.model_validate(
        base
        | dict(
            status=status,
            reasons=flat,
            price_band_inr_per_kg=(f.p10, f.p50, f.p90),
            saleable_kg_low=worst,
            saleable_kg_high=best,
            costs=costs,
            net_p10_paise=None if nets is None else nets[0],
            net_p50_paise=None if nets is None else nets[1],
            net_p90_paise=None if nets is None else nets[2],
        )
    )


def evaluate_sale_options(
    req: SaleOptionsRequest, policy: SaleOptionsPolicy | None = None
) -> SaleOptionsResult:
    pol = policy or SaleOptionsPolicy()
    actual = [_sell_now(req, pol, o) for o in req.sell_now]
    actual += [_bid(req, o) for o in req.bid_options or ()]
    actual += [_procurement(req, o) for o in req.procurement]
    ranked = sorted(
        (r for r in actual if r.status == "AVAILABLE"),
        key=lambda r: (-(r.net_paise or 0), r.option_id),
    )
    rank = {r.option_id: i + 1 for i, r in enumerate(ranked)}
    best = ranked[0].net_paise if ranked else None
    waits = []
    for w in (_wait(req, o) for o in req.wait):
        if w.status == "AVAILABLE" and best is not None:
            assert w.net_p10_paise is not None and w.net_p50_paise is not None
            w = w.model_copy(
                update=dict(
                    p10_beats_best_actual=w.net_p10_paise > best,
                    p50_minus_best_actual_paise=w.net_p50_paise - best,
                )
            )
        waits.append(w)
    options = tuple(r.model_copy(update=dict(rank=rank.get(r.option_id))) for r in actual)
    evidence = sorted({o.evidence_id for o in (*options, *waits)})
    return SaleOptionsResult(
        policy_version=pol.version,
        inputs_sha256=canonical_hash(dict(request=req, policy=pol)),
        as_of=req.as_of,
        quantity_kg=req.produce.quantity.value,
        bids_unavailable=req.bid_options is None,
        options=options + tuple(waits),
        ranking=tuple(r.option_id for r in ranked),
        best_actual_option_id=ranked[0].option_id if ranked else None,
        evidence_ids=tuple(evidence),
    )


# --- Deterministic en / te / hi display. Numbers, dates and units are never translated. ---

_TEXT: dict[str, dict[str, str]] = {
    "en": {
        "SELL_NOW": "Sell now",
        "WAIT_N_DAYS": "Wait {n} days",
        "AVAILABLE": "comparable",
        "UNKNOWN": "unknown",
        "STALE": "old price",
        "INFEASIBLE": "not feasible",
        "NOT_COMPARABLE": "not comparable",
        "EXPIRED": "expired",
        "EXCLUDED": "excluded",
        "REPORTED_MODAL": "reported mandi modal price, not a confirmed sale",
        "BUYER_BID": "buyer bid",
        "MSP_PROCUREMENT": "government procurement at MSP, at the centre's own checks",
        "FORECAST": "forecast, not a quote",
        "net": "net",
        "range": "range P10-P90",
        "date": "source date",
        "kg": "kg",
        "compare_only": "for comparison only",
        "confirm": "needs your confirmation",
    },
    "te": {
        "SELL_NOW": "ఇప్పుడే అమ్మకం",
        "WAIT_N_DAYS": "{n} రోజులు ఆగి అమ్మకం",
        "AVAILABLE": "పోల్చదగినది",
        "UNKNOWN": "తెలియదు",
        "STALE": "పాత ధర",
        "INFEASIBLE": "సాధ్యం కాదు",
        "NOT_COMPARABLE": "పోల్చలేము",
        "EXPIRED": "గడువు ముగిసింది",
        "EXCLUDED": "మినహాయించబడింది",
        "REPORTED_MODAL": "నివేదించిన మండీ మోడల్ ధర, ఖరారైన అమ్మకం కాదు",
        "BUYER_BID": "కొనుగోలుదారు ఆఫర్",
        "FORECAST": "అంచనా మాత్రమే, కొటేషన్ కాదు",
        "net": "నికర",
        "range": "పరిధి P10-P90",
        "date": "మూల తేదీ",
        "kg": "కిలోలు",
        "compare_only": "పోలికకు మాత్రమే",
        "confirm": "మీ నిర్ధారణ అవసరం",
    },
    "hi": {
        "SELL_NOW": "अभी बिक्री",
        "WAIT_N_DAYS": "{n} दिन रुककर बिक्री",
        "AVAILABLE": "तुलनीय",
        "UNKNOWN": "अज्ञात",
        "STALE": "पुराना भाव",
        "INFEASIBLE": "संभव नहीं",
        "NOT_COMPARABLE": "तुलनीय नहीं",
        "EXPIRED": "समाप्त",
        "EXCLUDED": "बाहर रखा गया",
        "REPORTED_MODAL": "दर्ज मंडी मॉडल भाव, पक्की बिक्री नहीं",
        "BUYER_BID": "खरीदार की बोली",
        "FORECAST": "पूर्वानुमान, भाव-प्रस्ताव नहीं",
        "net": "शुद्ध",
        "range": "दायरा P10-P90",
        "date": "स्रोत तिथि",
        "kg": "किलोग्राम",
        "compare_only": "केवल तुलना के लिए",
        "confirm": "आपकी पुष्टि ज़रूरी",
    },
}


def format_inr(paise: int) -> str:
    """Exact rupees and paise with Indian digit grouping, e.g. ₹1,23,456.78."""
    sign = "-" if paise < 0 else ""
    rupees, rest = divmod(abs(paise), 100)
    digits = str(rupees)
    if len(digits) > 3:
        head, tail = digits[:-3], digits[-3:]
        groups: list[str] = []
        while len(head) > 2:
            head, groups = head[:-2], [head[-2:], *groups]
        digits = ",".join([head, *groups, tail])
    return f"{sign}₹{digits}.{rest:02d}"


def _kg(v: Decimal) -> str:
    return format(v.normalize(), "f") if v != 0 else "0"


def render_option(option: OptionResult, locale: str) -> str:
    if locale not in _TEXT:
        raise ValueError(f"Unsupported locale {locale!r}")
    w = _TEXT[locale]
    if option.evidence_kind not in w:  # no reviewed wording in this language: refuse, never mix
        raise ValueError(f"No reviewed {locale!r} label for {option.evidence_kind}")
    head = w[option.kind].format(n=option.wait_days)
    parts = [
        f"{head} · {option.market_id} · {w[option.status]}",
        w[option.evidence_kind],
        f"{w['date']} {option.source_date.isoformat()}",
    ]
    if option.net_paise is not None:
        parts.append(f"{w['net']} {format_inr(option.net_paise)}")
    if option.net_p50_paise is not None:
        assert option.net_p10_paise is not None and option.net_p90_paise is not None
        parts.append(f"{w['net']} P50 {format_inr(option.net_p50_paise)}")
        parts.append(
            f"{w['range']} {format_inr(option.net_p10_paise)} - {format_inr(option.net_p90_paise)}"
        )
    if option.saleable_kg_low is not None and option.saleable_kg_high is not None:
        lo, hi = _kg(option.saleable_kg_low), _kg(option.saleable_kg_high)
        parts.append(f"{lo} {w['kg']}" if lo == hi else f"{lo}-{hi} {w['kg']}")
    parts.append(w["confirm"] if option.actionable else w["compare_only"])
    if option.reasons:
        parts.append("[" + ", ".join(option.reasons) + "]")
    return "; ".join(parts)
