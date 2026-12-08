"""P05 model registry: hashed model cards and reviewer-only champion events, append-only.

`fm.model_cards` holds each registered card once per model version. `fm.model_registry_events`
holds SUBMIT, PROMOTE, REJECT and RETIRE, numbered contiguously per (target, series scope), so two
concurrent changes to one scope cannot both land. State is derived from the events; the trigger
re-derives it and refuses:
- an illegal transition (SUBMIT only from REGISTERED, REJECT only a CANDIDATE, RETIRE only the
  champion, PROMOTE only a CANDIDATE or a RETIRED entry);
- a PROMOTE, REJECT or RETIRE by anyone but an agronomist reviewer;
- a PROMOTE by the person who registered or submitted the card (person, not membership);
- a PROMOTE of a SYNTHETIC-evaluated card or one with any source lacking reviewed training rights;
- a PROMOTE that does not name the current champion it replaces (one champion per scope; the old
  one is retired by the same row);
- a review expiry outside (recorded_at, recorded_at + 366 days].
The beats-every-baseline gate is computed by the application from the stored card; its evidence
hash is kept on the PROMOTE row.
"""

from alembic import op

revision = "019_model_registry"
down_revision = "018_action_previews"

SHA = "~ '^[0-9a-f]{64}$'"
SLUG = "~ '^[a-z0-9][a-z0-9._-]{0,63}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
STAFF = f"""EXISTS (SELECT FROM fm.memberships m WHERE m.tenant_id={TENANT}
    AND m.id={MEMBER} AND m.role IN ('operator','agronomist_reviewer'))"""


def _append_only(table: str) -> None:
    op.execute(f"""CREATE FUNCTION fm.{table}_append_only() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'fm.{table} is append-only';
        END $$""")
    op.execute(f"""CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE
        ON fm.{table} FOR EACH ROW EXECUTE FUNCTION fm.{table}_append_only()""")
    op.execute(f"""CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE
        ON fm.{table} FOR EACH STATEMENT EXECUTE FUNCTION fm.{table}_append_only()""")


def _staff_written(table: str) -> None:
    op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.{table} TO farmmargin_app
        USING (tenant_id={TENANT})
        WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
    op.execute(f"""CREATE POLICY staff_write ON fm.{table} AS RESTRICTIVE FOR INSERT
        TO farmmargin_app WITH CHECK ({STAFF})""")
    op.execute(f"GRANT SELECT, INSERT ON fm.{table} TO farmmargin_app")


def upgrade() -> None:
    op.execute(f"""CREATE TABLE fm.model_cards(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        model_id text NOT NULL CHECK(model_id {SLUG}),
        version text NOT NULL CHECK(version {SLUG}),
        target text NOT NULL CHECK(target ~ '^M(0[1-9]|1[01])$'),
        series_scope text NOT NULL CHECK(length(series_scope) BETWEEN 1 AND 256),
        data_kind text NOT NULL CHECK(data_kind IN ('REAL','SYNTHETIC')),
        card jsonb NOT NULL,
        card_sha256 text NOT NULL CHECK(card_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        recorded_at timestamptz NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,model_id,version),
        UNIQUE(tenant_id,id,target,series_scope),
        UNIQUE(tenant_id,idempotency_key),
        CHECK(card->>'model_id' = model_id AND card->>'version' = version
            AND card->>'target' = target AND card->>'series_scope' = series_scope
            AND card->>'data_kind' = data_kind AND card->'metrics'->>'data_kind' = data_kind),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    _append_only("model_cards")
    _staff_written("model_cards")

    op.execute(f"""CREATE TABLE fm.model_registry_events(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        entry_id uuid NOT NULL,
        target text NOT NULL,
        series_scope text NOT NULL,
        scope_seq integer NOT NULL CHECK(scope_seq >= 1),
        action text NOT NULL CHECK(action IN ('SUBMIT','PROMOTE','REJECT','RETIRE')),
        replaces_entry_id uuid,
        review_valid_until timestamptz,
        gate_sha256 text CHECK(gate_sha256 {SHA}),
        reason text CHECK(length(reason) BETWEEN 1 AND 500),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        recorded_at timestamptz NOT NULL,
        PRIMARY KEY(tenant_id,target,series_scope,scope_seq),
        UNIQUE(tenant_id,idempotency_key),
        CHECK((action = 'PROMOTE') = (review_valid_until IS NOT NULL)),
        CHECK((action = 'PROMOTE') = (gate_sha256 IS NOT NULL)),
        CHECK(action = 'PROMOTE' OR replaces_entry_id IS NULL),
        CHECK((action IN ('REJECT','RETIRE')) = (reason IS NOT NULL)),
        CHECK(review_valid_until IS NULL OR (review_valid_until > recorded_at
            AND review_valid_until <= recorded_at + interval '8784 hours')),
        FOREIGN KEY(tenant_id,entry_id,target,series_scope)
            REFERENCES fm.model_cards(tenant_id,id,target,series_scope),
        FOREIGN KEY(tenant_id,replaces_entry_id,target,series_scope)
            REFERENCES fm.model_cards(tenant_id,id,target,series_scope),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE FUNCTION fm.model_registry_events_legal() RETURNS trigger
        LANGUAGE plpgsql AS $$
        DECLARE
            champ uuid;
            last_own text;
            state text;
            entry fm.model_cards;
            actor_user uuid;
        BEGIN
            IF NEW.scope_seq <> coalesce((SELECT max(e.scope_seq) FROM fm.model_registry_events e
                    WHERE e.tenant_id=NEW.tenant_id AND e.target=NEW.target
                    AND e.series_scope=NEW.series_scope), 0) + 1 THEN
                RAISE EXCEPTION 'model registry events must be contiguous per scope';
            END IF;
            SELECT CASE WHEN e.action='PROMOTE' THEN e.entry_id END INTO champ
                FROM fm.model_registry_events e WHERE e.tenant_id=NEW.tenant_id
                AND e.target=NEW.target AND e.series_scope=NEW.series_scope
                AND e.action IN ('PROMOTE','RETIRE') ORDER BY e.scope_seq DESC LIMIT 1;
            SELECT e.action INTO last_own FROM fm.model_registry_events e
                WHERE e.tenant_id=NEW.tenant_id AND e.target=NEW.target
                AND e.series_scope=NEW.series_scope AND e.entry_id=NEW.entry_id
                ORDER BY e.scope_seq DESC LIMIT 1;
            state := CASE
                WHEN last_own IS NULL THEN 'REGISTERED'
                WHEN last_own='SUBMIT' THEN 'CANDIDATE'
                WHEN last_own='REJECT' THEN 'REJECTED'
                WHEN last_own='RETIRE' THEN 'RETIRED'
                WHEN NEW.entry_id IS NOT DISTINCT FROM champ THEN 'CHAMPION'
                ELSE 'RETIRED' END;
            IF NOT ((NEW.action='SUBMIT' AND state='REGISTERED')
                    OR (NEW.action='REJECT' AND state='CANDIDATE')
                    OR (NEW.action='RETIRE' AND state='CHAMPION')
                    OR (NEW.action='PROMOTE' AND state IN ('CANDIDATE','RETIRED'))) THEN
                RAISE EXCEPTION 'illegal model registry transition % from %', NEW.action, state;
            END IF;
            IF NEW.action <> 'SUBMIT' AND NOT EXISTS (SELECT FROM fm.memberships m
                    WHERE m.tenant_id=NEW.tenant_id AND m.id=NEW.actor_membership_id
                    AND m.role='agronomist_reviewer') THEN
                RAISE EXCEPTION 'only a reviewer promotes, rejects or retires a model';
            END IF;
            IF NEW.action = 'PROMOTE' THEN
                IF NEW.replaces_entry_id IS DISTINCT FROM champ THEN
                    RAISE EXCEPTION 'a promotion must replace the current champion';
                END IF;
                SELECT * INTO entry FROM fm.model_cards c
                    WHERE c.tenant_id=NEW.tenant_id AND c.id=NEW.entry_id;
                IF entry.data_kind <> 'REAL' THEN
                    RAISE EXCEPTION 'a model judged on synthetic data cannot be champion';
                END IF;
                IF jsonb_typeof(entry.card->'data_sources') <> 'array'
                        OR jsonb_array_length(entry.card->'data_sources') = 0
                        OR EXISTS (SELECT FROM jsonb_array_elements(entry.card->'data_sources') s
                            WHERE s->'authorized' IS DISTINCT FROM 'true'::jsonb) THEN
                    RAISE EXCEPTION 'every training source needs reviewed training rights';
                END IF;
                SELECT m.user_id INTO actor_user FROM fm.memberships m
                    WHERE m.tenant_id=NEW.tenant_id AND m.id=NEW.actor_membership_id;
                IF EXISTS (SELECT FROM fm.memberships m WHERE m.tenant_id=NEW.tenant_id
                        AND m.user_id=actor_user AND (m.id=entry.actor_membership_id
                        OR m.id IN (SELECT e.actor_membership_id FROM fm.model_registry_events e
                            WHERE e.tenant_id=NEW.tenant_id AND e.entry_id=NEW.entry_id
                            AND e.action='SUBMIT'))) THEN
                    RAISE EXCEPTION 'a model cannot be promoted by the person who registered or submitted it';
                END IF;
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER model_registry_events_legal BEFORE INSERT
        ON fm.model_registry_events FOR EACH ROW EXECUTE FUNCTION fm.model_registry_events_legal()""")
    _append_only("model_registry_events")
    _staff_written("model_registry_events")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
