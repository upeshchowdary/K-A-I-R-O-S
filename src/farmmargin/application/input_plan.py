"""F03 need inputs: reviewed input plans and farmer stock counts (MASTER_SPEC §8 F03 step 3).

Real-world rules:
- A season's input plan is proposed by the farm owner and approved by an agronomist reviewer who
  is a different person (four-eyes). Approval copies the proposal exactly; the reviewer cannot
  change quantities, and a plan raised at the shop counter is not live until reviewed. The
  previously approved plan stays live while a new proposal waits.
- Quantities are per product, in the product's canonical unit (kg or L), never active ingredient;
  the unit must match how the catalog sells the product. Requirements are never derived from a
  dose and never cut to fit a budget.
- The shed is shared by every season of the farm, so the need is assessed across all ACTIVE
  seasons: each must have an approved plan (a plan without the product means zero for it).
  `remaining = sum(max(0, planned - applied))`; `need = max(0, remaining - on_hand - on_order)`.
- A stock count is the farm owner's statement now (FARMER_CONFIRMED): on hand, on order (paid
  or ordered, not yet in the shed) and applied so far for each season that plans the product.
  Missing, stale (older than STOCK_COUNT_MAX_AGE) or followed by another purchase check of the
  same product (a purchase may have happened) makes the need UNKNOWN until a recount.
- A product in no approved plan has zero planned need: buying it asks for review, it is not
  blocked (an unplanned pest outbreak needs the agronomist to amend the plan).
"""

from datetime import datetime, timedelta
from decimal import Decimal, localcontext
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.clock import local_india_date
from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel
from farmmargin.core.units import NormalizedQuantity, normalize_quantity
from farmmargin.domain.farm.twin import FarmSnapshot, SeasonState
from farmmargin.domain.procurement import CatalogProduct, NeedResult, ProductCatalog, assess_need
from farmmargin.domain.procurement.need import ApprovedRequirement, Commitment, InventoryLot

STOCK_COUNT_MAX_AGE = timedelta(days=14)  # inputs move in bursts within a fortnight in season
MAX_PLAN_LINES = 50
MAX_LINE_QUANTITY = Decimal(100_000)  # kg or L for one product in one season: typo backstop


class QuantityIn(StrictModel):
    value: ExactDecimal = Field(ge=0)
    unit: Literal["g", "kg", "ml", "L"]


class PlanLineIn(StrictModel):
    product_id: NonEmpty
    quantity: QuantityIn


class PlanProposalIn(StrictModel):
    lines: list[PlanLineIn] = Field(max_length=MAX_PLAN_LINES)  # empty: no inputs this season

    @model_validator(mode="after")
    def distinct(self) -> "PlanProposalIn":
        ids = [line.product_id for line in self.lines]
        if len(set(ids)) != len(ids):
            raise ValueError("A product appears twice in the plan; give one total per product")
        return self


class PlanLine(StrictModel):
    product_id: NonEmpty
    quantity: NormalizedQuantity


class PlanDocument(StrictModel):
    season_id: NonEmpty
    crop_id: NonEmpty
    area_ha: ExactDecimal = Field(gt=0)  # what the reviewer judges the quantities against
    lines: tuple[PlanLine, ...]


class ApprovedPlan(StrictModel):
    season_id: NonEmpty
    revision: int = Field(ge=1)
    document: PlanDocument


class AppliedIn(StrictModel):
    season_id: NonEmpty
    quantity: QuantityIn


class StockCountIn(StrictModel):
    product_id: NonEmpty
    on_hand: QuantityIn
    on_order: QuantityIn  # paid or ordered, not yet in the shed
    applied: list[AppliedIn] = Field(default_factory=list, max_length=MAX_PLAN_LINES)

    @model_validator(mode="after")
    def distinct(self) -> "StockCountIn":
        ids = [a.season_id for a in self.applied]
        if len(set(ids)) != len(ids):
            raise ValueError("A season appears twice; give one applied total per season")
        return self


class StockCount(StrictModel):
    count_id: NonEmpty
    product_id: NonEmpty
    on_hand: NormalizedQuantity
    on_order: NormalizedQuantity
    applied: dict[str, NormalizedQuantity]
    counted_at: UTCInstant


class NeedEvidence(StrictModel):
    plans: dict[str, ApprovedPlan | None]  # every ACTIVE season of the farm
    count: StockCount | None
    checks_since_count: tuple[str, ...] = ()


class PlanRejected(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _active(snap: FarmSnapshot, season_id: str) -> SeasonState:
    season = snap.seasons.get(season_id)
    if season is None:
        raise PlanRejected("UNKNOWN_SEASON", "Season not recorded on this farm")
    if season.status != "ACTIVE":
        raise PlanRejected("SEASON_CLOSED", "Plans and counts apply to active seasons")
    return season


def _quantity(q: QuantityIn, product: CatalogProduct, *, positive: bool) -> NormalizedQuantity:
    n = normalize_quantity(q.value, q.unit, source="manual")
    sold_by = {p.dimension for p in product.pack_sizes}
    if n.dimension not in sold_by:
        raise PlanRejected(
            "UNIT_MISMATCH", f"{product.product_id} is sold by {'/'.join(sorted(sold_by))}"
        )
    if positive and n.value == 0:
        raise PlanRejected("ZERO_LINE", "Leave a product out instead of planning zero")
    if n.value > MAX_LINE_QUANTITY:
        raise PlanRejected("QUANTITY_TOO_LARGE", f"Above {MAX_LINE_QUANTITY} {n.unit}")
    return n


def _product(catalog: ProductCatalog, product_id: str) -> CatalogProduct:
    product = catalog.get(product_id)
    if product is None:
        raise PlanRejected("UNKNOWN_PRODUCT", f"{product_id} is not an approved catalog product")
    return product


def build_plan(
    proposal: PlanProposalIn, snap: FarmSnapshot, season_id: str, catalog: ProductCatalog
) -> PlanDocument:
    season = _active(snap, season_id)
    versions = snap.geometry_history.get(season.field_id, [])
    geometry = next((g for g in versions if g.version == season.geometry_version), None)
    if geometry is None:
        raise PlanRejected("AREA_UNKNOWN", "The season's field area is not recorded")
    lines = [
        PlanLine(
            product_id=line.product_id,
            quantity=_quantity(line.quantity, _product(catalog, line.product_id), positive=True),
        )
        for line in proposal.lines
    ]
    return PlanDocument(
        season_id=season_id,
        crop_id=season.crop_id,
        area_ha=geometry.canonical_area_ha,
        lines=tuple(sorted(lines, key=lambda line: line.product_id)),
    )


def build_count(
    count: StockCountIn,
    snap: FarmSnapshot,
    catalog: ProductCatalog,
    count_id: str,
    now: datetime,
) -> StockCount:
    product = _product(catalog, count.product_id)
    on_hand = _quantity(count.on_hand, product, positive=False)
    on_order = _quantity(count.on_order, product, positive=False)
    applied = {}
    for a in count.applied:
        _active(snap, a.season_id)
        applied[a.season_id] = _quantity(a.quantity, product, positive=False)
    if len({on_hand.unit, on_order.unit, *(q.unit for q in applied.values())}) != 1:
        raise PlanRejected("UNIT_MISMATCH", "Give all quantities of one product in one measure")
    return StockCount(
        count_id=count_id,
        product_id=product.product_id,
        on_hand=on_hand,
        on_order=on_order,
        applied=applied,
        counted_at=now,
    )


def _unknown(*reasons: str) -> NeedResult:
    return NeedResult(status="UNKNOWN", reasons=tuple(reasons))


def assess_farm_need(
    product_id: str, requested: NormalizedQuantity, ev: NeedEvidence, now: datetime
) -> NeedResult:
    missing = [f"NO_APPROVED_PLAN:{s}" for s, p in sorted(ev.plans.items()) if p is None]
    if not ev.plans:
        missing.append("NO_ACTIVE_SEASON")
    if missing:
        return _unknown(*missing)
    planned = {
        s: line.quantity
        for s, p in ev.plans.items()
        if p is not None
        for line in p.document.lines
        if line.product_id == product_id
    }
    if not planned:  # zero planned whatever the shed holds: ask for review before buying
        return NeedResult(
            status="KNOWN",
            reasons=("NOT_IN_APPROVED_PLANS",),
            unit=requested.unit,
            requirement=Decimal(0),
            additional_need=Decimal(0),
            requested=requested.value,
            flag="EXCEEDS_NEED",
        )
    unit = requested.unit
    reasons: list[str] = []
    if any(q.unit != unit for q in planned.values()):
        reasons.append("UNIT_MISMATCH")
    count = ev.count
    if count is None:
        reasons.append("INVENTORY_NOT_RECORDED")
    else:
        if count.product_id != product_id or count.on_hand.unit != unit:
            reasons.append("UNIT_MISMATCH")
        if now - count.counted_at > STOCK_COUNT_MAX_AGE:
            reasons.append("STOCK_COUNT_STALE")
        reasons += [f"RECOUNT_AFTER_CHECK:{c}" for c in ev.checks_since_count]
        reasons += [
            f"APPLICATIONS_NOT_RECORDED:{s}" for s in sorted(planned) if s not in count.applied
        ]
    if reasons:
        return _unknown(*dict.fromkeys(reasons))
    assert count is not None
    with localcontext(WORK_CONTEXT):
        remaining = sum(
            (max(Decimal(0), q.value - count.applied[s].value) for s, q in planned.items()),
            Decimal(0),
        )
    plans = ";".join(f"{s}@{p.revision}" for s, p in sorted(ev.plans.items()) if p is not None)
    return assess_need(
        product_id,
        requested,
        ApprovedRequirement(
            product_id=product_id,
            quantity=normalize_quantity(remaining, unit, source="derived"),
            plan_id=plans,
            plan_status="APPROVED",
        ),
        [
            InventoryLot(
                lot_id=count.count_id,
                product_id=product_id,
                quantity=count.on_hand,
                provenance="FARMER_CONFIRMED",
            )
        ],
        [
            Commitment(
                commitment_id=f"{count.count_id}:on_order",
                product_id=product_id,
                quantity=count.on_order,
                provenance="FARMER_CONFIRMED",
            )
        ],
        local_india_date(now),
    )
