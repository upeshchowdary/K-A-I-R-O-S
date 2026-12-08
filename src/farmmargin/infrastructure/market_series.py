"""Load every published revision of one mandi price series for M01 (P05-T01).

Reads `fm.source_record_revisions` directly (all revisions, not one as-of snapshot), so a backtest
can replay what was known at each issue time. The series identity and value fields are the same
ones `fm.market_prices_as_of` projects, and the DB test checks that both agree at every as-of time.
A variety or grade the source did not report is `UNSPECIFIED`, so it never merges with a named one.
"""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

from farmmargin.intelligence.ml.forecast import PriceRevision, SeriesHistory, SeriesKey

UNSPECIFIED = "UNSPECIFIED"


async def load_history(
    db: AsyncSession | AsyncConnection, source_id: str, key: SeriesKey
) -> SeriesHistory:
    rows = await db.execute(
        text("""SELECT (v->>'market_date')::date AS market_date, r.revision, r.available_at,
               v->>'price_status' AS status, v->>'modal_inr_per_kg' AS modal
          FROM fm.source_record_revisions r CROSS JOIN LATERAL (SELECT r.record->'values' AS v) x
         WHERE r.source_id=:s AND v ? 'price_status' AND v->>'market_id'=:m AND v->>'crop_id'=:c
           AND COALESCE(v->>'variety_id', :u)=:var AND COALESCE(v->>'grade_id', :u)=:g
         ORDER BY 1, 2"""),
        dict(
            s=source_id,
            m=key.market_id,
            c=key.crop_id,
            var=key.variety_id,
            g=key.grade_id,
            u=UNSPECIFIED,
        ),
    )
    return SeriesHistory(
        key,
        (
            PriceRevision.model_validate(
                dict(
                    key=key,
                    market_date=r.market_date,
                    revision=r.revision,
                    available_at=r.available_at,
                    status=r.status,
                    modal_inr_per_kg=r.modal,
                ),
                strict=False,
            )
            for r in rows
        ),
    )
