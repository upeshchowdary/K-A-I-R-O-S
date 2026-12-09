"""F04 net sale options from server-side evidence (sell now vs wait; read-only, nothing stored).

The farmer states the produce, the markets to compare and their own costs. The server fetches
every price and forecast (`application/market_evidence.py`): a client can never inject a price,
forecast, evidence id or bid, because the request model has no field for them and rejects extras.
- Quantity is kg or quintal, normalised exactly to kg (1 quintal = 100 kg).
- `as_of` is the server clock. Wait options use the latest daily forecast issue at or before it.
- A sell-now market with no reported price for the series is listed as missing evidence and is not
  an option. There is no bid partner, so bids are unavailable (`bids_unavailable=true`).
- Each wait option carries why the served forecast is the baseline (`serving`).
The arithmetic, statuses and ranking are `domain/market/sale_options.py`.
"""

from collections.abc import Mapping
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.application.market_evidence import (
    ForecastEvidence,
    ReportedEvidence,
    ServingStatus,
    issue_baseline,
    issue_date_for,
    load_registry,
    reported_prices,
    serving_status,
)
from farmmargin.core.numeric import ExactDecimal, StrictModel
from farmmargin.core.units import normalize_quantity
from farmmargin.domain.market import (
    CostLine,
    Logistics,
    Produce,
    SaleOptionsRequest,
    SaleOptionsResult,
    SellNowOption,
    Spoilage,
    WaitOption,
    evaluate_sale_options,
    render_option,
)
from farmmargin.infrastructure.market_series import load_history
from farmmargin.intelligence.ml.forecast import Forecaster, SeriesKey

MAX_OPTIONS = 10
LOCALES = ("en", "te", "hi")
Id = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$")]


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class QuantityIn(_In):
    value: ExactDecimal = Field(gt=0)
    unit: Literal["kg", "quintal"]


class ProduceIn(_In):
    crop_id: Id
    variety_id: Id  # UNSPECIFIED when the farmer does not know it
    grade_id: Id  # UNSPECIFIED is never matched to a graded price
    quantity: QuantityIn


class SellNowIn(_In):
    option_id: Id
    market_id: Id
    logistics: Logistics


class WaitIn(_In):
    option_id: Id
    market_id: Id
    horizon_days: Literal[1, 3, 7, 14]
    storage: CostLine
    spoilage: Spoilage | None  # null: unknown, the option abstains (stated, never defaulted)
    logistics: Logistics

    @model_validator(mode="after")
    def flat_storage(self) -> "WaitIn":
        if self.storage.state == "PERCENT_OF_GROSS":
            raise ValueError("Storage is a flat amount or unknown, not a share of the sale")
        return self


class SaleOptionsIn(_In):
    consent_id: UUID
    source_id: Id
    produce: ProduceIn
    latest_sale_date: date | None  # India date: maturity, storage window or cash due; null unknown
    sell_now: list[SellNowIn] = Field(default_factory=list, max_length=MAX_OPTIONS)
    wait: list[WaitIn] = Field(default_factory=list, max_length=MAX_OPTIONS)

    @model_validator(mode="after")
    def options(self) -> "SaleOptionsIn":
        ids = [o.option_id for o in self.sell_now] + [o.option_id for o in self.wait]
        if not ids or len(ids) > MAX_OPTIONS:
            raise ValueError(f"State 1 to {MAX_OPTIONS} options")
        if len(ids) != len(set(ids)):
            raise ValueError("Option ids must be unique")
        return self


class WaitServing(StrictModel):
    option_id: str
    evidence_id: str
    serving: ServingStatus


class MissingEvidence(StrictModel):
    option_id: str
    market_id: str
    reason: Literal["NO_REPORTED_PRICE_FOR_SERIES"]


class SaleOptionsAnswer(StrictModel):
    result: SaleOptionsResult
    wait_serving: tuple[WaitServing, ...]
    missing_evidence: tuple[MissingEvidence, ...]  # not options: nothing to compare
    rendered: dict[str, dict[str, str]]  # option id -> locale -> display text


def produce_of(p: ProduceIn) -> Produce:
    qty = normalize_quantity(p.quantity.value, p.quantity.unit, expected_dimension="mass")
    return Produce(crop_id=p.crop_id, variety_id=p.variety_id, grade_id=p.grade_id, quantity=qty)


def series_key(p: ProduceIn, market_id: str) -> SeriesKey:
    return SeriesKey(
        market_id=market_id, crop_id=p.crop_id, variety_id=p.variety_id, grade_id=p.grade_id
    )


def assemble(
    body: SaleOptionsIn,
    now: datetime,
    prices: ReportedEvidence,
    forecasts: Mapping[str, ForecastEvidence],
) -> SaleOptionsAnswer:
    """Pure: evaluate the farmer's options on server-fetched evidence (`forecasts` by option id)."""
    by_market = {p.market_id: p for p in prices.prices}
    sell = tuple(
        SellNowOption(option_id=o.option_id, price=by_market[o.market_id], logistics=o.logistics)
        for o in body.sell_now
        if o.market_id in by_market
    )
    missing = tuple(
        MissingEvidence(
            option_id=o.option_id, market_id=o.market_id, reason="NO_REPORTED_PRICE_FOR_SERIES"
        )
        for o in body.sell_now
        if o.market_id not in by_market
    )
    wait = tuple(
        WaitOption(
            option_id=o.option_id,
            market_id=o.market_id,
            forecast=forecasts[o.option_id].forecast,
            forecast_evidence_id=forecasts[o.option_id].evidence_id,
            storage=o.storage,
            spoilage=o.spoilage,
            logistics=o.logistics,
        )
        for o in body.wait
    )
    result = evaluate_sale_options(
        SaleOptionsRequest(
            as_of=now,
            produce=produce_of(body.produce),
            latest_sale_date=body.latest_sale_date,
            sell_now=sell,
            bid_options=None,  # no authorized bid partner exists
            wait=wait,
        )
    )
    return SaleOptionsAnswer(
        result=result,
        wait_serving=tuple(
            WaitServing(
                option_id=o.option_id,
                evidence_id=forecasts[o.option_id].evidence_id,
                serving=forecasts[o.option_id].serving,
            )
            for o in body.wait
        ),
        missing_evidence=missing,
        rendered={
            o.option_id: {loc: render_option(o, loc) for loc in LOCALES} for o in result.options
        },
    )


async def sale_options(db: AsyncSession, body: SaleOptionsIn, now: datetime) -> SaleOptionsAnswer:
    p = body.produce
    prices = await reported_prices(
        db,
        source_id=body.source_id,
        as_of=now,
        market_ids=tuple(o.market_id for o in body.sell_now),
        crop_id=p.crop_id,
        variety_id=p.variety_id,
        grade_id=p.grade_id,
    )
    forecasts: dict[str, ForecastEvidence] = {}
    if body.wait:
        registry = await load_registry(db)
        issue = issue_date_for(now)
        series: dict[str, tuple[Forecaster, ServingStatus]] = {}
        for o in body.wait:
            if o.market_id not in series:
                key = series_key(p, o.market_id)
                series[o.market_id] = (
                    Forecaster(await load_history(db, body.source_id, key)),
                    serving_status(registry, body.source_id, key, now),
                )
            forecaster, serving = series[o.market_id]
            forecasts[o.option_id] = issue_baseline(
                forecaster,
                source_id=body.source_id,
                issue_date=issue,
                horizon_days=o.horizon_days,
                now=now,
                serving=serving,
            )
    return assemble(body, now, prices, forecasts)
