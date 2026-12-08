"""C02 actual season cashflow and the F03 budget check (MASTER_SPEC §8.12 C02; §8 F03 step 5).

Cashflow is dated by when money actually moved: only SETTLED postings appear in the daily series.
Pending receivables, payables and sanctioned-not-received subsidy have no actual date, so they are
reported as totals and never placed on a guessed day. Operating flows (receipts net of sale
deductions, refunds, cash costs) are kept apart from financing (loan in/out); the operating total
equals `LedgerTotals.cash_net_paise` exactly, so cashflow and margin can never disagree.

The budget check compares a purchase with the season's recorded planned budget. A budget that was
never recorded is NOT_ASSESSED, never treated as zero. Over-budget or a cash shortfall asks for
review; it never reduces the agronomic need (F03 step 3) and never blocks on its own.
"""

from datetime import date
from typing import Literal

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.money import Money
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.farm.ledger import PostedEntry, active_entries, ledger_totals
from farmmargin.domain.farm.twin import FarmSnapshot


class CashflowDay(StrictModel):
    on: date
    receipts_paise: int  # settled receipts net of their sale deductions
    refunds_paise: int
    cash_costs_paise: int
    financing_in_paise: int
    financing_out_paise: int
    operating_net_paise: int
    net_paise: int
    cumulative_paise: int  # running net including financing, from the season's first movement


class SeasonCashflow(StrictModel):
    season_id: NonEmpty
    label: Literal["ACTUAL"] = "ACTUAL"
    basis: Literal["CASH"] = "CASH"
    days: tuple[CashflowDay, ...]
    operating_net: Money  # == LedgerTotals.cash_net_paise for the same entries
    financing_net: Money
    net: Money
    lowest_cumulative: Money | None  # deepest cash position reached; None when no movement
    receivables_pending: Money  # net of the pending sales' deductions
    payables_pending: Money
    subsidy_not_received: Money
    gaps: tuple[str, ...]


def _season_entries(snap: FarmSnapshot, season_id: str) -> list[PostedEntry]:
    if season_id not in snap.seasons:
        raise KeyError(f"Unknown season {season_id!r}")
    return [
        e for e in active_entries(snap.ledger, snap.corrected_event_ids) if e.season_id == season_id
    ]


def season_cashflow(snap: FarmSnapshot, season_id: str) -> SeasonCashflow:
    entries = _season_entries(snap, season_id)
    buckets: dict[date, dict[str, int]] = {}
    for e in entries:
        if e.settlement != "SETTLED" or e.flow == "NONCASH_COST":
            continue
        b = buckets.setdefault(
            e.occurred_on,
            {"receipts": 0, "refunds": 0, "costs": 0, "fin_in": 0, "fin_out": 0},
        )
        if e.flow == "RECEIPT":
            b["receipts"] += e.amount_paise - sum(d.amount_paise for d in e.deductions)
        elif e.flow == "FINANCING_IN":
            b["fin_in"] += e.amount_paise
        elif e.flow == "FINANCING_OUT":
            b["fin_out"] += e.amount_paise
        elif e.refund_of is not None:
            b["refunds"] += e.amount_paise
        else:
            b["costs"] += e.amount_paise

    days: list[CashflowDay] = []
    running = 0
    lowest: int | None = None
    for on in sorted(buckets):
        b = buckets[on]
        op = b["receipts"] + b["refunds"] - b["costs"]
        net = op + b["fin_in"] - b["fin_out"]
        running += net
        lowest = running if lowest is None else min(lowest, running)
        days.append(
            CashflowDay(
                on=on,
                receipts_paise=b["receipts"],
                refunds_paise=b["refunds"],
                cash_costs_paise=b["costs"],
                financing_in_paise=b["fin_in"],
                financing_out_paise=b["fin_out"],
                operating_net_paise=op,
                net_paise=net,
                cumulative_paise=running,
            )
        )

    t = ledger_totals(entries)
    operating = sum(d.operating_net_paise for d in days)
    if operating != t.cash_net_paise:  # defensive parity with the margin engine
        raise AssertionError("Cashflow operating total diverged from ledger cash net")
    financing = t.financing_in - t.financing_out
    gaps: list[str] = []
    if snap.seasons[season_id].status != "CLOSED":
        gaps.append("SEASON_OPEN")
    if t.receipts_pending:
        gaps.append("RECEIVABLES_OUTSTANDING")
    if t.cash_costs_pending:
        gaps.append("PAYABLES_OUTSTANDING")
    if t.subsidy_pending:
        gaps.append("SUBSIDY_NOT_RECEIVED")
    if not days:
        gaps.append("NO_SETTLED_CASH_MOVEMENT")
    return SeasonCashflow(
        season_id=season_id,
        days=tuple(days),
        operating_net=Money(amount_paise=operating),
        financing_net=Money(amount_paise=financing),
        net=Money(amount_paise=operating + financing),
        lowest_cumulative=None if lowest is None else Money(amount_paise=lowest),
        receivables_pending=Money(amount_paise=t.receipts_pending - t.deductions_pending),
        payables_pending=Money(amount_paise=t.cash_costs_pending),
        subsidy_not_received=Money(amount_paise=t.subsidy_pending),
        gaps=tuple(gaps),
    )


BudgetStatus = Literal["WITHIN_BUDGET", "OVER_BUDGET", "NOT_ASSESSED"]
CashStatus = Literal["COVERED", "SHORTFALL", "UNKNOWN"]


class BudgetCheck(StrictModel):
    status: BudgetStatus
    cash_status: CashStatus
    reasons: tuple[str, ...]
    purchase: Money
    budget: Money | None = None
    spent_or_owed: Money | None = None  # settled + pending cash costs, net of refunds
    remaining_after_purchase: Money | None = None
    available_cash: Money | None = None


def check_budget(
    snap: FarmSnapshot,
    season_id: str,
    purchase_total: Money,
    available_cash: Money | None = None,
) -> BudgetCheck:
    """Compare a delivered purchase total with the recorded season budget and stated cash.

    Spending counts cash costs only (settled and payable, net of refunds); non-cash costs and loan
    principal are not budget spending. `available_cash` is the farmer's stated cash for this
    purchase; when absent the liquidity check is UNKNOWN, never assumed to be enough.
    """
    if purchase_total.amount_paise < 0:
        raise ValueError("Purchase total cannot be negative")
    entries = _season_entries(snap, season_id)
    reasons: list[str] = []
    if available_cash is None:
        cash: CashStatus = "UNKNOWN"
        reasons.append("AVAILABLE_CASH_NOT_RECORDED")
    elif available_cash.amount_paise < purchase_total.amount_paise:
        cash = "SHORTFALL"
        reasons.append("PURCHASE_EXCEEDS_AVAILABLE_CASH")
    else:
        cash = "COVERED"
    budget = snap.seasons[season_id].planned_budget_paise
    if budget is None:
        return BudgetCheck(
            status="NOT_ASSESSED",
            cash_status=cash,
            reasons=("BUDGET_NOT_RECORDED", *reasons),
            purchase=purchase_total,
            available_cash=available_cash,
        )
    t = ledger_totals(entries)
    spent = t.cash_outflows_settled + t.cash_costs_pending
    remaining = budget - spent - purchase_total.amount_paise
    if remaining < 0:
        reasons.insert(0, "PURCHASE_EXCEEDS_REMAINING_BUDGET")
    return BudgetCheck(
        status="OVER_BUDGET" if remaining < 0 else "WITHIN_BUDGET",
        cash_status=cash,
        reasons=tuple(reasons),
        purchase=purchase_total,
        budget=Money(amount_paise=budget),
        spent_or_owed=Money(amount_paise=spent),
        remaining_after_purchase=Money(amount_paise=remaining),
        available_cash=available_cash,
    )
