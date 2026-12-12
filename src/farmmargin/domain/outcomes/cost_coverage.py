"""Season cost coverage: cash profit vs economic profit with every cost category accounted for.

compare-margin CM-11..CM-14. Pure and deterministic, integer paise only.
- Every category is RECORDED (from the ledger), FARMER_ESTIMATED (the farmer's own figure,
  labelled as such), NOT_RECORDED (applies but nobody stated it) or NOT_APPLICABLE (e.g. land rent
  on owned land, credit interest with no credit). Nothing is defaulted to zero.
- Cash profit = cash received - cash costs actually paid (RECORDED and cash-paid only). It is a
  fact about money moved, so estimates never enter it.
- Economic profit = revenue earned (received or owed) minus all costs; it additionally charges non-cash costs (family labour, own-machinery depreciation,
  unpaid/accrued interest and rent). It is COMPLETE only when no applicable category is
  NOT_RECORDED; otherwise it is None with the missing categories named (never a flattering
  partial number). FARMER_ESTIMATED inputs make it ESTIMATED, not verified.
- Applicability follows the farmer's stated land tenure: a tenant or sharecropper always has a
  rent/share category; an owner has none in cash terms.
"""

from enum import StrEnum
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.numeric import StrictModel


class CostCategory(StrEnum):
    LAND_RENT = "LAND_RENT"  # cash lease or crop share for tenants/sharecroppers
    FAMILY_LABOUR = "FAMILY_LABOUR"  # unpaid household labour, valued only if the farmer states it
    HIRED_LABOUR = "HIRED_LABOUR"
    MACHINERY = "MACHINERY"  # custom hiring, fuel, repairs
    IRRIGATION = "IRRIGATION"  # electricity, diesel, water charges
    SEED = "SEED"
    FERTILISER = "FERTILISER"
    PLANT_PROTECTION = "PLANT_PROTECTION"
    CREDIT_INTEREST = "CREDIT_INTEREST"  # bank and informal (moneylender, input dealer udhaar)
    TRANSPORT_MARKETING = "TRANSPORT_MARKETING"  # transport, commission, market fee, deductions
    DEPRECIATION = "DEPRECIATION"  # own machinery, borewell, pump, sheds
    OTHER = "OTHER"


NON_CASH = frozenset({CostCategory.FAMILY_LABOUR, CostCategory.DEPRECIATION})
Tenure = Literal["OWNER", "TENANT", "SHARECROPPER", "MIXED", "UNKNOWN"]


class CostState(StrEnum):
    RECORDED = "RECORDED"
    FARMER_ESTIMATED = "FARMER_ESTIMATED"
    NOT_RECORDED = "NOT_RECORDED"
    NOT_APPLICABLE = "NOT_APPLICABLE"


class CostEntry(StrictModel):
    category: CostCategory
    state: CostState
    paise: int | None = Field(default=None, ge=0)
    cash_paid_paise: int | None = Field(default=None, ge=0)  # part of `paise` already paid in cash

    @model_validator(mode="after")
    def consistent(self) -> "CostEntry":
        has_value = self.state in (CostState.RECORDED, CostState.FARMER_ESTIMATED)
        if has_value != (self.paise is not None):
            raise ValueError("Only RECORDED or FARMER_ESTIMATED entries carry an amount")
        if self.cash_paid_paise is not None:
            if self.state is not CostState.RECORDED or self.paise is None:
                raise ValueError("Cash paid is a ledger fact: RECORDED entries only")
            if self.cash_paid_paise > self.paise:
                raise ValueError("Cash paid exceeds the cost")
            if self.category in NON_CASH and self.cash_paid_paise:
                raise ValueError(f"{self.category} is a non-cash cost")
        return self


class CoverageInput(StrictModel):
    tenure: Tenure
    has_credit: bool | None  # None: not asked yet
    cash_received_paise: int = Field(ge=0)  # sales and other receipts actually received
    # Economic basis: sales earned in the season, received or still owed by the buyer. None means
    # unknown (e.g. a sale price not yet settled), which leaves economic profit INCOMPLETE.
    revenue_earned_paise: int | None = Field(default=None, ge=0)
    entries: tuple[CostEntry, ...]

    @model_validator(mode="after")
    def one_entry_per_category(self) -> "CoverageInput":
        cats = [e.category for e in self.entries]
        if len(cats) != len(set(cats)):
            raise ValueError("One entry per category")
        return self


class EconomicStatus(StrEnum):
    COMPLETE = "COMPLETE"
    ESTIMATED = "ESTIMATED"  # complete, but some figures are the farmer's own estimates
    INCOMPLETE = "INCOMPLETE"  # an applicable category is not recorded: no number given


class CoverageResult(StrictModel):
    cash_profit_paise: int
    cash_costs_paid_paise: int
    economic_status: EconomicStatus
    economic_profit_paise: int | None
    not_recorded: tuple[CostCategory, ...]
    farmer_estimated: tuple[CostCategory, ...]
    not_applicable: tuple[CostCategory, ...]
    applicability_errors: tuple[str, ...]


def _required_applicable(inp: CoverageInput) -> dict[CostCategory, str]:
    """Categories that cannot be NOT_APPLICABLE for this farm, with the reason."""
    req: dict[CostCategory, str] = {}
    if inp.tenure in ("TENANT", "SHARECROPPER", "MIXED"):
        req[CostCategory.LAND_RENT] = f"tenure {inp.tenure} always has rent or a crop share"
    if inp.has_credit:
        req[CostCategory.CREDIT_INTEREST] = "credit was taken"
    return req


def assess_costs(inp: CoverageInput) -> CoverageResult:
    by_cat = {e.category: e for e in inp.entries}
    errors: list[str] = []
    for cat, why in _required_applicable(inp).items():
        e = by_cat.get(cat)
        if e is not None and e.state is CostState.NOT_APPLICABLE:
            errors.append(f"{cat} marked not applicable but {why}")
    if inp.tenure == "UNKNOWN" and CostCategory.LAND_RENT not in by_cat:
        errors.append("land tenure unknown: land rent cannot be ruled out")
    if inp.has_credit is None and CostCategory.CREDIT_INTEREST not in by_cat:
        errors.append("credit not asked: interest cannot be ruled out")
    states = {c: by_cat[c].state if c in by_cat else CostState.NOT_RECORDED for c in CostCategory}
    not_recorded = tuple(c for c, s in states.items() if s is CostState.NOT_RECORDED)
    estimated = tuple(c for c, s in states.items() if s is CostState.FARMER_ESTIMATED)
    not_app = tuple(c for c, s in states.items() if s is CostState.NOT_APPLICABLE)
    cash_paid = sum(e.cash_paid_paise or 0 for e in inp.entries)
    cash_profit = inp.cash_received_paise - cash_paid
    if not_recorded or errors or inp.revenue_earned_paise is None:
        status, econ = EconomicStatus.INCOMPLETE, None
    else:
        total = sum(e.paise or 0 for e in inp.entries)
        econ = inp.revenue_earned_paise - total
        status = EconomicStatus.ESTIMATED if estimated else EconomicStatus.COMPLETE
    return CoverageResult(
        cash_profit_paise=cash_profit,
        cash_costs_paid_paise=cash_paid,
        economic_status=status,
        economic_profit_paise=econ,
        not_recorded=not_recorded,
        farmer_estimated=estimated,
        not_applicable=not_app,
        applicability_errors=tuple(errors),
    )
