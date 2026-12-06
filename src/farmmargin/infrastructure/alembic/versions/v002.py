"""Initial domain records. Workflow transitions belong to later application services."""

from alembic import op

revision = "002_domain_records"
down_revision = "001_farm_tenancy"


def upgrade() -> None:
    # Global identity and published-source catalogs are provisioned through restricted roles.
    op.execute("""CREATE TABLE fm.users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), issuer text NOT NULL,
        subject text NOT NULL, UNIQUE(issuer,subject), created_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("""CREATE TABLE fm.source_versions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_uri text NOT NULL,
        version text NOT NULL, license_ref text NOT NULL, available_at timestamptz NOT NULL,
        UNIQUE(source_uri,version))""")
    op.execute("GRANT SELECT ON fm.source_versions TO farmmargin_app")
    definitions = {
        "memberships": """user_id uuid NOT NULL REFERENCES fm.users(id),
            role text NOT NULL CHECK(role IN ('farmer','operator','agronomist_reviewer','supplier_scoped','admin','worker')),
            UNIQUE(tenant_id,user_id,role)""",
        "consents": """membership_id uuid NOT NULL, purpose text NOT NULL,
            fields text[] NOT NULL CHECK(cardinality(fields)>0), version integer NOT NULL CHECK(version>0),
            actor_membership_id uuid NOT NULL, expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
            revoked_at timestamptz CHECK(revoked_at>=created_at),
            FOREIGN KEY(tenant_id,membership_id) REFERENCES fm.memberships(tenant_id,id),
            FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id)""",
        "field_geometry_versions": """field_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
            shape public.geometry(MultiPolygon,4326) NOT NULL,
            CHECK(public.ST_IsValid(shape) AND NOT public.ST_IsEmpty(shape)
                  AND public.ST_CoveredBy(shape,public.ST_MakeEnvelope(-180,-90,180,90,4326))),
            area_ha double precision GENERATED ALWAYS AS (public.ST_Area(shape::public.geography)/10000) STORED,
            CHECK(area_ha>0), valid_from timestamptz NOT NULL, valid_until timestamptz CHECK(valid_until>valid_from),
            UNIQUE(tenant_id,field_id,version), FOREIGN KEY(tenant_id,field_id) REFERENCES fm.fields(tenant_id,id)""",
        "seasons": """field_id uuid NOT NULL, crop_code text NOT NULL, start_date date NOT NULL,
            end_date date CHECK(end_date>=start_date),
            FOREIGN KEY(tenant_id,field_id) REFERENCES fm.fields(tenant_id,id)""",
        "farm_events": """farm_id uuid NOT NULL, sequence bigint NOT NULL CHECK(sequence>0),
            kind text NOT NULL, effective_at timestamptz NOT NULL, idempotency_key text NOT NULL,
            payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
            UNIQUE(tenant_id,farm_id,sequence), UNIQUE(tenant_id,farm_id,idempotency_key),
            FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id)""",
        "ledger_entries": """season_id uuid NOT NULL, amount_paise bigint NOT NULL,
            currency text NOT NULL CHECK(currency='INR'), basis text NOT NULL CHECK(basis IN ('cash','economic')),
            posting_date date NOT NULL, event_id uuid NOT NULL, reversal_of uuid,
            UNIQUE(tenant_id,event_id), UNIQUE(tenant_id,reversal_of),
            FOREIGN KEY(tenant_id,season_id) REFERENCES fm.seasons(tenant_id,id),
            FOREIGN KEY(tenant_id,event_id) REFERENCES fm.farm_events(tenant_id,id),
            FOREIGN KEY(tenant_id,reversal_of) REFERENCES fm.ledger_entries(tenant_id,id)""",
        "jobs": """run_key text NOT NULL, status text NOT NULL CHECK(status IN
            ('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED')), due_at timestamptz NOT NULL,
            attempt integer NOT NULL DEFAULT 0 CHECK(attempt>=0), lease_until timestamptz, UNIQUE(tenant_id,run_key)""",
        "outbox": """job_id uuid NOT NULL, event_key text NOT NULL, due_at timestamptz NOT NULL,
            delivered_at timestamptz, UNIQUE(tenant_id,event_key),
            FOREIGN KEY(tenant_id,job_id) REFERENCES fm.jobs(tenant_id,id)""",
        "artifacts": """sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'), size_bytes bigint NOT NULL CHECK(size_bytes>=0),
            media_type text NOT NULL, quarantine_status text NOT NULL CHECK(quarantine_status IN ('PENDING','CLEAN','REJECTED'))""",
        "evidence": """artifact_id uuid, source_version_id uuid REFERENCES fm.source_versions(id),
            quality text NOT NULL CHECK(quality IN ('VERIFIED','REPORTED','ESTIMATED','SUSPECT','MISSING','STALE','SYNTHETIC')),
            available_at timestamptz NOT NULL, observed_at timestamptz,
            CHECK(artifact_id IS NOT NULL OR source_version_id IS NOT NULL),
            FOREIGN KEY(tenant_id,artifact_id) REFERENCES fm.artifacts(tenant_id,id)""",
        "audit_events": """actor_membership_id uuid NOT NULL, trace_id text NOT NULL, kind text NOT NULL,
            payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[0-9a-f]{64}$'),
            FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id)""",
    }
    for table, definition in definitions.items():
        op.execute(f"""CREATE TABLE fm.{table} (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
            created_at timestamptz NOT NULL DEFAULT now(), schema_version integer NOT NULL DEFAULT 1 CHECK(schema_version>0),
            UNIQUE(tenant_id,id), {definition})""")
        scope = "tenant_id = nullif(current_setting('fm.tenant_id', true), '')::uuid"
        op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_scope ON fm.{table} TO farmmargin_app USING ({scope}) WITH CHECK ({scope})"
        )
        # Authority-bearing identity/consent writes require a separate reviewed service path.
        privileges = "SELECT" if table in ("memberships", "consents") else "SELECT, INSERT"
        op.execute(f"GRANT {privileges} ON fm.{table} TO farmmargin_app")
    op.execute("CREATE INDEX geometry_shape_idx ON fm.field_geometry_versions USING gist(shape)")
    op.execute(
        "CREATE INDEX ledger_season_date_idx ON fm.ledger_entries(tenant_id,season_id,posting_date)"
    )
    op.execute("CREATE INDEX jobs_due_idx ON fm.jobs(due_at) WHERE status='QUEUED'")
    op.execute("CREATE INDEX outbox_due_idx ON fm.outbox(due_at) WHERE delivered_at IS NULL")


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to a separate database for rollback.")
