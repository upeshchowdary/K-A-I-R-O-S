"""F03 farmer-recorded supplier quotes and frozen quote comparisons, append-only, owner-only."""

from alembic import op

revision = "015_quotes"
down_revision = "014_input_plans"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
COMMON = f"""document jsonb NOT NULL,
        document_sha256 text NOT NULL CHECK(document_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id)"""


def upgrade() -> None:
    op.execute(f"""CREATE TABLE fm.quotes(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        product_id text NOT NULL CHECK(length(product_id) BETWEEN 1 AND 256),
        supplier_id text NOT NULL CHECK(length(supplier_id) BETWEEN 1 AND 256),
        status text NOT NULL CHECK(status IN ('RESPONDED','NO_RESPONSE','WITHDRAWN')),
        received_at timestamptz NOT NULL,
        consent_id uuid NOT NULL,
        recorded_at timestamptz NOT NULL,
        {COMMON},
        UNIQUE(tenant_id,id,farm_id),
        CHECK(document->'quote'->>'quote_id' = id::text
            AND document->'quote'->>'product_id' = product_id
            AND document->'quote'->>'supplier_id' = supplier_id
            AND document->'quote'->>'status' = status))""")
    op.execute("""CREATE INDEX quotes_current
        ON fm.quotes(tenant_id,farm_id,product_id,received_at DESC)""")
    op.execute(f"""CREATE TABLE fm.quote_comparisons(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        anchor_quote_id uuid NOT NULL,
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL CHECK(expires_at > created_at),
        {COMMON},
        CHECK(document->>'comparison_id' = id::text
            AND document->>'anchor_quote_id' = anchor_quote_id::text),
        FOREIGN KEY(tenant_id,anchor_quote_id,farm_id)
            REFERENCES fm.quotes(tenant_id,id,farm_id))""")
    op.execute("""CREATE FUNCTION fm.quotes_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
        END $$""")
    for table in ("quotes", "quote_comparisons"):
        op.execute(f"""CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE
            ON fm.{table} FOR EACH ROW EXECUTE FUNCTION fm.quotes_append_only()""")
        op.execute(f"""CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE
            ON fm.{table} FOR EACH STATEMENT EXECUTE FUNCTION fm.quotes_append_only()""")
        owner = f"""EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id={table}.tenant_id
            AND o.farm_id={table}.farm_id AND o.membership_id={MEMBER})"""
        op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY tenant_scope ON fm.{table} TO farmmargin_app
            USING (tenant_id={TENANT})
            WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
        op.execute(f"""CREATE POLICY visible ON fm.{table} AS RESTRICTIVE TO farmmargin_app
            USING ({owner}) WITH CHECK ({owner})""")
        op.execute(f"GRANT SELECT, INSERT ON fm.{table} TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
