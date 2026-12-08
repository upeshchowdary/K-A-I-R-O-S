"""Freshness, coverage and run-health report for any configured source (CD-P03-05).

Read-only, from the durable run ledger and the point-in-time record view. Missing values count as
gaps, never as zeros. Supports daily point covariates, gridded forecasts, daily market prices,
static soil priors and generic source records.
"""

from collections.abc import Collection
from datetime import date, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.market import market_freshness


class RunHealth(StrictModel):
    partitions: int
    latest_status: dict[str, int]  # latest run per partition, by status
    failing: tuple[str, ...]  # partitions whose latest run FAILED (run keys)
    last_published_at: datetime | None
    freshness: str  # FRESH, STALE or UNKNOWN against the manifest's stale_after_seconds


class SeriesCoverage(StrictModel):
    point_id: str
    variable_id: str
    days: int
    missing_days: int
    last_valid_date: date | None
    lag_days: int | None  # report date minus last_valid_date


class ForecastCoverage(StrictModel):
    point_id: str
    variable_id: str
    records: int
    missing_values: int
    latest_init_time: datetime | None
    latest_valid_end: datetime | None
    active_windows: int
    expired_windows: int


class MarketCoverage(StrictModel):
    state_id: str
    markets: int
    crops: int
    records: int
    closed_records: int
    missing_modal: int
    earliest_market_date: date | None
    latest_market_date: date | None


class GenericCoverage(StrictModel):
    total_records: int
    records_with_missing: int
    latest_effective_at: datetime | None


class SourceReport(StrictModel):
    source_id: str
    as_of: datetime
    health: RunHealth
    series: tuple[SeriesCoverage, ...] = ()
    forecasts: tuple[ForecastCoverage, ...] = ()
    markets: tuple[MarketCoverage, ...] = ()
    generic: GenericCoverage | None = None


_LATEST = """SELECT DISTINCT ON (partition) partition, requested_version, status
               FROM fm.ingestion_runs WHERE source_id=:source
              ORDER BY partition, started_at DESC, attempt DESC"""
_SERIES = """SELECT record->'values'->>'point_id' AS point_id,
                    record->'values'->>'variable_id' AS variable_id, count(*) AS days,
                    count(*) FILTER (WHERE record->'values'->>'value' IS NULL) AS missing_days,
                    max((record->'values'->>'valid_date')::date)
                      FILTER (WHERE record->'values'->>'value' IS NOT NULL) AS last_valid_date
               FROM fm.source_records_as_of(:source, :as_of)
              WHERE (record->'values') ? 'point_id'
                AND (record->'values') ? 'variable_id'
                AND (record->'values') ? 'valid_date'
              GROUP BY 1, 2 ORDER BY 1, 2"""
_FORECAST = """SELECT record->'values'->>'point_id' AS point_id,
                      record->'values'->>'variable_id' AS variable_id,
                      count(*) AS records,
                      count(*) FILTER (WHERE record->'values'->>'value' IS NULL) AS missing_values,
                      max((record->'values'->>'init_time')::timestamptz) AS latest_init_time,
                      max((record->'values'->>'valid_end')::timestamptz) AS latest_valid_end,
                      count(*) FILTER (WHERE (record->'values'->>'valid_end')::timestamptz > :as_of)
                        AS active_windows,
                      count(*) FILTER (WHERE (record->'values'->>'valid_end')::timestamptz <= :as_of)
                        AS expired_windows
                 FROM fm.source_records_as_of(:source, :as_of)
                WHERE (record->'values')->>'product_class' = 'FORECAST'
                GROUP BY 1, 2 ORDER BY 1, 2"""
_MARKET = """SELECT record->'values'->>'state_id' AS state_id,
                    count(DISTINCT record->'values'->>'market_id') AS markets,
                    count(DISTINCT record->'values'->>'crop_id') AS crops,
                    count(*) AS records,
                    count(*) FILTER (WHERE record->'values'->>'price_status' = 'SOURCE_CLOSED')
                      AS closed_records,
                    count(*) FILTER (
                      WHERE record->'values'->>'price_status' != 'SOURCE_CLOSED'
                        AND record->'values'->>'modal_inr_per_kg' IS NULL
                    ) AS missing_modal,
                    min((record->'values'->>'market_date')::date) AS earliest_market_date,
                    max((record->'values'->>'market_date')::date) AS latest_market_date
               FROM fm.source_records_as_of(:source, :as_of)
              WHERE (record->'values') ? 'price_status'
              GROUP BY 1 ORDER BY 1"""
_GENERIC = """SELECT count(*) AS total_records,
                     count(*) FILTER (WHERE record->'missing' != '{}'::jsonb) AS records_with_missing,
                     max(effective_at) AS latest_effective_at
                FROM fm.source_records_as_of(:source, :as_of)"""


async def _run_health(
    db: AsyncSession, source_id: str, as_of: datetime, stale_after_seconds: int | None
) -> RunHealth:
    latest = (await db.execute(text(_LATEST), {"source": source_id})).all()
    by_status: dict[str, int] = {}
    for row in latest:
        by_status[row.status] = by_status.get(row.status, 0) + 1
    published = await db.scalar(
        text(
            "SELECT max(available_at) FROM fm.source_partitions WHERE source_id=:source "
            "AND available_at<=:as_of"
        ),
        {"source": source_id, "as_of": as_of},
    )
    fresh = (
        "UNKNOWN"
        if published is None or stale_after_seconds is None
        else "STALE"
        if as_of - published > timedelta(seconds=stale_after_seconds)
        else "FRESH"
    )
    return RunHealth(
        partitions=len(latest),
        latest_status=dict(sorted(by_status.items())),
        failing=tuple(
            f"{source_id}/{r.partition}/{r.requested_version}"
            for r in latest
            if r.status == "FAILED"
        ),
        last_published_at=published,
        freshness=fresh,
    )


async def daily_point_report(
    db: AsyncSession, source_id: str, as_of: datetime, stale_after_seconds: int | None
) -> SourceReport:
    if as_of.tzinfo is None:
        raise ValueError("as_of must be timezone-aware")
    health = await _run_health(db, source_id, as_of, stale_after_seconds)
    rows = (await db.execute(text(_SERIES), {"source": source_id, "as_of": as_of})).all()
    today = as_of.date()
    series = tuple(
        SeriesCoverage(
            point_id=r.point_id,
            variable_id=r.variable_id,
            days=r.days,
            missing_days=r.missing_days,
            last_valid_date=r.last_valid_date,
            lag_days=(today - r.last_valid_date).days if r.last_valid_date else None,
        )
        for r in rows
    )
    return SourceReport(source_id=source_id, as_of=as_of, health=health, series=series)


async def source_report(
    db: AsyncSession,
    source_id: str,
    as_of: datetime,
    stale_after_seconds: int | None,
    *,
    closed_days: Collection[date] = (),
) -> SourceReport:
    """Schema-aware freshness & coverage report for any ingested source."""
    if as_of.tzinfo is None:
        raise ValueError("as_of must be timezone-aware")
    health = await _run_health(db, source_id, as_of, stale_after_seconds)
    series_rows = (await db.execute(text(_SERIES), {"source": source_id, "as_of": as_of})).all()
    today = as_of.date()
    series = tuple(
        SeriesCoverage(
            point_id=r.point_id,
            variable_id=r.variable_id,
            days=r.days,
            missing_days=r.missing_days,
            last_valid_date=r.last_valid_date,
            lag_days=(today - r.last_valid_date).days if r.last_valid_date else None,
        )
        for r in series_rows
    )
    forecast_rows = (await db.execute(text(_FORECAST), {"source": source_id, "as_of": as_of})).all()
    forecasts = tuple(
        ForecastCoverage(
            point_id=r.point_id,
            variable_id=r.variable_id,
            records=r.records,
            missing_values=r.missing_values,
            latest_init_time=r.latest_init_time,
            latest_valid_end=r.latest_valid_end,
            active_windows=r.active_windows,
            expired_windows=r.expired_windows,
        )
        for r in forecast_rows
    )
    market_rows = (await db.execute(text(_MARKET), {"source": source_id, "as_of": as_of})).all()
    markets = tuple(
        MarketCoverage(
            state_id=r.state_id,
            markets=r.markets,
            crops=r.crops,
            records=r.records,
            closed_records=r.closed_records,
            missing_modal=r.missing_modal,
            earliest_market_date=r.earliest_market_date,
            latest_market_date=r.latest_market_date,
        )
        for r in market_rows
    )
    if markets and stale_after_seconds is not None and stale_after_seconds % 86400 == 0:
        latest_day = max(
            (m.latest_market_date for m in markets if m.latest_market_date), default=None
        )
        health = health.model_copy(
            update={
                "freshness": market_freshness(
                    latest_day, as_of, closed_days, stale_after_seconds // 86400
                )
            }
        )
    generic: GenericCoverage | None = None
    if not (series or forecasts or markets):
        g = (await db.execute(text(_GENERIC), {"source": source_id, "as_of": as_of})).one()
        generic = GenericCoverage(
            total_records=g.total_records,
            records_with_missing=g.records_with_missing,
            latest_effective_at=g.latest_effective_at,
        )
    return SourceReport(
        source_id=source_id,
        as_of=as_of,
        health=health,
        series=series,
        forecasts=forecasts,
        markets=markets,
        generic=generic,
    )
