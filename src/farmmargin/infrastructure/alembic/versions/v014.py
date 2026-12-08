"""F03 need inputs: reviewed season input plans and farmer stock counts, append-only.

Four-eyes is enforced per person, not per membership: one user may hold several roles in a tenant
(farmer and agronomist reviewer, operator and reviewer), so a reviewer must be a different user.
The same gap is closed for the reference review log.
"""

from alembic import op

revision = "014_input_plans"
down_revision = "013_purchase_checks"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def _owner(table: str) -> str:
    return f"""EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id={table}.tenant_id
        AND o.farm_id={table}.farm_id AND o.membership_id={MEMBER})"""


REVIEWER = f"""EXISTS (SELECT FROM fm.memberships m WHERE m.tenant_id={TENANT}
    AND m.id={MEMBER} AND m.role='agronomist_reviewer')"""


def upgrade() -> None:
    op.execute(f"""CREATE TABLE fm.input_plan_revisions(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        season_id uuid NOT NULL,
        revision integer NOT NULL CHECK(revision>0),
        action text NOT NULL CHECK(action IN ('PROPOSE','APPROVE','REJECT')),
        reviews_revision integer CHECK(reviews_revision = revision - 1),
        document jsonb NOT NULL,
        document_sha256 text NOT NULL CHECK(document_sha256 {SHA}),
        reason text CHECK(length(reason) BETWEEN 1 AND 500),
        consent_id uuid NOT NULL,
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        recorded_at timestamptz NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,season_id,revision),
        UNIQUE(tenant_id,idempotency_key),
        CHECK((action='PROPOSE') = (reviews_revision IS NULL)),
        CHECK((action='REJECT') = (reason IS NOT NULL)),
        CHECK(document->>'season_id' = season_id::text),
        FOREIGN KEY(tenant_id,season_id,farm_id)
            REFERENCES fm.season_farms(tenant_id,season_id,farm_id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE FUNCTION fm.input_plan_revisions_guard() RETURNS trigger
        LANGUAGE plpgsql AS $$
        DECLARE proposal fm.input_plan_revisions;
        BEGIN
            IF TG_OP <> 'INSERT' THEN
                RAISE EXCEPTION 'fm.input_plan_revisions is append-only';
            END IF;
            IF NEW.revision <> coalesce((SELECT max(r.revision) FROM fm.input_plan_revisions r
                    WHERE r.tenant_id=NEW.tenant_id AND r.season_id=NEW.season_id), 0) + 1 THEN
                RAISE EXCEPTION 'input plan revision must be contiguous';
            END IF;
            IF NEW.action = 'PROPOSE' THEN
                IF NOT EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id=NEW.tenant_id
                        AND o.farm_id=NEW.farm_id AND o.membership_id=NEW.actor_membership_id) THEN
                    RAISE EXCEPTION 'only the farm owner proposes an input plan';
                END IF;
                RETURN NEW;
            END IF;
            SELECT * INTO proposal FROM fm.input_plan_revisions r WHERE r.tenant_id=NEW.tenant_id
                AND r.season_id=NEW.season_id AND r.revision=NEW.reviews_revision;
            IF proposal.action IS DISTINCT FROM 'PROPOSE' THEN
                RAISE EXCEPTION 'only the latest proposal can be reviewed';
            END IF;
            IF NOT EXISTS (SELECT FROM fm.memberships m WHERE m.tenant_id=NEW.tenant_id
                    AND m.id=NEW.actor_membership_id AND m.role='agronomist_reviewer') THEN
                RAISE EXCEPTION 'only an agronomist reviewer reviews an input plan';
            END IF;
            IF (SELECT user_id FROM fm.memberships WHERE tenant_id=NEW.tenant_id
                    AND id=NEW.actor_membership_id) = (SELECT user_id FROM fm.memberships
                    WHERE tenant_id=NEW.tenant_id AND id=proposal.actor_membership_id) THEN
                RAISE EXCEPTION 'a plan cannot be reviewed by the person who proposed it';
            END IF;
            IF NEW.document_sha256 <> proposal.document_sha256
                    OR NEW.document <> proposal.document
                    OR NEW.consent_id <> proposal.consent_id OR NEW.farm_id <> proposal.farm_id THEN
                RAISE EXCEPTION 'a review must carry the proposal unchanged';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER input_plan_revisions_guard BEFORE INSERT OR UPDATE OR DELETE
        ON fm.input_plan_revisions FOR EACH ROW EXECUTE FUNCTION fm.input_plan_revisions_guard()""")
    op.execute("""CREATE TRIGGER input_plan_revisions_no_truncate BEFORE TRUNCATE
        ON fm.input_plan_revisions FOR EACH STATEMENT
        EXECUTE FUNCTION fm.input_plan_revisions_guard()""")

    op.execute(f"""CREATE TABLE fm.stock_counts(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        product_id text NOT NULL CHECK(length(product_id) BETWEEN 1 AND 256),
        document jsonb NOT NULL,
        document_sha256 text NOT NULL CHECK(document_sha256 {SHA}),
        consent_id uuid NOT NULL,
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        counted_at timestamptz NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        CHECK(document->>'product_id' = product_id AND document->>'count_id' = id::text),
        FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE INDEX stock_counts_latest
        ON fm.stock_counts(tenant_id,farm_id,product_id,counted_at DESC)""")
    op.execute("""CREATE FUNCTION fm.stock_counts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'fm.stock_counts is append-only';
        END $$""")
    op.execute("""CREATE TRIGGER stock_counts_guard BEFORE UPDATE OR DELETE
        ON fm.stock_counts FOR EACH ROW EXECUTE FUNCTION fm.stock_counts_guard()""")
    op.execute("""CREATE TRIGGER stock_counts_no_truncate BEFORE TRUNCATE
        ON fm.stock_counts FOR EACH STATEMENT EXECUTE FUNCTION fm.stock_counts_guard()""")
    op.execute("""CREATE INDEX purchase_checks_since
        ON fm.purchase_checks(tenant_id,farm_id,created_at)""")

    # A reviewer sees a plan only while the farmer's consent to share area and crop is active;
    # consents are owner-only, so this narrow lookup runs as the schema owner.
    op.execute("""CREATE POLICY plan_consent_lookup ON fm.consents FOR SELECT
        TO farmmargin_owner USING (true)""")
    op.execute("""CREATE FUNCTION fm.plan_consent_active(p_tenant uuid, p_consent uuid,
        p_farm uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path=pg_catalog AS $$ SELECT EXISTS (SELECT FROM fm.consents c
        WHERE c.tenant_id=p_tenant AND c.id=p_consent AND c.farm_id=p_farm AND c.version=1
        AND c.purpose IN ('farm_records','margin_analysis') AND c.revoked_at IS NULL
        AND c.expires_at>clock_timestamp() AND c.fields @> ARRAY['area','crop']) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.plan_consent_active(uuid,uuid,uuid) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.plan_consent_active(uuid,uuid,uuid) TO farmmargin_app")
    shared = """fm.plan_consent_active(input_plan_revisions.tenant_id,
        input_plan_revisions.consent_id, input_plan_revisions.farm_id)"""
    for table, read in (
        (
            "input_plan_revisions",
            f"({_owner('input_plan_revisions')} OR ({REVIEWER} AND {shared}))",
        ),
        ("stock_counts", _owner("stock_counts")),
    ):
        op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY tenant_scope ON fm.{table} TO farmmargin_app
            USING (tenant_id={TENANT})
            WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
        op.execute(f"""CREATE POLICY visible ON fm.{table} AS RESTRICTIVE TO farmmargin_app
            USING ({read}) WITH CHECK ({read})""")
        op.execute(f"GRANT SELECT, INSERT ON fm.{table} TO farmmargin_app")

    # Reference review: the approver must be a different person, not just another membership.
    op.execute("""CREATE FUNCTION fm.reference_revisions_same_person() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.action IN ('APPROVE','PUBLISH') AND (SELECT m.user_id FROM fm.memberships m
                    WHERE m.tenant_id=NEW.tenant_id AND m.id=NEW.actor_membership_id) =
                    (SELECT m.user_id FROM fm.reference_revisions r JOIN fm.memberships m
                        ON m.tenant_id=r.tenant_id AND m.id=r.actor_membership_id
                    WHERE r.tenant_id=NEW.tenant_id AND r.kind=NEW.kind
                        AND r.ref_key=NEW.ref_key AND r.revision=NEW.reviews_revision) THEN
                RAISE EXCEPTION 'a draft cannot be approved by the person who wrote it';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER reference_revisions_same_person BEFORE INSERT
        ON fm.reference_revisions FOR EACH ROW
        EXECUTE FUNCTION fm.reference_revisions_same_person()""")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
