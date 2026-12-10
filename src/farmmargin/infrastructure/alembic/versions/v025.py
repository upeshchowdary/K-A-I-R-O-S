"""P08 session checkpoints: `fm.agent_checkpoints`, encrypted at rest, tenant-scoped, 24 h retention.

- A row is one signed checkpoint of one thread (`seq`, `saved_at`, `mac` as produced by the graph
  state module) with its payload sealed by the application (AES-256-GCM: `key_id`, `nonce`,
  `ciphertext`). The database never sees the payload in clear text.
- Replay protection lives here: `fm.agent_checkpoint_heads` keeps the highest `seq` and latest
  `saved_at` ever stored per (tenant, thread). The insert trigger moves it forward under a row
  lock or refuses (SQLSTATE FM001), so an older or repeated save can never land, concurrent saves
  of one seq cannot both win, and a purged or erased thread cannot be resurrected from a captured
  checkpoint while that checkpoint could still be resumed. The head holds no payload and is
  dropped by `fm.agent_checkpoint_heads_purge()` once `last_saved_at` is older than 24 h. The
  application role has no grant on it; only the definer functions touch it.
- A row never changes (no UPDATE grant, trigger refuses). DELETE exists for two paths only: rows
  past `expires_at`, and one thread named by the transaction-local setting
  `fm.checkpoint_erase` (right to erasure). `expires_at` must be `saved_at` + 24 h.
"""

from alembic import op

revision = "025_agent_checkpoints"
down_revision = "024_scenario_runs"

TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
MAX_CIPHERTEXT = 65_536 + 16  # MAX_PAYLOAD_BYTES plus the GCM tag


def upgrade() -> None:
    op.execute("""CREATE TABLE fm.agent_checkpoint_heads(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        thread_id text NOT NULL CHECK(thread_id ~ '^th-[0-9a-f]{40}$'),
        last_seq bigint NOT NULL CHECK(last_seq >= 0),
        last_saved_at timestamptz NOT NULL,
        PRIMARY KEY(tenant_id,thread_id))""")
    op.execute("ALTER TABLE fm.agent_checkpoint_heads ENABLE ROW LEVEL SECURITY")
    # No policy and no grant for farmmargin_app: only the definer functions below read or write it.

    op.execute(f"""CREATE TABLE fm.agent_checkpoints(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        thread_id text NOT NULL CHECK(thread_id ~ '^th-[0-9a-f]{{40}}$'),
        seq bigint NOT NULL CHECK(seq >= 0),
        saved_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        mac text NOT NULL CHECK(mac ~ '^[0-9a-f]{{64}}$'),
        key_id text NOT NULL CHECK(key_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{{0,31}}$'),
        nonce bytea NOT NULL CHECK(octet_length(nonce) = 12),
        ciphertext bytea NOT NULL CHECK(octet_length(ciphertext) BETWEEN 17 AND {MAX_CIPHERTEXT}),
        PRIMARY KEY(tenant_id,thread_id,seq),
        CHECK(expires_at = saved_at + interval '24 hours'))""")
    op.execute(
        "CREATE INDEX agent_checkpoints_expiry ON fm.agent_checkpoints(tenant_id,expires_at)"
    )

    op.execute("""CREATE FUNCTION fm.agent_checkpoint_head() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
        BEGIN
            IF NEW.saved_at > pg_catalog.clock_timestamp() + interval '5 minutes' THEN
                RAISE EXCEPTION 'An agent checkpoint cannot be dated in the future'
                    USING ERRCODE = 'FM003';
            END IF;
            INSERT INTO fm.agent_checkpoint_heads AS h(tenant_id,thread_id,last_seq,last_saved_at)
            VALUES (NEW.tenant_id,NEW.thread_id,NEW.seq,NEW.saved_at)
            ON CONFLICT (tenant_id,thread_id) DO UPDATE
                SET last_seq=EXCLUDED.last_seq, last_saved_at=EXCLUDED.last_saved_at
                WHERE h.last_seq < EXCLUDED.last_seq AND h.last_saved_at <= EXCLUDED.last_saved_at;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'An agent checkpoint must be newer than the last one saved'
                    USING ERRCODE = 'FM001';
            END IF;
            RETURN NULL;
        END $$""")
    op.execute("""CREATE TRIGGER agent_checkpoints_head AFTER INSERT ON fm.agent_checkpoints
        FOR EACH ROW EXECUTE FUNCTION fm.agent_checkpoint_head()""")

    op.execute(f"""CREATE FUNCTION fm.agent_checkpoint_heads_purge() RETURNS integer
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
        DECLARE n integer;
        BEGIN
            DELETE FROM fm.agent_checkpoint_heads h WHERE h.tenant_id={TENANT}
                AND h.last_saved_at + interval '24 hours' <= pg_catalog.clock_timestamp();
            GET DIAGNOSTICS n = ROW_COUNT;
            RETURN n;
        END $$""")

    op.execute("""CREATE FUNCTION fm.agent_checkpoints_guard() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_OP = 'DELETE' THEN
                IF OLD.expires_at <= clock_timestamp()
                    OR coalesce(current_setting('fm.checkpoint_erase',true),'') = OLD.thread_id THEN
                    RETURN OLD;
                END IF;
                RAISE EXCEPTION 'A live agent checkpoint is deleted only by thread erasure'
                    USING ERRCODE = 'FM004';
            END IF;
            RAISE EXCEPTION 'Agent checkpoints are append-only' USING ERRCODE = 'FM005';
        END $$""")
    op.execute("""CREATE TRIGGER agent_checkpoints_delete BEFORE DELETE ON fm.agent_checkpoints
        FOR EACH ROW EXECUTE FUNCTION fm.agent_checkpoints_guard()""")
    op.execute("""CREATE TRIGGER agent_checkpoints_no_update BEFORE UPDATE OR TRUNCATE
        ON fm.agent_checkpoints FOR EACH STATEMENT EXECUTE FUNCTION fm.agent_checkpoints_guard()""")

    for fn in ("agent_checkpoint_head()", "agent_checkpoint_heads_purge()"):
        op.execute(f"REVOKE ALL ON FUNCTION fm.{fn} FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.agent_checkpoint_heads_purge() TO farmmargin_app")

    op.execute("ALTER TABLE fm.agent_checkpoints ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.agent_checkpoints FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.agent_checkpoints TO farmmargin_app
        USING (tenant_id={TENANT}) WITH CHECK (tenant_id={TENANT})""")
    op.execute("GRANT SELECT, INSERT, DELETE ON fm.agent_checkpoints TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
