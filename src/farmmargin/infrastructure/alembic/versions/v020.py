"""P06-T01 farm media: metadata of re-encoded farm images; the bytes live in the object store.

A row is never updated or deleted. It names its stored object only by SHA-256 (the object store
derives the path from that hash; no file name is kept). It belongs to a season of the same farm
and to a `farm_media` consent with the `photos` field of that farm. Rows are visible to the farm
owner only, and only while that consent is active: a revoked or expired consent hides them (and a
new row cannot be written under it). Exact duplicates per farm and consent are refused, so a repeat
upload returns the first record. Erasing bytes after revocation is the retention job's work.
"""

from alembic import op

revision = "020_farm_media"
down_revision = "019_model_registry"  # coordinator: re-chain to 019 once it lands

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def upgrade() -> None:
    # Consents are owner-only; this narrow check runs as the schema owner (as plan_consent_active).
    op.execute("""CREATE FUNCTION fm.media_consent_active(p_tenant uuid, p_consent uuid,
        p_farm uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path=pg_catalog AS $$ SELECT EXISTS (SELECT FROM fm.consents c
        WHERE c.tenant_id=p_tenant AND c.id=p_consent AND c.farm_id=p_farm AND c.version=1
        AND c.purpose='farm_media' AND c.revoked_at IS NULL
        AND c.expires_at>clock_timestamp() AND c.fields @> ARRAY['photos']) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.media_consent_active(uuid,uuid,uuid) FROM PUBLIC")
    op.execute(
        "GRANT EXECUTE ON FUNCTION fm.media_consent_active(uuid,uuid,uuid) TO farmmargin_app"
    )

    op.execute(f"""CREATE TABLE fm.farm_media(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        season_id uuid NOT NULL,
        consent_id uuid NOT NULL,
        kind text NOT NULL CHECK(kind IN ('CROP_PHOTO','RECEIPT','PRODUCT_LABEL')),
        original_sha256 text NOT NULL CHECK(original_sha256 {SHA}),
        stored_sha256 text NOT NULL CHECK(stored_sha256 {SHA}),
        stored_bytes bigint NOT NULL CHECK(stored_bytes > 0),
        record jsonb NOT NULL,
        record_sha256 text NOT NULL CHECK(record_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        created_at timestamptz NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        UNIQUE(tenant_id,farm_id,consent_id,original_sha256),
        UNIQUE(tenant_id,farm_id,consent_id,stored_sha256),
        CHECK(record->>'media_id' = id::text AND record->>'farm_id' = farm_id::text
            AND record->>'season_id' = season_id::text AND record->>'kind' = kind
            AND record->'image'->>'original_sha256' = original_sha256
            AND record->'image'->>'stored_sha256' = stored_sha256
            AND record->'image'->>'stored_bytes' = stored_bytes::text
            AND record->'quality'->>'verdict' = 'ACCEPTED'
            AND record->>'original_retained' = 'false'),
        FOREIGN KEY(tenant_id,season_id,farm_id)
            REFERENCES fm.season_farms(tenant_id,season_id,farm_id),
        FOREIGN KEY(tenant_id,consent_id) REFERENCES fm.consents(tenant_id,id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")

    op.execute("""CREATE FUNCTION fm.farm_media_append_only() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'fm.farm_media is append-only';
        END $$""")
    op.execute("""CREATE TRIGGER farm_media_append_only BEFORE UPDATE OR DELETE
        ON fm.farm_media FOR EACH ROW EXECUTE FUNCTION fm.farm_media_append_only()""")
    op.execute("""CREATE TRIGGER farm_media_no_truncate BEFORE TRUNCATE
        ON fm.farm_media FOR EACH STATEMENT EXECUTE FUNCTION fm.farm_media_append_only()""")

    owner = f"""EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id=farm_media.tenant_id
        AND o.farm_id=farm_media.farm_id AND o.membership_id={MEMBER})"""
    consent = (
        "fm.media_consent_active(farm_media.tenant_id,farm_media.consent_id,farm_media.farm_id)"
    )
    op.execute("ALTER TABLE fm.farm_media ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.farm_media FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.farm_media TO farmmargin_app
        USING (tenant_id={TENANT})
        WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
    op.execute(f"""CREATE POLICY owner_only ON fm.farm_media AS RESTRICTIVE
        TO farmmargin_app USING ({owner}) WITH CHECK ({owner})""")
    op.execute(f"""CREATE POLICY consent_live ON fm.farm_media AS RESTRICTIVE
        TO farmmargin_app USING ({consent}) WITH CHECK ({consent})""")
    op.execute("GRANT SELECT, INSERT ON fm.farm_media TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
