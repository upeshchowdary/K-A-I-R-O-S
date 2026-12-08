"""F03 purchase-check decision (MASTER_SPEC §8 F03 step 5).

Collects every reason (identity, label, need, price, budget/cash, quote validity) into the spec's result codes.
`approvable` is False whenever a hard restriction, unknown identity or insufficient evidence is
present; no user acknowledgement can change that. PASS_CHECKS is not an authenticity or agronomy
guarantee. Over budget or short of cash asks for review; it never blocks, and it never
reduces the agronomic need. The result never creates an order or a cart (F10 handles any preview).
"""

from typing import Literal

from farmmargin.core.numeric import StrictModel
from farmmargin.domain.outcomes.cashflow import BudgetCheck
from farmmargin.domain.procurement.catalog import IdentityMatch
from farmmargin.domain.procurement.labels import LabelCheck
from farmmargin.domain.procurement.need import NeedResult
from farmmargin.domain.procurement.pricing import PriceAssessment

Result = Literal[
    "BLOCKED_RESTRICTION",
    "UNKNOWN_IDENTITY",
    "INSUFFICIENT_EVIDENCE",
    "REVIEW_REQUIRED",
    "PRICE_ALERT",
    "POTENTIALLY_DUPLICATE",
    "PASS_CHECKS",
]
_ORDER: tuple[Result, ...] = (
    "BLOCKED_RESTRICTION",
    "UNKNOWN_IDENTITY",
    "INSUFFICIENT_EVIDENCE",
    "REVIEW_REQUIRED",
    "PRICE_ALERT",
    "POTENTIALLY_DUPLICATE",
)
_BLOCKING = frozenset({"BLOCKED_RESTRICTION", "UNKNOWN_IDENTITY", "INSUFFICIENT_EVIDENCE"})
DISCLAIMER = (
    "Evidence-based checks only; not a guarantee of authenticity, quality or agronomic outcome."
)


class PurchaseCheckResult(StrictModel):
    primary: Result
    results: tuple[Result, ...]
    reasons: tuple[str, ...]
    approvable: bool
    disclaimer: str = DISCLAIMER


def decide(
    identity: IdentityMatch,
    label: LabelCheck,
    need: NeedResult,
    price: PriceAssessment | None,
    preview_valid: tuple[bool, str] | None = None,
    budget: BudgetCheck | None = None,
    pack_listed: bool | None = None,
) -> PurchaseCheckResult:
    found: set[Result] = set()
    reasons: list[str] = []
    if identity.status != "EXACT":
        found.add("UNKNOWN_IDENTITY")
        reasons += [f"identity:{identity.status}", *(f"identity:{r}" for r in identity.reasons)]
    if label.verdict == "DENY":
        found.add("BLOCKED_RESTRICTION")
    elif label.verdict == "UNKNOWN":
        found.add("INSUFFICIENT_EVIDENCE")
    elif label.verdict == "REVIEW_REQUIRED":
        found.add("REVIEW_REQUIRED")
    reasons += [
        f"label:{c.rule}:{c.verdict}:{c.reason}" for c in label.checks if c.verdict != "ALLOW"
    ]
    if need.status == "UNKNOWN":
        found.add("INSUFFICIENT_EVIDENCE")
        reasons += [f"need:{r}" for r in need.reasons]
    elif need.flag == "UNNECESSARY_PURCHASE":
        found.add("POTENTIALLY_DUPLICATE")
        reasons.append("need:ON_HAND_AND_COMMITTED_COVER_REQUIREMENT")
    elif need.flag == "EXCEEDS_NEED":
        found.add("REVIEW_REQUIRED")
        reasons.append("need:REQUEST_EXCEEDS_ADDITIONAL_NEED")
    if need.status == "KNOWN":
        reasons += [f"need:{r}" for r in need.reasons]
    if price is None:
        reasons.append("price:NOT_ASSESSED")
    else:
        if price.status == "HIGH_PRICE_ALERT":
            found.add("PRICE_ALERT")
        elif price.status == "LOW_PRICE_REVIEW":
            found.add("REVIEW_REQUIRED")
        reasons += [f"price:{price.status}", *(f"price:{r}" for r in price.reasons)]
    if budget is None:
        reasons.append("budget:NOT_ASSESSED")
    else:
        if budget.status == "OVER_BUDGET" or budget.cash_status == "SHORTFALL":
            found.add("REVIEW_REQUIRED")
        reasons += [f"budget:{budget.status}", f"cash:{budget.cash_status}"]
        reasons += [f"budget:{r}" for r in budget.reasons]
    if pack_listed is False:  # short-weight, relabelled or unlisted pack: check before paying
        found.add("REVIEW_REQUIRED")
        reasons.append("pack:PACK_SIZE_NOT_IN_CATALOG")
    if preview_valid is not None and not preview_valid[0]:
        found.add("INSUFFICIENT_EVIDENCE")
        reasons.append(f"quote:{preview_valid[1]}")
    ordered = tuple(r for r in _ORDER if r in found)
    return PurchaseCheckResult(
        primary=ordered[0] if ordered else "PASS_CHECKS",
        results=ordered or ("PASS_CHECKS",),
        reasons=tuple(reasons),
        approvable=not (found & _BLOCKING),
    )
