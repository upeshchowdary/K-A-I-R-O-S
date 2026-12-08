"""F07 basic actual season margin from the farm event ledger (F07-T01 / F07-T03).

``cash_net = realized_receipts - actual_cash_outflows`` (settled flows only; financing and
sanctioned-not-received subsidy excluded). ``economic_net`` additionally recognizes
receivables/payables and the policy's non-cash costs. Gaps are reported explicitly: an
incomplete ledger is never presented as complete season profit.
"""

from decimal import ROUND_HALF_UP, Decimal, localcontext
from typing import Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.money import Money
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel
from farmmargin.domain.farm.ledger import active_entries, ledger_totals
from farmmargin.domain.farm.twin import FarmSnapshot


class AccountingPolicy(StrictModel):
    """Explicit, versioned basis; PROVISIONAL until the owner signs off (BLK-005)."""

    policy_id: NonEmpty = "fm-accounting-provisional-2026-12"
    status: Literal["PROVISIONAL", "APPROVED"] = "PROVISIONAL"
    include_noncash_costs: bool = True
    recognize_sale_receivables: bool = True


class SeasonMargin(StrictModel):
    season_id: NonEmpty
    policy_id: NonEmpty
    policy_status: Literal["PROVISIONAL", "APPROVED"]
    label: Literal["ACTUAL"] = "ACTUAL"
    completeness: Literal["COMPLETE", "INCOMPLETE"]
    gaps: tuple[str, ...]
    evidence_quality: Literal["VERIFIED", "REPORTED", "NONE"]
    cash_net: Money
    economic_net: Money
    gross_receipts: Money
    sale_deductions: Money
    cash_outflows: Money
    refunds: Money
    receivables: Money
    payables: Money
    subsidy_not_received: Money
    noncash_costs: Money
    financing_in: Money
    financing_out: Money
    cost_by_category: dict[str, int] = Field(default_factory=dict)
    harvested_kg: Decimal | None = None
    sold_kg: Decimal | None = None
    area_ha: Decimal | None = None
    cash_net_per_ha: Money | None = None
    area_note: NonEmpty | None = None


def _m(paise: int) -> Money:
    return Money(amount_paise=paise)


def compute_season_margin(
    snap: FarmSnapshot, season_id: str, policy: AccountingPolicy | None = None
) -> SeasonMargin:
    """Deterministic margin for one season from the projected (replayable) ledger."""
    policy = policy or AccountingPolicy()
    season = snap.seasons.get(season_id)
    if season is None:
        raise KeyError(f"Unknown season {season_id!r}")
    entries = [
        e for e in active_entries(snap.ledger, snap.corrected_event_ids) if e.season_id == season_id
    ]
    t = ledger_totals(entries)

    economic_revenue = (t.gross_receipts_settled - t.deductions_settled) + (
        (t.receipts_pending - t.deductions_pending) if policy.recognize_sale_receivables else 0
    )
    economic_costs = (
        t.cash_outflows_settled
        + t.cash_costs_pending
        + (t.noncash_costs if policy.include_noncash_costs else 0)
    )

    crop_sales = [e for e in entries if e.category == "CROP_SALE" and e.settles is None]
    sold_kg: Decimal | None = None
    gaps: list[str] = []
    if season.status != "CLOSED":
        gaps.append("SEASON_OPEN")
    if season.harvested_kg is None:
        gaps.append("NO_VERIFIED_HARVEST")
    if not crop_sales:
        gaps.append("NO_CROP_SALES")
    elif any(e.quantity_kg is None for e in crop_sales):
        gaps.append("SALE_QUANTITY_MISSING")
    else:
        sold_kg = sum((e.quantity_kg for e in crop_sales if e.quantity_kg), Decimal(0))
        if season.harvested_kg is not None and sold_kg < season.harvested_kg:
            gaps.append("PARTIAL_SALE")
    if not any(e.category == "INPUTS" for e in entries):
        gaps.append("NO_INPUT_COSTS_RECORDED")
    if t.receipts_pending:
        gaps.append("RECEIVABLES_OUTSTANDING")
    if t.cash_costs_pending:
        gaps.append("PAYABLES_OUTSTANDING")

    contributing = [e for e in entries if e.flow not in ("FINANCING_IN", "FINANCING_OUT")]
    quality: Literal["VERIFIED", "REPORTED", "NONE"] = (
        "NONE"
        if not contributing
        else "VERIFIED"
        if all(e.quality == "VERIFIED" for e in contributing)
        else "REPORTED"
    )

    area_ha: Decimal | None = None
    per_ha: Money | None = None
    note: str | None = None
    versions = snap.geometry_history.get(season.field_id, [])
    if season.geometry_version <= len(versions):
        gv = versions[season.geometry_version - 1]
        if gv.needs_review:
            note = "Area under review (manual vs polygon mismatch); per-ha result withheld"
        else:
            area_ha = gv.canonical_area_ha
            with localcontext(WORK_CONTEXT):
                per_ha = _m(
                    int(
                        (Decimal(t.cash_net_paise) / area_ha).quantize(
                            Decimal(1), rounding=ROUND_HALF_UP
                        )
                    )
                )
    else:
        note = "Pinned geometry version unavailable at this as-of; per-ha result withheld"

    return SeasonMargin(
        season_id=season_id,
        policy_id=policy.policy_id,
        policy_status=policy.status,
        completeness="INCOMPLETE" if gaps else "COMPLETE",
        gaps=tuple(gaps),
        evidence_quality=quality,
        cash_net=_m(t.cash_net_paise),
        economic_net=_m(economic_revenue - economic_costs),
        gross_receipts=_m(t.gross_receipts_settled),
        sale_deductions=_m(t.deductions_settled),
        cash_outflows=_m(t.cash_outflows_settled),
        refunds=_m(t.refunds),
        receivables=_m(t.receipts_pending),
        payables=_m(t.cash_costs_pending),
        subsidy_not_received=_m(t.subsidy_pending),
        noncash_costs=_m(t.noncash_costs),
        financing_in=_m(t.financing_in),
        financing_out=_m(t.financing_out),
        cost_by_category=t.cost_by_category,
        harvested_kg=season.harvested_kg,
        sold_kg=sold_kg,
        area_ha=area_ha,
        cash_net_per_ha=per_ha,
        area_note=note,
    )
