"""F04 net sale options (F04-T01..T04). SYNTHETIC markets, prices, bids and forecasts only."""

import re
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from farmmargin.core.units import normalize_quantity
from farmmargin.domain.market import (
    BidOption,
    BuyerBid,
    CostLine,
    Logistics,
    OptionResult,
    PriceQuote,
    Produce,
    ReportedPrice,
    SaleOptionsRequest,
    SaleOptionsResult,
    SellNowOption,
    Spoilage,
    WaitOption,
    evaluate_sale_options,
    render_option,
)
from farmmargin.domain.market.sale_options import format_inr
from farmmargin.intelligence.ml.forecast import (
    IST,
    Forecaster,
    PriceForecast,
    PriceRevision,
    SeriesHistory,
    SeriesKey,
)

pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 9, 6, 0, tzinfo=UTC)  # 11:30 India time
TODAY = date(2026, 12, 9)
RUPEE = 100  # paise


def produce(qty: str = "1000", unit: str = "kg", grade: str = "FAQ") -> Produce:
    return Produce(
        crop_id="paddy",
        variety_id="BPT-5204",
        grade_id=grade,
        quantity=normalize_quantity(Decimal(qty), unit, expected_dimension="mass"),
    )


def logi(transport: int = 0, loading: int = 0, commission: int = 0, fee: int = 0) -> Logistics:
    f = CostLine.flat
    return Logistics(
        transport=f(transport * RUPEE),
        loading=f(loading * RUPEE),
        commission=f(commission * RUPEE),
        market_fee=f(fee * RUPEE),
    )


def reported(market: str, amount: str, per: str = "kg", **kw: Any) -> ReportedPrice:
    base: dict[str, Any] = dict(
        evidence_id=f"SYNTHETIC-price-{market}",
        source_id="SYNTHETIC-agmarknet",
        market_id=market,
        crop_id="paddy",
        variety_id="BPT-5204",
        grade_id="FAQ",
        market_date=date(2026, 12, 8),
        available_at=NOW - timedelta(hours=3),
        modal=PriceQuote.model_validate(dict(amount_inr=Decimal(amount), per=per)),
        arrivals_tonnes=Decimal("12.5"),
    )
    return ReportedPrice.model_validate(base | kw)


def sell(
    market: str, amount: str, logistics: Logistics, per: str = "kg", **kw: Any
) -> SellNowOption:
    return SellNowOption(
        option_id=f"sell-{market}", price=reported(market, amount, per, **kw), logistics=logistics
    )


def forecast(
    market: str = "M-A",
    p10: str | None = "27",
    p50: str | None = "30",
    p90: str | None = "33",
    support: str = "SUPPORTED",
    reason: str | None = None,
    horizon: int = 7,
    issue: datetime | None = None,
    grade: str = "FAQ",
) -> PriceForecast:
    t = issue or datetime.combine(TODAY, time(9, 0), IST)
    d = t.astimezone(IST).date()
    dec = {k: None if v is None else Decimal(v) for k, v in dict(p10=p10, p50=p50, p90=p90).items()}
    return PriceForecast.model_validate(
        dict(
            key=SeriesKey(market_id=market, crop_id="paddy", variety_id="BPT-5204", grade_id=grade),
            method="LAST_OBSERVED",
            model_version="LAST_OBSERVED@m01-baselines-2026-12",
            issue_time=t,
            issue_date=d,
            horizon_days=horizon,
            target_date=d + timedelta(days=horizon),
            expires_at=t + timedelta(days=1),
            support=support,
            reason=reason,
            uncertainty="EMPIRICAL_RESIDUAL_QUANTILES" if dec["p10"] is not None else None,
            residual_count=40 if dec["p10"] is not None else 0,
            data_cutoff=t,
            inputs_sha256="0" * 64,
        )
        | dec
    )


def wait(
    f: PriceForecast | None = None,
    spoil: tuple[str, str] | None = ("10", "10"),
    storage: CostLine | None = None,
    logistics: Logistics | None = None,
    option_id: str = "wait-M-A",
) -> WaitOption:
    return WaitOption(
        option_id=option_id,
        market_id="M-A",
        forecast=f or forecast(),
        forecast_evidence_id="SYNTHETIC-forecast-M-A",
        storage=storage or CostLine.flat(3000 * RUPEE),
        spoilage=None
        if spoil is None
        else Spoilage(
            low_percent=Decimal(spoil[0]),
            high_percent=Decimal(spoil[1]),
            basis="USER_ASSUMPTION",
        ),
        logistics=logistics or logi(),
    )


def run(
    sell_now: tuple[SellNowOption, ...] = (),
    bids: tuple[BidOption, ...] | None = (),
    waits: tuple[WaitOption, ...] = (),
    qty: Produce | None = None,
    latest: date | None = date(2026, 12, 31),
) -> SaleOptionsResult:
    return evaluate_sale_options(
        SaleOptionsRequest(
            as_of=NOW,
            produce=qty or produce(),
            latest_sale_date=latest,
            sell_now=sell_now,
            bid_options=bids,
            wait=waits,
        )
    )


def opt(r: SaleOptionsResult, option_id: str) -> OptionResult:
    return next(o for o in r.options if o.option_id == option_id)


# --- F04-T01 -------------------------------------------------------------------------------


def test_t01_net_proceeds_rank_a_over_b() -> None:
    r = run((sell("M-A", "25", logi(transport=1000)), sell("M-B", "27", logi(transport=4000))))
    assert opt(r, "sell-M-A").net_paise == 24_000 * RUPEE
    assert opt(r, "sell-M-B").net_paise == 23_000 * RUPEE
    assert opt(r, "sell-M-B").gross_paise == 27_000 * RUPEE  # higher headline, lower net
    assert r.ranking == ("sell-M-A", "sell-M-B")
    assert (opt(r, "sell-M-A").rank, opt(r, "sell-M-B").rank) == (1, 2)


def test_t01_a_with_500_fee_still_wins() -> None:
    r = run(
        (sell("M-A", "25", logi(transport=1000, fee=500)), sell("M-B", "27", logi(transport=4000)))
    )
    assert opt(r, "sell-M-A").net_paise == 23_500 * RUPEE
    assert r.ranking[0] == "sell-M-A"
    # A 2% commission on ₹25,000 is the same ₹500, rounded once on gross.
    pct = Logistics(
        transport=CostLine.flat(1000 * RUPEE),
        loading=CostLine.flat(0),
        commission=CostLine.pct(Decimal("2")),
        market_fee=CostLine.flat(0),
    )
    assert run((sell("M-A", "25", pct),)).options[0].net_paise == 23_500 * RUPEE


def test_t01_quintal_units_exact() -> None:
    # ₹2,500/quintal is ₹25/kg; 10 quintal is 1,000 kg.
    r = run(
        (sell("M-A", "2500", logi(transport=1000), per="quintal"),), qty=produce("10", "quintal")
    )
    a = r.options[0]
    assert a.quantity_kg == Decimal("1000")
    assert a.price_inr_per_kg == Decimal("25")
    assert a.net_paise == 24_000 * RUPEE
    # A non-round quintal price stays exact: ₹2,543.37/q x 1,000 kg = ₹25,433.70.
    odd = run((sell("M-A", "2543.37", logi(), per="quintal"),)).options[0]
    assert odd.gross_paise == 2_543_370
    # 333 kg at ₹2,543.37/q = ₹8,469.4221, rounded half-up once to ₹8,469.42.
    small = run((sell("M-A", "2543.37", logi(), per="quintal"),), qty=produce("333")).options[0]
    assert small.gross_paise == 846_942


# --- F04-T02 -------------------------------------------------------------------------------


def test_t02_spoilage_reduces_mass_before_price() -> None:
    r = run(waits=(wait(),))
    w = r.options[0]
    assert w.status == "AVAILABLE"
    assert w.saleable_kg_low == w.saleable_kg_high == Decimal("900")
    assert w.net_p50_paise == 24_000 * RUPEE  # 900 kg x ₹30 - ₹3,000
    assert w.net_p50_paise != 27_000 * RUPEE  # never the full 1,000 kg
    assert w.net_p10_paise == 21_300 * RUPEE  # 900 x 27 - 3,000
    assert w.net_p90_paise == 26_700 * RUPEE  # 900 x 33 - 3,000
    assert w.price_band_inr_per_kg == (Decimal("27"), Decimal("30"), Decimal("33"))
    assert w.forecast_support == "SUPPORTED" and w.actionable is False
    assert w.wait_days == 7 and w.rank is None and r.ranking == ()


def test_t02_spoilage_range_band() -> None:
    w = run(waits=(wait(spoil=("5", "15")),)).options[0]
    assert (w.saleable_kg_low, w.saleable_kg_high) == (Decimal("850"), Decimal("950"))
    assert w.net_p10_paise == 19_950 * RUPEE  # 850 x 27 - 3,000 (worst spoilage)
    assert w.net_p50_paise == 22_500 * RUPEE  # 850 x 30 - 3,000
    assert w.net_p90_paise == 28_350 * RUPEE  # 950 x 33 - 3,000 (least spoilage)


def test_t02_unknown_spoilage_or_storage_abstains_not_zero() -> None:
    w = run(waits=(wait(spoil=None),)).options[0]
    assert w.status == "UNKNOWN" and "SPOILAGE_UNKNOWN" in w.reasons
    assert w.net_p50_paise is None and w.price_band_inr_per_kg is None
    s = run(waits=(wait(storage=CostLine.unknown()),)).options[0]
    assert s.status == "UNKNOWN" and "STORAGE_UNKNOWN" in s.reasons
    assert s.net_p10_paise is None and s.net_p50_paise is None
    with pytest.raises(ValidationError):
        wait(storage=CostLine.pct(Decimal("1")))


def test_t02_no_delay_beyond_maturity_or_cash_deadline() -> None:
    late = run(waits=(wait(),), latest=date(2026, 12, 12)).options[0]
    assert late.status == "INFEASIBLE" and late.net_p50_paise is None
    assert "BEYOND_MATURITY_OR_CASH_DEADLINE" in late.reasons
    unknown = run(waits=(wait(),), latest=None).options[0]
    assert unknown.status == "UNKNOWN" and "SAFE_SALE_DATE_UNKNOWN" in unknown.reasons


def test_wait_not_ranked_unless_p10_beats_best_actual() -> None:
    a = sell("M-A", "25", logi(transport=1000))
    r = run((a,), waits=(wait(),))
    w = opt(r, "wait-M-A")
    assert r.ranking == ("sell-M-A",)
    assert w.p10_beats_best_actual is False and w.p50_minus_best_actual_paise == 0
    strong = wait(forecast(p10="31", p50="32", p90="34"))
    w2 = opt(run((a,), waits=(strong,)), "wait-M-A")
    assert w2.net_p10_paise == 24_900 * RUPEE and w2.p10_beats_best_actual is True
    assert w2.rank is None and w2.actionable is False  # flagged, still never executable


# --- F04-T03 -------------------------------------------------------------------------------


def test_t03_missing_arrivals_flagged_not_imputed() -> None:
    a = run((sell("M-A", "25", logi(), arrivals_tonnes=None),)).options[0]
    assert a.status == "AVAILABLE" and a.arrivals_tonnes is None
    assert "ARRIVALS_NOT_REPORTED" in a.reasons


@pytest.mark.parametrize(
    ("kw", "farmer_grade", "reason"),
    [
        (dict(grade_id="UNSPECIFIED"), "FAQ", "GRADE_NOT_STATED"),
        (dict(), "UNSPECIFIED", "GRADE_NOT_STATED"),
        (dict(grade_id="NON-FAQ"), "FAQ", "DIFFERENT_GRADE"),
        (dict(variety_id="MTU-1010"), "FAQ", "DIFFERENT_VARIETY"),
    ],
)
def test_t03_grade_or_variety_mismatch_not_comparable(
    kw: dict[str, str], farmer_grade: str, reason: str
) -> None:
    r = run((sell("M-A", "40", logi(), **kw),), qty=produce(grade=farmer_grade))
    a = r.options[0]
    assert a.status == "NOT_COMPARABLE" and reason in a.reasons
    assert a.net_paise is None and a.gross_paise is None and r.ranking == ()


def test_t03_forecast_for_other_grade_not_comparable() -> None:
    w = run(waits=(wait(forecast(grade="NON-FAQ")),)).options[0]
    assert w.status == "NOT_COMPARABLE" and "DIFFERENT_GRADE" in w.reasons


def test_t03_sparse_series_returns_unknown_with_reason() -> None:
    key = SeriesKey(market_id="M-A", crop_id="paddy", variety_id="BPT-5204", grade_id="FAQ")
    revs = [
        PriceRevision(
            key=key,
            market_date=TODAY - timedelta(days=i),
            revision=1,
            available_at=datetime.combine(TODAY - timedelta(days=i - 1), time(6, 0), IST),
            status="REPORTED",
            modal_inr_per_kg=Decimal("25"),
        )
        for i in range(1, 11)
    ]
    f = Forecaster(SeriesHistory(key, revs)).forecast("LAST_OBSERVED", TODAY, 7)
    assert f.support == "UNSUPPORTED"
    w = run(waits=(wait(f),)).options[0]
    assert w.status == "UNKNOWN" and "FORECAST_UNSUPPORTED:SPARSE_HISTORY" in w.reasons
    assert w.net_p50_paise is None and w.price_band_inr_per_kg is None
    ab = run(
        waits=(
            wait(
                forecast(
                    p10=None, p50=None, p90=None, support="ABSTAINED", reason="NO_RECENT_PRICE"
                )
            ),
        )
    ).options[0]
    assert ab.status == "UNKNOWN" and "FORECAST_ABSTAINED:NO_RECENT_PRICE" in ab.reasons
    point_only = run(waits=(wait(forecast(p10=None, p90=None)),)).options[0]
    assert point_only.status == "UNKNOWN" and "FORECAST_HAS_NO_INTERVAL" in point_only.reasons


def test_t03_evidence_after_decision_time_excluded() -> None:
    late = forecast(issue=NOW + timedelta(hours=1))
    w = run(waits=(wait(late),)).options[0]
    assert w.status == "EXCLUDED" and "FORECAST_PUBLISHED_AFTER_DECISION_TIME" in w.reasons
    p = run((sell("M-A", "25", logi(), available_at=NOW + timedelta(minutes=1)),)).options[0]
    assert p.status == "EXCLUDED" and p.net_paise is None


def test_stale_price_returns_last_observation_not_current() -> None:
    a = run((sell("M-A", "25", logi(), market_date=date(2026, 12, 1)),)).options[0]
    assert a.status == "STALE" and a.rank is None and a.net_paise is None
    assert a.source_date == date(2026, 12, 1) and a.price_inr_per_kg == Decimal("25")


def test_unknown_cost_is_not_zero() -> None:
    lg = Logistics(
        transport=CostLine.unknown(),
        loading=CostLine.flat(0),
        commission=CostLine.flat(0),
        market_fee=CostLine.flat(0),
    )
    r = run((sell("M-A", "25", lg), sell("M-B", "27", logi(transport=4000))))
    a = opt(r, "sell-M-A")
    assert a.status == "UNKNOWN" and "TRANSPORT_UNKNOWN" in a.reasons
    assert a.gross_paise == 25_000 * RUPEE and a.net_paise is None and a.rank is None
    assert r.ranking == ("sell-M-B",)  # A is not ranked as if transport were free
    with pytest.raises(ValidationError):
        Logistics(  # type: ignore[call-arg]
            transport=CostLine.flat(0), loading=CostLine.flat(0), commission=CostLine.flat(0)
        )
    with pytest.raises(ValidationError):
        CostLine(state="FLAT", basis="QUOTE")  # a flat cost needs its amount


# --- F04-T04 -------------------------------------------------------------------------------


def bid(option_id: str, amount: str, valid_until: datetime, authorized: bool = True) -> BidOption:
    return BidOption(
        option_id=option_id,
        bid=BuyerBid(
            evidence_id=f"SYNTHETIC-{option_id}",
            buyer_id="SYNTHETIC-buyer",
            authorized=authorized,
            market_id="FARM-GATE",
            crop_id="paddy",
            variety_id="BPT-5204",
            grade_id="FAQ",
            price=PriceQuote(amount_inr=Decimal(amount), per="quintal"),
            received_at=NOW - timedelta(hours=2),
            valid_until=valid_until,
        ),
        logistics=logi(loading=200),
    )


def test_t04_expired_bid_invalidated_and_valid_bid_actionable() -> None:
    a = sell("M-A", "25", logi(transport=1000))
    expired = bid("bid-old", "2700", NOW - timedelta(minutes=1))
    valid = bid("bid-new", "2450", NOW + timedelta(hours=4))
    rogue = bid("bid-rogue", "3000", NOW + timedelta(hours=4), authorized=False)
    r = run((a,), bids=(expired, valid, rogue))
    e = opt(r, "bid-old")
    assert e.status == "EXPIRED" and e.rank is None and not e.actionable
    assert opt(r, "bid-rogue").status == "EXCLUDED"
    v = opt(r, "bid-new")
    assert v.net_paise == 24_300 * RUPEE and v.actionable is True  # 1,000 x 24.50 - 200
    assert r.ranking == ("bid-new", "sell-M-A")
    assert opt(r, "sell-M-A").actionable is False  # a modal price is not an offer
    assert all(o.requires_farmer_confirmation for o in r.options)
    capped = valid.model_copy(
        update=dict(bid=valid.bid.model_copy(update=dict(max_quantity_kg=Decimal("500"))))
    )
    c = run(bids=(capped,)).options[0]
    assert c.status == "INFEASIBLE" and "BID_QUANTITY_BELOW_PRODUCE" in c.reasons


def test_t04_no_execution_on_forecast_alone() -> None:
    r = run(waits=(wait(forecast(p10="40", p50="45", p90="50")),))
    assert r.options[0].status == "AVAILABLE" and r.options[0].actionable is False
    assert r.best_actual_option_id is None and r.ranking == ()


def test_t04_partner_outage_keeps_read_only_comparison() -> None:
    r = run(
        (sell("M-A", "25", logi(transport=1000)), sell("M-B", "27", logi(transport=4000))),
        bids=None,
    )
    assert r.bids_unavailable is True
    assert r.ranking == ("sell-M-A", "sell-M-B")
    assert run(bids=()).bids_unavailable is False


def test_t04_telugu_display_keeps_numbers_units_and_dates() -> None:
    r = run((sell("M-A", "25", logi(transport=1000)),), waits=(wait(),))
    a, w = opt(r, "sell-M-A"), opt(r, "wait-M-A")
    te_a, te_w = render_option(a, "te"), render_option(w, "te")
    assert "₹24,000.00" in te_a and "2026-12-08" in te_a and "1000 కిలోలు" in te_a
    assert "ఖరారైన అమ్మకం కాదు" in te_a  # modal price is not a confirmed sale
    assert "అంచనా మాత్రమే" in te_w and "7 రోజులు" in te_w
    assert "₹21,300.00 - ₹26,700.00" in te_w and "₹24,000.00" in te_w and "900 కిలోలు" in te_w
    nums = re.compile(r"₹[\d,]+\.\d\d|\d{4}-\d\d-\d\d|\b\d+\b")
    for o in (a, w):
        en = nums.findall(render_option(o, "en"))
        assert en == nums.findall(render_option(o, "te")) == nums.findall(render_option(o, "hi"))
    with pytest.raises(ValueError):
        render_option(a, "fr")


def test_format_inr_indian_grouping_exact() -> None:
    assert format_inr(1_234_567_890) == "₹1,23,45,678.90"
    assert format_inr(5) == "₹0.05" and format_inr(-2_400_000) == "-₹24,000.00"


def test_result_provenance() -> None:
    a = sell("M-A", "25", logi(transport=1000))
    r1, r2 = run((a,), waits=(wait(),)), run((a,), waits=(wait(),))
    assert r1.inputs_sha256 == r2.inputs_sha256 and len(r1.inputs_sha256) == 64
    assert r1.inputs_sha256 != run((sell("M-A", "26", logi(transport=1000)),)).inputs_sha256
    assert r1.policy_version.startswith("fm-f04-sale-options")
    assert r1.as_of == NOW
    assert r1.evidence_ids == ("SYNTHETIC-forecast-M-A", "SYNTHETIC-price-M-A")
    with pytest.raises(ValidationError):
        run((a, a))  # duplicate option ids


# --- properties ------------------------------------------------------------------------------

prices = st.decimals(min_value=Decimal("0.01"), max_value=Decimal("500"), places=2)
kgs = st.integers(min_value=1, max_value=100_000)
paise = st.integers(min_value=0, max_value=10_000_000)
pcts = st.decimals(min_value=Decimal(0), max_value=Decimal(100), places=2)


@pytest.mark.property
@given(price=prices, kg=kgs, base=paise, extra=paise, pct=pcts)
def test_adding_a_cost_never_increases_net(
    price: Decimal, kg: int, base: int, extra: int, pct: Decimal
) -> None:
    def net(fee: CostLine) -> int:
        lg = Logistics(
            transport=CostLine.flat(base),
            loading=CostLine.flat(0),
            commission=CostLine.flat(0),
            market_fee=fee,
        )
        o = run((sell("M-A", str(price), lg),), qty=produce(str(kg))).options[0]
        assert o.net_paise is not None
        return o.net_paise

    none = net(CostLine.flat(0))
    assert net(CostLine.flat(extra)) == none - extra
    assert net(CostLine.pct(pct)) <= none


@pytest.mark.property
@given(kg=kgs, s1=pcts, s2=pcts, p50=prices, commission=pcts)
def test_more_spoilage_never_increases_net(
    kg: int, s1: Decimal, s2: Decimal, p50: Decimal, commission: Decimal
) -> None:
    lo, hi = sorted((s1, s2))
    lg = Logistics(
        transport=CostLine.flat(0),
        loading=CostLine.flat(0),
        commission=CostLine.pct(commission),
        market_fee=CostLine.flat(0),
    )

    def net(s: Decimal) -> int:
        f = forecast(p10=str(p50), p50=str(p50), p90=str(p50))
        o = run(waits=(wait(f, spoil=(str(s), str(s)), logistics=lg),), qty=produce(str(kg)))
        w = o.options[0]
        assert w.net_p50_paise is not None
        return w.net_p50_paise

    assert net(hi) <= net(lo)
