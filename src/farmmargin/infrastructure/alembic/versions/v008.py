"""Typed point-in-time market projections (CD-P03-02, MASTER_SPEC §5.1 market_prices/arrivals).

Projections read published revisions through fm.source_records_as_of, so they inherit its
`available_at` semantics. They copy nothing, so they cannot drift from the revisions. Prices are
mandi-reported values per kg, not farmer transaction prices. A NULL price or arrival is missing,
and the missing reason (NOT_REPORTED or SOURCE_CLOSED) is reported beside it. The market is
the location identity. Its current district comes from a reviewed market registry, never from
the district a source row was filed under. `source_reported` keeps the labels exactly as the
source reported them (lineage for date-effective history; not part of the fact).
"""

from alembic import op

revision = "008_market_projections"
down_revision = "007_source_ingestion"

_IDENTITY = """v->>'market_id', v->>'state_id', v->>'crop_id',
    v->>'variety_id', v->>'grade_id', (v->>'market_date')::date"""
_IDENTITY_COLUMNS = """market_id text, state_id text, crop_id text,
    variety_id text, grade_id text, market_date date"""
_FROM = """FROM fm.source_records_as_of(p_source, p_as_of) s
    CROSS JOIN LATERAL (SELECT s.record->'values' AS v, s.record->'missing' AS m) x"""


def upgrade() -> None:
    op.execute(f"""CREATE FUNCTION fm.market_prices_as_of(p_source text, p_as_of timestamptz)
        RETURNS TABLE({_IDENTITY_COLUMNS}, price_status text, min_inr_per_kg numeric,
                      max_inr_per_kg numeric, modal_inr_per_kg numeric, source_price_unit text,
                      source_reported jsonb, revision integer, available_at timestamptz, partition_id uuid)
        LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
        SELECT {_IDENTITY}, v->>'price_status', (v->>'min_inr_per_kg')::numeric,
               (v->>'max_inr_per_kg')::numeric, (v->>'modal_inr_per_kg')::numeric,
               v->>'source_price_unit', s.record->'reported' AS source_reported,
               s.revision, s.available_at, s.partition_id
          {_FROM}
         WHERE v ? 'price_status' $$""")
    op.execute(f"""CREATE FUNCTION fm.market_arrivals_as_of(p_source text, p_as_of timestamptz)
        RETURNS TABLE({_IDENTITY_COLUMNS}, arrival_kg numeric, arrival_status text,
                      revision integer, available_at timestamptz, partition_id uuid)
        LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
        SELECT {_IDENTITY}, (v->>'arrival_kg')::numeric,
               CASE WHEN v->>'arrival_kg' IS NULL THEN m->>'arrival_kg' ELSE 'REPORTED' END,
               s.revision, s.available_at, s.partition_id
          {_FROM}
         WHERE v ? 'arrival_kg' $$""")
    for name in ("market_prices_as_of", "market_arrivals_as_of"):
        op.execute(f"REVOKE ALL ON FUNCTION fm.{name}(text,timestamptz) FROM PUBLIC")
        for role in ("farmmargin_app", "farmmargin_ingest"):
            op.execute(f"GRANT EXECUTE ON FUNCTION fm.{name}(text,timestamptz) TO {role}")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
