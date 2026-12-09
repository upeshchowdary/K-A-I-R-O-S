"""F02 scenario runs: a farmer's simulator request run as a durable `fm.jobs` job.

- `fm.jobs.kind` names the handler of a job ('consent-review' for every existing job,
  'scenario-run' here); a worker claims only its own kind. It is never updated.
- `fm.scenario_runs`: the stored request (forecast prices already resolved by the server), its
  canonical hash, the settings with the seed actually used, and the result once the job succeeds.
  Bound to one farm, its `margin_analysis` consent and the requesting member's own job (same
  consent and actor, kind 'scenario-run'). Visible only to that member while they own the farm and
  the consent is active. Request columns never change; the result is written once, only after the
  job has SUCCEEDED, and never deleted.
"""

from alembic import op

revision = "024_scenario_runs"
down_revision = "023_ocr_drafts"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
FIXED = [
    "tenant_id",
    "id",
    "farm_id",
    "consent_id",
    "job_id",
    "job_kind",
    "actor_membership_id",
    "idempotency_key",
    "submission_sha256",
    "request",
    "request_sha256",
    "settings",
    "seed_source",
    "created_at",
]
NEW_ROW = ",".join(f"NEW.{c}" for c in FIXED)
OLD_ROW = ",".join(f"OLD.{c}" for c in FIXED)


def upgrade() -> None:
    op.execute("""ALTER TABLE fm.jobs ADD COLUMN kind text NOT NULL DEFAULT 'consent-review'
        CHECK(kind IN ('consent-review','scenario-run'))""")
    op.execute("""ALTER TABLE fm.jobs ADD CONSTRAINT jobs_run_target
        UNIQUE(tenant_id,id,consent_id,actor_id,kind)""")
    op.execute("""ALTER TABLE fm.consents ADD CONSTRAINT consents_scenario_target
        UNIQUE(tenant_id,id,farm_id)""")
    op.execute("""CREATE FUNCTION fm.scenario_consent_active(p_tenant uuid, p_consent uuid,
        p_farm uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path=pg_catalog AS $$ SELECT EXISTS (SELECT FROM fm.consents c
        WHERE c.tenant_id=p_tenant AND c.id=p_consent AND c.farm_id=p_farm AND c.version=1
        AND c.purpose='margin_analysis' AND c.revoked_at IS NULL
        AND c.expires_at>clock_timestamp() AND c.fields @> ARRAY['area','crop','expenses','sales']) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.scenario_consent_active(uuid,uuid,uuid) FROM PUBLIC")
    op.execute(
        "GRANT EXECUTE ON FUNCTION fm.scenario_consent_active(uuid,uuid,uuid) TO farmmargin_app"
    )

    op.execute(f"""CREATE TABLE fm.scenario_runs(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        consent_id uuid NOT NULL,
        job_id uuid NOT NULL,
        job_kind text NOT NULL DEFAULT 'scenario-run' CHECK(job_kind='scenario-run'),
        actor_membership_id uuid NOT NULL,
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        submission_sha256 text NOT NULL CHECK(submission_sha256 {SHA}),
        request jsonb NOT NULL CHECK(jsonb_typeof(request)='object'),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object'),
        seed_source text NOT NULL CHECK(seed_source IN ('CLIENT','DERIVED_FROM_REQUEST_SHA256')),
        created_at timestamptz NOT NULL,
        result jsonb CHECK(jsonb_typeof(result)='object'),
        result_sha256 text CHECK(result_sha256 {SHA}),
        outcome text CHECK(outcome IN ('SUCCEEDED','TIMED_OUT')),
        finished_at timestamptz,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        UNIQUE(tenant_id,job_id),
        CHECK(num_nonnulls(result,result_sha256,outcome,finished_at) IN (0,4)),
        CHECK(finished_at >= created_at),
        CHECK(result IS NULL OR (result->'seed' = settings->'seed'
            AND result->>'season_id' = request->>'season_id'
            AND result->>'data_label' = request->>'data_label'
            AND (outcome='TIMED_OUT') = (result->'monte_carlo'->>'status' = 'TIMEOUT'))),
        FOREIGN KEY(tenant_id,consent_id,farm_id) REFERENCES fm.consents(tenant_id,id,farm_id),
        FOREIGN KEY(tenant_id,job_id,consent_id,actor_membership_id,job_kind)
            REFERENCES fm.jobs(tenant_id,id,consent_id,actor_id,kind),
        FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("CREATE INDEX scenario_runs_farm ON fm.scenario_runs(tenant_id,farm_id,created_at)")
    # Request columns are fixed at insert; the result is set once, after the job SUCCEEDED.
    op.execute(f"""CREATE FUNCTION fm.scenario_runs_guard() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_OP <> 'UPDATE' THEN
                RAISE EXCEPTION 'Scenario runs are never deleted';
            END IF;
            IF OLD.result IS NOT NULL THEN
                RAISE EXCEPTION 'A scenario run result is written once';
            END IF;
            IF NEW.result IS NULL OR ({NEW_ROW}) IS DISTINCT FROM ({OLD_ROW}) THEN
                RAISE EXCEPTION 'A scenario run request is append-only';
            END IF;
            IF NOT EXISTS (SELECT FROM fm.jobs j WHERE j.tenant_id=NEW.tenant_id
                AND j.id=NEW.job_id AND j.status='SUCCEEDED') THEN
                RAISE EXCEPTION 'A scenario run result needs its succeeded job';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER scenario_runs_guard BEFORE UPDATE OR DELETE
        ON fm.scenario_runs FOR EACH ROW EXECUTE FUNCTION fm.scenario_runs_guard()""")
    op.execute("""CREATE TRIGGER scenario_runs_no_truncate BEFORE TRUNCATE
        ON fm.scenario_runs FOR EACH STATEMENT EXECUTE FUNCTION fm.scenario_runs_guard()""")
    owner = f"""actor_membership_id={MEMBER} AND EXISTS (SELECT FROM fm.farm_owners o
        WHERE o.tenant_id=scenario_runs.tenant_id AND o.farm_id=scenario_runs.farm_id
        AND o.membership_id={MEMBER})"""
    consent = (
        "fm.scenario_consent_active(scenario_runs.tenant_id,scenario_runs.consent_id,"
        "scenario_runs.farm_id)"
    )
    op.execute("ALTER TABLE fm.scenario_runs ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.scenario_runs FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.scenario_runs TO farmmargin_app
        USING (tenant_id={TENANT})
        WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
    op.execute(f"""CREATE POLICY owner_only ON fm.scenario_runs AS RESTRICTIVE
        TO farmmargin_app USING ({owner}) WITH CHECK ({owner})""")
    op.execute(f"""CREATE POLICY consent_live ON fm.scenario_runs AS RESTRICTIVE
        TO farmmargin_app USING ({consent}) WITH CHECK ({consent})""")
    op.execute("GRANT SELECT, INSERT ON fm.scenario_runs TO farmmargin_app")
    op.execute(
        "GRANT UPDATE(result,result_sha256,outcome,finished_at) ON fm.scenario_runs TO farmmargin_app"
    )


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
