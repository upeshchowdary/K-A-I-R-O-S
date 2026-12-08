"""F10 action previews: immutable, hashed, owner-only; state changes are appended events.

A preview row is never updated. It must come from an approvable purchase check of the same farm,
before that check expires, and it expires with the check. The only event so far is CANCELLED, and
only before expiry; one event per sequence number, so two concurrent transitions cannot both win.
Nothing here orders, pays or sends anything.
"""

from alembic import op

revision = "018_action_previews"
down_revision = "017_scheme_eligibility"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def _append_only(table: str) -> None:
    op.execute(f"""CREATE FUNCTION fm.{table}_append_only() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'fm.{table} is append-only';
        END $$""")
    op.execute(f"""CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE
        ON fm.{table} FOR EACH ROW EXECUTE FUNCTION fm.{table}_append_only()""")
    op.execute(f"""CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE
        ON fm.{table} FOR EACH STATEMENT EXECUTE FUNCTION fm.{table}_append_only()""")


def _owner_only(table: str) -> None:
    owner = f"""EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id={table}.tenant_id
        AND o.farm_id={table}.farm_id AND o.membership_id={MEMBER})"""
    op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.{table} TO farmmargin_app
        USING (tenant_id={TENANT})
        WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
    op.execute(f"""CREATE POLICY owner_only ON fm.{table} AS RESTRICTIVE
        TO farmmargin_app USING ({owner}) WITH CHECK ({owner})""")
    op.execute(f"GRANT SELECT, INSERT ON fm.{table} TO farmmargin_app")


def upgrade() -> None:
    op.execute("ALTER TABLE fm.purchase_checks ADD UNIQUE(tenant_id,id,farm_id)")
    op.execute(f"""CREATE TABLE fm.actions(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        action_type text NOT NULL CHECK(action_type IN ('SUBMIT_APPROVED_ORDER')),
        source_check_id uuid NOT NULL,
        preview jsonb NOT NULL,
        preview_sha256 text NOT NULL CHECK(preview_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL CHECK(expires_at > created_at),
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,id,farm_id),
        UNIQUE(tenant_id,idempotency_key),
        UNIQUE(tenant_id,source_check_id),
        CHECK(preview->>'action_id' = id::text AND preview->>'action_type' = action_type
            AND preview->>'farm_id' = farm_id::text AND preview->>'submittable' = 'false'
            AND preview->'evidence'->>'purchase_check_id' = source_check_id::text),
        FOREIGN KEY(tenant_id,source_check_id,farm_id)
            REFERENCES fm.purchase_checks(tenant_id,id,farm_id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE FUNCTION fm.actions_from_approvable_check() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF NOT EXISTS (SELECT FROM fm.purchase_checks c WHERE c.tenant_id=NEW.tenant_id
                    AND c.id=NEW.source_check_id AND c.approvable
                    AND c.expires_at=NEW.expires_at AND NEW.created_at < c.expires_at) THEN
                RAISE EXCEPTION 'A preview needs an approvable, unexpired check';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER actions_from_approvable_check BEFORE INSERT ON fm.actions
        FOR EACH ROW EXECUTE FUNCTION fm.actions_from_approvable_check()""")
    _append_only("actions")
    _owner_only("actions")

    op.execute("""CREATE TABLE fm.action_events(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        action_id uuid NOT NULL,
        farm_id uuid NOT NULL,
        seq integer NOT NULL CHECK(seq >= 1),
        state text NOT NULL CHECK(state IN ('CANCELLED')),
        at timestamptz NOT NULL,
        actor_membership_id uuid NOT NULL,
        PRIMARY KEY(tenant_id,action_id,seq),
        FOREIGN KEY(tenant_id,action_id,farm_id) REFERENCES fm.actions(tenant_id,id,farm_id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE FUNCTION fm.action_events_legal() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            -- CANCELLED is terminal and only reachable from an unexpired PREVIEWED action.
            IF NEW.seq <> 1 OR NOT EXISTS (SELECT FROM fm.actions a WHERE a.tenant_id=NEW.tenant_id
                    AND a.id=NEW.action_id AND NEW.at < a.expires_at) THEN
                RAISE EXCEPTION 'Illegal action state change';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER action_events_legal BEFORE INSERT ON fm.action_events
        FOR EACH ROW EXECUTE FUNCTION fm.action_events_legal()""")
    _append_only("action_events")
    _owner_only("action_events")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
