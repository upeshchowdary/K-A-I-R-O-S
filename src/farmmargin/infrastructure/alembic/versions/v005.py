"""Actor-scoped durable jobs, fenced attempts and ordered event journal."""

from alembic import op

revision = "005_durable_jobs"
down_revision = "004_identity_consent"


def upgrade() -> None:
    op.execute("""ALTER TABLE fm.jobs
      ADD actor_id uuid, ADD consent_id uuid, ADD attempt_id uuid,
      ADD event_seq bigint NOT NULL DEFAULT 0, ADD result_ref uuid,
      ADD FOREIGN KEY(tenant_id,actor_id) REFERENCES fm.memberships(tenant_id,id),
      ADD FOREIGN KEY(tenant_id,consent_id) REFERENCES fm.consents(tenant_id,id),
      ADD CHECK ((status='RUNNING')=(attempt_id IS NOT NULL AND lease_until IS NOT NULL)) NOT VALID""")
    op.execute("""CREATE TABLE fm.job_events (
      tenant_id uuid NOT NULL, job_id uuid NOT NULL, seq bigint NOT NULL CHECK(seq>0),
      kind text NOT NULL CHECK(kind IN ('accepted','progress','evidence','validated_result','approval_required','error','done')),
      state text NOT NULL CHECK(state IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED')),
      recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY(tenant_id,job_id,seq), FOREIGN KEY(tenant_id,job_id) REFERENCES fm.jobs(tenant_id,id))""")
    op.execute("ALTER TABLE fm.job_events ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.job_events FORCE ROW LEVEL SECURITY")
    tenant = "tenant_id=nullif(current_setting('fm.tenant_id',true),'')::uuid"
    actor = "actor_id=nullif(current_setting('fm.member_id',true),'')::uuid"
    op.execute("DROP POLICY tenant_scope ON fm.jobs")
    op.execute(
        f"CREATE POLICY own_job ON fm.jobs TO farmmargin_app USING ({tenant} AND {actor}) WITH CHECK ({tenant} AND {actor})"
    )
    op.execute("DROP POLICY tenant_scope ON fm.outbox")
    for table in ("outbox", "job_events"):
        scope = f"{tenant} AND EXISTS(SELECT FROM fm.jobs j WHERE j.tenant_id={table}.tenant_id AND j.id={table}.job_id)"
        op.execute(
            f"CREATE POLICY own_job_rows ON fm.{table} TO farmmargin_app USING ({scope}) WITH CHECK ({scope})"
        )
    op.execute("GRANT SELECT,INSERT ON fm.job_events TO farmmargin_app")
    op.execute(
        "GRANT UPDATE(status,attempt,attempt_id,due_at,lease_until,event_seq,result_ref) ON fm.jobs TO farmmargin_app"
    )
    op.execute("GRANT UPDATE(delivered_at) ON fm.outbox TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the pre-upgrade backup to a separate database.")
