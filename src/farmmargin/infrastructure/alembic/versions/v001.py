"""Tenant-owned farm records and row security."""

from alembic import op

revision = "001_farm_tenancy"
down_revision = None


def upgrade() -> None:
    op.execute("REVOKE ALL ON SCHEMA fm FROM PUBLIC")
    op.execute("GRANT USAGE ON SCHEMA fm TO farmmargin_app")
    op.execute("""
        CREATE TABLE fm.tenants (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE TABLE fm.farms (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
            name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
            revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE(tenant_id,id)
        )
    """)
    op.execute("""
        CREATE TABLE fm.fields (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id uuid NOT NULL, farm_id uuid NOT NULL,
            name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE(tenant_id,id),
            FOREIGN KEY (tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id)
        )
    """)
    op.execute("CREATE INDEX fields_farm_idx ON fm.fields(tenant_id,farm_id)")
    for table in ("farms", "fields"):
        scope = "tenant_id = nullif(current_setting('fm.tenant_id', true), '')::uuid"
        op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_scope ON fm.{table} TO farmmargin_app USING ({scope}) WITH CHECK ({scope})"
        )
        op.execute(f"GRANT SELECT, INSERT ON fm.{table} TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to a separate database for rollback.")
