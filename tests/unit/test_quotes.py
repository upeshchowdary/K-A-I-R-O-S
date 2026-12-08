"""F03 farmer-recorded quotes and comparison. SYNTHETIC products, shops and prices only."""

import json
from datetime import timedelta
from typing import Any

import pytest
from test_purchase_check import NOW, UREA_GTIN, _catalog  # type: ignore[import-not-found]

from farmmargin.application.quotes import (
    QuoteIn,
    QuoteRejected,
    build_quote,
    compare_for_anchor,
)
from farmmargin.domain.procurement import Quote

pytestmark = pytest.mark.unit
TODAY = "2026-07-20"  # India date of NOW


def _stated(**over: Any) -> QuoteIn:
    base: dict[str, Any] = dict(
        supplier_name="Syn Agro Kendra",
        product=dict(source="BARCODE_SCAN", gtin=UREA_GTIN),
        status="RESPONDED",
        received_on=TODAY,
        valid_through=TODAY,
        pack=dict(value="45", unit="kg"),
        pack_count=2,
        price_per_pack_paise=26_650,
        tax_included=True,
        fulfilment="PICKUP",
        delivery_paise=0,
        other_fees_paise=0,
        discount_paise=0,
        payment="CASH",
    )
    return QuoteIn.model_validate_json(json.dumps(base | over))  # as the API parses it


def _quote(qid: str, **over: Any) -> Quote:
    return build_quote(_stated(**over), _catalog(), qid, NOW)


def _code(fn: Any, *args: Any) -> str:
    with pytest.raises(QuoteRejected) as exc:
        fn(*args)
    return exc.value.code


@pytest.mark.parametrize(
    "over",
    [
        dict(tax_included=None),  # tax not stated
        dict(tax_included=True, tax_paise=100),  # both
        dict(payment="CREDIT"),  # credit without days
        dict(delivery_paise=None),  # delivery not stated
        dict(valid_through="2026-07-19"),  # validity before receipt
        dict(valid_through="2026-08-30"),  # beyond 30 days
        dict(status="NO_RESPONSE"),  # a refusal carrying a price
    ],
)
def test_every_cost_and_term_is_stated(over: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        _stated(**over)


def test_quote_rules_at_the_counter() -> None:
    q = _quote("q1")
    assert q.supplier_id == "farmer-stated:syn agro kendra" and not q.supplier_verified
    assert q.net_content_verified and q.payment_terms == "CASH"
    assert q.valid_until is not None and q.valid_until - NOW < timedelta(hours=14)  # IST midnight
    assert q.total_delivered().amount_paise == 53_300
    assert not _quote("q2", pack=dict(value="40", unit="kg")).net_content_verified  # not listed
    assert _quote("q3", payment="CREDIT", credit_days=90).payment_terms == "CREDIT_90D"
    cat = _catalog()
    for over, code in (
        (dict(received_on="2026-07-21", valid_through="2026-07-21"), "RECEIVED_IN_FUTURE"),
        (dict(received_on="2026-06-01", valid_through="2026-06-01"), "QUOTE_TOO_OLD"),
        (dict(product=dict(source="MANUAL_ENTRY", name_text="urea")), "IDENTITY_NOT_EXACT"),
        (dict(pack=dict(value="45", unit="L")), "UNIT_MISMATCH"),
        (dict(discount_paise=60_000), "INVALID_QUOTE"),
        (dict(supplier_name="  !! "), "INVALID_SUPPLIER"),
    ):
        assert _code(build_quote, _stated(**over), cat, "qx", NOW) == code, over
    blank = {k: None for k in ("valid_through", "pack", "pack_count", "price_per_pack_paise")}
    blank |= {k: None for k in ("tax_included", "fulfilment", "delivery_paise", "payment")}
    blank |= dict(other_fees_paise=None, discount_paise=None)
    refused = build_quote(_stated(status="NO_RESPONSE", **blank), cat, "qn", NOW)
    assert refused.price_per_pack is None


def test_comparison_ranks_only_like_for_like() -> None:
    a = _quote("a", price_per_pack_paise=27_000)
    b = _quote("b", supplier_name="Syn Shop B", fulfilment="DELIVERED", delivery_paise=500)
    c = _quote("c", supplier_name="Syn Shop C", pack_count=10, price_per_pack_paise=25_000)
    d = _quote("d", supplier_name="Syn Shop D", payment="CREDIT", credit_days=90)
    e = _quote("e", supplier_name="Syn Shop E", pack=dict(value="40", unit="kg"))
    old = _quote("a0", received_on="2026-07-19", price_per_pack_paise=20_000)
    b2 = Quote.model_validate(
        _quote("b2", supplier_name="Syn Shop B").model_dump() | {"recorded_at": NOW}
    )
    quotes = [a, b, c, d, e, old]
    rec = compare_for_anchor("cmp1", a, quotes, {q.quote_id: "0" * 64 for q in quotes}, NOW)
    assert [r.quote_id for r in rec.comparison.ranked] == [
        "b",
        "a",
    ]  # 53_300 + 500 delivery < 54_000
    assert rec.anchor_rank == 2 and rec.basis.payment_terms == "CASH"
    assert dict(rec.comparison.excluded) == {
        "a0": "SUPERSEDED",  # an older price from the same shop
        "c": "DIFFERENT_QUANTITY",  # bulk price for 450 kg
        "d": "DIFFERENT_TERMS",  # credit price
        "e": "UNVERIFIED_NET_CONTENT",
    }
    assert rec.expires_at == a.valid_until
    # A withdrawal by shop B supersedes its price; the same day orders by recording time.
    gone = Quote.model_validate(
        b2.model_dump()
        | dict(quote_id="b3", status="WITHDRAWN", recorded_at=NOW + timedelta(minutes=1))
        | {k: None for k in ("valid_until", "pack_net_content", "pack_count", "price_per_pack")}
        | {k: None for k in ("tax", "delivery_fee", "other_fees", "discount", "payment_terms")}
        | dict(net_content_verified=False, tax_included=False)
    )
    rec2 = compare_for_anchor("cmp2", a, [a, b, gone], {}, NOW)
    assert [r.quote_id for r in rec2.comparison.ranked] == ["a"]
    assert dict(rec2.comparison.excluded) == {"b": "SUPERSEDED", "b3": "WITHDRAWN"}


def test_anchor_must_be_comparable() -> None:
    a = _quote("a")
    assert _code(compare_for_anchor, "c", a, [a], {}, NOW + timedelta(days=1)) == (
        "QUOTE_NOT_COMPARABLE"  # expired at IST midnight
    )
    e = _quote("e", pack=dict(value="40", unit="kg"))
    assert _code(compare_for_anchor, "c", e, [e], {}, NOW) == "QUOTE_NOT_COMPARABLE"
    newer = _quote("z", price_per_pack_paise=26_000)
    assert _code(compare_for_anchor, "c", a, [a, newer], {}, NOW) == "QUOTE_NOT_COMPARABLE"
