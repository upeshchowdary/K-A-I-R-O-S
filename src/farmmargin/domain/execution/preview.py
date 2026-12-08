"""F10 action previews (MASTER_SPEC §8 F10 steps 1-2, state machine start).

A preview is the exact, immutable statement of one action the farmer might take: who, what,
how much, at what charges, on what terms, until when, and on what evidence. It is hashed over its
canonical JSON; any material change is a new preview, never an edit. Rules:
- Only allowed action types exist. `SUBMIT_APPROVED_ORDER` is the only one built so far.
- With no partner adapter configured the preview is `IN_PERSON_ONLY`: nothing is submittable,
  no data is shared with anyone, and approval/dispatch do not exist yet (F10-T04: missing
  capability is disabled, not simulated).
- Unknown charges stay unknown (None), never zero. Totals are the quote's own arithmetic.
- State is derived from an append-only event list: PREVIEWED until an event, EXPIRED once the
  validity has passed. An expired preview cannot be cancelled or revived; a cancelled one stays
  cancelled.
"""

from datetime import datetime
from typing import Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel
from farmmargin.core.units import NormalizedQuantity

PREVIEW_POLICY = "fm-action-preview-2026-12"

ActionType = Literal["SUBMIT_APPROVED_ORDER"]
ActionState = Literal["PREVIEWED", "CANCELLED", "EXPIRED"]
EventState = Literal["CANCELLED"]
Execution = Literal["IN_PERSON_ONLY"]

# Shown with every in-person purchase preview, in this order.
CONSEQUENCES = (
    "NO_ORDER_PLACED",  # nothing is sent to the shop or anyone else
    "PAY_AT_SHOP_ONLY",  # FarmMargin never pays, reserves credit or holds money
    "CHECK_LABEL_AND_PACK_AT_COUNTER",  # the bag in hand must match product, pack and count
    "KEEP_THE_BILL",  # the receipt is what later records the actual expense
    "NOT_AN_AUTHENTICITY_GUARANTEE",
)


class Supplier(StrictModel):
    supplier_id: NonEmpty
    name: NonEmpty
    verified: bool
    fulfilment: Literal["DELIVERED", "PICKUP"] | None


class ProductLine(StrictModel):
    product_id: NonEmpty
    brand: NonEmpty
    name: NonEmpty
    registration_no: NonEmpty | None
    catalog_entry_sha256: NonEmpty
    pack: NormalizedQuantity
    pack_count: int = Field(ge=1)
    quantity: NormalizedQuantity


class Charges(StrictModel):
    """All in integer paise, as quoted. None is not stated."""

    price_per_pack_paise: int = Field(ge=0)
    goods_paise: int = Field(ge=0)
    tax_paise: int | None = Field(ge=0)  # None only when tax is included in the pack price
    tax_included: bool
    other_fees_paise: int | None = Field(ge=0)
    discount_paise: int | None = Field(ge=0)
    counter_total_paise: int = Field(ge=0)  # paid at the shop
    transport_paise: int | None = Field(ge=0)  # delivery fee or own fetch cost
    paid_out_total_paise: int = Field(ge=0)  # counter total plus transport
    payment_terms: NonEmpty


class PreviewEvidence(StrictModel):
    purchase_check_id: NonEmpty
    check_outcome_sha256: NonEmpty
    check_policy: NonEmpty
    quote_id: NonEmpty
    quote_sha256: NonEmpty
    label_version_sha256: NonEmpty | None
    twin_revision: int = Field(ge=0)


class PurchasePreview(StrictModel):
    preview_policy: str = PREVIEW_POLICY
    action_id: NonEmpty
    action_type: ActionType = "SUBMIT_APPROVED_ORDER"
    execution: Execution = "IN_PERSON_ONLY"
    submittable: Literal[False] = False
    farm_id: NonEmpty
    season_id: NonEmpty
    supplier: Supplier
    line: ProductLine
    charges: Charges
    quote_valid_until: UTCInstant
    check_results: tuple[str, ...] = Field(min_length=1)  # PASS_CHECKS or the review results
    check_reasons: tuple[str, ...]  # verbatim, e.g. price:INSUFFICIENT_EVIDENCE, need:...
    not_assessed: tuple[str, ...]  # parts of the check that could not be done, verbatim
    data_shared: tuple[str, ...] = ()  # nothing leaves FarmMargin for an in-person purchase
    consequences: tuple[str, ...] = CONSEQUENCES
    evidence: PreviewEvidence
    created_at: UTCInstant
    expires_at: UTCInstant


class ActionEvent(StrictModel):
    seq: int = Field(ge=1)
    state: EventState
    at: UTCInstant


def current_state(
    events: tuple[ActionEvent, ...], expires_at: datetime, now: datetime
) -> ActionState:
    """Latest recorded state; an untouched preview is EXPIRED once its validity has passed."""
    if events:
        return max(events, key=lambda e: e.seq).state
    return "EXPIRED" if now >= expires_at else "PREVIEWED"
