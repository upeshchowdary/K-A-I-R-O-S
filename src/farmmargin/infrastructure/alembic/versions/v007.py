"""Public source ingestion, provenance and point-in-time revisions (C04, MASTER_SPEC §5.1/§6.2).

Public source tables carry no tenant data. Only the restricted farmmargin_ingest login writes
them; the API login reads published revisions. Revisions are append-only and monotonic.
"""

from alembic import op

revision = "007_source_ingestion"
down_revision = "006_artifact_store"

_SHA = "CHECK ({col} ~ '^[0-9a-f]{{64}}$')"
_COUNTS = ", ".join(
    f"{c} integer NOT NULL CHECK({c}>=0)"
    for c in (
        "rows_total", "accepted", "quarantined", "duplicates", "conflicts", "inserted", "revised",
        "unchanged",
    )
)  # fmt: skip


def upgrade() -> None:
    op.execute("GRANT USAGE ON SCHEMA fm TO farmmargin_ingest")
    op.execute(f"""CREATE TABLE fm.source_manifests(
        source_id text NOT NULL CHECK(source_id ~ '^[a-z][a-z0-9_]{{2,63}}$'),
        manifest_sha256 text NOT NULL {_SHA.format(col="manifest_sha256")},
        status text NOT NULL CHECK(status IN ('DISABLED','BLOCKED_EXTERNAL','SYNTHETIC_FIXTURE','ENABLED')),
        license_ref text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(source_id,manifest_sha256))""")
    op.execute(f"""CREATE TABLE fm.raw_source_artifacts(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id text NOT NULL,
        sha256 text NOT NULL {_SHA.format(col="sha256")}, size_bytes bigint NOT NULL CHECK(size_bytes>0),
        media_type text NOT NULL, storage_key text NOT NULL UNIQUE, first_fetched_at timestamptz NOT NULL,
        UNIQUE(source_id,sha256))""")
    op.execute("""CREATE TABLE fm.ingestion_runs(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id text NOT NULL,
        partition text NOT NULL CHECK(partition ~ '^[A-Za-z0-9][A-Za-z0-9._=-]{0,127}$'),
        requested_version text NOT NULL CHECK(requested_version ~ '^[A-Za-z0-9][A-Za-z0-9._=-]{0,127}$'),
        manifest_sha256 text NOT NULL,
        status text NOT NULL CHECK(status IN
            ('RUNNING','PUBLISHED','UNCHANGED','NOT_MODIFIED','NO_DATA','QUARANTINED','FAILED')),
        attempt integer NOT NULL CHECK(attempt>0), lease_token uuid, lease_until timestamptz,
        error_code text CHECK(error_code IN ('UNAVAILABLE','AUTH','TIMEOUT','RATE_LIMITED',
            'INVALID_SCHEMA','CONTENT_REJECTED','NOT_PERMITTED')),
        raw_artifact_id uuid REFERENCES fm.raw_source_artifacts(id),
        fetched_at timestamptz, etag text, last_modified text,
        started_at timestamptz NOT NULL, finished_at timestamptz CHECK(finished_at>=started_at),
        UNIQUE(source_id,partition,requested_version),
        FOREIGN KEY(source_id,manifest_sha256) REFERENCES fm.source_manifests(source_id,manifest_sha256),
        CHECK((status='RUNNING') = (lease_token IS NOT NULL AND lease_until IS NOT NULL AND finished_at IS NULL)),
        CHECK((status='FAILED') = (error_code IS NOT NULL)),
        CHECK(status NOT IN ('PUBLISHED','UNCHANGED','QUARANTINED') OR raw_artifact_id IS NOT NULL))""")
    op.execute("""CREATE INDEX ingestion_runs_partition_idx
        ON fm.ingestion_runs(source_id,partition,finished_at DESC)""")
    op.execute("""CREATE TABLE fm.source_partitions(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), run_id uuid NOT NULL UNIQUE REFERENCES fm.ingestion_runs(id),
        source_id text NOT NULL, partition text NOT NULL, data_version integer NOT NULL CHECK(data_version>0),
        raw_artifact_id uuid NOT NULL REFERENCES fm.raw_source_artifacts(id),
        available_at timestamptz NOT NULL, UNIQUE(source_id,partition,data_version))""")
    op.execute(f"""CREATE TABLE fm.source_record_revisions(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id text NOT NULL, natural_key text NOT NULL,
        revision integer NOT NULL CHECK(revision>0),
        content_sha256 text NOT NULL {_SHA.format(col="content_sha256")},
        partition_id uuid NOT NULL REFERENCES fm.source_partitions(id),
        effective_at timestamptz NOT NULL, source_published_at timestamptz, available_at timestamptz NOT NULL,
        record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
        UNIQUE(source_id,natural_key,revision))""")
    op.execute("""CREATE INDEX source_revision_asof_idx
        ON fm.source_record_revisions(source_id,available_at,natural_key,revision)""")
    op.execute("""CREATE FUNCTION fm.check_source_revision() RETURNS trigger LANGUAGE plpgsql
        SET search_path=pg_catalog AS $$
        DECLARE prev_revision integer; prev_available timestamptz; prev_sha text;
        BEGIN
          SELECT revision, available_at, content_sha256 INTO prev_revision, prev_available, prev_sha
            FROM fm.source_record_revisions WHERE source_id=NEW.source_id AND natural_key=NEW.natural_key
            ORDER BY revision DESC LIMIT 1;
          IF (NOT FOUND AND NEW.revision<>1) OR (FOUND AND (NEW.revision<>prev_revision+1
              OR NEW.available_at<prev_available OR NEW.content_sha256=prev_sha)) THEN
            RAISE EXCEPTION 'Source revision must be the next, monotonic and changed revision';
          END IF;
          RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER check_source_revision BEFORE INSERT ON fm.source_record_revisions
        FOR EACH ROW EXECUTE FUNCTION fm.check_source_revision()""")
    op.execute(f"""CREATE TABLE fm.source_quality_reports(
        run_id uuid PRIMARY KEY REFERENCES fm.ingestion_runs(id),
        outcome text NOT NULL CHECK(outcome IN ('PUBLISHABLE','NO_DATA','QUARANTINED')),
        reason text CHECK(reason IN ('SCHEMA_DRIFT','REJECT_THRESHOLD','NO_ACCEPTED_ROWS','UNPARSEABLE')),
        {_COUNTS}, drift text[] NOT NULL,
        missing_by_field jsonb NOT NULL CHECK(jsonb_typeof(missing_by_field)='object'),
        latest_effective_at timestamptz,
        freshness text NOT NULL CHECK(freshness IN ('FRESH','STALE','UNKNOWN')),
        created_at timestamptz NOT NULL,
        CHECK(inserted+revised+unchanged=accepted),
        CHECK((outcome='QUARANTINED') = (reason IS NOT NULL)))""")
    op.execute("""CREATE TABLE fm.source_quarantine(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), run_id uuid NOT NULL REFERENCES fm.ingestion_runs(id),
        row_number integer NOT NULL CHECK(row_number>0), reason text NOT NULL, natural_key text,
        raw_row text[] NOT NULL, UNIQUE(run_id,row_number))""")
    op.execute("""CREATE TABLE fm.source_events(
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, source_id text NOT NULL,
        partition_id uuid NOT NULL UNIQUE REFERENCES fm.source_partitions(id),
        kind text NOT NULL CHECK(kind='PARTITION_PUBLISHED'), created_at timestamptz NOT NULL,
        delivered_at timestamptz)""")
    op.execute(
        "CREATE INDEX source_events_pending_idx ON fm.source_events(id) WHERE delivered_at IS NULL"
    )
    op.execute("""CREATE FUNCTION fm.source_records_as_of(p_source text, p_as_of timestamptz)
        RETURNS TABLE(natural_key text, revision integer, effective_at timestamptz,
                      available_at timestamptz, record jsonb, partition_id uuid)
        LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
        SELECT DISTINCT ON (r.natural_key) r.natural_key, r.revision, r.effective_at, r.available_at,
               r.record, r.partition_id
          FROM fm.source_record_revisions r
         WHERE r.source_id=p_source AND r.available_at<=p_as_of
         ORDER BY r.natural_key, r.revision DESC $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.check_source_revision() FROM PUBLIC")
    op.execute("REVOKE ALL ON FUNCTION fm.source_records_as_of(text,timestamptz) FROM PUBLIC")
    tables = (
        "source_manifests", "raw_source_artifacts", "ingestion_runs", "source_partitions",
        "source_record_revisions", "source_quality_reports", "source_quarantine", "source_events",
    )  # fmt: skip
    for table in tables:
        op.execute(f"GRANT SELECT, INSERT ON fm.{table} TO farmmargin_ingest")
    op.execute("""GRANT UPDATE(status,attempt,lease_token,lease_until,error_code,raw_artifact_id,
        fetched_at,etag,last_modified,finished_at) ON fm.ingestion_runs TO farmmargin_ingest""")
    op.execute("GRANT UPDATE(delivered_at) ON fm.source_events TO farmmargin_ingest")
    for table in tables[:6]:
        if table != "raw_source_artifacts":
            op.execute(f"GRANT SELECT ON fm.{table} TO farmmargin_app")
    for role in ("farmmargin_app", "farmmargin_ingest"):
        op.execute(f"GRANT EXECUTE ON FUNCTION fm.source_records_as_of(text,timestamptz) TO {role}")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
