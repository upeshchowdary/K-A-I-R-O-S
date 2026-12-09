"""M05 review of a recorded F03 quote against the tenant price pool. SYNTHETIC data only.

Every product, registration number, shop, person key and price below is made up for the test.
"""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest

from farmmargin.application.purchase_check import PooledQuote
from farmmargin.application.quote_review import (
    MAX_PER_CONTRIBUTOR,
    MIN_CONTRIBUTORS,
    POOL_SCOPE,
    QuoteNotReviewable,
    QuotePriceReview,
    priced_item,
    review_quote,
    shop_key,
)
from farmmargin.core.contracts import canonical_json
from farmmargin.core.money import Money
from farmmargin.core.units import normalize_quantity
from farmmargin.domain.procurement import CatalogProduct, ProductCatalog, Quote

pytestmark = pytest.mark.unit
T0 = datetime(2026, 11, 9, 18, 30, tzinfo=UTC)  # SYNTHETIC: 10 Nov 2026 00:00 IST
NOW = T0 + timedelta(days=1)
SHA = "c" * 64


def _pack(value: str, unit: str) -> dict[str, Any]:
    return normalize_quantity(Decimal(value), unit, source="observed").model_dump(mode="json")


def _catalog() -> ProductCatalog:
    reviewed = dict(status="APPROVED", reviewed_by="m-rev", reviewed_at="2026-07-01T00:00:00Z")
    products: list[dict[str, Any]] = [
        dict(
            product_id="syn-urea",
            brand="SynFert",
            name="Syn Urea 46",
            category="FERTILIZER",
            pack_sizes=[_pack("45", "kg")],
            **reviewed,
        ),
        dict(
            product_id="syn-chlor",
            brand="SynCrop",
            name="Syn Chlor 20",
            category="PESTICIDE",
            formulation="EC",
            active_ingredients=[dict(name="synthetin", concentration="20", unit="PCT_W_V")],
            registration_no="cir-syn/0002",
            pack_sizes=[_pack("500", "ml")],
            **reviewed,
        ),
        dict(  # sold both as a solid and as a liquid: never compared across the two
            product_id="syn-mix",
            brand="SynFert",
            name="Syn Micronutrient Mix",
            category="FERTILIZER",
            pack_sizes=[_pack("1", "kg"), _pack("1", "L")],
            **reviewed,
        ),
    ]
    return ProductCatalog([CatalogProduct.model_validate_json(canonical_json(p)) for p in products])


def _q(
    qid: str,
    shop: str,
    price: int,
    *,
    product: str = "syn-urea",
    pack: tuple[str, str] = ("45", "kg"),
    count: int = 1,
    day: int = 0,
    terms: str = "CASH",
    **over: Any,
) -> Quote:
    received = T0 + timedelta(days=day)
    doc: dict[str, Any] = dict(
        quote_id=qid,
        supplier_id=f"farmer-stated:{shop}",
        supplier_verified=False,
        product_id=product,
        status="RESPONDED",
        received_at=received,
        recorded_at=received + timedelta(hours=2),
        valid_until=received + timedelta(days=1),
        pack_net_content=normalize_quantity(Decimal(pack[0]), pack[1], source="manual"),
        net_content_verified=True,
        pack_count=count,
        price_per_pack=Money(amount_paise=price),
        tax=None,
        tax_included=True,
        delivery_fee=Money(amount_paise=0),
        other_fees=Money(amount_paise=0),
        discount=Money(amount_paise=0),
        payment_terms=terms,
    )
    return Quote.model_validate(doc | over)


def _pool(*rows: tuple[str, Quote]) -> list[PooledQuote]:
    return [PooledQuote(contributor=c, quote=q) for c, q in rows]


def _market(price: int = 26_650, people: int = 6) -> list[PooledQuote]:
    """One shop per person at the same counter price (a fixed MRP, as for urea)."""
    return _pool(*((f"person-{i}", _q(f"pq-{i}", f"syn shop {i}", price)) for i in range(people)))


def _review(anchor: Quote, pool: list[PooledQuote]) -> QuotePriceReview:
    return review_quote("rv-1", anchor, SHA, pool, _catalog(), NOW)


def test_counter_total_is_the_price_not_the_delivered_or_paid_out_total() -> None:
    q = _q(
        "a",
        "syn own shop",
        26_650,
        count=2,
        tax=Money(amount_paise=500),
        tax_included=False,
        delivery_fee=Money(amount_paise=3_000),  # bus fare to fetch it: distance, not price
        other_fees=Money(amount_paise=200),
        discount=Money(amount_paise=100),
    )
    item = priced_item(q, _catalog())
    assert item.delivered_total_paise == 53_900 == q.counter_total().amount_paise
    assert q.total_delivered().amount_paise == 56_900
    assert item.unit == "paise/kg" and item.pack_count == 2
    assert item.unit_price_paise().quantize(Decimal("0.0001")) == Decimal("598.8889")  # per kg
    record = _review(q, _market())
    assert record.price_basis == "COUNTER_TOTAL"


def test_identity_region_and_shop_mapping() -> None:
    cat = _catalog()
    chlor = priced_item(_q("c", "Syn Shop", 9_000, product="syn-chlor", pack=("500", "ml")), cat)
    assert (chlor.registration_no, chlor.formulation) == ("CIRSYN0002", "ec")
    assert chlor.unit == "paise/L" and chlor.pack_net_content.value == Decimal("0.5")
    urea = priced_item(_q("u", "Syn Shop", 26_650), cat)
    assert urea.registration_no == urea.formulation == "catalog:syn-urea"  # none in catalog
    assert urea.region_id == POOL_SCOPE and urea.kind == "QUOTE"
    assert urea.shop_id == shop_key("farmer-stated:Syn Shop") and "Syn" not in urea.shop_id
    assert urea.observed_at == T0 and urea.recorded_at == T0 + timedelta(hours=2)


@pytest.mark.parametrize(
    ("over", "code"),
    [
        (dict(other_fees=None), "COSTS_NOT_STATED"),  # unknown, never zero
        (dict(discount=None), "COSTS_NOT_STATED"),
        (dict(product_id="syn-gone"), "PRODUCT_NOT_IN_CATALOG"),
        (dict(discount=Money(amount_paise=26_650)), "ZERO_COUNTER_TOTAL"),
    ],
)
def test_unknown_or_unpriced_pieces_are_not_reviewable(over: dict[str, Any], code: str) -> None:
    with pytest.raises(QuoteNotReviewable) as exc:
        priced_item(_q("a", "s", 26_650, **over), _catalog())
    assert exc.value.code == code


def test_refusal_has_no_price() -> None:
    refused = Quote.model_validate(
        dict(
            quote_id="n",
            supplier_id="farmer-stated:s",
            supplier_verified=False,
            product_id="syn-urea",
            status="NO_RESPONSE",
            received_at=T0,
        )
    )
    with pytest.raises(QuoteNotReviewable) as exc:
        priced_item(refused, _catalog())
    assert exc.value.code == "QUOTE_NOT_PRICED"


@pytest.mark.parametrize(
    "over",
    [
        dict(net_content_verified=False),  # recorded as unverified
        dict(  # marked verified, but the reviewed catalog does not list a 50 kg bag
            pack_net_content=normalize_quantity(Decimal(50), "kg", source="manual")
        ),
    ],
)
def test_unverified_net_content_abstains(over: dict[str, Any]) -> None:
    record = _review(_q("a", "syn own shop", 30_000, **over), _market())
    review = record.review
    assert review.status == "NOT_SCORABLE" and review.unit_price_paise is None
    assert review.median_paise is None and review.robust_z is None
    assert review.reasons == ("UNVERIFIED_NET_CONTENT",)


def test_kg_and_litre_prices_are_never_compared() -> None:
    anchor = _q("a", "syn own shop", 500, product="syn-mix", pack=("1", "kg"))
    liquid = _pool(
        *(
            (f"p{i}", _q(f"l{i}", f"syn shop {i}", 500, product="syn-mix", pack=("1", "L")))
            for i in range(6)
        )
    )
    review = _review(anchor, liquid).review
    assert review.unit == "paise/kg" and review.status == "INSUFFICIENT_COHORT"
    assert review.cohort_size == 0
    assert [(e.reason, e.count) for e in review.excluded] == [("UNIT_MISMATCH", 6)]


def test_high_counter_price_needs_review_with_bounds_and_no_fraud_claim() -> None:
    anchor = _q("a", "syn own shop", 30_000)
    pool = _market() + _pool(
        ("person-0", _q("own-shop-elsewhere", "syn own shop", 26_650)),  # same shop: excluded
        ("person-1", _q("credit", "syn credit shop", 28_000, terms="CREDIT_30D")),  # terms
        ("person-me", anchor),  # the reviewed quote is in the pool too: never its own comparator
    )
    record = _review(anchor, pool)
    review = record.review
    assert review.status == "HIGH" and review.item_id == "a"
    assert review.cohort_size == 6 and record.cohort_contributors == 6
    fixed = priced_item(_q("x", "syn shop x", 26_650), _catalog()).unit_price_paise()
    assert review.median_paise == fixed and review.scale_method == "UNIFORM"
    assert review.unit_price_paise is not None and review.upper_bound_paise is not None
    assert fixed < review.upper_bound_paise < review.unit_price_paise
    assert review.registry_status == "UNREGISTERED_BASELINE"
    assert review.message.startswith("Needs review") and "not a finding of fraud" in review.message
    assert [(e.reason, e.count) for e in review.excluded] == [("SAME_SHOP_AS_ITEM", 1)]
    assert [(e.reason, e.count) for e in record.pool_excluded] == [("DIFFERENT_TERMS", 1)]
    assert (record.payment_terms, record.quote_sha256) == ("CASH", SHA)
    assert _review(_q("b", "syn own shop", 26_650), pool).review.status == "WITHIN"


def test_cohort_is_point_in_time() -> None:
    later = _q("late", "syn late shop", 90_000, recorded_at=NOW + timedelta(hours=1))
    record = _review(_q("a", "syn own shop", 26_650), [*_market(), *_pool(("person-9", later))])
    assert record.review.cohort_size == 6 and record.review.status == "WITHIN"
    with pytest.raises(QuoteNotReviewable) as exc:
        _review(_q("a", "s", 26_650, recorded_at=NOW + timedelta(seconds=1)), _market())
    assert exc.value.code == "CLOCK_BEFORE_QUOTE"


def test_under_five_shops_abstains() -> None:
    review = _review(_q("a", "syn own shop", 90_000), _market(people=4)).review
    assert review.status == "INSUFFICIENT_COHORT" and review.cohort_size == 4
    assert review.median_paise is None and review.upper_bound_paise is None
    assert review.message.startswith("Not scored")


def test_fewer_than_five_people_abstain_however_many_shops() -> None:
    pool = _pool(
        *(
            (f"person-{i % 2}", _q(f"pq-{i}", f"syn shop {i}", 26_650 + i * 10, day=-i))
            for i in range(8)
        )
    )
    record = _review(_q("a", "syn own shop", 90_000), pool)
    review = record.review
    assert MIN_CONTRIBUTORS == 5 and record.cohort_contributors == 2
    assert review.status == "INSUFFICIENT_COHORT" and review.cohort_size == 6  # 3 per person
    assert review.reasons == ("FEWER_THAN_5_CONTRIBUTORS",)
    assert review.median_paise is None and review.robust_z is None
    assert review.lower_bound_paise is None and review.mad_paise is None
    assert "2 farmer(s)" in review.message and "not a finding of fraud" in review.message


def test_one_person_adds_at_most_three_shops_their_latest() -> None:
    heavy = [("person-0", _q(f"h{i}", f"syn chain {i}", 20_000, day=-i)) for i in range(5)]
    record = _review(_q("a", "syn own shop", 26_650), _market() + _pool(*heavy))
    assert MAX_PER_CONTRIBUTOR == 3
    # person-0 has 6 comparable shops (1 market + 5 chain); only their latest 3 are kept
    assert [(e.reason, e.count) for e in record.pool_excluded] == [("CONTRIBUTOR_CAP", 3)]
    assert record.review.cohort_size == 6 - 1 + 3
    assert record.cohort_contributors == 6


def test_record_names_no_other_farm_person_quote_or_shop() -> None:
    pool = _market() + _pool(("person-0", _q("own-shop-elsewhere", "syn own shop", 26_650)))
    record = _review(_q("a", "syn own shop", 30_000), pool)
    text = canonical_json(record.model_dump(mode="json"))
    for p in pool:
        assert p.quote.quote_id not in text and p.contributor not in text
        assert p.quote.supplier_id not in text
    assert "syn shop" not in text and "syn own shop" not in text
    again = QuotePriceReview.model_validate_json(text)  # stored form round-trips exactly
    assert again == record
