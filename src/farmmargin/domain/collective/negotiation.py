"""F05 bounded negotiation and fulfilment ledger (MASTER_SPEC §8 F05 step 3; F05-T04).

- A counteroffer can only be drafted against a REAL offer the system holds, only asks for a LOWER
  unit price, never below the farmers' approved floor, and never beyond the approved rounds. It
  carries numbers only: no free text, no competitor quotes, no member data, so nothing can be
  misrepresented. A draft is never binding and always needs an exact-preview approval before it
  is sent. The supplier's reply is never invented: it arrives as a new real offer or not at all.
- Supplier callbacks (shipment or delivery) are applied exactly once per external event id;
  a repeat changes nothing. Delivered units never exceed ordered units, so a partial shipment is
  recorded once and reconciles to the order.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from datetime import datetime

from farmmargin.domain.collective.allocation import Offer


@dataclass(frozen=True)
class Bounds:
    min_unit_price_paise: int  # approved floor; the draft may not go below it
    max_rounds: int


@dataclass(frozen=True)
class CounterDraft:
    offer_id: str
    supplier_id: str
    current_unit_price_paise: int
    proposed_unit_price_paise: int
    round_no: int
    binding: bool = False
    needs_approval: bool = True


@dataclass(frozen=True)
class CounterResult:
    draft: CounterDraft | None
    refusal: str | None


def draft_counteroffer(
    offers: Mapping[str, Offer],
    offer_id: str,
    proposed_unit_price_paise: int,
    bounds: Bounds,
    round_no: int,
    now: datetime,
) -> CounterResult:
    offer = offers.get(offer_id)
    if offer is None:
        return CounterResult(None, "UNKNOWN_OFFER")
    if offer.valid_until <= now:
        return CounterResult(None, "OFFER_EXPIRED")
    if round_no < 1 or round_no > bounds.max_rounds:
        return CounterResult(None, "ROUNDS_EXCEEDED")
    if proposed_unit_price_paise <= 0 or proposed_unit_price_paise >= offer.unit_price_paise:
        return CounterResult(None, "NOT_A_REDUCTION")
    if proposed_unit_price_paise < bounds.min_unit_price_paise:
        return CounterResult(None, "BELOW_APPROVED_FLOOR")
    return CounterResult(
        CounterDraft(
            offer.offer_id, offer.supplier_id, offer.unit_price_paise,
            proposed_unit_price_paise, round_no,
        ),
        None,
    )  # fmt: skip


@dataclass(frozen=True)
class Ledger:
    ordered_units: int
    delivered_units: int = 0
    seen_events: frozenset[str] = field(default_factory=frozenset)


def apply_delivery(ledger: Ledger, event_id: str, units: int) -> tuple[Ledger, str]:
    """Apply one supplier callback once. Returns the new ledger and APPLIED or a refusal code."""
    if event_id in ledger.seen_events:
        return ledger, "DUPLICATE_IGNORED"
    if units <= 0:
        return ledger, "INVALID_UNITS"
    if ledger.delivered_units + units > ledger.ordered_units:
        return ledger, "OVER_DELIVERY"
    return replace(
        ledger,
        delivered_units=ledger.delivered_units + units,
        seen_events=ledger.seen_events | {event_id},
    ), "APPLIED"
