"""F01 durable farm event log: provenance, owner-only access, contiguous append-only sequence."""

from alembic import op

revision = "011_farm_event_store"
down_revision = "010_revision_availability"

KINDS = (
    "FIELD_GEOMETRY_VERSIONED",
    "SEASON_STARTED",
    "OBSERVATION_RECORDED",
    "SOIL_SAMPLE_VERIFIED",
    "IRRIGATION_RECORDED",
    "INPUT_APPLIED",
    "EXPENSE_POSTED",
    "SALE_POSTED",
    "WEATHER_UPDATED",
    "FIELD_INDEX_UPDATED",
    "CONSTRAINT_UPDATED",
    "OUTCOME_VERIFIED",
    "EVENT_CORRECTED",
    "SEASON_CLOSED",
)
QUALITIES = (
    "VERIFIED",
    "REPORTED",
    "ESTIMATED",
    "SYNTHETIC",
    "STALE",
    "SUSPECT",
    "UNKNOWN",
    "MISSING",
)
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"


def _owner(table: str) -> str:
    return f"""EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id={table}.tenant_id
        AND o.farm_id={table}.farm_id AND o.membership_id={MEMBER})"""


def _quoted(values: tuple[str, ...]) -> str:
    return ",".join(f"'{v}'" for v in values)


def upgrade() -> None:
    # Fails loudly if legacy rows exist: they would have no provenance to backfill honestly.
    op.execute(f"""ALTER TABLE fm.farm_events
        ADD COLUMN actor_membership_id uuid NOT NULL,
        ADD COLUMN recorded_at timestamptz NOT NULL,
        ADD COLUMN available_at timestamptz NOT NULL,
        ADD COLUMN source text NOT NULL CHECK(length(source) BETWEEN 1 AND 64),
        ADD COLUMN quality text NOT NULL CHECK(quality IN ({_quoted(QUALITIES)})),
        ADD COLUMN expected_revision bigint CHECK(expected_revision>=0),
        ADD COLUMN content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{{64}}$'),
        ADD CONSTRAINT farm_events_kind CHECK(kind IN ({_quoted(KINDS)})),
        ADD CONSTRAINT farm_events_idempotency_len CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        ADD FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id)""")
    op.execute("""CREATE FUNCTION fm.farm_events_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_OP <> 'INSERT' THEN
                RAISE EXCEPTION 'fm.farm_events is append-only';
            END IF;
            IF NEW.sequence <> coalesce((SELECT max(e.sequence) FROM fm.farm_events e
                    WHERE e.tenant_id=NEW.tenant_id AND e.farm_id=NEW.farm_id), 0) + 1 THEN
                RAISE EXCEPTION 'farm event sequence must be contiguous';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER farm_events_guard BEFORE INSERT OR UPDATE OR DELETE
        ON fm.farm_events FOR EACH ROW EXECUTE FUNCTION fm.farm_events_guard()""")
    op.execute("""CREATE TRIGGER farm_events_no_truncate BEFORE TRUNCATE
        ON fm.farm_events FOR EACH STATEMENT EXECUTE FUNCTION fm.farm_events_guard()""")
    owner = _owner("farm_events")
    op.execute(f"""CREATE POLICY owner_only ON fm.farm_events AS RESTRICTIVE TO farmmargin_app
        USING ({owner}) WITH CHECK ({owner} AND actor_membership_id={MEMBER})""")

    # Season id -> farm lookup for /seasons/{id}/... reads; written with SEASON_STARTED.
    op.execute("""CREATE TABLE fm.season_farms (
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        season_id uuid NOT NULL,
        farm_id uuid NOT NULL,
        event_id uuid NOT NULL,
        PRIMARY KEY(tenant_id,season_id),
        UNIQUE(tenant_id,event_id),
        FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id),
        FOREIGN KEY(tenant_id,event_id) REFERENCES fm.farm_events(tenant_id,id))""")
    scope = "tenant_id = nullif(current_setting('fm.tenant_id', true), '')::uuid"
    op.execute("ALTER TABLE fm.season_farms ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.season_farms FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY tenant_scope ON fm.season_farms TO farmmargin_app USING ({scope}) WITH CHECK ({scope})"
    )
    season_owner = _owner("season_farms")
    op.execute(f"""CREATE POLICY owner_only ON fm.season_farms AS RESTRICTIVE TO farmmargin_app
        USING ({season_owner}) WITH CHECK ({season_owner})""")
    op.execute("GRANT SELECT, INSERT ON fm.season_farms TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
