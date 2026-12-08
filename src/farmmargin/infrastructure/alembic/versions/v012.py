"""F03 reference review log: catalog products and label rule versions, append-only, four-eyes."""

from alembic import op

revision = "012_reference_review"
down_revision = "011_farm_event_store"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def upgrade() -> None:
    op.execute(f"""CREATE TABLE fm.reference_revisions(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        kind text NOT NULL CHECK(kind IN ('CATALOG_PRODUCT','LABEL_RULE')),
        ref_key text NOT NULL CHECK(length(ref_key) BETWEEN 1 AND 256),
        revision integer NOT NULL CHECK(revision>0),
        action text NOT NULL CHECK(action IN ('DRAFT','APPROVE','RETIRE','PUBLISH','WITHDRAW')),
        reviews_revision integer CHECK(reviews_revision>0 AND reviews_revision<revision),
        document jsonb NOT NULL,
        document_sha256 text NOT NULL CHECK(document_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        recorded_at timestamptz NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,kind,ref_key,revision),
        UNIQUE(tenant_id,idempotency_key),
        CHECK((action='DRAFT') = (reviews_revision IS NULL)),
        CHECK(action IN ('DRAFT','APPROVE','RETIRE') OR kind='LABEL_RULE'),
        CHECK(action IN ('DRAFT','PUBLISH','WITHDRAW') OR kind='CATALOG_PRODUCT'),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE FUNCTION fm.reference_revisions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE reviewed fm.reference_revisions;
        BEGIN
            IF TG_OP <> 'INSERT' THEN
                RAISE EXCEPTION 'fm.reference_revisions is append-only';
            END IF;
            IF NEW.revision <> coalesce((SELECT max(r.revision) FROM fm.reference_revisions r
                    WHERE r.tenant_id=NEW.tenant_id AND r.kind=NEW.kind
                    AND r.ref_key=NEW.ref_key), 0) + 1 THEN
                RAISE EXCEPTION 'reference revision must be contiguous';
            END IF;
            IF NEW.action IN ('APPROVE','PUBLISH') THEN
                SELECT * INTO reviewed FROM fm.reference_revisions r
                    WHERE r.tenant_id=NEW.tenant_id AND r.kind=NEW.kind
                    AND r.ref_key=NEW.ref_key AND r.revision=NEW.reviews_revision;
                IF reviewed.action IS DISTINCT FROM 'DRAFT'
                        OR reviewed.revision <> NEW.revision - 1 THEN
                    RAISE EXCEPTION 'only the latest draft can be approved';
                END IF;
                IF reviewed.actor_membership_id = NEW.actor_membership_id THEN
                    RAISE EXCEPTION 'a draft cannot be approved by its author';
                END IF;
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER reference_revisions_guard BEFORE INSERT OR UPDATE OR DELETE
        ON fm.reference_revisions FOR EACH ROW EXECUTE FUNCTION fm.reference_revisions_guard()""")
    op.execute("""CREATE TRIGGER reference_revisions_no_truncate BEFORE TRUNCATE
        ON fm.reference_revisions FOR EACH STATEMENT
        EXECUTE FUNCTION fm.reference_revisions_guard()""")
    op.execute("ALTER TABLE fm.reference_revisions ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.reference_revisions FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.reference_revisions TO farmmargin_app
        USING (tenant_id={TENANT})
        WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
    op.execute("GRANT SELECT, INSERT ON fm.reference_revisions TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
