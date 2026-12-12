"""P08 per-turn lease: `fm.turn_leases`, so two workers never run one orchestrator turn.

One row per (tenant, key) while a worker holds the turn. Acquire is one statement: insert, or take
over a row only when its lease has expired by the database clock or is already this holder's. The
holder token is random per acquire and never reused. A lease row holds no farmer data (a key, a
token and a time). `farmmargin_app` has SELECT, INSERT, UPDATE(holder, expires_at) and DELETE of its
own tenant's rows (RLS); DELETE needs the holder's token in the application, and expired rows are
swept by the retention pass. The lifetime is bounded (at most 15 minutes) so a crashed worker
cannot block a turn for long (FM050).
"""

from alembic import op

revision = "031_turn_leases"
down_revision = "030_turn_journal"

TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def upgrade() -> None:
    op.execute("""CREATE TABLE fm.turn_leases(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        key text NOT NULL CHECK(key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,254}$'),
        holder text NOT NULL CHECK(holder ~ '^[0-9a-f]{32}$'),
        acquired_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        expires_at timestamptz NOT NULL,
        PRIMARY KEY(tenant_id, key),
        CHECK(expires_at > acquired_at))""")
    op.execute("CREATE INDEX turn_leases_expiry ON fm.turn_leases(tenant_id, expires_at)")
    op.execute("""CREATE FUNCTION fm.turn_leases_guard() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            IF NEW.expires_at > clock_timestamp() + interval '15 minutes' THEN
                RAISE EXCEPTION 'A turn lease lasts at most 15 minutes' USING ERRCODE = 'FM050';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER turn_leases_guard BEFORE INSERT OR UPDATE ON fm.turn_leases
        FOR EACH ROW EXECUTE FUNCTION fm.turn_leases_guard()""")
    op.execute("ALTER TABLE fm.turn_leases ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.turn_leases FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.turn_leases TO farmmargin_app
        USING (tenant_id={TENANT}) WITH CHECK (tenant_id={TENANT})""")
    op.execute(
        "GRANT SELECT, INSERT, DELETE, UPDATE(holder, acquired_at, expires_at)"
        " ON fm.turn_leases TO farmmargin_app"
    )


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
