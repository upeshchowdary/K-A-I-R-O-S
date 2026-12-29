"""Typed money postings on the farm event log (C02 / F07): categories, flows, dedupe, refunds.

One ledger, one set of rules: F01 validates postings with these functions and F07 computes
margins from the same entries, so the twin and the margin can never disagree.

Accounting rules (provisional policy, ADR-0005 half-up; owner sign-off pending):
- Only REPORTED or VERIFIED actual flows post; estimates/projections never enter the ledger.
- Amounts are positive integer paise. Reversal is an EVENT_CORRECTED; a supplier refund is an
  EXPENSE_POSTED with ``refund_of`` (partial allowed, never above the remaining amount).
- Credit (PENDING) costs and sales are paid off by a SETTLED posting of the same kind with
  ``settles`` (instalments allowed, never above the outstanding net). The payment moves money from
  payable/receivable to cash on its own date and never counts the cost or revenue a second time.
  Sale deductions are realized with the first payment (the trader deducts them up front).
- Loan disbursement/principal are financing flows, never revenue or cost; interest is a cost.
- Sale deductions (commission, transport, hamali) reduce the cash received and count once as
  costs; they are never also posted as a separate outflow by the same sale.
"""

from datetime import date
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, model_validator

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import StrictModel
from farmmargin.core.units import normalize_quantity

Flow = Literal["CASH_COST", "NONCASH_COST", "FINANCING_OUT", "RECEIPT", "FINANCING_IN"]
Settlement = Literal["SETTLED", "PENDING"]
Direction = Literal["EXPENSE", "SALE"]

EXPENSE_CATEGORY_FLOW: dict[str, Flow] = {
    "INPUTS": "CASH_COST",
    "LABOR_HIRED": "CASH_COST",
    "IRRIGATION": "CASH_COST",
    "MACHINERY": "CASH_COST",
    "TRANSPORT": "CASH_COST",
    "MARKET_FEES": "CASH_COST",
    "STORAGE": "CASH_COST",
    "LAND_RENT_PAID": "CASH_COST",
    "INTEREST": "CASH_COST",
    "INSURANCE_PREMIUM": "CASH_COST",
    "TAXES": "CASH_COST",
    "OTHER_CASH_COST": "CASH_COST",
    "UNPAID_FAMILY_LABOR": "NONCASH_COST",
    "OWNED_LAND_OPPORTUNITY": "NONCASH_COST",
    "DEPRECIATION": "NONCASH_COST",
    "LOAN_PRINCIPAL_REPAYMENT": "FINANCING_OUT",
}
RECEIPT_CATEGORY_FLOW: dict[str, Flow] = {
    "CROP_SALE": "RECEIPT",
    "BYPRODUCT_SALE": "RECEIPT",
    "SUBSIDY": "RECEIPT",
    "INSURANCE_CLAIM": "RECEIPT",
    "LOAN_DISBURSEMENT": "FINANCING_IN",
}
SALE_CATEGORIES = frozenset({"CROP_SALE", "BYPRODUCT_SALE"})
POSTABLE_QUALITY = frozenset({"REPORTED", "VERIFIED"})


class DuplicateEvidence(ValueError):
    """409: the same document line or supplier invoice line is already posted and active."""


class Deduction(StrictModel):
    category: NonEmpty
    amount_paise: int = Field(gt=0)

    @model_validator(mode="after")
    def cash_cost_only(self) -> "Deduction":
        if EXPENSE_CATEGORY_FLOW.get(self.category) != "CASH_COST":
            raise ValueError(f"Sale deduction category {self.category!r} must be a cash cost")
        return self


class MoneyPayload(BaseModel):
    """Payload schema of EXPENSE_POSTED / SALE_POSTED (JSON primitives, parsed exactly)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    season_id: NonEmpty
    amount_paise: StrictInt = Field(gt=0)
    currency: Literal["INR"] = "INR"
    category: NonEmpty
    occurred_on: date
    settlement: Settlement = "SETTLED"
    deductions: tuple[Deduction, ...] = ()
    refund_of: NonEmpty | None = None
    settles: NonEmpty | None = None
    quantity: Decimal | None = Field(default=None, gt=0)
    quantity_unit: NonEmpty | None = None
    document_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    counterparty_id: NonEmpty | None = None
    invoice_ref: NonEmpty | None = None
    line_ref: NonEmpty | None = None

    @model_validator(mode="before")
    @classmethod
    def _exact_inputs(cls, data: Any) -> Any:
        if isinstance(data, dict):
            q = data.get("quantity")
            if q is not None and not isinstance(q, str):
                raise ValueError("quantity must be a decimal string")
            for d in data.get("deductions") or ():
                amt = d.get("amount_paise") if isinstance(d, dict) else None
                if not isinstance(amt, int) or isinstance(amt, bool):
                    raise ValueError("deduction amount_paise must be an integer")
        return data

    @model_validator(mode="after")
    def _coherent(self) -> "MoneyPayload":
        if (self.quantity is None) != (self.quantity_unit is None):
            raise ValueError("quantity and quantity_unit must be given together")
        if self.invoice_ref is not None and self.counterparty_id is None:
            raise ValueError("invoice_ref requires counterparty_id")
        if self.settles is not None and (
            self.settlement != "SETTLED" or self.deductions or self.refund_of is not None
        ):
            raise ValueError("A payment against a pending posting is settled, without deductions")
        if self.settles is not None and self.quantity is not None:
            raise ValueError("Quantity belongs on the original posting, not its payment")
        if sum(d.amount_paise for d in self.deductions) > self.amount_paise:
            raise ValueError("Sale deductions exceed the gross amount; post the excess as a cost")
        return self

    @property
    def quantity_kg(self) -> Decimal | None:
        if self.quantity is None or self.quantity_unit is None:
            return None
        nq = normalize_quantity(self.quantity, self.quantity_unit, source="manual")
        return nq.value if nq.dimension == "mass" else None


def parse_money_payload(kind: str, payload: dict[str, Any]) -> MoneyPayload:
    """Validate a money event payload for its kind; raises ValueError on any violation."""
    mp = MoneyPayload.model_validate(payload)
    if kind == "EXPENSE_POSTED":
        if mp.category not in EXPENSE_CATEGORY_FLOW:
            raise ValueError(f"Unknown expense category {mp.category!r}")
        if mp.deductions:
            raise ValueError("Deductions apply to sales only")
    elif kind == "SALE_POSTED":
        if mp.category not in RECEIPT_CATEGORY_FLOW:
            raise ValueError(f"Unknown receipt category {mp.category!r}")
        if mp.refund_of is not None:
            raise ValueError("refund_of applies to expenses only")
        if mp.deductions and mp.category not in SALE_CATEGORIES:
            raise ValueError("Deductions apply to crop/byproduct sales only")
        if mp.category == "CROP_SALE" and mp.quantity is not None and mp.quantity_kg is None:
            raise ValueError("CROP_SALE quantity must use a mass unit")
    else:
        raise ValueError(f"{kind} is not a money event")
    return mp


class PostedEntry(StrictModel):
    """An active-or-corrected ledger posting; immutable once projected."""

    event_id: NonEmpty
    direction: Direction
    season_id: NonEmpty
    category: NonEmpty
    flow: Flow
    amount_paise: int = Field(gt=0)
    deductions: tuple[Deduction, ...] = ()
    settlement: Settlement
    quality: Literal["REPORTED", "VERIFIED"]
    occurred_on: date
    refund_of: NonEmpty | None = None
    settles: NonEmpty | None = None
    quantity_kg: Decimal | None = None
    dedupe_keys: tuple[str, ...] = ()


def build_entry(event_id: str, kind: str, quality: str, payload: dict[str, Any]) -> PostedEntry:
    mp = parse_money_payload(kind, payload)
    if quality not in POSTABLE_QUALITY:
        raise ValueError(f"Only REPORTED or VERIFIED actuals post to the ledger, got {quality}")
    direction: Direction = "EXPENSE" if kind == "EXPENSE_POSTED" else "SALE"
    flows = EXPENSE_CATEGORY_FLOW if direction == "EXPENSE" else RECEIPT_CATEGORY_FLOW
    keys: list[str] = []
    line = mp.line_ref or ""
    if mp.document_sha256:
        keys.append(f"doc:{mp.document_sha256}:{line}")
    if mp.invoice_ref and mp.settles is None:  # a payment cites its original's invoice
        keys.append(f"inv:{mp.counterparty_id}:{mp.invoice_ref}:{line}")
    return PostedEntry(
        event_id=event_id,
        direction=direction,
        season_id=mp.season_id,
        category=mp.category,
        flow=flows[mp.category],
        amount_paise=mp.amount_paise,
        deductions=mp.deductions,
        settlement=mp.settlement,
        quality=quality,  # type: ignore[arg-type]
        occurred_on=mp.occurred_on,
        refund_of=mp.refund_of,
        settles=mp.settles,
        quantity_kg=mp.quantity_kg,
        dedupe_keys=tuple(keys),
    )


def active_entries(
    ledger: dict[str, PostedEntry], corrected: tuple[str, ...] | set[str]
) -> list[PostedEntry]:
    """Uncorrected postings; a refund or payment counts only while its original is active."""
    gone = set(corrected)
    live = {eid: e for eid, e in ledger.items() if eid not in gone}
    return [
        e
        for e in live.values()
        if (e.refund_of is None or e.refund_of in live) and (e.settles is None or e.settles in live)
    ]


def refunded_paise(target_id: str, active: list[PostedEntry]) -> int:
    return sum(e.amount_paise for e in active if e.refund_of == target_id)


def paid_paise(target_id: str, active: list[PostedEntry]) -> int:
    return sum(e.amount_paise for e in active if e.settles == target_id)


def net_paise(entry: PostedEntry) -> int:
    return entry.amount_paise - sum(d.amount_paise for d in entry.deductions)


def check_posting(
    entry: PostedEntry, ledger: dict[str, PostedEntry], corrected: tuple[str, ...]
) -> None:
    """Fail-closed state checks for a new posting (dedupe, refund bounds)."""
    if not entry.dedupe_keys and entry.refund_of is None and entry.settles is None:
        return  # points at nothing else, so there is nothing to compare it with
    active = active_entries(ledger, corrected)
    taken = {k: e.event_id for e in active for k in e.dedupe_keys}
    for key in entry.dedupe_keys:
        if key in taken:
            raise DuplicateEvidence(f"Evidence already posted as {taken[key]!r} ({key})")
    if entry.refund_of is not None:
        target = ledger.get(entry.refund_of)
        if target is None or entry.refund_of in corrected:
            raise ValueError(f"refund_of {entry.refund_of!r} is not an active posting")
        if target.direction != "EXPENSE" or target.refund_of is not None or target.settles:
            raise ValueError("Refunds apply to original expense postings only")
        if target.flow != "CASH_COST" or target.settlement != "SETTLED":
            raise ValueError("Only settled cash costs can be refunded")
        if entry.settlement != "SETTLED":
            raise ValueError("A refund must be a settled (actually received) amount")
        if target.season_id != entry.season_id or target.category != entry.category:
            raise ValueError("Refund must match the original season and category")
        remaining = target.amount_paise - refunded_paise(target.event_id, active)
        if entry.amount_paise > remaining:
            raise ValueError(f"Refund exceeds remaining refundable amount ({remaining} paise)")
    if entry.settles is not None:
        target = ledger.get(entry.settles)
        if target is None or entry.settles in corrected:
            raise ValueError(f"settles {entry.settles!r} is not an active posting")
        if target.settlement != "PENDING" or target.settles or target.refund_of:
            raise ValueError("Only an original pending posting can be paid off")
        if target.flow not in ("CASH_COST", "RECEIPT"):
            raise ValueError("Only pending cash costs and receipts can be paid off")
        if (target.direction, target.season_id, target.category) != (
            entry.direction,
            entry.season_id,
            entry.category,
        ):
            raise ValueError("Payment must match the original kind, season and category")
        outstanding = net_paise(target) - paid_paise(target.event_id, active)
        if entry.amount_paise > outstanding:
            raise ValueError(f"Payment exceeds the outstanding amount ({outstanding} paise)")


def check_reversal(
    target_id: str, ledger: dict[str, PostedEntry], corrected: tuple[str, ...]
) -> None:
    """A posting with active refunds or payments cannot be reversed until those are reversed."""
    active = active_entries(ledger, corrected)
    if refunded_paise(target_id, active):
        raise ValueError(f"Posting {target_id!r} has active refunds; reverse the refunds first")
    if paid_paise(target_id, active):
        raise ValueError(f"Posting {target_id!r} has active payments; reverse the payments first")


class LedgerTotals(StrictModel):
    """Exact paise aggregates over active postings; every amount counted exactly once."""

    gross_receipts_settled: int = 0
    deductions_settled: int = 0
    cash_outflows_settled: int = 0
    receipts_pending: int = 0
    deductions_pending: int = 0
    subsidy_pending: int = 0
    cash_costs_pending: int = 0
    noncash_costs: int = 0
    refunds: int = 0
    financing_in: int = 0
    financing_out: int = 0
    cost_by_category: dict[str, int] = Field(default_factory=dict)
    receipts_by_category: dict[str, int] = Field(default_factory=dict)

    @property
    def cash_net_paise(self) -> int:
        """Realized receipts minus actual settled cash outflows (financing excluded)."""
        return self.gross_receipts_settled - self.deductions_settled - self.cash_outflows_settled


def ledger_totals(entries: list[PostedEntry]) -> LedgerTotals:
    t: dict[str, int] = {
        k: 0
        for k in (
            "gross_receipts_settled",
            "deductions_settled",
            "cash_outflows_settled",
            "receipts_pending",
            "deductions_pending",
            "subsidy_pending",
            "cash_costs_pending",
            "noncash_costs",
            "refunds",
            "financing_in",
            "financing_out",
        )
    }
    costs: dict[str, int] = {}
    receipts: dict[str, int] = {}
    paid: dict[str, int] = {}
    for e in entries:
        if e.settles is not None:
            paid[e.settles] = paid.get(e.settles, 0) + e.amount_paise
    for e in entries:
        if e.settles is not None:
            continue  # a payment is accounted through the pending posting it pays off
        settled = e.settlement == "SETTLED"
        s = paid.get(e.event_id, 0)
        if e.flow == "FINANCING_IN":
            t["financing_in"] += e.amount_paise if settled else 0
        elif e.flow == "FINANCING_OUT":
            t["financing_out"] += e.amount_paise if settled else 0
        elif e.flow == "RECEIPT":
            ded = sum(d.amount_paise for d in e.deductions)
            if settled:
                t["gross_receipts_settled"] += e.amount_paise
                t["deductions_settled"] += ded
            elif e.category == "SUBSIDY":
                t["subsidy_pending"] += e.amount_paise - s
                t["gross_receipts_settled"] += s
                if s:  # only the received part of a subsidy is ever recognized
                    receipts[e.category] = receipts.get(e.category, 0) + s
                continue
            elif s:
                t["gross_receipts_settled"] += s + ded
                t["deductions_settled"] += ded
                t["receipts_pending"] += e.amount_paise - ded - s
            else:
                t["receipts_pending"] += e.amount_paise
                t["deductions_pending"] += ded
            receipts[e.category] = receipts.get(e.category, 0) + e.amount_paise
            for d in e.deductions:
                costs[d.category] = costs.get(d.category, 0) + d.amount_paise
        elif e.flow == "NONCASH_COST":
            t["noncash_costs"] += e.amount_paise
            costs[e.category] = costs.get(e.category, 0) + e.amount_paise
        elif e.refund_of is not None:
            t["refunds"] += e.amount_paise
            t["cash_outflows_settled"] -= e.amount_paise
            costs[e.category] = costs.get(e.category, 0) - e.amount_paise
        elif settled:
            t["cash_outflows_settled"] += e.amount_paise
            costs[e.category] = costs.get(e.category, 0) + e.amount_paise
        else:
            t["cash_outflows_settled"] += s
            t["cash_costs_pending"] += e.amount_paise - s
            costs[e.category] = costs.get(e.category, 0) + e.amount_paise
    return LedgerTotals(
        **t,
        cost_by_category=dict(sorted(costs.items())),
        receipts_by_category=dict(sorted(receipts.items())),
    )
