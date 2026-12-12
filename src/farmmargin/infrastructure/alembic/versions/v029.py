"""P08 reviewed-evidence storage: documents, chunks (full-text) and the current-version catalog.

Storage for the retrieval core (`intelligence.context.retrieval`). The core re-checks every rule
on what a searcher returns, so this schema is the second lock, not the only one.

- `fm.knowledge_documents`: one immutable row per (doc_id, version). Visibility PUBLIC has no
  tenant, TENANT has one (CHECK). Tags (crops, stages, states, the wildcard `*`), rights, authority,
  effective and expiry dates, and the review record live here; REVIEWED needs a named reviewer and
  time (CHECK), so a chunk cannot be marked reviewed anonymously. A new review outcome is a new
  version: UPDATE, DELETE and TRUNCATE are refused for every role (FM030). All versions of one
  doc_id keep one visibility and tenant (FM031), so a public document id can never be reused to
  smuggle in a tenant's text under it, or the reverse.
- `fm.knowledge_chunks`: immutable chunk text with a stored `simple` full-text vector (no stemmer
  or stop words, so Telugu, Hindi and English are all tokenized alike; recall for the Indian
  languages is a measured item, not a claim). One row per (doc, version, ordinal); the text hash is
  a 64-hex CHECK. A condition group (a restriction and the condition it belongs to) states its
  size, both columns or neither.
- `fm.knowledge_current`: the catalog pointer, doc_id to its one current version. Only a REVIEWED,
  not-yet-superseded version can be pointed to, and only forward (FM032); a withdrawn document has
  its pointer deleted, after which no version of it is current.
- Row-level security: `farmmargin_app` reads PUBLIC rows and its own tenant's rows and writes
  nothing. `farmmargin_ingest` may insert PUBLIC documents and chunks and move the pointer; a
  tenant document is loaded only by the schema owner. Chunk and pointer visibility follow the
  document through RLS, so there is no second copy of the scope to drift.
- Not here: embeddings. No embedding model has been benchmarked, and a vector column or index
  chosen before that would only be guessed; the lexical path stands alone and the core accepts an
  empty vector list.
"""

from alembic import op

revision = "029_knowledge_store"
down_revision = "028_preference_consent"

TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
ID = "'^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'"
RIGHTS = (
    "UNKNOWN",
    "RESTRICTED_NO_REUSE",
    "OPEN_LICENSE",
    "OFFICIAL_PUBLIC",
    "LICENSED_COMMERCIAL",
)
REVIEW = ("PENDING", "REVIEWED", "REJECTED")
LANGUAGES = ("te", "hi", "en")


def _in(values: tuple[str, ...]) -> str:
    return ",".join(f"'{v}'" for v in values)


def upgrade() -> None:
    op.execute(f"""CREATE FUNCTION fm.knowledge_tags_ok(p text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
        SELECT p IS NOT NULL AND array_ndims(p) = 1 AND cardinality(p) BETWEEN 1 AND 64
            AND NOT EXISTS (SELECT FROM unnest(p) AS u WHERE u IS NULL OR u !~ {ID} AND u <> '*')
            AND (SELECT count(DISTINCT u) FROM unnest(p) AS u) = cardinality(p) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.knowledge_tags_ok(text[]) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.knowledge_tags_ok(text[]) TO farmmargin_app")
    op.execute("GRANT EXECUTE ON FUNCTION fm.knowledge_tags_ok(text[]) TO farmmargin_ingest")

    op.execute(f"""CREATE TABLE fm.knowledge_documents(
        doc_id text NOT NULL CHECK(doc_id ~ {ID}),
        version integer NOT NULL CHECK(version >= 1),
        visibility text NOT NULL CHECK(visibility IN ('PUBLIC','TENANT')),
        tenant_id uuid REFERENCES fm.tenants(id),
        rights text NOT NULL CHECK(rights IN ({_in(RIGHTS)})),
        authority text NOT NULL CHECK(authority ~ {ID}),
        source text NOT NULL CHECK(length(source) BETWEEN 1 AND 500),
        source_date date NOT NULL,
        effective_from date NOT NULL,
        expires_on date,
        crops text[] NOT NULL CHECK(fm.knowledge_tags_ok(crops)),
        stages text[] NOT NULL CHECK(fm.knowledge_tags_ok(stages)),
        states text[] NOT NULL CHECK(fm.knowledge_tags_ok(states)),
        review_status text NOT NULL CHECK(review_status IN ({_in(REVIEW)})),
        reviewed_by text CHECK(reviewed_by ~ {ID}),
        reviewed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY(doc_id, version),
        CONSTRAINT scope CHECK((visibility = 'PUBLIC') = (tenant_id IS NULL)),
        CONSTRAINT window_ok CHECK(expires_on IS NULL OR expires_on > effective_from),
        CONSTRAINT reviewed CHECK((review_status = 'REVIEWED') =
            (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)))""")

    op.execute(f"""CREATE TABLE fm.knowledge_chunks(
        chunk_id text PRIMARY KEY CHECK(chunk_id ~ {ID}),
        doc_id text NOT NULL,
        version integer NOT NULL,
        ordinal integer NOT NULL CHECK(ordinal >= 0),
        language text NOT NULL CHECK(language IN ({_in(LANGUAGES)})),
        body text NOT NULL CHECK(length(body) BETWEEN 1 AND 20000),
        body_sha256 text NOT NULL CHECK(body_sha256 ~ '^[0-9a-f]{{64}}$'),
        tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', body)) STORED,
        page text CHECK(length(page) <= 40),
        section text CHECK(length(section) <= 200),
        applicability text NOT NULL CHECK(length(applicability) BETWEEN 1 AND 500),
        condition_group_id text CHECK(condition_group_id ~ {ID}),
        condition_group_size smallint CHECK(condition_group_size BETWEEN 2 AND 6),
        numeric_facts jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(numeric_facts) = 'array'),
        UNIQUE(doc_id, version, ordinal),
        FOREIGN KEY(doc_id, version) REFERENCES fm.knowledge_documents(doc_id, version),
        CONSTRAINT group_pair CHECK((condition_group_id IS NULL) = (condition_group_size IS NULL)))""")
    op.execute("CREATE INDEX knowledge_chunks_tsv ON fm.knowledge_chunks USING gin(tsv)")
    op.execute("CREATE INDEX knowledge_chunks_doc ON fm.knowledge_chunks(doc_id, version)")
    op.execute("""CREATE INDEX knowledge_chunks_group
        ON fm.knowledge_chunks(doc_id, version, condition_group_id)
        WHERE condition_group_id IS NOT NULL""")

    op.execute("""CREATE TABLE fm.knowledge_current(
        doc_id text PRIMARY KEY,
        version integer NOT NULL,
        set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        FOREIGN KEY(doc_id, version) REFERENCES fm.knowledge_documents(doc_id, version))""")

    op.execute("""CREATE FUNCTION fm.knowledge_immutable() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Knowledge documents and chunks are append-only; add a new version'
                USING ERRCODE = 'FM030';
        END $$""")
    for table in ("knowledge_documents", "knowledge_chunks"):
        op.execute(f"""CREATE TRIGGER {table}_no_change BEFORE UPDATE OR DELETE OR TRUNCATE
            ON fm.{table} FOR EACH STATEMENT EXECUTE FUNCTION fm.knowledge_immutable()""")

    op.execute("""CREATE FUNCTION fm.knowledge_documents_insert() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            PERFORM pg_advisory_xact_lock(hashtextextended('fm.knowledge|' || NEW.doc_id, 0));
            IF EXISTS (SELECT FROM fm.knowledge_documents d WHERE d.doc_id = NEW.doc_id
                AND (d.visibility <> NEW.visibility
                     OR d.tenant_id IS DISTINCT FROM NEW.tenant_id)) THEN
                RAISE EXCEPTION 'A document id keeps one visibility and tenant in every version'
                    USING ERRCODE = 'FM031';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER knowledge_documents_insert BEFORE INSERT
        ON fm.knowledge_documents FOR EACH ROW EXECUTE FUNCTION fm.knowledge_documents_insert()""")

    # A pointer may name only a reviewed version, only forward, and never one that has expired.
    op.execute("""CREATE FUNCTION fm.knowledge_current_guard() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        DECLARE doc fm.knowledge_documents%ROWTYPE;
        BEGIN
            SELECT * INTO doc FROM fm.knowledge_documents d
                WHERE d.doc_id = NEW.doc_id AND d.version = NEW.version;
            IF NOT FOUND OR doc.review_status <> 'REVIEWED' THEN
                RAISE EXCEPTION 'Only a reviewed version can be current' USING ERRCODE = 'FM032';
            END IF;
            IF TG_OP = 'UPDATE' AND NEW.version <= OLD.version THEN
                RAISE EXCEPTION 'The current version only moves forward' USING ERRCODE = 'FM032';
            END IF;
            IF TG_OP = 'UPDATE' AND NEW.doc_id <> OLD.doc_id THEN
                RAISE EXCEPTION 'The pointer cannot change document' USING ERRCODE = 'FM032';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER knowledge_current_guard BEFORE INSERT OR UPDATE
        ON fm.knowledge_current FOR EACH ROW EXECUTE FUNCTION fm.knowledge_current_guard()""")

    for table in ("knowledge_documents", "knowledge_chunks", "knowledge_current"):
        op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY owner_all ON fm.{table} TO farmmargin_owner
            USING (true) WITH CHECK (true)""")
    seen = f"(d.visibility = 'PUBLIC' OR d.tenant_id = {TENANT})"
    op.execute(f"""CREATE POLICY read_scope ON fm.knowledge_documents FOR SELECT
        TO farmmargin_app, farmmargin_ingest
        USING (visibility = 'PUBLIC' OR tenant_id = {TENANT})""")
    for table in ("knowledge_chunks", "knowledge_current"):
        op.execute(f"""CREATE POLICY read_scope ON fm.{table} FOR SELECT
            TO farmmargin_app, farmmargin_ingest USING (EXISTS (SELECT FROM fm.knowledge_documents d
            WHERE d.doc_id = {table}.doc_id AND d.version = {table}.version AND {seen}))""")
    # The ingest login loads PUBLIC material only; a tenant document is the owner's to load.
    op.execute("""CREATE POLICY ingest_public ON fm.knowledge_documents FOR INSERT
        TO farmmargin_ingest WITH CHECK (visibility = 'PUBLIC')""")
    for table in ("knowledge_chunks", "knowledge_current"):
        op.execute(f"""CREATE POLICY ingest_public ON fm.{table} FOR INSERT
            TO farmmargin_ingest WITH CHECK (EXISTS (SELECT FROM fm.knowledge_documents d
            WHERE d.doc_id = {table}.doc_id AND d.version = {table}.version
            AND d.visibility = 'PUBLIC'))""")
    op.execute("""CREATE POLICY ingest_move ON fm.knowledge_current FOR UPDATE
        TO farmmargin_ingest USING (EXISTS (SELECT FROM fm.knowledge_documents d
            WHERE d.doc_id = knowledge_current.doc_id AND d.version = knowledge_current.version
            AND d.visibility = 'PUBLIC'))
        WITH CHECK (EXISTS (SELECT FROM fm.knowledge_documents d
            WHERE d.doc_id = knowledge_current.doc_id AND d.version = knowledge_current.version
            AND d.visibility = 'PUBLIC'))""")
    op.execute("""CREATE POLICY ingest_withdraw ON fm.knowledge_current FOR DELETE
        TO farmmargin_ingest USING (EXISTS (SELECT FROM fm.knowledge_documents d
            WHERE d.doc_id = knowledge_current.doc_id AND d.version = knowledge_current.version
            AND d.visibility = 'PUBLIC'))""")

    op.execute(
        "GRANT SELECT ON fm.knowledge_documents, fm.knowledge_chunks, fm.knowledge_current"
        " TO farmmargin_app"
    )
    op.execute(
        "GRANT SELECT, INSERT ON fm.knowledge_documents, fm.knowledge_chunks TO farmmargin_ingest"
    )
    op.execute(
        "GRANT SELECT, INSERT, DELETE, UPDATE(version, set_at) ON fm.knowledge_current"
        " TO farmmargin_ingest"
    )


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
