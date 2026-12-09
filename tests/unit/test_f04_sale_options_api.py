"""F04 sale options assembly from server-side evidence. SYNTHETIC series, prices and models only."""

from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, cast

import pytest
from pydantic import ValidationError
from tests.unit.test_model_registry import T0, candidate, promote

from farmmargin.application.market_evidence import (
    EvidenceUnavailable,
    ReportedEvidence,
    ServingStatus,
    forecast_evidence_id,
    issue_baseline,
    issue_date_for,
    load_registry,
    reported_price,
    serving_status,
)
from farmmargin.application.sale_options import (
    SaleOptionsIn,
    assemble,
    produce_of,
    series_key,
)
from farmmargin.infrastructure import model_registry_store
from farmmargin.infrastructure.market_prices import LatestPrice
from farmmargin.intelligence.ml.forecast import (
    IST,
    Forecaster,
    PriceRevision,
    SeriesHistory,
    SeriesKey,
)
from farmmargin.intelligence.ml.registry import Registry, RegistryRejected

pytestmark = pytest.mark.unit
SRC = "synthetic_mandi"
NOW = datetime(2026, 12, 9, 6, 0, tzinfo=UTC)  # 11:30 India time
FLAT = {"state": "FLAT", "paise": 50_000, "basis": "USER_ASSUMPTION"}
LOGI = {"transport": FLAT, "loading": FLAT, "commission": FLAT, "market_fee": FLAT}


def body(**over: Any) -> dict[str, Any]:
    doc: dict[str, Any] = {
        "consent_id": "6f1c1a9e-8d0e-4c1b-9a51-0d6c1f6d2b11",
        "source_id": SRC,
        "produce": {
            "crop_id": "paddy",
            "variety_id": "paddy-common",
            "grade_id": "FAQ",
            "quantity": {"value": "12.5", "unit": "quintal"},
        },
        "latest_sale_date": "2026-12-31",
        "sell_now": [
            {"option_id": "now-tenali", "market_id": "MKT-TENALI", "logistics": LOGI},
            {"option_id": "now-ponnur", "market_id": "MKT-PONNUR", "logistics": LOGI},
        ],
        "wait": [
            {
                "option_id": "wait-7",
                "market_id": "MKT-TENALI",
                "horizon_days": 7,
                "storage": FLAT,
                "spoilage": {"low_percent": "1", "high_percent": "2", "basis": "USER_ASSUMPTION"},
                "logistics": LOGI,
            }
        ],
    }
    return doc | over


KEY = SeriesKey(market_id="MKT-TENALI", crop_id="paddy", variety_id="paddy-common", grade_id="FAQ")


def history(days: int = 120, last: date = date(2026, 12, 8)) -> SeriesHistory:
    """SYNTHETIC daily prices, each published 06:00 IST the next morning."""
    return SeriesHistory(
        KEY,
        (
            PriceRevision(
                key=KEY,
                market_date=(d := last - timedelta(days=i)),
                revision=1,
                available_at=datetime.combine(d + timedelta(days=1), time(6), IST),
                status="REPORTED",
                modal_inr_per_kg=Decimal("24") + Decimal(i % 7) / 10,
            )
            for i in range(days)
        ),
    )


NO_CHAMPION = ServingStatus(
    status="BASELINE_NO_CHAMPION",
    checked_scopes=("a", "b"),
    champion_scope=None,
    champion_model=None,
)


def latest(market: str = "MKT-TENALI", arrival: str | None = "12500") -> LatestPrice:
    return LatestPrice(
        market_id=market,
        market_date=date(2026, 12, 8),
        revision=2,
        available_at=datetime(2026, 12, 9, 0, 30, tzinfo=UTC),
        min_inr_per_kg=Decimal("22"),
        max_inr_per_kg=Decimal("25"),
        modal_inr_per_kg=Decimal("24"),
        arrival_kg=None if arrival is None else Decimal(arrival),
    )


@pytest.mark.parametrize(
    ("now", "issue"),
    [
        (datetime(2026, 12, 9, 3, 29, 59, tzinfo=UTC), date(2026, 12, 8)),  # 08:59:59 IST
        (datetime(2026, 12, 9, 3, 30, tzinfo=UTC), date(2026, 12, 9)),  # 09:00 IST: today's issue
        (datetime(2026, 12, 8, 18, 29, tzinfo=UTC), date(2026, 12, 8)),  # 23:59 IST 8 Dec
        (datetime(2026, 12, 8, 18, 30, tzinfo=UTC), date(2026, 12, 8)),  # 00:00 IST 9 Dec: before 9
        (datetime(2026, 12, 31, 20, 0, tzinfo=UTC), date(2026, 12, 31)),  # 01:30 IST 1 Jan
    ],
)
def test_issue_date_is_latest_issue_at_or_before_now(now: datetime, issue: date) -> None:
    d = issue_date_for(now)
    assert d == issue
    assert (
        Forecaster(history()).issue_time(d)
        <= now
        < Forecaster(history()).issue_time(d + timedelta(days=1))
    )


def test_baseline_refuses_future_issue_and_unsupported_horizon() -> None:
    f = Forecaster(history())
    with pytest.raises(EvidenceUnavailable) as e:
        issue_baseline(
            f, source_id=SRC, issue_date=date(2026, 12, 10), horizon_days=7, now=NOW,
            serving=NO_CHAMPION,
        )  # fmt: skip
    assert e.value.code == "FUTURE_ISSUE"
    with pytest.raises(EvidenceUnavailable) as e:
        issue_baseline(
            f, source_id=SRC, issue_date=date(2026, 12, 9), horizon_days=5, now=NOW,
            serving=NO_CHAMPION,
        )  # fmt: skip
    assert e.value.code == "HORIZON_NOT_SUPPORTED"
    ev = issue_baseline(
        f, source_id=SRC, issue_date=date(2026, 12, 9), horizon_days=7, now=NOW,
        serving=NO_CHAMPION,
    )  # fmt: skip
    fc = ev.forecast
    assert fc.method == "ROLLING_MEDIAN_28" and fc.registry_status == "UNREGISTERED_BASELINE"
    assert fc.support == "SUPPORTED" and fc.p10 is not None and fc.p10 <= fc.p50 <= fc.p90  # type: ignore[operator]
    assert ev.evidence_id == forecast_evidence_id(SRC, fc)
    assert ev.evidence_id == (
        "synthetic_mandi:MKT-TENALI:paddy:paddy-common:FAQ:"
        "ROLLING_MEDIAN_28@m01-baselines-2026-12:2026-12-09:h7"
    )


def test_serving_status_never_labels_baseline_a_champion() -> None:
    assert serving_status(Registry([], []), SRC, KEY, NOW).status == "BASELINE_NO_CHAMPION"
    wide = promote(candidate("v1", series_scope=f"{SRC}|paddy|all-markets"), "v1")
    active = serving_status(wide, SRC, KEY, T0 + timedelta(days=1))
    assert active.status == "BASELINE_CHAMPION_RUNTIME_UNAVAILABLE"
    assert active.served == "UNREGISTERED_BASELINE"
    assert active.champion_scope == f"{SRC}|paddy|all-markets"
    assert active.champion_model == "m01-synthetic-gbm@v1"
    assert active.checked_scopes == (f"{SRC}|paddy|MKT-TENALI", f"{SRC}|paddy|all-markets")
    expired = serving_status(wide, SRC, KEY, T0 + timedelta(days=90))
    assert expired.status == "BASELINE_CHAMPION_REVIEW_EXPIRED"
    # Another source or crop has no champion here.
    assert serving_status(wide, "other_src", KEY, T0).status == "BASELINE_NO_CHAMPION"
    # The market scope is named first; once its review expires it does not hide an active wider one.
    earlier = T0 - timedelta(days=10)
    both = promote(candidate("v2", wide, series_scope=f"{SRC}|paddy|MKT-TENALI"), "v2", at=earlier)
    first = serving_status(both, SRC, KEY, T0 + timedelta(days=1))
    assert first.champion_scope == f"{SRC}|paddy|MKT-TENALI"
    assert first.status == "BASELINE_CHAMPION_RUNTIME_UNAVAILABLE"
    mixed = serving_status(both, SRC, KEY, T0 + timedelta(days=85))
    assert mixed.status == "BASELINE_CHAMPION_RUNTIME_UNAVAILABLE"
    assert mixed.champion_scope == f"{SRC}|paddy|all-markets"


@pytest.mark.parametrize(
    "bad",
    [
        {"as_of": "2026-12-09T06:00:00Z"},
        {"bid_options": []},
        {"prices": []},
        {"sell_now": [{"option_id": "x", "market_id": "M", "logistics": LOGI, "price": "30"}]},
        {"sell_now": [{"option_id": "x", "market_id": "M", "logistics": LOGI,
                       "evidence_id": "fake"}]},
    ],
)  # fmt: skip
def test_client_cannot_inject_evidence(bad: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        SaleOptionsIn.model_validate(body(**bad))
    w = body()["wait"][0]
    extras: tuple[dict[str, Any], ...] = (
        {"forecast": {}},
        {"forecast_evidence_id": "x"},
        {"p50": "30"},
    )
    for extra in extras:
        with pytest.raises(ValidationError):
            SaleOptionsIn.model_validate(body(wait=[w | extra]))


def test_request_shape_rules() -> None:
    w = body()["wait"][0]
    for bad in (
        body(sell_now=[], wait=[]),  # nothing to compare
        body(wait=[w | {"option_id": "now-tenali"}]),  # duplicate id across kinds
        body(wait=[w | {"horizon_days": 5}]),
        body(wait=[w | {"storage": {"state": "PERCENT_OF_GROSS", "percent": "2",
                                    "basis": "SCHEDULE"}}]),
        body(sell_now=[{"option_id": f"o{i}", "market_id": "M", "logistics": LOGI}
                       for i in range(10)]),  # 11 options with the wait
        body(produce=body()["produce"] | {"quantity": {"value": 12.5, "unit": "quintal"}}),
        body(produce=body()["produce"] | {"quantity": {"value": "5", "unit": "bag"}}),
        body(produce=body()["produce"] | {"quantity": {"value": "0", "unit": "kg"}}),
    ):  # fmt: skip
        with pytest.raises(ValidationError):
            SaleOptionsIn.model_validate(bad)
    no_spoil = {k: v for k, v in w.items() if k != "spoilage"}
    with pytest.raises(ValidationError):  # unknown spoilage must be stated as null
        SaleOptionsIn.model_validate(body(wait=[no_spoil]))


def test_quintal_normalised_to_kg_exactly() -> None:
    req = SaleOptionsIn.model_validate(body())
    p = produce_of(req.produce)
    assert (p.quantity.value, p.quantity.unit) == (Decimal("1250.0"), "kg")
    assert (p.quantity.original_value, p.quantity.original_unit) == (Decimal("12.5"), "quintal")


def test_reported_price_evidence_is_exact_and_missing_stays_missing() -> None:
    rp = reported_price(SRC, KEY, latest())
    assert rp.evidence_id == "synthetic_mandi:MKT-TENALI:paddy:paddy-common:FAQ:2026-12-08:r2"
    assert rp.arrivals_tonnes == Decimal("12.5") and rp.modal.per == "kg"
    assert reported_price(SRC, KEY, latest(arrival=None)).arrivals_tonnes is None
    assert reported_price(SRC, KEY, latest(arrival="1")).arrivals_tonnes == Decimal("0.001")


def test_assemble_end_to_end() -> None:
    req = SaleOptionsIn.model_validate(body())
    prices = ReportedEvidence(
        prices=(reported_price(SRC, series_key(req.produce, "MKT-TENALI"), latest()),),
        missing_market_ids=("MKT-PONNUR",),
    )
    fc = issue_baseline(
        Forecaster(history()), source_id=SRC, issue_date=issue_date_for(NOW), horizon_days=7,
        now=NOW, serving=NO_CHAMPION,
    )  # fmt: skip
    out = assemble(req, NOW, prices, {"wait-7": fc})
    r = out.result
    assert r.bids_unavailable and r.quantity_kg == Decimal("1250.0") and r.as_of == NOW
    assert [o.option_id for o in r.options] == ["now-tenali", "wait-7"]
    now_opt, wait_opt = r.options
    # 1250 kg x ₹24 = ₹30,000 gross; four flat ₹500 costs.
    assert (now_opt.status, now_opt.gross_paise, now_opt.net_paise) == (
        "AVAILABLE", 3_000_000, 2_800_000,
    )  # fmt: skip
    assert r.ranking == ("now-tenali",) and now_opt.arrivals_tonnes == Decimal("12.5")
    assert wait_opt.kind == "WAIT_N_DAYS" and wait_opt.status == "AVAILABLE"
    assert wait_opt.evidence_id == fc.evidence_id and not wait_opt.actionable
    assert wait_opt.p10_beats_best_actual is not None
    assert [m.model_dump() for m in out.missing_evidence] == [
        {"option_id": "now-ponnur", "market_id": "MKT-PONNUR",
         "reason": "NO_REPORTED_PRICE_FOR_SERIES"},
    ]  # fmt: skip
    assert out.wait_serving[0].serving.status == "BASELINE_NO_CHAMPION"
    assert set(out.rendered) == {"now-tenali", "wait-7"}
    assert "₹28,000.00" in out.rendered["now-tenali"]["en"]
    assert "ఇప్పుడే అమ్మకం" in out.rendered["now-tenali"]["te"]
    assert set(out.rendered["wait-7"]) == {"en", "te", "hi"}
    assert len(r.inputs_sha256) == 64
    again = assemble(req, NOW, prices, {"wait-7": fc})
    assert again.result.inputs_sha256 == r.inputs_sha256  # deterministic replay


def test_assemble_stale_and_unknown_cost_and_safe_date() -> None:
    old = latest()._replace(market_date=date(2026, 12, 1))
    unknown = LOGI | {"market_fee": {"state": "UNKNOWN"}}
    req = SaleOptionsIn.model_validate(
        body(
            sell_now=[{"option_id": "now-tenali", "market_id": "MKT-TENALI", "logistics": unknown}],
            latest_sale_date=None,
        )
    )
    prices = ReportedEvidence(prices=(reported_price(SRC, KEY, old),), missing_market_ids=())
    fc = issue_baseline(
        Forecaster(history()), source_id=SRC, issue_date=issue_date_for(NOW), horizon_days=7,
        now=NOW, serving=NO_CHAMPION,
    )  # fmt: skip
    r = assemble(req, NOW, prices, {"wait-7": fc}).result
    stale, wait = r.options
    assert stale.status == "STALE" and stale.net_paise is None and r.ranking == ()
    assert stale.source_date == date(2026, 12, 1)  # last observation shown, not ranked
    assert wait.status == "UNKNOWN" and "SAFE_SALE_DATE_UNKNOWN" in wait.reasons


@pytest.mark.parametrize(
    "exc",
    [
        model_registry_store.StoredRegistryCorrupt("x"),
        RegistryRejected("REGISTRY_INTEGRITY", "Stored event does not replay", 500),
    ],
)
async def test_corrupt_registry_fails_closed(
    monkeypatch: pytest.MonkeyPatch, exc: Exception
) -> None:
    async def broken(db: Any) -> Any:
        raise exc

    monkeypatch.setattr(model_registry_store, "load", broken)
    with pytest.raises(EvidenceUnavailable) as e:
        await load_registry(cast(Any, None))
    assert (e.value.code, e.value.status) == ("REGISTRY_INTEGRITY", 500)
