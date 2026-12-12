"""P08 durable turn journal: `fm.turn_journal`, the orchestrator's first-write-wins replay store.

One row is one journaled value of a turn (a model outcome, a tool result or the final outcome),
keyed by (tenant, key). The value is sealed (AES-256-GCM, done by the application: this table only
ever holds ciphertext) because it can echo a farmer's words and farm facts.

- First write wins: the key is the primary key and a second write of the same key changes nothing,
  so a replay after a crash reuses the stored model and tool results and the provider is not called
  twice. The table is append-only: UPDATE and TRUNCATE are refused for every role (FM040).
- Lifetime: a row lives 24 hours from `saved_at` (CHECK). DELETE is allowed only once it has
  expired (FM041), so a live journal row cannot be removed to force a repeated model or tool call.
  `saved_at` may not be more than 5 minutes ahead of the database clock (FM042).
- Row-level security by tenant for `farmmargin_app`, which has SELECT, INSERT and DELETE of its own
  rows only. The key is limited to the characters and length of the orchestrator's keys.
"""

from alembic import op

revision = "030_turn_journal"
down_revision = "029_knowledge_store"

TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
MAX_CIPHERTEXT = 262_144 + 16


def upgrade() -> None:
    op.execute(f"""CREATE TABLE fm.turn_journal(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        key text NOT NULL CHECK(key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{{0,254}}$'),
        saved_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        key_id text NOT NULL CHECK(key_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{{0,31}}$'),
        nonce bytea NOT NULL CHECK(octet_length(nonce) = 12),
        ciphertext bytea NOT NULL CHECK(octet_length(ciphertext) BETWEEN 17 AND {MAX_CIPHERTEXT}),
        PRIMARY KEY(tenant_id, key),
        CHECK(expires_at = saved_at + interval '24 hours'))""")
    op.execute("CREATE INDEX turn_journal_expiry ON fm.turn_journal(tenant_id, expires_at)")

    op.execute("""CREATE FUNCTION fm.turn_journal_guard() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            IF TG_OP = 'INSERT' THEN
                IF NEW.saved_at > clock_timestamp() + interval '5 minutes' THEN
                    RAISE EXCEPTION 'A journal row cannot be dated in the future'
                        USING ERRCODE = 'FM042';
                END IF;
                RETURN NEW;
            END IF;
            IF TG_OP = 'DELETE' THEN
                IF OLD.expires_at <= clock_timestamp() THEN
                    RETURN OLD;
                END IF;
                RAISE EXCEPTION 'A live journal row is not deleted' USING ERRCODE = 'FM041';
            END IF;
            RAISE EXCEPTION 'The turn journal is append-only' USING ERRCODE = 'FM040';
        END $$""")
    op.execute("""CREATE TRIGGER turn_journal_insert BEFORE INSERT ON fm.turn_journal
        FOR EACH ROW EXECUTE FUNCTION fm.turn_journal_guard()""")
    op.execute("""CREATE TRIGGER turn_journal_delete BEFORE DELETE ON fm.turn_journal
        FOR EACH ROW EXECUTE FUNCTION fm.turn_journal_guard()""")
    op.execute("""CREATE TRIGGER turn_journal_no_change BEFORE UPDATE OR TRUNCATE
        ON fm.turn_journal FOR EACH STATEMENT EXECUTE FUNCTION fm.turn_journal_guard()""")

    op.execute("ALTER TABLE fm.turn_journal ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.turn_journal FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.turn_journal TO farmmargin_app
        USING (tenant_id={TENANT}) WITH CHECK (tenant_id={TENANT})""")
    op.execute("GRANT SELECT, INSERT, DELETE ON fm.turn_journal TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
