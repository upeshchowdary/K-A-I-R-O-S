"""Latest reported mandi price per market, as known at a time (F04 sell-now evidence).

Reads only the typed point-in-time projections `fm.market_prices_as_of` and
`fm.market_arrivals_as_of` (v008), so it inherits their `available_at` semantics: a revision
published after `as_of` is invisible. One series is market x crop x variety x grade; a variety or
grade the source did not report is `UNSPECIFIED` and never matches a named one. For each requested
market the latest market day with a reported modal price is returned; a closed or unreported day
is skipped, never filled. Arrivals come from the same record and stay NULL unless REPORTED.
"""

from collections.abc import Sequence
from datetime import date, datetime
from decimal import Decimal
from typing import NamedTuple

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

from farmmargin.infrastructure.market_series import UNSPECIFIED


class LatestPrice(NamedTuple):
    market_id: str
    market_date: date
    revision: int
    available_at: datetime
    min_inr_per_kg: Decimal | None
    max_inr_per_kg: Decimal | None
    modal_inr_per_kg: Decimal
    arrival_kg: Decimal | None  # None unless the source REPORTED it


async def latest_prices(
    db: AsyncSession | AsyncConnection,
    *,
    source_id: str,
    as_of: datetime,
    market_ids: Sequence[str],
    crop_id: str,
    variety_id: str,
    grade_id: str,
) -> dict[str, LatestPrice]:
    if not market_ids:
        return {}
    rows = await db.execute(
        text("""SELECT DISTINCT ON (p.market_id) p.market_id, p.market_date, p.revision,
               p.available_at, p.min_inr_per_kg, p.max_inr_per_kg, p.modal_inr_per_kg,
               CASE WHEN a.arrival_status='REPORTED' THEN a.arrival_kg END AS arrival_kg
          FROM fm.market_prices_as_of(:s, :t) p
          LEFT JOIN fm.market_arrivals_as_of(:s, :t) a
            ON a.market_id=p.market_id AND a.state_id=p.state_id AND a.crop_id=p.crop_id
           AND a.variety_id IS NOT DISTINCT FROM p.variety_id
           AND a.grade_id IS NOT DISTINCT FROM p.grade_id AND a.market_date=p.market_date
         WHERE p.market_id = ANY(CAST(:m AS text[])) AND p.crop_id=:c
           AND COALESCE(p.variety_id, :u)=:var AND COALESCE(p.grade_id, :u)=:g
           AND p.price_status='REPORTED' AND p.modal_inr_per_kg IS NOT NULL
         ORDER BY p.market_id, p.market_date DESC, p.state_id"""),
        dict(
            s=source_id,
            t=as_of,
            m=sorted(set(market_ids)),
            c=crop_id,
            var=variety_id,
            g=grade_id,
            u=UNSPECIFIED,
        ),
    )
    return {r.market_id: LatestPrice(*r) for r in rows}
