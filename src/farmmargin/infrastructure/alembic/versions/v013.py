"""F03 purchase checks: append-only results, owner-only, never an order."""

from alembic import op

revision = "013_purchase_checks"
down_revision = "012_reference_review"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
RESULTS = (
    "'BLOCKED_RESTRICTION','UNKNOWN_IDENTITY','INSUFFICIENT_EVIDENCE','REVIEW_REQUIRED',"
    "'PRICE_ALERT','POTENTIALLY_DUPLICATE','PASS_CHECKS'"
)


def upgrade() -> None:
    # A check must name a season of the same farm.
    op.execute("ALTER TABLE fm.season_farms ADD UNIQUE(tenant_id,season_id,farm_id)")
    op.execute(f"""CREATE TABLE fm.purchase_checks(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        season_id uuid NOT NULL,
        consent_id uuid NOT NULL,
        request jsonb NOT NULL,
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        outcome jsonb NOT NULL,
        outcome_sha256 text NOT NULL CHECK(outcome_sha256 {SHA}),
        primary_result text NOT NULL CHECK(primary_result IN ({RESULTS})),
        approvable boolean NOT NULL,
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL CHECK(expires_at >= created_at),
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        CHECK(outcome->'decision'->>'primary' = primary_result),
        CHECK((outcome->'decision'->>'approvable')::boolean = approvable),
        CHECK(NOT approvable OR primary_result NOT IN
            ('BLOCKED_RESTRICTION','UNKNOWN_IDENTITY','INSUFFICIENT_EVIDENCE')),
        FOREIGN KEY(tenant_id,season_id,farm_id)
            REFERENCES fm.season_farms(tenant_id,season_id,farm_id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE FUNCTION fm.purchase_checks_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'fm.purchase_checks is append-only';
        END $$""")
    op.execute("""CREATE TRIGGER purchase_checks_guard BEFORE UPDATE OR DELETE
        ON fm.purchase_checks FOR EACH ROW EXECUTE FUNCTION fm.purchase_checks_guard()""")
    op.execute("""CREATE TRIGGER purchase_checks_no_truncate BEFORE TRUNCATE
        ON fm.purchase_checks FOR EACH STATEMENT EXECUTE FUNCTION fm.purchase_checks_guard()""")
    op.execute("ALTER TABLE fm.purchase_checks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.purchase_checks FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.purchase_checks TO farmmargin_app
        USING (tenant_id={TENANT}) WITH CHECK (tenant_id={TENANT})""")
    owner = f"""EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id=purchase_checks.tenant_id
        AND o.farm_id=purchase_checks.farm_id AND o.membership_id={MEMBER})"""
    op.execute(f"""CREATE POLICY owner_only ON fm.purchase_checks AS RESTRICTIVE
        TO farmmargin_app USING ({owner})
        WITH CHECK ({owner} AND actor_membership_id={MEMBER})""")
    op.execute("GRANT SELECT, INSERT ON fm.purchase_checks TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
