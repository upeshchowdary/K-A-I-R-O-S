"""Polars/Arrow/Parquet ETL, DuckDB leakage-safe query helper, and source_events consumer (CD-P03-05)."""

from collections.abc import Awaitable, Callable, Iterable, Mapping
from datetime import datetime
from pathlib import Path
from typing import Any

import duckdb
import polars as pl
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


def export_records_parquet(rows: Iterable[Mapping[str, Any]], out_path: Path) -> Path:
    """Write deterministic Parquet analytics dataset via Polars + PyArrow (no secrets)."""
    items = [dict(r) for r in rows]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    df = (
        pl.DataFrame(items, infer_schema_length=None)
        if items
        else pl.DataFrame({"available_at": pl.Series([], dtype=pl.Datetime(time_zone="UTC"))})
    )
    df.write_parquet(out_path)
    return out_path


def query_parquet_as_of(
    parquet_path: Path,
    *,
    as_of: datetime | None = None,
    group_by: str | None = None,
) -> list[dict[str, Any]]:
    """Run local DuckDB read-only query over exported Parquet with optional `available_at <= as_of`."""
    con = duckdb.connect(":memory:")
    try:
        cols = [
            row[0]
            for row in con.execute(
                "DESCRIBE SELECT * FROM read_parquet(?)", [str(parquet_path)]
            ).fetchall()
        ]
        if group_by is not None and group_by not in cols:
            raise ValueError(f"Unknown group_by column {group_by!r}")
        if as_of is not None:
            if as_of.utcoffset() is None or "available_at" not in cols:
                raise ValueError("Point-in-time queries require a timezone and available_at column")
            where = "WHERE CAST(available_at AS TIMESTAMPTZ) <= CAST(? AS TIMESTAMPTZ)"
            params: list[Any] = [str(parquet_path), as_of.isoformat()]
        else:
            where = ""
            params = [str(parquet_path)]
        dataset = f"SELECT * FROM read_parquet(?) {where}"
        if as_of is not None and {"natural_key", "source_id", "revision"} <= set(cols):
            dataset += (
                " QUALIFY row_number() OVER (PARTITION BY source_id, natural_key "
                "ORDER BY revision DESC) = 1"
            )
        if group_by is not None:
            identifier = group_by.replace('"', '""')
            sql = f'SELECT "{identifier}" AS grp, COUNT(*)::BIGINT AS row_count FROM ({dataset}) GROUP BY 1 ORDER BY 1'
        else:
            sql = f"SELECT COUNT(*)::BIGINT AS row_count FROM ({dataset})"
        cur = con.execute(sql, params)
        names = [d[0] for d in cur.description or ()]
        return [dict(zip(names, r, strict=True)) for r in cur.fetchall()]
    finally:
        con.close()


async def consume_source_events(
    db: AsyncSession,
    *,
    limit: int = 100,
    on_event: Callable[[str, str], Awaitable[None]] | None = None,
) -> list[int]:
    """Claim undelivered `fm.source_events`, invoke cache invalidation hook, and mark delivered."""
    res = await db.execute(
        text(
            """
            SELECT e.id, e.source_id, p.partition
              FROM fm.source_events e
              JOIN fm.source_partitions p ON p.id = e.partition_id
             WHERE e.delivered_at IS NULL
             ORDER BY e.id
             LIMIT :lim
            """
        ),
        {"lim": limit},
    )
    rows = res.fetchall()
    delivered_ids: list[int] = []
    for ev_id, source_id, partition in rows:
        if on_event is not None:
            await on_event(str(source_id), str(partition))
        await db.execute(
            text("UPDATE fm.source_events SET delivered_at = now() WHERE id = :id"),
            {"id": ev_id},
        )
        delivered_ids.append(int(ev_id))
    return delivered_ids
