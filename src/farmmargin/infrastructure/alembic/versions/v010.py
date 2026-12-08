"""Add revision availability provenance and preserve existing point-in-time interfaces."""

from alembic import op

revision = "010_revision_availability"
down_revision = "009_p03_projections"


def upgrade() -> None:
    op.execute("ALTER TABLE fm.source_record_revisions ADD COLUMN source_updated_at timestamptz")
    op.execute("""CREATE VIEW fm.source_revision_timeline AS
        SELECT r.source_id, r.natural_key, r.revision, r.effective_at, r.source_published_at,
               r.source_updated_at, i.fetched_at AS first_observed_at, i.finished_at AS ingested_at,
               greatest(r.available_at, i.fetched_at, i.finished_at, r.source_published_at,
                        r.source_updated_at) AS available_at,
               CASE WHEN r.source_published_at IS NULL THEN 'OBSERVED_INGESTION'
                    ELSE 'PUBLICATION_AND_INGESTION' END AS available_at_evidence,
               r.record, r.partition_id, i.id AS run_id, p.raw_artifact_id,
               CASE WHEN r.record->'values'->>'state_id' = 'IN-AP'
                      AND r.record->'values' ? 'market_date' THEN
                 CASE WHEN r.record->'values'->>'market_date' >= '2025-12-31' THEN 'IN-AP.era-2025'
                      WHEN r.record->'values'->>'market_date' >= '2022-04-04' THEN 'IN-AP.era-2022'
                      WHEN r.record->'values'->>'market_date' >= '2014-06-02' THEN 'IN-AP.era-2014'
                 END END AS effective_district_boundary_era
          FROM fm.source_record_revisions r
          JOIN fm.source_partitions p ON p.id=r.partition_id
          JOIN fm.ingestion_runs i ON i.id=p.run_id""")
    op.execute("GRANT SELECT ON fm.source_revision_timeline TO farmmargin_app, farmmargin_ingest")
    op.execute("""CREATE OR REPLACE FUNCTION fm.source_records_as_of(p_source text, p_as_of timestamptz)
        RETURNS TABLE(natural_key text, revision integer, effective_at timestamptz,
                      available_at timestamptz, record jsonb, partition_id uuid)
        LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
        SELECT DISTINCT ON (r.natural_key) r.natural_key, r.revision, r.effective_at,
               r.available_at, r.record, r.partition_id
          FROM fm.source_revision_timeline r
         WHERE r.source_id=p_source AND r.available_at<=p_as_of
         ORDER BY r.natural_key, r.revision DESC $$""")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
