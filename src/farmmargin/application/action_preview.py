"""F10 purchase preview from a stored F03 purchase check (MASTER_SPEC §8 F10 step 2, F03 step 5).

The preview is built only when all of these hold:
- the check was bound to a recorded quote (a supplier, price and terms the farmer can show);
- the check has not expired and was approvable (no hard restriction, exact identity, enough
  evidence);
- the check, re-run now on today's farm, catalog, labels, plans, stock count and quote, gives the
  same results and the same evidence (nothing material changed since; otherwise check again).
Review results (over need, price alert, over budget) do not block: they are carried verbatim so the
farmer sees them beside the charges, as are the parts the check could not assess. The preview
expires with the check, which is already capped at the quote's validity and the label review.
"""

from datetime import datetime
from typing import Any

from farmmargin.application.purchase_check import PurchaseCheckOutcome
from farmmargin.application.quotes import StoredQuoteView
from farmmargin.domain.execution import (
    Charges,
    PreviewEvidence,
    ProductLine,
    PurchasePreview,
    Supplier,
)
from farmmargin.domain.procurement import CatalogProduct


class PreviewRejected(ValueError):
    def __init__(self, code: str, message: str, status: int = 409) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


def _changed(stored: PurchaseCheckOutcome, fresh: PurchaseCheckOutcome) -> list[str]:
    old, new = stored.evidence.model_dump(mode="json"), fresh.evidence.model_dump(mode="json")
    diff = [f"evidence:{k}" for k in sorted(old) if old[k] != new.get(k)]
    if fresh.decision.results != stored.decision.results or not fresh.decision.approvable:
        diff += [r for r in fresh.decision.reasons if r not in stored.decision.reasons]
        diff.append(f"results:{'/'.join(fresh.decision.results)}")
    return diff


def purchase_preview(
    *,
    action_id: str,
    check_id: str,
    stored: PurchaseCheckOutcome,
    stored_sha256: str,
    check_expires_at: datetime,
    fresh: PurchaseCheckOutcome | None,
    product: CatalogProduct | None,
    quote: StoredQuoteView | None,
    quote_sha256: str | None,
    farm_id: str,
    season_id: str,
    now: datetime,
) -> PurchasePreview:
    """`fresh` is the same check re-run now (None if it can no longer run, e.g. a past date)."""
    ev = stored.evidence
    if ev.quote_id is None:
        raise PreviewRejected(
            "QUOTE_REQUIRED", "Check a recorded quote first: a preview needs shop and price", 422
        )
    if now >= check_expires_at:
        raise PreviewRejected("CHECK_EXPIRED", "This check has expired; check again")
    if not stored.decision.approvable:
        raise PreviewRejected(
            "CHECK_NOT_APPROVABLE", f"The check found {'/'.join(stored.decision.results)}"
        )
    if (
        fresh is None
        or quote is None
        or product is None
        or ev.quote_sha256 is None
        or quote_sha256 != ev.quote_sha256
    ):
        raise PreviewRejected("CHECK_STALE", "The facts behind this check changed; check again")
    changed = _changed(stored, fresh)
    if changed:
        raise PreviewRejected("CHECK_STALE", f"Changed since the check: {changed[:8]}")
    q = quote.quote
    content, count, per_pack, terms = (
        q.pack_net_content,
        q.pack_count,
        q.price_per_pack,
        q.payment_terms,
    )
    catalog_sha = ev.catalog_entry_sha256
    if content is None or count is None or per_pack is None or terms is None or catalog_sha is None:
        raise PreviewRejected("CHECK_STALE", "The quote is no longer priced; check again")
    if product.product_id != q.product_id or fresh.product_id != q.product_id:
        raise PreviewRejected("CHECK_STALE", "Product no longer matches the quote; check again")

    def paise(m: Any) -> int | None:
        return None if m is None else int(m.amount_paise)

    counter, paid_out = q.counter_total().amount_paise, q.total_delivered().amount_paise
    assert q.valid_until is not None  # a responded quote states its validity
    return PurchasePreview(
        action_id=action_id,
        farm_id=farm_id,
        season_id=season_id,
        supplier=Supplier(
            supplier_id=q.supplier_id,
            name=quote.supplier_name,
            verified=q.supplier_verified,
            fulfilment=quote.fulfilment,
        ),
        line=ProductLine(
            product_id=product.product_id,
            brand=product.brand,
            name=product.name,
            registration_no=product.registration_no,
            catalog_entry_sha256=catalog_sha,
            pack=content,
            pack_count=count,
            quantity=fresh.requested,
        ),
        charges=Charges(
            price_per_pack_paise=per_pack.amount_paise,
            goods_paise=per_pack.amount_paise * count,
            tax_paise=paise(q.tax),
            tax_included=q.tax_included,
            other_fees_paise=paise(q.other_fees),
            discount_paise=paise(q.discount),
            counter_total_paise=counter,
            transport_paise=paise(q.delivery_fee),
            paid_out_total_paise=paid_out,
            payment_terms=terms,
        ),
        quote_valid_until=q.valid_until,
        check_results=fresh.decision.results,
        check_reasons=fresh.decision.reasons,
        not_assessed=fresh.not_assessed,
        evidence=PreviewEvidence(
            purchase_check_id=check_id,
            check_outcome_sha256=stored_sha256,
            check_policy=ev.check_policy,
            quote_id=ev.quote_id,
            quote_sha256=ev.quote_sha256,
            label_version_sha256=ev.label_version_sha256,
            twin_revision=ev.twin_revision,
        ),
        created_at=now,
        expires_at=check_expires_at,
    )
