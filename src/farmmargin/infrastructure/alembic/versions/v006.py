"""Purpose-bound synthetic artifact metadata, evidence and encrypted local payloads."""

from alembic import op

revision = "006_artifact_store"
down_revision = "005_durable_jobs"


def upgrade() -> None:
    op.execute("""ALTER TABLE fm.artifacts ADD member_id uuid, ADD consent_id uuid,
        ADD expires_at timestamptz, ADD FOREIGN KEY(tenant_id,member_id) REFERENCES fm.memberships(tenant_id,id),
        ADD FOREIGN KEY(tenant_id,consent_id) REFERENCES fm.consents(tenant_id,id)""")
    op.execute(
        "CREATE INDEX artifact_dedup_idx ON fm.artifacts(tenant_id,member_id,consent_id,sha256)"
    )
    op.execute("""ALTER TABLE fm.evidence ADD source_uri text, ADD version text,
        ADD effective_at timestamptz, ADD license_ref text, ADD review_ref text""")
    op.execute("""CREATE TABLE fm.artifact_content(
        tenant_id uuid NOT NULL,id uuid PRIMARY KEY,consent_id uuid NOT NULL,expires_at timestamptz NOT NULL,
        ciphertext bytea NOT NULL CHECK(octet_length(ciphertext) BETWEEN 1 AND 8192),
        FOREIGN KEY(tenant_id,id) REFERENCES fm.artifacts(tenant_id,id),
        FOREIGN KEY(tenant_id,consent_id) REFERENCES fm.consents(tenant_id,id))""")
    op.execute("CREATE INDEX artifact_content_expiry_idx ON fm.artifact_content(expires_at)")
    op.execute(
        "CREATE INDEX artifact_content_consent_idx ON fm.artifact_content(tenant_id,consent_id)"
    )
    op.execute("ALTER TABLE fm.artifact_content ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.artifact_content FORCE ROW LEVEL SECURITY")
    scope = """tenant_id=nullif(current_setting('fm.tenant_id',true),'')::uuid
        AND member_id=nullif(current_setting('fm.member_id',true),'')::uuid AND expires_at>clock_timestamp()
        AND EXISTS(SELECT FROM fm.consents c WHERE c.tenant_id=artifacts.tenant_id AND c.id=artifacts.consent_id
            AND c.membership_id=artifacts.member_id AND c.revoked_at IS NULL AND c.expires_at>=artifacts.expires_at
            AND c.version=1 AND c.purpose='margin_analysis' AND 'sales'=ANY(c.fields))"""
    op.execute("DROP POLICY tenant_scope ON fm.artifacts")
    op.execute(
        f"CREATE POLICY owner_artifact ON fm.artifacts TO farmmargin_app USING ({scope}) WITH CHECK ({scope})"
    )
    op.execute("DROP POLICY tenant_scope ON fm.evidence")
    op.execute("""CREATE POLICY owner_evidence ON fm.evidence TO farmmargin_app USING
        (EXISTS(SELECT FROM fm.artifacts a WHERE a.tenant_id=evidence.tenant_id AND a.id=evidence.artifact_id))""")
    op.execute("""CREATE POLICY owner_content ON fm.artifact_content TO farmmargin_app USING
        (EXISTS(SELECT FROM fm.artifacts a WHERE a.tenant_id=artifact_content.tenant_id AND a.id=artifact_content.id
         AND a.consent_id=artifact_content.consent_id AND a.expires_at=artifact_content.expires_at))""")
    op.execute("GRANT SELECT,INSERT ON fm.artifact_content TO farmmargin_app")
    op.execute(
        "CREATE POLICY maintenance_content ON fm.artifact_content TO farmmargin_owner USING(true)"
    )
    op.execute("""CREATE FUNCTION fm.erase_revoked_content() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
        SET search_path=pg_catalog AS $$ BEGIN DELETE FROM fm.artifact_content
        WHERE tenant_id=NEW.tenant_id AND consent_id=NEW.id; RETURN NEW; END $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.erase_revoked_content() FROM PUBLIC")
    op.execute("""CREATE TRIGGER erase_revoked_content AFTER UPDATE OF revoked_at ON fm.consents FOR EACH ROW
        WHEN (NEW.revoked_at IS NOT NULL) EXECUTE FUNCTION fm.erase_revoked_content()""")
    op.execute("""CREATE FUNCTION fm.purge_expired_content() RETURNS bigint LANGUAGE sql SECURITY DEFINER
        SET search_path=pg_catalog AS $$ WITH removed AS (DELETE FROM fm.artifact_content
        WHERE expires_at<=clock_timestamp() RETURNING 1) SELECT count(*) FROM removed $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.purge_expired_content() FROM PUBLIC")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
