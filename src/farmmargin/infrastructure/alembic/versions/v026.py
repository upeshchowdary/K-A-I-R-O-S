"""P08 durable farmer preferences: `fm.farm_preference_events` and `fm.farm_preference_erasures`.

- One row is one immutable event of the preference log (PROPOSED, CONFIRMED or REVOKED) as the
  domain core builds it. Every column is typed: a closed key, a closed value set per key
  (`value_token`, or `quiet_start`/`quiet_end` minutes after midnight IST, or an ordered
  `mandi_ids` list), the actor, and the provenance ids. There is no free-text column, and the
  CHECK constraints repeat the core's registry, so a value the registry refuses cannot be stored
  even by a writer that skips the application. The sets below are reviewed configuration; a unit
  test pins them to the core's constants.
- `event_id` is unique per tenant. A CONFIRMED event references its PROPOSED event of the same
  tenant, farm and key (foreign key), and the insert trigger checks the repeated value and the
  order. An event cannot be dated more than 5 minutes ahead of the database clock (FM011).
- Append-only: `farmmargin_app` has SELECT and INSERT only. UPDATE and TRUNCATE are refused by
  trigger for every role (FM015). DELETE is refused (FM014) unless the event id already sits in the
  tombstone table, which only the erase function writes.
- Erasure: `fm.erase_farm_preferences(farm, event_ids)` is the only way rows leave. It takes the
  tenant from `fm.tenant_id`, serializes with appends of the same farm under one advisory lock,
  checks that the ids the application folded are exactly the farm's stored ids (FM021), writes one
  tombstone per id and then deletes the events. `fm.farm_preference_erasures` keeps the ids (no
  payload) for good: the insert trigger refuses an erased id anywhere in the tenant (FM012), so a
  replay or a restored backup cannot bring an erased event back. The tombstone table never changes.
- Unknown farm or tenant: the composite foreign keys and RLS refuse; nothing is stored.
"""

from alembic import op

revision = "026_farm_preferences"
down_revision = "025_agent_checkpoints"

TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
ID = "'^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'"
KINDS = ("PROPOSED", "CONFIRMED", "REVOKED")
KEYS = (
    "response_language",
    "area_unit",
    "weight_unit",
    "channel",
    "notification_quiet_hours",
    "preferred_mandi_ids",
    "explain_level",
)
SOURCES = ("FARMER_STATED", "OBSERVED", "IMPORTED")
ROLES = ("FARMER", "REVIEWER", "SYSTEM", "MEMBER")  # never MODEL: a model writes no event
LANGUAGES = ("en", "te", "hi", "ta", "kn", "ml", "mr", "gu", "bn", "pa", "or")
AREA_UNITS = ("acre", "ha", "cent", "gunta")  # a bag or bigha has no fixed size: never offered
WEIGHT_UNITS = ("kg", "quintal", "tonne")
CHANNELS = ("voice", "text")
EXPLAIN_LEVELS = ("brief", "standard", "detailed")
MAX_MANDIS = 5


def _in(values: tuple[str, ...]) -> str:
    return ",".join(f"'{v}'" for v in values)


def _token(key: str, values: tuple[str, ...]) -> str:
    return (
        f"(pref_key='{key}' AND value_token IN ({_in(values)}) AND quiet_start IS NULL"
        " AND quiet_end IS NULL AND mandi_ids IS NULL)"
    )


VALUE_SHAPE = f"""(kind='REVOKED' AND value_token IS NULL AND quiet_start IS NULL
    AND quiet_end IS NULL AND mandi_ids IS NULL)
    OR (kind<>'REVOKED' AND ({_token("response_language", LANGUAGES)}
    OR {_token("area_unit", AREA_UNITS)}
    OR {_token("weight_unit", WEIGHT_UNITS)}
    OR {_token("channel", CHANNELS)}
    OR {_token("explain_level", EXPLAIN_LEVELS)}
    OR (pref_key='notification_quiet_hours' AND value_token IS NULL AND mandi_ids IS NULL
        AND quiet_start BETWEEN 0 AND 1439 AND quiet_end BETWEEN 0 AND 1439
        AND (quiet_end - quiet_start + 1440) % 1440 BETWEEN 60 AND 720)
    OR (pref_key='preferred_mandi_ids' AND value_token IS NULL AND quiet_start IS NULL
        AND quiet_end IS NULL AND fm.pref_mandis_ok(mandi_ids))))"""

LIFECYCLE = """(kind='REVOKED' AND source IS NULL AND evidence_id IS NULL AND proposal_id IS NULL)
    OR (kind='PROPOSED' AND source IS NOT NULL AND evidence_id IS NOT NULL
        AND proposal_id IS NULL AND (
            (source='FARMER_STATED' AND actor_role='FARMER' AND actor_authorized)
            OR (source='OBSERVED' AND actor_role='SYSTEM')
            OR (source='IMPORTED' AND actor_role IN ('SYSTEM','REVIEWER'))))
    OR (kind='CONFIRMED' AND source IS NULL AND evidence_id IS NULL AND proposal_id IS NOT NULL
        AND actor_authorized AND actor_role IN ('FARMER','REVIEWER'))"""


def upgrade() -> None:
    op.execute(f"""CREATE FUNCTION fm.pref_mandis_ok(p text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
        SELECT p IS NOT NULL AND array_ndims(p) = 1 AND cardinality(p) BETWEEN 1 AND {MAX_MANDIS}
            AND NOT EXISTS (SELECT FROM unnest(p) AS u WHERE u IS NULL OR u !~ {ID})
            AND (SELECT count(DISTINCT u) FROM unnest(p) AS u) = cardinality(p) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.pref_mandis_ok(text[]) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.pref_mandis_ok(text[]) TO farmmargin_app")

    # One lock definition for the application, the insert trigger and the erase function.
    # The tenant comes from the session setting, never from an argument, so no caller can queue
    # behind another tenant's farm.
    op.execute(f"""CREATE FUNCTION fm.farm_preference_lock(p_farm uuid) RETURNS void
        LANGUAGE sql SET search_path=pg_catalog AS $$
        SELECT pg_advisory_xact_lock(hashtextextended(
            'fm.farm_preferences|' || coalesce({TENANT}::text, '') || '|' || p_farm::text, 0)) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.farm_preference_lock(uuid) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.farm_preference_lock(uuid) TO farmmargin_app")

    op.execute(f"""CREATE TABLE fm.farm_preference_events(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        farm_id uuid NOT NULL,
        event_id text NOT NULL CHECK(event_id ~ {ID}),
        kind text NOT NULL CHECK(kind IN ({_in(KINDS)})),
        pref_key text NOT NULL CHECK(pref_key IN ({_in(KEYS)})),
        recorded_at timestamptz NOT NULL,
        actor_id text NOT NULL CHECK(actor_id ~ {ID}),
        actor_role text NOT NULL CHECK(actor_role IN ({_in(ROLES)})),
        actor_authorized boolean NOT NULL,
        value_token text,
        quiet_start smallint,
        quiet_end smallint,
        mandi_ids text[],
        source text CHECK(source IN ({_in(SOURCES)})),
        evidence_id text CHECK(evidence_id ~ {ID}),
        proposal_id text CHECK(proposal_id ~ {ID}),
        PRIMARY KEY(tenant_id,event_id),
        UNIQUE(tenant_id,farm_id,event_id,pref_key),
        FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id),
        FOREIGN KEY(tenant_id,farm_id,proposal_id,pref_key)
            REFERENCES fm.farm_preference_events(tenant_id,farm_id,event_id,pref_key),
        CONSTRAINT lifecycle CHECK(coalesce(({LIFECYCLE}), false)),
        CONSTRAINT value_shape CHECK(coalesce(({VALUE_SHAPE}), false)))""")
    op.execute("""CREATE INDEX farm_preference_events_farm
        ON fm.farm_preference_events(tenant_id,farm_id,recorded_at,event_id)""")

    op.execute(f"""CREATE TABLE fm.farm_preference_erasures(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        farm_id uuid NOT NULL,
        event_id text NOT NULL CHECK(event_id ~ {ID}),
        erased_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY(tenant_id,event_id),
        FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id))""")
    op.execute(
        "CREATE INDEX farm_preference_erasures_farm ON fm.farm_preference_erasures(tenant_id,farm_id)"
    )

    op.execute("""CREATE FUNCTION fm.farm_preference_events_insert() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        DECLARE prop fm.farm_preference_events%ROWTYPE;
        BEGIN
            PERFORM fm.farm_preference_lock(NEW.farm_id);
            IF NEW.recorded_at > clock_timestamp() + interval '5 minutes' THEN
                RAISE EXCEPTION 'A preference event cannot be dated in the future'
                    USING ERRCODE = 'FM011';
            END IF;
            IF EXISTS (SELECT FROM fm.farm_preference_erasures x
                WHERE x.tenant_id = NEW.tenant_id AND x.event_id = NEW.event_id) THEN
                RAISE EXCEPTION 'An erased preference event id is never reused'
                    USING ERRCODE = 'FM012';
            END IF;
            IF NEW.kind = 'CONFIRMED' THEN
                SELECT * INTO prop FROM fm.farm_preference_events p
                WHERE p.tenant_id = NEW.tenant_id AND p.farm_id = NEW.farm_id
                    AND p.event_id = NEW.proposal_id;
                IF NOT FOUND OR prop.kind <> 'PROPOSED' OR prop.pref_key <> NEW.pref_key
                    OR prop.recorded_at > NEW.recorded_at
                    OR prop.value_token IS DISTINCT FROM NEW.value_token
                    OR prop.quiet_start IS DISTINCT FROM NEW.quiet_start
                    OR prop.quiet_end IS DISTINCT FROM NEW.quiet_end
                    OR prop.mandi_ids IS DISTINCT FROM NEW.mandi_ids THEN
                    RAISE EXCEPTION 'A confirmation must repeat its earlier proposal'
                        USING ERRCODE = 'FM013';
                END IF;
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER farm_preference_events_insert BEFORE INSERT
        ON fm.farm_preference_events FOR EACH ROW
        EXECUTE FUNCTION fm.farm_preference_events_insert()""")

    # A stored event leaves only after its id is on record as erased.
    op.execute("""CREATE FUNCTION fm.farm_preference_events_delete() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            IF EXISTS (SELECT FROM fm.farm_preference_erasures x
                WHERE x.tenant_id = OLD.tenant_id AND x.event_id = OLD.event_id) THEN
                RETURN OLD;
            END IF;
            RAISE EXCEPTION 'A preference event is deleted only by erasure'
                USING ERRCODE = 'FM014';
        END $$""")
    op.execute("""CREATE TRIGGER farm_preference_events_delete BEFORE DELETE
        ON fm.farm_preference_events FOR EACH ROW
        EXECUTE FUNCTION fm.farm_preference_events_delete()""")

    op.execute("""CREATE FUNCTION fm.farm_preferences_immutable() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Preference events and erasure records are append-only'
                USING ERRCODE = 'FM015';
        END $$""")
    op.execute("""CREATE TRIGGER farm_preference_events_no_change BEFORE UPDATE OR TRUNCATE
        ON fm.farm_preference_events FOR EACH STATEMENT
        EXECUTE FUNCTION fm.farm_preferences_immutable()""")
    op.execute("""CREATE TRIGGER farm_preference_erasures_no_change
        BEFORE UPDATE OR DELETE OR TRUNCATE ON fm.farm_preference_erasures
        FOR EACH STATEMENT EXECUTE FUNCTION fm.farm_preferences_immutable()""")

    op.execute(f"""CREATE FUNCTION fm.erase_farm_preferences(p_farm uuid, p_event_ids text[])
        RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
        DECLARE
            t uuid := {TENANT};
            have text[];
            want text[];
            n integer;
        BEGIN
            IF t IS NULL OR p_farm IS NULL OR p_event_ids IS NULL THEN
                RAISE EXCEPTION 'Preference erasure needs a tenant scope, a farm and its event ids'
                    USING ERRCODE = 'FM020';
            END IF;
            PERFORM fm.farm_preference_lock(p_farm);
            SELECT coalesce(array_agg(e.event_id ORDER BY e.event_id), ARRAY[]::text[]) INTO have
                FROM fm.farm_preference_events e WHERE e.tenant_id = t AND e.farm_id = p_farm;
            SELECT coalesce(array_agg(s.x ORDER BY s.x), ARRAY[]::text[]) INTO want
                FROM (SELECT DISTINCT u AS x FROM unnest(p_event_ids) AS u) s;
            IF have <> want THEN
                RAISE EXCEPTION 'The erased ids are not exactly the stored events of the farm'
                    USING ERRCODE = 'FM021';
            END IF;
            INSERT INTO fm.farm_preference_erasures(tenant_id,farm_id,event_id)
                SELECT t, p_farm, unnest(have);
            DELETE FROM fm.farm_preference_events WHERE tenant_id = t AND farm_id = p_farm;
            GET DIAGNOSTICS n = ROW_COUNT;
            RETURN n;
        END $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.erase_farm_preferences(uuid,text[]) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.erase_farm_preferences(uuid,text[]) TO farmmargin_app")

    for table in ("farm_preference_events", "farm_preference_erasures"):
        op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
        # The definer function runs as the schema owner, which FORCE subjects to RLS as well.
        op.execute(f"""CREATE POLICY erase_scope ON fm.{table} TO farmmargin_owner
            USING (tenant_id={TENANT}) WITH CHECK (tenant_id={TENANT})""")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.farm_preference_events TO farmmargin_app
        USING (tenant_id={TENANT}) WITH CHECK (tenant_id={TENANT})""")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.farm_preference_erasures FOR SELECT
        TO farmmargin_app USING (tenant_id={TENANT})""")
    op.execute("GRANT SELECT, INSERT ON fm.farm_preference_events TO farmmargin_app")
    op.execute("GRANT SELECT ON fm.farm_preference_erasures TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
