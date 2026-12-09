"""P06 farm media retention: an append-only erasure log for images whose consent has lapsed.

`fm.farm_media` stays append-only. Once its `farm_media` consent is revoked or has expired, a row
is hidden from the app (migration 020) and the retention job records an erasure here: the media
id, why (CONSENT_REVOKED when revocation came before expiry, otherwise CONSENT_EXPIRED), when, and
which job run under which policy. The insert trigger re-checks that the consent really lapsed and
that the reason matches, and stamps `erased_at` from the database clock. Revocation is one-way
and expiry cannot be edited by the app, so an erased row can never become visible again.

After erasure the media row keeps only non-content metadata (ids, kind, the upload and stored
SHA-256, sizes, dimensions, quality metrics, policy version, consent id, created_at); the image
bytes are deleted from the object store once no un-erased row of any farm names the same stored
hash. The upload path and the job serialize on a per-hash advisory lock, so a new upload of the
same bytes either sees the object deleted and writes it again, or keeps it.

The job runs as the schema owner (as `fm.purge_expired_content`): it needs a cross-tenant view of
media, consents and erasures, which these owner-only SELECT policies give. The app role has no
privilege on the erasure log.
"""

from alembic import op

revision = "021_media_retention"
down_revision = "020_farm_media"


def upgrade() -> None:
    op.execute("""CREATE TABLE fm.farm_media_erasures(
        tenant_id uuid NOT NULL,
        media_id uuid NOT NULL,
        reason text NOT NULL CHECK(reason IN ('CONSENT_REVOKED','CONSENT_EXPIRED')),
        erased_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        job_run_id uuid NOT NULL,
        policy_version text NOT NULL CHECK(policy_version ~ '^[a-z0-9][a-z0-9.-]{0,63}$'),
        PRIMARY KEY(tenant_id,media_id),
        FOREIGN KEY(tenant_id,media_id) REFERENCES fm.farm_media(tenant_id,id))""")

    # Only a lapsed consent can be erased for, with the reason derived from the consent itself.
    op.execute("""CREATE FUNCTION fm.farm_media_erasure_check() RETURNS trigger
        LANGUAGE plpgsql AS $$
        DECLARE
            v_revoked timestamptz;
            v_expires timestamptz;
            v_reason text;
        BEGIN
            SELECT c.revoked_at, c.expires_at INTO v_revoked, v_expires
            FROM fm.farm_media m JOIN fm.consents c
                ON c.tenant_id=m.tenant_id AND c.id=m.consent_id
            WHERE m.tenant_id=NEW.tenant_id AND m.id=NEW.media_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unknown farm media';
            END IF;
            IF v_revoked IS NOT NULL AND v_revoked < v_expires THEN
                v_reason := 'CONSENT_REVOKED';
            ELSIF v_expires <= clock_timestamp() THEN
                v_reason := 'CONSENT_EXPIRED';
            ELSE
                RAISE EXCEPTION 'Consent for this media is still active';
            END IF;
            IF NEW.reason IS DISTINCT FROM v_reason THEN
                RAISE EXCEPTION 'Erasure reason does not match the consent';
            END IF;
            NEW.erased_at := clock_timestamp();
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER farm_media_erasure_check BEFORE INSERT ON fm.farm_media_erasures
        FOR EACH ROW EXECUTE FUNCTION fm.farm_media_erasure_check()""")

    op.execute("""CREATE FUNCTION fm.farm_media_erasures_append_only() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'fm.farm_media_erasures is append-only';
        END $$""")
    op.execute("""CREATE TRIGGER farm_media_erasures_append_only BEFORE UPDATE OR DELETE
        ON fm.farm_media_erasures FOR EACH ROW
        EXECUTE FUNCTION fm.farm_media_erasures_append_only()""")
    op.execute("""CREATE TRIGGER farm_media_erasures_no_truncate BEFORE TRUNCATE
        ON fm.farm_media_erasures FOR EACH STATEMENT
        EXECUTE FUNCTION fm.farm_media_erasures_append_only()""")

    op.execute("ALTER TABLE fm.farm_media_erasures ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.farm_media_erasures FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY retention_job ON fm.farm_media_erasures
        TO farmmargin_owner USING (true) WITH CHECK (true)""")
    op.execute("""CREATE POLICY retention_scan ON fm.farm_media FOR SELECT
        TO farmmargin_owner USING (true)""")

    op.execute("CREATE INDEX farm_media_stored_idx ON fm.farm_media(stored_sha256)")
    op.execute("CREATE INDEX farm_media_consent_idx ON fm.farm_media(tenant_id,consent_id)")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
