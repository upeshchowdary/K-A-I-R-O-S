"""M05 expense and quote anomaly review score (P05). SYNTHETIC quotes and labels only.

Every price, shop, registration number and reviewer label below is made up for the test; none is
an observed market price or a real review outcome.
"""

import random
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from farmmargin.core.robust_stats import empirical_quantile, median, median_absolute_deviation
from farmmargin.core.units import normalize_quantity
from farmmargin.intelligence.ml.anomaly import (
    AnomalyPolicy,
    AnomalyReview,
    PricedItem,
    ReviewLabel,
    comparable_cohort,
    evaluate_reviews,
    score_item,
)

pytestmark = pytest.mark.unit
T0 = datetime(2026, 11, 10, 5, 0, tzinfo=UTC)  # SYNTHETIC reference instant
AS_OF = T0 + timedelta(days=1)


def _item(
    item_id: str,
    shop: str,
    total_paise: int,
    *,
    size: str = "1",
    unit: str = "L",
    packs: int = 1,
    day: int = 0,
    recorded_delay_h: int = 1,
    verified: bool = True,
    region: str = "SYN-DIST-1",
    reg: str = "SYN-REG-001",
    formulation: str = "5% EC",
    kind: str = "QUOTE",
) -> PricedItem:
    observed = T0 + timedelta(days=day)
    return PricedItem(
        item_id=item_id,
        kind=kind,  # type: ignore[arg-type]
        registration_no=reg,
        formulation=formulation,
        region_id=region,
        shop_id=shop,
        observed_at=observed,
        recorded_at=observed + timedelta(hours=recorded_delay_h),
        pack_net_content=normalize_quantity(Decimal(size), unit),
        net_content_verified=verified,
        pack_count=packs,
        delivered_total_paise=total_paise,
    )


def _cohort(prices: list[int], **kw: Any) -> list[PricedItem]:
    """SYNTHETIC: one 1 L quote per shop at the given paise totals."""
    return [_item(f"c{i}", f"shop{i}", p, **kw) for i, p in enumerate(prices)]


BASE = [50000, 51000, 52000, 53000, 54000, 55000, 56000]  # SYNTHETIC, paise per 1 L


def test_robust_helpers_exact() -> None:
    xs = [Decimal(v) for v in (1, 2, 3, 4, 100)]
    assert median(xs) == 3
    assert median([Decimal(1), Decimal(2)]) == Decimal("1.5")
    assert median_absolute_deviation(xs, Decimal(3)) == 1
    assert empirical_quantile(xs, Decimal("0.25")) == 2
    assert empirical_quantile(xs, Decimal("0.75")) == 4
    with pytest.raises(ValueError):
        median([])
    with pytest.raises(ValueError):
        empirical_quantile([], Decimal("0.5"))


def test_high_low_within_with_mad() -> None:
    hist = _cohort(BASE)
    # median 53000, MAD 2000, scale 2965.2, bounds 53000 -/+ 3.5 x 2965.2
    hi = score_item(_item("x", "shopX", 70000), hist, AS_OF)
    assert hi.status == "HIGH" and hi.scale_method == "MAD"
    assert hi.median_paise == 53000 and hi.mad_paise == 2000
    assert hi.upper_bound_paise == Decimal("63378.2")
    assert hi.lower_bound_paise == Decimal("42621.8")
    assert hi.robust_z == Decimal("5.733171")  # 17000 / 2965.2
    assert hi.message.startswith("Needs review:") and "not a finding of fraud" in hi.message
    assert hi.cohort_size == 7 and hi.registry_status == "UNREGISTERED_BASELINE"
    assert hi.policy_version == AnomalyPolicy().version and len(hi.inputs_sha256) == 64
    assert "ABOVE_UPPER_BOUND" in hi.reasons and hi.unit == "paise/L"
    lo = score_item(_item("y", "shopY", 40000), hist, AS_OF)
    assert lo.status == "LOW" and lo.message.startswith("Needs review:") and "expiry" in lo.message
    ok = score_item(_item("z", "shopZ", 63378), hist, AS_OF)  # just inside the bound
    assert ok.status == "WITHIN" and "Needs review" not in ok.message
    assert score_item(_item("z", "shopZ", 63379), hist, AS_OF).status == "HIGH"


def test_delivered_unit_price_normalised_exactly() -> None:
    # 4 x 250 ml for 52,000 paise is 52,000 paise/L, the same as one 1 L pack
    hist = _cohort(BASE, size="500", unit="ml", packs=2)
    r = score_item(_item("x", "shopX", 52000, size="250", unit="ml", packs=4), hist, AS_OF)
    assert r.unit == "paise/L" and r.unit_price_paise == 52000 and r.status == "WITHIN"
    # 2.5 kg bag for 12345 paise -> 4938 paise/kg exactly
    bag = _item("b", "s", 12345, size="2.5", unit="kg")
    assert bag.unit_price_paise() == Decimal("4938") and bag.unit == "paise/kg"


def test_unit_mismatch_refused() -> None:
    # same registration, but kg readings are never compared with litres
    hist = _cohort(BASE, unit="kg")
    r = score_item(_item("x", "shopX", 60000), hist, AS_OF)
    assert r.status == "INSUFFICIENT_COHORT" and r.cohort_size == 0
    assert [(e.reason, e.count) for e in r.excluded] == [("UNIT_MISMATCH", 7)]
    with pytest.raises(ValueError):
        _item("area", "s", 100, size="1", unit="ha")
    with pytest.raises(ValueError):
        _item("zero", "s", 100, size="0", unit="L")
    with pytest.raises(ValueError):
        _item("free", "s", 0)  # unknown or free is never a zero price


def test_self_and_own_shop_excluded() -> None:
    hist = _cohort(BASE)
    target = _item("x", "shop0", 90000)
    cohort, excluded = comparable_cohort(target, [*hist, target], AS_OF)
    ids = {o.item_id for o in cohort}
    assert "x" not in ids and "c0" not in ids and len(cohort) == 6
    assert [(e.reason, e.count) for e in excluded] == [("SAME_SHOP_AS_ITEM", 1)]


def test_one_shop_cannot_dominate() -> None:
    # five other shops plus one shop that posted 20 very high quotes: it counts once (its latest)
    hist = _cohort(BASE[:5])
    hist += [_item(f"spam{i}", "shopS", 200000 + i, day=-(i % 5)) for i in range(20)]
    cohort, excluded = comparable_cohort(_item("x", "shopX", 52000), hist, AS_OF)
    spam = [o for o in cohort if o.shop_id == "shopS"]
    assert len(cohort) == 6 and len(spam) == 1
    latest = max((o for o in hist if o.shop_id == "shopS"), key=lambda o: o.observed_at)
    assert spam[0].observed_at == latest.observed_at
    assert ("SUPERSEDED_BY_SHOP_LATEST", 19) in [(e.reason, e.count) for e in excluded]
    assert score_item(_item("x", "shopX", 52000), hist, AS_OF).status == "WITHIN"


def test_scope_window_pack_and_verification_filters() -> None:
    hist = _cohort(BASE)
    hist += [
        _item("far", "f1", 10000, day=-40),
        _item("big", "f2", 10000, size="5"),
        _item("unv", "f3", 10000, verified=False),
        _item("other-region", "f4", 10000, region="SYN-DIST-2"),
        _item("other-form", "f5", 10000, formulation="10% EC"),
    ]
    cohort, excluded = comparable_cohort(_item("x", "shopX", 52000), hist, AS_OF)
    assert len(cohort) == 7
    assert [(e.reason, e.count) for e in excluded] == [
        ("UNVERIFIED_NET_CONTENT", 1),
        ("PACK_SIZE_NOT_COMPARABLE", 1),
        ("OUTSIDE_WINDOW", 1),
    ]  # other regions and formulations are out of scope, not counted
    # pack ratio is inclusive at 2: a 500 ml and a 2 L pack are both comparable with 1 L
    edge = [_item("h", "e1", 1, size="500", unit="ml"), _item("d", "e2", 1, size="2")]
    assert len(comparable_cohort(_item("x", "shopX", 1), edge, AS_OF)[0]) == 2


def test_abstains_below_min_cohort_and_unverified_item() -> None:
    r = score_item(_item("x", "shopX", 60000), _cohort(BASE[:4]), AS_OF)
    assert r.status == "INSUFFICIENT_COHORT" and r.cohort_size == 4
    assert r.median_paise is None and r.robust_z is None and r.upper_bound_paise is None
    assert r.unit_price_paise == 60000 and "needs review is unknown" in r.message
    u = score_item(_item("x", "shopX", 60000, verified=False), _cohort(BASE), AS_OF)
    assert u.status == "NOT_SCORABLE" and u.unit_price_paise is None and u.robust_z is None
    with pytest.raises(ValueError):
        AnomalyPolicy(min_cohort=3)


def test_mad_zero_falls_back_to_iqr_then_uniform() -> None:
    # 5 of 8 equal: MAD 0, IQR (inverted CDF) = 57000 - 50000
    hist = _cohort([50000] * 5 + [57000, 58000, 59000])
    r = score_item(_item("x", "shopX", 70000), hist, AS_OF)
    assert r.mad_paise == 0 and r.scale_method == "IQR" and r.iqr_paise == 7000
    assert "MAD_ZERO_IQR_USED" in r.reasons and r.status == "HIGH"
    # every shop at the same MRP: +/- 1 % tolerance band
    flat = _cohort([26650] * 6)
    over = score_item(_item("o", "shopO", 27000), flat, AS_OF)
    assert over.scale_method == "UNIFORM" and over.status == "HIGH"
    assert over.upper_bound_paise == Decimal("26916.5")
    assert score_item(_item("w", "shopW", 26900), flat, AS_OF).status == "WITHIN"
    assert score_item(_item("l", "shopL", 26000), flat, AS_OF).status == "LOW"


def test_point_in_time_and_item_not_yet_recorded() -> None:
    hist = _cohort(BASE)
    late = [_item(f"late{i}", f"L{i}", 999999, recorded_delay_h=48) for i in range(10)]
    a = score_item(_item("x", "shopX", 60000), hist, AS_OF)
    b = score_item(_item("x", "shopX", 60000), [*hist, *late], AS_OF)
    assert a == b
    with pytest.raises(ValueError):
        score_item(_item("x", "shopX", 60000, recorded_delay_h=72), hist, AS_OF)


_price = st.integers(min_value=1000, max_value=200000)
_late = st.lists(
    st.tuples(_price, st.integers(min_value=25, max_value=24 * 20), st.integers(-5, 5)),
    max_size=12,
)


@settings(max_examples=60, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(
    prices=st.lists(_price, min_size=0, max_size=12),
    target=_price,
    late=_late,
    seed=st.integers(0, 10_000),
)
def test_property_later_records_never_change_a_score(
    prices: list[int], target: int, late: list[tuple[int, int, int]], seed: int
) -> None:
    """Anything recorded after as_of (new shops, or re-quotes from cohort shops) is invisible."""
    hist = _cohort(prices)
    extra = [
        _item(f"late{i}", f"shop{i % 3}" if i % 2 else f"new{i}", p, day=d, recorded_delay_h=h)
        for i, (p, h, d) in enumerate(late)
        if T0 + timedelta(days=d, hours=h) > AS_OF
    ]
    item = _item("x", "shopX", target)
    before = score_item(item, hist, AS_OF)
    mixed = [*hist, *extra]
    random.Random(seed).shuffle(mixed)
    assert score_item(item, mixed, AS_OF) == before


def test_deterministic_regardless_of_input_order() -> None:
    hist = _cohort(BASE) + [_item(f"d{i}", "shopD", 51000 + i, day=-i) for i in range(4)]
    item = _item("x", "shopX", 60000)
    first = score_item(item, hist, AS_OF)
    for seed in range(5):
        shuffled = list(hist)
        random.Random(seed).shuffle(shuffled)
        assert score_item(item, shuffled, AS_OF) == first
    other = score_item(item, hist, AS_OF + timedelta(seconds=1))
    assert other.inputs_sha256 != first.inputs_sha256 and other.status == first.status


def test_duplicate_history_ids_refused() -> None:
    a = _item("c0", "s1", 50000)
    with pytest.raises(ValueError):
        comparable_cohort(_item("x", "shopX", 1), [a, a], AS_OF)


def _review(item_id: str, status: str, z: str | None) -> AnomalyReview:
    base = score_item(_item(item_id, "shopX", 60000), _cohort(BASE), AS_OF)
    return AnomalyReview.model_validate(
        base.model_dump() | dict(status=status, robust_z=None if z is None else Decimal(z))
    )


def test_evaluation_metric_formulas() -> None:
    reviews = [
        _review("a", "HIGH", "9"),  # confirmed
        _review("b", "HIGH", "6"),  # false flag
        _review("c", "LOW", "-5"),  # confirmed
        _review("d", "WITHIN", "2"),  # confirmed but missed
        _review("e", "WITHIN", "0.1"),  # not anomaly
        _review("f", "HIGH", "4"),  # flagged, unlabelled
        _review("g", "INSUFFICIENT_COHORT", None),  # confirmed but abstained
        _review("h", "NOT_SCORABLE", None),
    ]
    labels = [
        ReviewLabel(item_id="a", outcome="CONFIRMED_ANOMALY"),
        ReviewLabel(item_id="b", outcome="NOT_ANOMALY"),
        ReviewLabel(item_id="c", outcome="CONFIRMED_ANOMALY"),
        ReviewLabel(item_id="d", outcome="CONFIRMED_ANOMALY"),
        ReviewLabel(item_id="e", outcome="NOT_ANOMALY"),
        ReviewLabel(item_id="g", outcome="CONFIRMED_ANOMALY"),
    ]
    m = evaluate_reviews(reviews, labels, k=2)
    assert (m.items, m.abstained, m.scored, m.flagged) == (8, 2, 6, 4)
    assert (m.labelled_scored, m.unlabelled_scored) == (5, 1)
    assert (m.confirmed_scored, m.confirmed_abstained) == (3, 1)
    assert (m.true_flags, m.false_flags) == (2, 1)
    assert m.precision_at_k == Decimal("0.5")  # top 2 by |z|: a (yes), b (no)
    assert m.recall == Decimal("0.666667")  # a, c of a, c, d; g abstained, not a miss
    assert m.flags_per_100 == Decimal("66.666667")  # 4 flags over 6 scored
    m3 = evaluate_reviews(reviews, labels, k=3)
    assert m3.precision_at_k == Decimal("0.666667")  # a, b, c
    m99 = evaluate_reviews(reviews, labels, k=99)
    assert m99.precision_at_k == Decimal("0.6")  # all 5 labelled scored


def test_evaluation_empty_bases_and_bad_input() -> None:
    only_abstain = [_review("g", "INSUFFICIENT_COHORT", None)]
    m = evaluate_reviews(only_abstain, [], k=5)
    assert m.precision_at_k is None and m.recall is None and m.flags_per_100 is None
    assert m.abstained == 1 and m.scored == 0
    r = [_review("a", "HIGH", "9")]
    with pytest.raises(ValueError):
        evaluate_reviews(r, [ReviewLabel(item_id="zz", outcome="NOT_ANOMALY")], k=1)
    with pytest.raises(ValueError):
        evaluate_reviews(r, [ReviewLabel(item_id="a", outcome="NOT_ANOMALY")] * 2, k=1)
    with pytest.raises(ValueError):
        evaluate_reviews(r + r, [], k=1)
    with pytest.raises(ValueError):
        evaluate_reviews(r, [], k=0)
