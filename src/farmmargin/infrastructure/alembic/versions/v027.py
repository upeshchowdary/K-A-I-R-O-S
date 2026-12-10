"""P08 durable single-use ledger for approval tokens: `fm.approval_consumed`.

The MCP approval verifier consumes two keys per approval (the token nonce, then the
tenant/action/preview-hash pair). `fm.consume_approval_key` is that atomic consume on the database:

- One row per consumed key. Typed columns only: `kind` (NONCE or ACTION), `key_hash` (SHA-256 of
  the nonce, or of the action key, as 64 hex characters; the nonce, the token and any preview
  content are never stored), `action_id` (only for ACTION), the key's `expires_at` and the
  database-clock `consumed_at`. `UNIQUE(tenant_id, key_hash)` is the primary key, so two workers
  racing on one key meet on one index entry: the second waits for the first's commit and then
  loses (`INSERT ... ON CONFLICT DO NOTHING` returns no row), or wins if the first rolled back.
- The tenant is `fm.tenant_id` from the session (column default, RLS `WITH CHECK`); no caller
  argument sets it. The function also takes the tenant embedded in the verifier's key and refuses
  (FM034) unless it equals the session tenant, so a key for another farm is never recorded.
- Append-only: `farmmargin_app` has SELECT and INSERT only. UPDATE and TRUNCATE are refused by
  trigger for every role (FM033).
- Retention: a row may leave only when its `expires_at` is older than the token lifetime cap
  (15 minutes) + clock skew (60 s) + a one-hour safety margin by the DATABASE clock. The DELETE
  trigger refuses any earlier deletion (FM032) for every role, and `fm.purge_approval_consumed`
  (SECURITY DEFINER, `search_path=pg_catalog`, tenant from the session) is the only route the
  application has to a delete, so a purge can never free a nonce of a token that could still be
  accepted. A row cannot be stored with `expires_at` already past that window or further than it
  in the future (FM031).
"""

from alembic import op

revision = "027_approval_nonces"
down_revision = "026_farm_preferences"

TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
ID = "'^[A-Za-z0-9_.:-]{1,64}$'"  # the MCP registry's ID_RE, which the verifier checks
KINDS = ("NONCE", "ACTION")
# Pinned to the verifier's MAX_LIFETIME_S and MAX_SKEW_S by a unit test.
LIFETIME_CAP_S = 15 * 60
SKEW_S = 60
MARGIN_S = 60 * 60
RETENTION_S = LIFETIME_CAP_S + SKEW_S + MARGIN_S


def upgrade() -> None:
    op.execute(f"""CREATE FUNCTION fm.approval_retention() RETURNS interval
        LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
        SELECT make_interval(secs => {RETENTION_S}) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.approval_retention() FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.approval_retention() TO farmmargin_app")

    op.execute(f"""CREATE TABLE fm.approval_consumed(
        tenant_id uuid NOT NULL DEFAULT {TENANT} REFERENCES fm.tenants(id),
        key_hash text NOT NULL CHECK(key_hash ~ '^[0-9a-f]{{64}}$'),
        kind text NOT NULL CHECK(kind IN ({",".join(f"'{k}'" for k in KINDS)})),
        action_id text CHECK(action_id ~ {ID}),
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY(tenant_id,key_hash),
        CONSTRAINT action_shape CHECK((kind='ACTION') = (action_id IS NOT NULL)))""")
    op.execute(
        "CREATE INDEX approval_consumed_expiry ON fm.approval_consumed(tenant_id,expires_at)"
    )

    op.execute("""CREATE FUNCTION fm.approval_consumed_insert() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            IF NEW.expires_at < clock_timestamp() - fm.approval_retention()
                OR NEW.expires_at > clock_timestamp() + fm.approval_retention() THEN
                RAISE EXCEPTION 'A consumed approval key must expire inside the retention window'
                    USING ERRCODE = 'FM031';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER approval_consumed_insert BEFORE INSERT
        ON fm.approval_consumed FOR EACH ROW EXECUTE FUNCTION fm.approval_consumed_insert()""")

    op.execute("""CREATE FUNCTION fm.approval_consumed_delete() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            IF OLD.expires_at < clock_timestamp() - fm.approval_retention() THEN
                RETURN OLD;
            END IF;
            RAISE EXCEPTION 'A consumed approval key is kept until its retention has passed'
                USING ERRCODE = 'FM032';
        END $$""")
    op.execute("""CREATE TRIGGER approval_consumed_delete BEFORE DELETE
        ON fm.approval_consumed FOR EACH ROW EXECUTE FUNCTION fm.approval_consumed_delete()""")

    op.execute("""CREATE FUNCTION fm.approval_consumed_immutable() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Consumed approval keys are append-only'
                USING ERRCODE = 'FM033';
        END $$""")
    op.execute("""CREATE TRIGGER approval_consumed_no_change BEFORE UPDATE OR TRUNCATE
        ON fm.approval_consumed FOR EACH STATEMENT
        EXECUTE FUNCTION fm.approval_consumed_immutable()""")

    # SECURITY INVOKER: it runs as the application role, so RLS and the grants apply as written.
    op.execute(f"""CREATE FUNCTION fm.consume_approval_key(
            p_key_tenant uuid, p_kind text, p_key_hash text, p_action_id text,
            p_expires_at timestamptz) RETURNS boolean
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        DECLARE
            t uuid := {TENANT};
            n integer;
        BEGIN
            IF t IS NULL OR p_key_tenant IS DISTINCT FROM t THEN
                RAISE EXCEPTION 'An approval key is consumed only inside its own tenant scope'
                    USING ERRCODE = 'FM034';
            END IF;
            INSERT INTO fm.approval_consumed(kind,key_hash,action_id,expires_at)
                VALUES (p_kind, p_key_hash, p_action_id, p_expires_at)
                ON CONFLICT (tenant_id,key_hash) DO NOTHING;
            GET DIAGNOSTICS n = ROW_COUNT;
            RETURN n = 1;
        END $$""")
    op.execute(
        "REVOKE ALL ON FUNCTION fm.consume_approval_key(uuid,text,text,text,timestamptz) "
        "FROM PUBLIC"
    )
    op.execute(
        "GRANT EXECUTE ON FUNCTION fm.consume_approval_key(uuid,text,text,text,timestamptz) "
        "TO farmmargin_app"
    )

    # The only delete route: tenant from the session, expired rows only (the trigger re-checks).
    op.execute(f"""CREATE FUNCTION fm.purge_approval_consumed(p_limit integer DEFAULT 10000)
        RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
        DECLARE
            t uuid := {TENANT};
            n integer;
        BEGIN
            IF t IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100000 THEN
                RAISE EXCEPTION 'A purge needs a tenant scope and a limit of 1 to 100000'
                    USING ERRCODE = 'FM035';
            END IF;
            DELETE FROM fm.approval_consumed d
            WHERE d.tenant_id = t AND d.key_hash IN (
                SELECT c.key_hash FROM fm.approval_consumed c
                WHERE c.tenant_id = t
                    AND c.expires_at < clock_timestamp() - fm.approval_retention()
                ORDER BY c.expires_at LIMIT p_limit);
            GET DIAGNOSTICS n = ROW_COUNT;
            RETURN n;
        END $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.purge_approval_consumed(integer) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.purge_approval_consumed(integer) TO farmmargin_app")

    op.execute("ALTER TABLE fm.approval_consumed ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.approval_consumed FORCE ROW LEVEL SECURITY")
    # The definer function runs as the schema owner, which FORCE subjects to RLS as well.
    op.execute(f"""CREATE POLICY purge_scope ON fm.approval_consumed TO farmmargin_owner
        USING (tenant_id={TENANT}) WITH CHECK (tenant_id={TENANT})""")
    op.execute(f"""CREATE POLICY tenant_read ON fm.approval_consumed FOR SELECT
        TO farmmargin_app USING (tenant_id={TENANT})""")
    op.execute(f"""CREATE POLICY tenant_insert ON fm.approval_consumed FOR INSERT
        TO farmmargin_app WITH CHECK (tenant_id={TENANT})""")
    op.execute("GRANT SELECT, INSERT ON fm.approval_consumed TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
