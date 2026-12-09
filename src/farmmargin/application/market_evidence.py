"""Server-side market evidence for decisions (F04 sale options; reusable by F02 scenarios).

The client never supplies a price, forecast, evidence id or bid: everything here is read from
stored, point-in-time source data.

Reported prices: the latest market day with a reported modal price per requested market, as known
at `as_of` (`infrastructure/market_prices.py`). Evidence id `<source>:<market>:<crop>:<variety>:
<grade>:<date>:r<revision>` names the exact stored revision. Arrivals in tonnes are arrival kg /
1000 exactly, None when not REPORTED. A market with no reported price is returned as missing
evidence, never invented.

Baseline forecast policy: ROLLING_MEDIAN_28 is the one served M01 baseline. The median of the last
28 days' reported prices is the most robust of the three baselines to a single mis-keyed or
thin-arrival day (LAST_OBSERVED copies that day; SEASONAL_NAIVE_7 rests on one weekday print), and
it abstains with fewer than 5 recent prices rather than guessing. The method is a policy constant:
the caller never picks the best-looking method for a series.

Issue rule: forecasts issue daily at the forecaster's India-time clock (09:00 IST, after the
previous day's prices publish). At `now` the served issue is today's if `now` is at or after
today's issue time, otherwise yesterday's. A future issue is refused.

Champion serve check (target M01): scopes are `<source>|<crop>|<market>` then
`<source>|<crop>|all-markets` (a model is trained on one source's series; market ids are global).
There is no runtime to execute a promoted artifact, so the served forecast is always the
unregistered baseline and `serving` says why: no champion, champion review expired, or champion
active but not executable here. A baseline is never labelled a champion. A registry that fails
its integrity replay fails closed (`EvidenceUnavailable`), never silently baseline.
"""

from datetime import date, datetime, time, timedelta
from decimal import Decimal, localcontext
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.clock import local_india_date
from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel
from farmmargin.domain.market import PriceQuote, ReportedPrice
from farmmargin.infrastructure import model_registry_store
from farmmargin.infrastructure.market_prices import LatestPrice, latest_prices
from farmmargin.infrastructure.market_series import load_history
from farmmargin.intelligence.ml.forecast import (
    HORIZONS,
    IST,
    Forecaster,
    Method,
    PriceForecast,
    SeriesKey,
)
from farmmargin.intelligence.ml.forecast.baselines import DEFAULT_ISSUE_CLOCK
from farmmargin.intelligence.ml.registry import Registry, RegistryRejected

SERVED_METHOD: Method = "ROLLING_MEDIAN_28"
CHAMPION_TARGET = "M01"
Serving = Literal[
    "BASELINE_NO_CHAMPION",
    "BASELINE_CHAMPION_REVIEW_EXPIRED",
    "BASELINE_CHAMPION_RUNTIME_UNAVAILABLE",
]


class EvidenceUnavailable(RuntimeError):
    def __init__(self, code: str, message: str, status: int) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


class ServingStatus(StrictModel):
    status: Serving
    served: Literal["UNREGISTERED_BASELINE"] = "UNREGISTERED_BASELINE"
    checked_scopes: tuple[str, ...]
    champion_scope: str | None  # the scope whose champion was found, if any (never served)
    champion_model: str | None  # model_id@version


class ForecastEvidence(StrictModel):
    evidence_id: NonEmpty
    source_id: NonEmpty
    forecast: PriceForecast
    serving: ServingStatus


class ReportedEvidence(StrictModel):
    prices: tuple[ReportedPrice, ...]
    missing_market_ids: tuple[str, ...]  # no reported price for the series as of `as_of`


def issue_date_for(now: datetime, issue_clock: time = DEFAULT_ISSUE_CLOCK) -> date:
    """The latest daily issue at or before `now` (India date); never a future issue."""
    today = local_india_date(now)
    return today if datetime.combine(today, issue_clock, IST) <= now else today - timedelta(days=1)


def series_scopes(source_id: str, key: SeriesKey) -> tuple[str, str]:
    return (
        f"{source_id}|{key.crop_id}|{key.market_id}",
        f"{source_id}|{key.crop_id}|all-markets",
    )


def serving_status(
    registry: Registry, source_id: str, key: SeriesKey, now: datetime
) -> ServingStatus:
    scopes = series_scopes(source_id, key)
    found = [(s, c) for s in scopes if (c := registry.champion(CHAMPION_TARGET, s, now))]
    active = [(s, c) for s, c in found if c.status == "ACTIVE"]
    if not found:
        return ServingStatus(
            status="BASELINE_NO_CHAMPION",
            checked_scopes=scopes,
            champion_scope=None,
            champion_model=None,
        )
    scope, champ = (active or found)[0]  # an active champion anywhere outranks an expired one
    card = champ.entry.card
    return ServingStatus(
        status=(
            "BASELINE_CHAMPION_RUNTIME_UNAVAILABLE"
            if champ.status == "ACTIVE"
            else "BASELINE_CHAMPION_REVIEW_EXPIRED"
        ),
        checked_scopes=scopes,
        champion_scope=scope,
        champion_model=f"{card.model_id}@{card.version}",
    )


def forecast_evidence_id(source_id: str, f: PriceForecast) -> str:
    k = f.key
    return (
        f"{source_id}:{k.market_id}:{k.crop_id}:{k.variety_id}:{k.grade_id}:"
        f"{f.model_version}:{f.issue_date.isoformat()}:h{f.horizon_days}"
    )


def issue_baseline(
    forecaster: Forecaster,
    *,
    source_id: str,
    issue_date: date,
    horizon_days: int,
    now: datetime,
    serving: ServingStatus,
) -> ForecastEvidence:
    """Pure: the served baseline for one series, refusing an unsupported horizon or future issue."""
    if horizon_days not in HORIZONS:
        raise EvidenceUnavailable(
            "HORIZON_NOT_SUPPORTED", f"Horizon must be one of {HORIZONS}", 422
        )
    if forecaster.issue_time(issue_date) > now:
        raise EvidenceUnavailable("FUTURE_ISSUE", "A forecast cannot be issued in the future", 422)
    f = forecaster.forecast(SERVED_METHOD, issue_date, horizon_days)
    return ForecastEvidence(
        evidence_id=forecast_evidence_id(source_id, f),
        source_id=source_id,
        forecast=f,
        serving=serving,
    )


async def load_registry(db: AsyncSession) -> Registry:
    try:
        return (await model_registry_store.load(db)).registry
    except (model_registry_store.StoredRegistryCorrupt, RegistryRejected):
        raise EvidenceUnavailable(
            "REGISTRY_INTEGRITY", "Model registry failed integrity check", 500
        ) from None


async def baseline_forecast(
    db: AsyncSession,
    *,
    source_id: str,
    key: SeriesKey,
    issue_date: date,
    horizon_days: int,
    now: datetime,
    registry: Registry | None = None,
) -> ForecastEvidence:
    reg = registry if registry is not None else await load_registry(db)
    serving = serving_status(reg, source_id, key, now)
    forecaster = Forecaster(await load_history(db, source_id, key))
    return issue_baseline(
        forecaster,
        source_id=source_id,
        issue_date=issue_date,
        horizon_days=horizon_days,
        now=now,
        serving=serving,
    )


def reported_price(source_id: str, key: SeriesKey, p: LatestPrice) -> ReportedPrice:
    def quote(v: Decimal | None) -> PriceQuote | None:
        return None if v is None else PriceQuote(amount_inr=v, per="kg")

    modal = quote(p.modal_inr_per_kg)
    assert modal is not None
    with localcontext(WORK_CONTEXT):  # exact: tonnes = kg / 1000
        tonnes = None if p.arrival_kg is None else p.arrival_kg.scaleb(-3)
    return ReportedPrice(
        evidence_id=(
            f"{source_id}:{key.market_id}:{key.crop_id}:{key.variety_id}:{key.grade_id}:"
            f"{p.market_date.isoformat()}:r{p.revision}"
        ),
        source_id=source_id,
        market_id=key.market_id,
        crop_id=key.crop_id,
        variety_id=key.variety_id,
        grade_id=key.grade_id,
        market_date=p.market_date,
        available_at=p.available_at,
        modal=modal,
        min_price=quote(p.min_inr_per_kg),
        max_price=quote(p.max_inr_per_kg),
        arrivals_tonnes=tonnes,
    )


async def reported_prices(
    db: AsyncSession,
    *,
    source_id: str,
    as_of: datetime,
    market_ids: tuple[str, ...],
    crop_id: str,
    variety_id: str,
    grade_id: str,
) -> ReportedEvidence:
    found = await latest_prices(
        db,
        source_id=source_id,
        as_of=as_of,
        market_ids=market_ids,
        crop_id=crop_id,
        variety_id=variety_id,
        grade_id=grade_id,
    )
    keys = {
        m: SeriesKey(market_id=m, crop_id=crop_id, variety_id=variety_id, grade_id=grade_id)
        for m in market_ids
    }
    return ReportedEvidence(
        prices=tuple(reported_price(source_id, keys[m], found[m]) for m in sorted(found)),
        missing_market_ids=tuple(sorted(set(market_ids) - set(found))),
    )
