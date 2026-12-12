"""P08 reviewed-evidence storage: documents, chunks (full-text), reviews and the current catalog.

Storage for the retrieval core (`intelligence.context.retrieval`). The core re-checks every rule
on what a searcher returns, so this schema is the second lock, not the only one.

- `fm.knowledge_documents`: one immutable row per (doc_id, version), loaded PENDING-only: it
  carries no review field at all. Visibility PUBLIC has no tenant, TENANT has one (CHECK). Tags
  (lower-case crops, stages, states, or the wildcard `*`), rights, authority, effective and expiry
  dates live here. The version is SEALED: it states `chunk_count` and `content_sha256` (the hash of
  its chunk hashes in ordinal order). A chunk with an ordinal at or past the count is refused
  (FM033), so text cannot be added to a version later. UPDATE, DELETE and TRUNCATE are refused for
  every role (FM030). All versions of one doc_id keep one visibility and tenant (FM031).
- `fm.knowledge_chunks`: immutable chunk text with a stored `simple` full-text vector (no stemmer
  or stop words, so Telugu, Hindi and English are tokenized alike; recall for the Indian
  languages is a measured item, not a claim). The text hash is CHECKed against the text itself.
  Numeric facts are JSON strings only: a JSON number is read by drivers as a binary float, so the
  column refuses one (the exact Decimal rule).
- `fm.knowledge_reviews`: the human review of one sealed version, owner-only and immutable. It is
  accepted only when the stored chunks are complete and hash to the sealed value (FM033), so a
  review always covers exactly the text that is served. REJECTED is a record too.
- `fm.knowledge_current`: the catalog pointer, doc_id to its one current version. Only a version
  with a REVIEWED record, not expired by the IST date, can be pointed to, and only forward (FM032).
  The owner moves it; a withdrawn document has its pointer deleted.
- Row-level security: `farmmargin_app` reads PUBLIC rows and its own tenant's rows and writes
  nothing. `farmmargin_ingest` may insert PUBLIC documents and chunks, and nothing else: it can
  neither review its own text nor publish it. Reviews and the pointer are the schema owner's, i.e.
  a human-approved step. Chunk, review and pointer visibility follow the document through RLS.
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
DECISIONS = ("REVIEWED", "REJECTED")
LANGUAGES = ("te", "hi", "en")


def _in(values: tuple[str, ...]) -> str:
    return ",".join(f"'{v}'" for v in values)


def upgrade() -> None:
    op.execute(f"""CREATE FUNCTION fm.knowledge_tags_ok(p text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
        SELECT p IS NOT NULL AND array_ndims(p) = 1 AND cardinality(p) BETWEEN 1 AND 64
            AND NOT EXISTS (SELECT FROM unnest(p) AS u WHERE u IS NULL OR u <> lower(u) OR (u !~ {ID} AND u <> '*'))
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
        chunk_count smallint NOT NULL CHECK(chunk_count BETWEEN 1 AND 500),
        content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{{64}}$'),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY(doc_id, version),
        CONSTRAINT scope CHECK((visibility = 'PUBLIC') = (tenant_id IS NULL)),
        CONSTRAINT window_ok CHECK(expires_on IS NULL OR expires_on > effective_from))""")

    op.execute(f"""CREATE TABLE fm.knowledge_chunks(
        chunk_id text PRIMARY KEY CHECK(chunk_id ~ {ID}),
        doc_id text NOT NULL,
        version integer NOT NULL,
        ordinal integer NOT NULL CHECK(ordinal >= 0),
        language text NOT NULL CHECK(language IN ({_in(LANGUAGES)})),
        body text NOT NULL CHECK(length(body) BETWEEN 1 AND 20000),
        body_sha256 text NOT NULL
            CHECK(body_sha256 = encode(sha256(convert_to(body, 'UTF8')), 'hex')),
        tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', body)) STORED,
        page text CHECK(length(page) <= 40),
        section text CHECK(length(section) <= 200),
        applicability text NOT NULL CHECK(length(applicability) BETWEEN 1 AND 500),
        condition_group_id text CHECK(condition_group_id ~ {ID}),
        condition_group_size smallint CHECK(condition_group_size BETWEEN 2 AND 6),
        numeric_facts jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(numeric_facts) = 'array'
            AND NOT jsonb_path_exists(numeric_facts, '$[*] ? (!exists(@.name) || !exists(@.value))')
            AND NOT jsonb_path_exists(numeric_facts, '$[*] ? (@.value.type() != "string")')),
        UNIQUE(doc_id, version, ordinal),
        FOREIGN KEY(doc_id, version) REFERENCES fm.knowledge_documents(doc_id, version),
        CONSTRAINT group_pair CHECK((condition_group_id IS NULL) = (condition_group_size IS NULL)))""")
    op.execute("CREATE INDEX knowledge_chunks_tsv ON fm.knowledge_chunks USING gin(tsv)")
    op.execute("CREATE INDEX knowledge_chunks_doc ON fm.knowledge_chunks(doc_id, version)")
    op.execute("""CREATE INDEX knowledge_chunks_group
        ON fm.knowledge_chunks(doc_id, version, condition_group_id)
        WHERE condition_group_id IS NOT NULL""")

    op.execute(f"""CREATE TABLE fm.knowledge_reviews(
        doc_id text NOT NULL,
        version integer NOT NULL,
        decision text NOT NULL CHECK(decision IN ({_in(DECISIONS)})),
        reviewed_by text NOT NULL CHECK(reviewed_by ~ {ID}),
        reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        content_sha256 text NOT NULL,
        PRIMARY KEY(doc_id, version),
        FOREIGN KEY(doc_id, version) REFERENCES fm.knowledge_documents(doc_id, version))""")

    op.execute("""CREATE TABLE fm.knowledge_current(
        doc_id text PRIMARY KEY,
        version integer NOT NULL,
        set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        FOREIGN KEY(doc_id, version) REFERENCES fm.knowledge_documents(doc_id, version))""")

    op.execute("""CREATE FUNCTION fm.knowledge_immutable() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Knowledge documents, chunks and reviews are append-only; add a version'
                USING ERRCODE = 'FM030';
        END $$""")
    for table in ("knowledge_documents", "knowledge_chunks", "knowledge_reviews"):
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

    # A sealed version takes exactly `chunk_count` chunks, ordinals 0..count-1 (UNIQUE per version).
    op.execute("""CREATE FUNCTION fm.knowledge_chunks_insert() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        DECLARE n smallint;
        BEGIN
            SELECT d.chunk_count INTO n FROM fm.knowledge_documents d
                WHERE d.doc_id = NEW.doc_id AND d.version = NEW.version;
            IF n IS NULL OR NEW.ordinal >= n THEN
                RAISE EXCEPTION 'A sealed version takes no chunk past its declared count'
                    USING ERRCODE = 'FM033';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER knowledge_chunks_insert BEFORE INSERT
        ON fm.knowledge_chunks FOR EACH ROW EXECUTE FUNCTION fm.knowledge_chunks_insert()""")

    # The seal as the database recomputes it: the hash of the chunk hashes in ordinal order.
    op.execute("""CREATE FUNCTION fm.knowledge_sealed(p_doc text, p_version integer)
        RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
        SELECT coalesce((SELECT d.chunk_count = s.n AND d.content_sha256 = s.h
            FROM fm.knowledge_documents d, LATERAL (
                SELECT count(*) AS n, encode(sha256(convert_to(
                    coalesce(string_agg(c.body_sha256, E'\n' ORDER BY c.ordinal), ''), 'UTF8')),
                    'hex') AS h
                FROM fm.knowledge_chunks c
                WHERE c.doc_id = d.doc_id AND c.version = d.version) s
            WHERE d.doc_id = p_doc AND d.version = p_version), false) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.knowledge_sealed(text, integer) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.knowledge_sealed(text, integer) TO farmmargin_owner")

    # A review covers the text that is served: it is accepted only for a complete, hash-true version.
    op.execute("""CREATE FUNCTION fm.knowledge_reviews_insert() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        DECLARE sealed text;
        BEGIN
            SELECT d.content_sha256 INTO sealed FROM fm.knowledge_documents d
                WHERE d.doc_id = NEW.doc_id AND d.version = NEW.version;
            IF sealed IS NULL OR NEW.content_sha256 <> sealed
                OR NOT fm.knowledge_sealed(NEW.doc_id, NEW.version) THEN
                RAISE EXCEPTION 'A review needs the complete version it was made on'
                    USING ERRCODE = 'FM033';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER knowledge_reviews_insert BEFORE INSERT
        ON fm.knowledge_reviews FOR EACH ROW EXECUTE FUNCTION fm.knowledge_reviews_insert()""")

    # A pointer names only a reviewed, sealed, unexpired version, and only moves forward.
    op.execute("""CREATE FUNCTION fm.knowledge_current_guard() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        DECLARE doc fm.knowledge_documents%ROWTYPE;
        BEGIN
            SELECT * INTO doc FROM fm.knowledge_documents d
                WHERE d.doc_id = NEW.doc_id AND d.version = NEW.version;
            IF NOT FOUND
                OR NOT EXISTS (SELECT FROM fm.knowledge_reviews r
                    WHERE r.doc_id = NEW.doc_id AND r.version = NEW.version
                    AND r.decision = 'REVIEWED' AND r.content_sha256 = doc.content_sha256)
                OR NOT fm.knowledge_sealed(NEW.doc_id, NEW.version) THEN
                RAISE EXCEPTION 'Only a reviewed, sealed version can be current'
                    USING ERRCODE = 'FM032';
            END IF;
            IF doc.expires_on IS NOT NULL
                AND doc.expires_on <= (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date THEN
                RAISE EXCEPTION 'An expired version cannot be made current' USING ERRCODE = 'FM032';
            END IF;
            IF TG_OP = 'UPDATE' AND (NEW.version <= OLD.version OR NEW.doc_id <> OLD.doc_id) THEN
                RAISE EXCEPTION 'The current version only moves forward' USING ERRCODE = 'FM032';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER knowledge_current_guard BEFORE INSERT OR UPDATE
        ON fm.knowledge_current FOR EACH ROW EXECUTE FUNCTION fm.knowledge_current_guard()""")

    tables = ("knowledge_documents", "knowledge_chunks", "knowledge_reviews", "knowledge_current")
    for table in tables:
        op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY owner_all ON fm.{table} TO farmmargin_owner
            USING (true) WITH CHECK (true)""")
    seen = f"(d.visibility = 'PUBLIC' OR d.tenant_id = {TENANT})"
    op.execute(f"""CREATE POLICY read_scope ON fm.knowledge_documents FOR SELECT
        TO farmmargin_app, farmmargin_ingest
        USING (visibility = 'PUBLIC' OR tenant_id = {TENANT})""")
    for table in tables[1:]:
        op.execute(f"""CREATE POLICY read_scope ON fm.{table} FOR SELECT
            TO farmmargin_app, farmmargin_ingest USING (EXISTS (SELECT FROM fm.knowledge_documents d
            WHERE d.doc_id = {table}.doc_id AND d.version = {table}.version AND {seen}))""")
    # The ingest login loads PUBLIC material only, and never a review or a pointer.
    op.execute("""CREATE POLICY ingest_public ON fm.knowledge_documents FOR INSERT
        TO farmmargin_ingest WITH CHECK (visibility = 'PUBLIC')""")
    op.execute("""CREATE POLICY ingest_public ON fm.knowledge_chunks FOR INSERT
        TO farmmargin_ingest WITH CHECK (EXISTS (SELECT FROM fm.knowledge_documents d
        WHERE d.doc_id = knowledge_chunks.doc_id AND d.version = knowledge_chunks.version
        AND d.visibility = 'PUBLIC'))""")

    op.execute("GRANT SELECT ON " + ", ".join(f"fm.{t}" for t in tables) + " TO farmmargin_app")
    op.execute("GRANT SELECT ON " + ", ".join(f"fm.{t}" for t in tables) + " TO farmmargin_ingest")
    op.execute("GRANT INSERT ON fm.knowledge_documents, fm.knowledge_chunks TO farmmargin_ingest")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
