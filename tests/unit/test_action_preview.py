"""F10 purchase preview rules (SYNTHETIC shop, product and prices)."""

from datetime import timedelta
from typing import Any

import pytest
from test_purchase_check import NOW, _catalog  # type: ignore[import-not-found]
from test_quotes import _bound, _quote  # type: ignore[import-not-found]

from farmmargin.application.action_preview import PreviewRejected, purchase_preview
from farmmargin.application.purchase_check import PurchaseCheckOutcome
from farmmargin.application.quotes import StoredQuoteView
from farmmargin.core.contracts import canonical_hash
from farmmargin.domain.execution import ActionEvent, current_state
from farmmargin.domain.procurement import IdentityObservation, PurchaseCheckResult
from farmmargin.domain.procurement.decision import Result

pytestmark = pytest.mark.unit
Q = _quote("q-1", price_per_pack_paise=30_000, delivery_paise=4_000)  # Rs 40 own bus fare
VIEW = StoredQuoteView(quote=Q, supplier_name="Syn Agro Kendra", fulfilment="PICKUP")
PRODUCT = _catalog().identify(IdentityObservation(source="USER_SELECTED", product_id=Q.product_id))


def _approvable(out: PurchaseCheckOutcome, *results: Result) -> PurchaseCheckOutcome:
    found: tuple[Result, ...] = results or ("PASS_CHECKS",)
    return out.model_copy(
        update=dict(
            decision=PurchaseCheckResult(
                primary=found[0], results=found, reasons=out.decision.reasons, approvable=True
            )
        )
    )


STORED = _approvable(_bound(Q))


def _preview(**over: Any) -> Any:
    args: dict[str, Any] = dict(
        action_id="a-1",
        check_id="c-1",
        stored=STORED,
        stored_sha256="d" * 64,
        check_expires_at=STORED.expires_at,
        fresh=STORED,
        product=PRODUCT.product,
        quote=VIEW,
        quote_sha256="c" * 64,
        farm_id="f-1",
        season_id="s1",
        now=NOW,
    )
    return purchase_preview(**(args | over))


def _code(**over: Any) -> str:
    with pytest.raises(PreviewRejected) as exc:
        _preview(**over)
    return exc.value.code


def test_preview_states_the_exact_purchase() -> None:
    p = _preview()
    c = p.charges
    assert p.supplier.name == "Syn Agro Kendra" and not p.supplier.verified
    assert p.supplier.fulfilment == "PICKUP" and c.transport_paise == 4_000
    assert c.goods_paise == 30_000 * Q.pack_count and c.payment_terms == "CASH"
    assert c.counter_total_paise == Q.counter_total().amount_paise
    assert c.paid_out_total_paise == c.counter_total_paise + 4_000
    assert p.line.pack_count == Q.pack_count and p.line.quantity == STORED.requested
    assert p.execution == "IN_PERSON_ONLY" and p.submittable is False and p.data_shared == ()
    assert "NO_ORDER_PLACED" in p.consequences and p.expires_at == STORED.expires_at
    # The parts the check could not settle travel with the preview, verbatim.
    assert p.check_reasons == STORED.decision.reasons and p.not_assessed == STORED.not_assessed
    assert p.evidence.quote_sha256 == "c" * 64 and p.evidence.check_outcome_sha256 == "d" * 64
    doc = p.model_dump(mode="json")
    assert canonical_hash(doc) == canonical_hash(_preview().model_dump(mode="json"))
    assert canonical_hash(doc) != canonical_hash(_preview(action_id="a-2").model_dump(mode="json"))


def test_review_results_are_carried_not_hidden() -> None:
    over = _approvable(_bound(Q), "REVIEW_REQUIRED", "PRICE_ALERT")
    p = _preview(stored=over, fresh=over)
    assert p.check_results == ("REVIEW_REQUIRED", "PRICE_ALERT")


def test_preview_refused_without_a_current_approvable_quote_check() -> None:
    unbound = STORED.model_copy(
        update=dict(evidence=STORED.evidence.model_copy(update=dict(quote_id=None)))
    )
    assert _code(stored=unbound, fresh=unbound) == "QUOTE_REQUIRED"
    assert _code(now=STORED.expires_at) == "CHECK_EXPIRED"
    assert _code(stored=_bound(Q)) == "CHECK_NOT_APPROVABLE"  # need unknown: not approvable


@pytest.mark.parametrize(
    "over",
    [
        dict(fresh=None),  # the check no longer runs (e.g. harvest date passed)
        dict(quote_sha256="e" * 64),  # stored quote differs from the one checked
        # The farm log moved on (e.g. a sale recorded since): budget and cash may differ.
        dict(
            fresh=STORED.model_copy(
                update=dict(evidence=STORED.evidence.model_copy(update=dict(twin_revision=99)))
            )
        ),
        # Re-run now finds what the stored check did not (a second check of the same product).
        dict(fresh=_bound(Q)),
        # The shop has since re-quoted: the re-run says SUPERSEDED.
        dict(fresh=_bound(Q, later="q-2")),
    ],
)
def test_anything_material_changed_is_stale(over: dict[str, Any]) -> None:
    assert _code(**over) == "CHECK_STALE"


def test_state_is_derived_from_events_and_expiry() -> None:
    until = NOW + timedelta(hours=1)
    assert current_state((), until, NOW) == "PREVIEWED"
    assert current_state((), until, until) == "EXPIRED"
    cancelled = (ActionEvent(seq=1, state="CANCELLED", at=NOW),)
    assert current_state(cancelled, until, until + timedelta(days=1)) == "CANCELLED"
