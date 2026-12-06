"""Bind local verified identity and consent writes to an owned farm."""

from alembic import op

revision = "004_identity_consent"
down_revision = "003_farm_ownership"


def upgrade() -> None:
    op.execute("ALTER TABLE fm.users ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.users FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY identity_self ON fm.users FOR SELECT TO farmmargin_app
        USING(issuer=current_setting('fm.issuer',true) AND subject=current_setting('fm.subject',true))""")
    op.execute("GRANT SELECT(id,issuer,subject) ON fm.users TO farmmargin_app")
    op.execute(
        "ALTER TABLE fm.consents ADD COLUMN farm_id uuid, ADD FOREIGN KEY (tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id)"
    )
    op.execute("DROP POLICY tenant_scope ON fm.consents")
    owner = """tenant_id=nullif(current_setting('fm.tenant_id',true),'')::uuid
        AND membership_id=nullif(current_setting('fm.member_id',true),'')::uuid
        AND actor_membership_id=membership_id
        AND EXISTS (SELECT FROM fm.memberships m JOIN fm.users u ON u.id=m.user_id
            WHERE m.id=consents.membership_id AND m.tenant_id=consents.tenant_id AND m.role='farmer')
        AND EXISTS (SELECT FROM fm.farm_owners o WHERE o.farm_id=consents.farm_id
            AND o.tenant_id=consents.tenant_id AND o.membership_id=consents.membership_id)"""
    op.execute(
        f"CREATE POLICY owned_consent ON fm.consents TO farmmargin_app USING ({owner}) WITH CHECK ({owner})"
    )
    op.execute("""GRANT INSERT(tenant_id,farm_id,membership_id,actor_membership_id,purpose,fields,version,expires_at),
        UPDATE(revoked_at) ON fm.consents TO farmmargin_app""")
    op.execute("""CREATE FUNCTION fm.stamp_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN
                RAISE EXCEPTION 'Invalid consent transition';
            END IF;
            NEW.revoked_at := clock_timestamp();
            RETURN NEW;
        END $$""")
    op.execute(
        "CREATE TRIGGER stamp_revocation BEFORE UPDATE OF revoked_at ON fm.consents FOR EACH ROW EXECUTE FUNCTION fm.stamp_revocation()"
    )


def downgrade() -> None:
    raise RuntimeError("Restore pre-migration backup into a separate database.")
