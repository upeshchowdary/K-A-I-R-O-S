"""F11 reviewed scheme rule versions in the reference log, and farmer eligibility screenings.

Scheme rules reuse the append-only four-eyes reference log (kind SCHEME_RULE: DRAFT, PUBLISH,
WITHDRAW). A screening stores only the facts the selected rule reads, under the farmer's
`scheme_eligibility` consent; it is append-only and visible to the farm's owner only.
"""

from alembic import op

revision = "017_scheme_eligibility"
down_revision = "016_price_pool"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def upgrade() -> None:
    # v012 declared the kind and kind/action checks unnamed; replace every check naming a kind.
    op.execute("""DO $$ DECLARE c record; BEGIN
        FOR c IN SELECT conname FROM pg_constraint
            WHERE conrelid='fm.reference_revisions'::regclass AND contype='c'
            AND pg_get_constraintdef(oid) ~ '(CATALOG_PRODUCT|LABEL_RULE)' LOOP
            EXECUTE format('ALTER TABLE fm.reference_revisions DROP CONSTRAINT %I', c.conname);
        END LOOP; END $$""")
    op.execute("""ALTER TABLE fm.reference_revisions ADD CONSTRAINT reference_kind_action CHECK(
        (kind='CATALOG_PRODUCT' AND action IN ('DRAFT','APPROVE','RETIRE'))
        OR (kind IN ('LABEL_RULE','SCHEME_RULE') AND action IN ('DRAFT','PUBLISH','WITHDRAW')))""")

    op.execute(f"""CREATE TABLE fm.eligibility_checks(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        consent_id uuid NOT NULL,
        scheme_id text NOT NULL CHECK(scheme_id ~ '^[a-z0-9][a-z0-9-]{{1,63}}$'),
        created_at timestamptz NOT NULL,
        document jsonb NOT NULL,
        document_sha256 text NOT NULL CHECK(document_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        CHECK(document->>'check_id' = id::text AND document->>'scheme_id' = scheme_id),
        FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE FUNCTION fm.eligibility_checks_append_only() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'fm.eligibility_checks is append-only';
        END $$""")
    op.execute("""CREATE TRIGGER eligibility_checks_append_only BEFORE UPDATE OR DELETE
        ON fm.eligibility_checks FOR EACH ROW
        EXECUTE FUNCTION fm.eligibility_checks_append_only()""")
    op.execute("""CREATE TRIGGER eligibility_checks_no_truncate BEFORE TRUNCATE
        ON fm.eligibility_checks FOR EACH STATEMENT
        EXECUTE FUNCTION fm.eligibility_checks_append_only()""")
    owner = f"""EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id=eligibility_checks.tenant_id
        AND o.farm_id=eligibility_checks.farm_id AND o.membership_id={MEMBER})"""
    op.execute("ALTER TABLE fm.eligibility_checks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.eligibility_checks FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.eligibility_checks TO farmmargin_app
        USING (tenant_id={TENANT})
        WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
    op.execute(f"""CREATE POLICY visible ON fm.eligibility_checks AS RESTRICTIVE
        TO farmmargin_app USING ({owner}) WITH CHECK ({owner})""")
    op.execute("GRANT SELECT, INSERT ON fm.eligibility_checks TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
