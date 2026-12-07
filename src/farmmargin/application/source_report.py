"""Freshness, coverage and run-health report for one source (CD-P03-05).

Read-only, from the durable run ledger and the point-in-time record view. Missing values count as
gaps, never as zeros. For daily point covariates, `last_valid_date` is the latest day with a
value (not a fill), so the gap to today is the provider's latency as we observed it.
"""

from datetime import date, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.numeric import StrictModel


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


class SourceReport(StrictModel):
    source_id: str
    as_of: datetime
    health: RunHealth
    series: tuple[SeriesCoverage, ...]


_LATEST = """SELECT DISTINCT ON (partition) partition, requested_version, status
               FROM fm.ingestion_runs WHERE source_id=:source
              ORDER BY partition, started_at DESC, attempt DESC"""
_SERIES = """SELECT record->'values'->>'point_id' AS point_id,
                    record->'values'->>'variable_id' AS variable_id, count(*) AS days,
                    count(*) FILTER (WHERE record->'values'->>'value' IS NULL) AS missing_days,
                    max((record->'values'->>'valid_date')::date)
                      FILTER (WHERE record->'values'->>'value' IS NOT NULL) AS last_valid_date
               FROM fm.source_records_as_of(:source, :as_of)
              GROUP BY 1, 2 ORDER BY 1, 2"""


async def daily_point_report(
    db: AsyncSession, source_id: str, as_of: datetime, stale_after_seconds: int | None
) -> SourceReport:
    if as_of.tzinfo is None:
        raise ValueError("as_of must be timezone-aware")
    latest = (await db.execute(text(_LATEST), {"source": source_id})).all()
    by_status: dict[str, int] = {}
    for row in latest:
        by_status[row.status] = by_status.get(row.status, 0) + 1
    published = await db.scalar(
        text("SELECT max(available_at) FROM fm.source_partitions WHERE source_id=:source "
             "AND available_at<=:as_of"), {"source": source_id, "as_of": as_of},
    )  # fmt: skip
    freshness = (
        "UNKNOWN" if published is None or stale_after_seconds is None
        else "STALE" if as_of - published > timedelta(seconds=stale_after_seconds) else "FRESH"
    )  # fmt: skip
    rows = (await db.execute(text(_SERIES), {"source": source_id, "as_of": as_of})).all()
    today = as_of.date()
    series = tuple(
        SeriesCoverage(point_id=r.point_id, variable_id=r.variable_id, days=r.days,
                       missing_days=r.missing_days, last_valid_date=r.last_valid_date,
                       lag_days=(today - r.last_valid_date).days if r.last_valid_date else None)
        for r in rows
    )  # fmt: skip
    health = RunHealth(
        partitions=len(latest), latest_status=dict(sorted(by_status.items())),
        failing=tuple(f"{source_id}/{r.partition}/{r.requested_version}"
                      for r in latest if r.status == "FAILED"),
        last_published_at=published, freshness=freshness,
    )  # fmt: skip
    return SourceReport(source_id=source_id, as_of=as_of, health=health, series=series)
