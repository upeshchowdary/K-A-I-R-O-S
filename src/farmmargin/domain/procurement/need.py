"""F03 need check (MASTER_SPEC §8 F03 step 3; F03-T04).

`additional_need = max(0, approved_requirement - usable_on_hand - already_committed)`, all in the
same product's canonical unit. Quantities of another product or of an active ingredient are never
mixed in. Unknown is never zero: no approved plan, no recorded inventory, or an unconfirmed lot of
the same product make the need UNKNOWN. The requirement comes from an approved plan only; it is
never derived from a dose or reduced to fit a budget.
"""

from datetime import date
from decimal import Decimal, localcontext
from typing import Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel
from farmmargin.core.units import NormalizedQuantity

Provenance = Literal["VERIFIED", "FARMER_CONFIRMED", "REPORTED", "INFERRED"]
USABLE_PROVENANCE = frozenset({"VERIFIED", "FARMER_CONFIRMED"})
NeedStatus = Literal["KNOWN", "UNKNOWN"]
NeedFlag = Literal["UNNECESSARY_PURCHASE", "EXCEEDS_NEED", "WITHIN_NEED"]


class ApprovedRequirement(StrictModel):
    product_id: NonEmpty
    quantity: NormalizedQuantity
    plan_id: NonEmpty
    plan_status: Literal["APPROVED", "DRAFT", "SUPERSEDED"]


class InventoryLot(StrictModel):
    lot_id: NonEmpty
    product_id: NonEmpty
    quantity: NormalizedQuantity
    provenance: Provenance
    expires_on: date | None = None
    usable: bool = True  # False when opened/damaged/stored badly per the farmer or a reviewer


class Commitment(StrictModel):
    commitment_id: NonEmpty
    product_id: NonEmpty
    quantity: NormalizedQuantity
    provenance: Provenance


class NeedResult(StrictModel):
    status: NeedStatus
    reasons: tuple[str, ...] = ()
    unit: str | None = None
    requirement: Decimal | None = None
    usable_on_hand: Decimal | None = None
    committed: Decimal | None = None
    additional_need: Decimal | None = None
    requested: Decimal | None = None
    flag: NeedFlag | None = None
    counted_lots: tuple[str, ...] = Field(default=())


def assess_need(
    product_id: str,
    requested: NormalizedQuantity,
    requirement: ApprovedRequirement | None,
    inventory: list[InventoryLot] | None,
    commitments: list[Commitment] | None,
    on: date,
) -> NeedResult:
    reasons: list[str] = []
    if requirement is None or requirement.product_id != product_id:
        reasons.append("NO_APPROVED_REQUIREMENT_FOR_PRODUCT")
    elif requirement.plan_status != "APPROVED":
        reasons.append(f"PLAN_{requirement.plan_status}")
    if inventory is None:
        reasons.append("INVENTORY_NOT_RECORDED")
    if commitments is None:
        reasons.append("COMMITMENTS_NOT_RECORDED")
    if reasons:
        return NeedResult(status="UNKNOWN", reasons=tuple(reasons))
    assert requirement is not None and inventory is not None and commitments is not None
    unit = requirement.quantity.unit
    if requested.unit != unit:
        raise ValueError("Requested quantity is not in the requirement's canonical unit")

    on_hand = Decimal(0)
    counted: list[str] = []
    for lot in inventory:
        if lot.product_id != product_id:
            continue  # another product (or an active-ingredient basis) is never counted
        if lot.quantity.unit != unit:
            raise ValueError(f"Lot {lot.lot_id} is not in the canonical unit {unit}")
        if not lot.usable or (lot.expires_on is not None and lot.expires_on < on):
            continue
        if lot.provenance not in USABLE_PROVENANCE:
            reasons.append(f"UNCONFIRMED_LOT:{lot.lot_id}")
            continue
        with localcontext(WORK_CONTEXT):
            on_hand += lot.quantity.value
        counted.append(lot.lot_id)
    committed = Decimal(0)
    for c in commitments:
        if c.product_id != product_id:
            continue
        if c.quantity.unit != unit:
            raise ValueError(f"Commitment {c.commitment_id} is not in the canonical unit {unit}")
        if c.provenance not in USABLE_PROVENANCE:
            reasons.append(f"UNCONFIRMED_COMMITMENT:{c.commitment_id}")
            continue
        with localcontext(WORK_CONTEXT):
            committed += c.quantity.value
    if reasons:  # an unconfirmed lot could cover the need: ask, don't guess
        return NeedResult(status="UNKNOWN", reasons=tuple(reasons), unit=unit)
    with localcontext(WORK_CONTEXT):
        need = max(Decimal(0), requirement.quantity.value - on_hand - committed)
    req = requested.value
    flag: NeedFlag = (
        "UNNECESSARY_PURCHASE"
        if need == 0 and req > 0
        else ("EXCEEDS_NEED" if req > need else "WITHIN_NEED")
    )
    return NeedResult(
        status="KNOWN",
        unit=unit,
        requirement=requirement.quantity.value,
        usable_on_hand=on_hand,
        committed=committed,
        additional_need=need,
        requested=req,
        flag=flag,
        counted_lots=tuple(counted),
    )
