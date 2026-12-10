"""F05 collective purchase allocation (MASTER_SPEC §8 F05 steps 2-5; F05-T01, F05-T02, F05-T03).

A group buys from ONE authorized supplier offer. Rules:
- Only real offers: `provenance` must be AUTHORIZED_SUPPLIER; SYNTHETIC_TEST offers are accepted
  only when the caller says it is a labelled test (`allow_synthetic`). Nothing is invented.
- A member is eligible for an offer only if they opted in, have not withdrawn, are unexpired, want
  the same product, their delivery window overlaps the offer's, and their quantity is a whole
  number of packs. Nobody is added who did not opt in; no substitute product is ever assumed.
- Choice is exact: every subset of eligible members is checked (up to MAX_EXACT_MEMBERS; larger
  groups return TOO_LARGE, never a silent heuristic). A subset is feasible when its units are
  within the offer's min/max, it has at least `min_members`, and EVERY member's delivered cost is
  within their own cap. Best = most units served, then lowest invoice, then offer id and members.
- Money is integer paise. Tax is rounded half-up once on the group invoice; tax and shared
  delivery are split by quantity with largest-remainder, so member totals sum EXACTLY to the
  invoice. No guarantee of savings is made or implied.
- Approvals bind to a revision hash covering the exact offer terms, members and shares. Any
  withdrawal, expiry or rule change makes a new hash, so old approvals are stale; nobody approves
  for another member; the supplier sees aggregates only.
"""

import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from enum import StrEnum
from hashlib import sha256

ALLOCATION_RULE = "fm-collective-allocation-2026-12"
MAX_EXACT_MEMBERS = 16
AUTHORIZED = "AUTHORIZED_SUPPLIER"
SYNTHETIC = "SYNTHETIC_TEST"


class Status(StrEnum):
    OPTIMAL = "OPTIMAL"
    INFEASIBLE = "INFEASIBLE"
    TOO_LARGE = "TOO_LARGE"


@dataclass(frozen=True)
class Intent:
    member_ref: str
    product_id: str
    qty_units: int
    max_total_paise: int  # the member's own cap on delivered cost incl. tax; never shared
    window_from: date
    window_to: date
    expires_at: datetime
    opted_in: bool = True
    withdrawn: bool = False


@dataclass(frozen=True)
class Offer:
    offer_id: str
    supplier_id: str
    product_id: str
    unit_price_paise: int
    pack_units: int
    min_units: int
    max_units: int
    delivery_paise: int
    tax_bps: int
    valid_until: datetime
    deliver_from: date
    deliver_to: date
    provenance: str = AUTHORIZED


@dataclass(frozen=True)
class Share:
    member_ref: str
    qty_units: int
    goods_paise: int
    tax_paise: int
    delivery_paise: int

    @property
    def total_paise(self) -> int:
        return self.goods_paise + self.tax_paise + self.delivery_paise


@dataclass(frozen=True)
class Option:
    offer_id: str
    supplier_id: str
    unit_price_paise: int
    shares: tuple[Share, ...]
    invoice_paise: int
    valid_until: datetime
    revision_hash: str

    @property
    def units(self) -> int:
        return sum(s.qty_units for s in self.shares)


@dataclass(frozen=True)
class Solution:
    status: Status
    chosen: Option | None
    options: tuple[Option, ...] = ()  # best feasible allocation per offer, best first
    reasons: dict[str, str] = field(default_factory=dict)  # offer_id -> why not feasible
    excluded: dict[str, str] = field(default_factory=dict)  # "<offer>/<member>" -> reason


def apportion(total: int, weights: Sequence[int], keys: Sequence[str]) -> list[int]:
    """Split `total` by integer weights; parts sum to exactly `total` (largest remainder, ties by key)."""
    whole = sum(weights)
    if total < 0 or whole <= 0 or any(w < 0 for w in weights):
        raise ValueError("apportion needs total >= 0 and positive integer weights")
    base = [total * w // whole for w in weights]
    rem = [total * w % whole for w in weights]
    order = sorted(range(len(weights)), key=lambda i: (-rem[i], keys[i]))
    for i in order[: total - sum(base)]:
        base[i] += 1
    return base


def _overlap(a_from: date, a_to: date, b_from: date, b_to: date) -> bool:
    return a_from <= b_to and b_from <= a_to


def _ineligible(intent: Intent, offer: Offer, now: datetime) -> str | None:
    if not intent.opted_in:
        return "NOT_OPTED_IN"
    if intent.withdrawn:
        return "WITHDRAWN"
    if intent.expires_at <= now:
        return "INTENT_EXPIRED"
    if intent.product_id != offer.product_id:
        return "PRODUCT_MISMATCH"
    if not _overlap(intent.window_from, intent.window_to, offer.deliver_from, offer.deliver_to):
        return "WINDOW_NO_OVERLAP"
    if intent.qty_units <= 0 or intent.qty_units % offer.pack_units != 0:
        return "PACK_MISMATCH"
    return None


def _shares(offer: Offer, members: Sequence[Intent]) -> tuple[tuple[Share, ...], int]:
    qtys = [m.qty_units for m in members]
    keys = [m.member_ref for m in members]
    goods = [q * offer.unit_price_paise for q in qtys]
    tax_total = (sum(goods) * offer.tax_bps + 5000) // 10000
    tax = apportion(tax_total, qtys, keys)
    delivery = apportion(offer.delivery_paise, qtys, keys)
    shares = tuple(
        Share(k, q, g, t, d) for k, q, g, t, d in zip(keys, qtys, goods, tax, delivery, strict=True)
    )
    return shares, sum(goods) + tax_total + offer.delivery_paise


def revision_hash(offer: Offer, shares: Sequence[Share]) -> str:
    body = {
        "rule": ALLOCATION_RULE,
        "offer": [
            offer.offer_id, offer.supplier_id, offer.product_id, offer.unit_price_paise,
            offer.pack_units, offer.min_units, offer.max_units, offer.delivery_paise,
            offer.tax_bps, offer.valid_until.isoformat(), offer.deliver_from.isoformat(),
            offer.deliver_to.isoformat(),
        ],
        "shares": [
            [s.member_ref, s.qty_units, s.goods_paise, s.tax_paise, s.delivery_paise] for s in shares
        ],
    }  # fmt: skip
    return sha256(json.dumps(body, separators=(",", ":")).encode()).hexdigest()


def _best_for_offer(
    offer: Offer, eligible: Sequence[Intent], min_members: int
) -> tuple[Option | None, str]:
    n = len(eligible)
    best: Option | None = None
    reached_size = False
    date_blocked = False
    for mask in range(1, 1 << n):
        members = [eligible[i] for i in range(n) if mask >> i & 1]
        units = sum(m.qty_units for m in members)
        if len(members) < min_members or not offer.min_units <= units <= offer.max_units:
            continue
        if max([offer.deliver_from, *(m.window_from for m in members)]) > min(
            [offer.deliver_to, *(m.window_to for m in members)]
        ):  # one delivery date must suit the offer AND every member, not each one in turn
            date_blocked = True
            continue
        reached_size = True
        shares, invoice = _shares(offer, members)
        if any(s.total_paise > m.max_total_paise for s, m in zip(shares, members, strict=True)):
            continue
        cand = Option(
            offer.offer_id, offer.supplier_id, offer.unit_price_paise, shares, invoice,
            offer.valid_until, revision_hash(offer, shares),
        )  # fmt: skip
        if best is None or _key(cand) < _key(best):
            best = cand
    if best is not None:
        return best, ""
    if reached_size:
        return None, "MEMBER_CAP_EXCEEDED"
    return None, "NO_COMMON_DELIVERY_DATE" if date_blocked else "BELOW_MINIMUM_OR_NO_VALID_SIZE"


def _key(o: Option) -> tuple[int, int, str, tuple[str, ...]]:
    return (-o.units, o.invoice_paise, o.offer_id, tuple(s.member_ref for s in o.shares))


def solve(
    intents: Sequence[Intent],
    offers: Sequence[Offer],
    now: datetime,
    *,
    min_members: int = 2,
    allow_synthetic: bool = False,
) -> Solution:
    options: list[Option] = []
    reasons: dict[str, str] = {}
    excluded: dict[str, str] = {}
    for offer in sorted(offers, key=lambda o: o.offer_id):
        if offer.provenance != AUTHORIZED and not (
            allow_synthetic and offer.provenance == SYNTHETIC
        ):
            reasons[offer.offer_id] = "NOT_A_REAL_OFFER"
            continue
        if offer.valid_until <= now:
            reasons[offer.offer_id] = "OFFER_EXPIRED"
            continue
        eligible: list[Intent] = []
        for intent in sorted(intents, key=lambda i: i.member_ref):
            why = _ineligible(intent, offer, now)
            if why:
                excluded[f"{offer.offer_id}/{intent.member_ref}"] = why
            else:
                eligible.append(intent)
        if len(eligible) > MAX_EXACT_MEMBERS:
            return Solution(Status.TOO_LARGE, None, (), {offer.offer_id: "TOO_LARGE"}, excluded)
        if not eligible:
            reasons[offer.offer_id] = "NO_ELIGIBLE_MEMBERS"
            continue
        best, why = _best_for_offer(offer, eligible, min_members)
        if best is None:
            reasons[offer.offer_id] = why
        else:
            options.append(best)
    options.sort(key=_key)
    if not options:
        return Solution(Status.INFEASIBLE, None, (), reasons, excluded)
    return Solution(Status.OPTIMAL, options[0], tuple(options), reasons, excluded)


def verify(option: Option, offer: Offer, intents: Sequence[Intent], now: datetime) -> list[str]:
    """Re-check an allocation from scratch (post-solve audit). Empty list means every rule holds."""
    problems: list[str] = []
    by_ref = {i.member_ref: i for i in intents}
    if sum(s.total_paise for s in option.shares) != option.invoice_paise:
        problems.append("SHARES_DO_NOT_SUM_TO_INVOICE")
    if not offer.min_units <= option.units <= offer.max_units:
        problems.append("UNITS_OUTSIDE_OFFER_LIMITS")
    for s in option.shares:
        intent = by_ref.get(s.member_ref)
        if intent is None or not intent.opted_in or intent.withdrawn:
            problems.append(f"NOT_A_CONSENTING_MEMBER:{s.member_ref}")
            continue
        if intent.expires_at <= now:
            problems.append(f"INTENT_EXPIRED:{s.member_ref}")
        if s.qty_units != intent.qty_units or s.qty_units % offer.pack_units:
            problems.append(f"QUANTITY_OR_PACK_MISMATCH:{s.member_ref}")
        if s.total_paise > intent.max_total_paise:
            problems.append(f"OVER_MEMBER_CAP:{s.member_ref}")
    if option.revision_hash != revision_hash(offer, option.shares):
        problems.append("REVISION_HASH_MISMATCH")
    return problems


@dataclass(frozen=True)
class Approval:
    member_ref: str
    revision_hash: str


def check_approval(option: Option, approval: Approval, actor_ref: str, now: datetime) -> str | None:
    """None when this actor's approval of this exact revision is valid right now."""
    if actor_ref != approval.member_ref:
        return "WRONG_ACTOR"
    if approval.member_ref not in {s.member_ref for s in option.shares}:
        return "NOT_A_MEMBER"
    if approval.revision_hash != option.revision_hash:
        return "STALE_REVISION"
    if now >= option.valid_until:
        return "OFFER_EXPIRED"
    return None


def order_blockers(option: Option, approvals: Sequence[Approval], now: datetime) -> list[str]:
    """Why the group cannot be ordered yet; empty only when EVERY member approved this revision."""
    if now >= option.valid_until:
        return ["OFFER_EXPIRED"]
    good = {a.member_ref for a in approvals if check_approval(option, a, a.member_ref, now) is None}
    return [f"MISSING_APPROVAL:{s.member_ref}" for s in option.shares if s.member_ref not in good]


@dataclass(frozen=True)
class SupplierView:
    offer_id: str
    total_units: int


def supplier_view(option: Option) -> SupplierView:
    """All a supplier may see: the offer and total units. No members, caps, shares or locations."""
    return SupplierView(option.offer_id, option.units)


def dispatch_blockers(
    option: Option,
    offer: Offer,
    intents: Sequence[Intent],
    approvals: Sequence[Approval],
    now: datetime,
) -> list[str]:
    """The one gate before an order: re-verifies the allocation against the CURRENT offer and the
    CURRENT intents (a member who withdrew or expired after approving is caught), then requires
    every member's approval of this exact revision. Empty list = may proceed."""
    return verify(option, offer, intents, now) + order_blockers(option, approvals, now)
