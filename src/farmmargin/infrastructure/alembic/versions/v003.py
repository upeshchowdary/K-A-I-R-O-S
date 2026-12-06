"""Record an explicitly verified farm owner without inferring legacy ownership."""

from alembic import op

revision = "003_farm_ownership"
down_revision = "002_domain_records"


def upgrade() -> None:
    op.execute("""
        CREATE TABLE fm.farm_owners (
            tenant_id uuid NOT NULL,
            farm_id uuid PRIMARY KEY,
            membership_id uuid NOT NULL,
            recorded_at timestamptz NOT NULL DEFAULT now(),
            FOREIGN KEY (tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id),
            FOREIGN KEY (tenant_id,membership_id) REFERENCES fm.memberships(tenant_id,id)
        )
    """)
    op.execute("CREATE INDEX farm_owners_membership_idx ON fm.farm_owners(tenant_id,membership_id)")
    op.execute("ALTER TABLE fm.farm_owners ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.farm_owners FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY tenant_read ON fm.farm_owners FOR SELECT TO farmmargin_app
        USING(tenant_id = nullif(current_setting('fm.tenant_id',true),'')::uuid)""")
    op.execute("GRANT SELECT ON fm.farm_owners TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the verified pre-upgrade backup into a separate database.")
