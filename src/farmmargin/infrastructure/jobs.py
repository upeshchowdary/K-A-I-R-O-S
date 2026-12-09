"""PostgreSQL-backed durable jobs (consent review, F02 scenario runs). Each call uses its caller's
transaction."""

from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.contracts import canonical_hash
from farmmargin.core.errors import AppError

# fm.jobs.kind (migration 024): which handler runs the job.
JobKind = Literal["consent-review", "scenario-run"]


async def allowed(db: AsyncSession, consent: UUID) -> bool:
    # Consent RLS resolves the current member, identity, tenant, role and farm owner.
    return bool(
        await db.scalar(
            text("""SELECT true FROM fm.consents WHERE id=:id AND
        revoked_at IS NULL AND expires_at>clock_timestamp() AND version=1 FOR SHARE"""),
            {"id": consent},
        )
    )


async def emit(db: AsyncSession, job: UUID, kind: str, trace: str) -> None:
    row = (
        await db.execute(
            text("""UPDATE fm.jobs SET event_seq=event_seq+1 WHERE id=:id
        RETURNING tenant_id,actor_id,status,event_seq"""),
            {"id": job},
        )
    ).one()
    args = dict(
        t=row.tenant_id,
        a=row.actor_id,
        id=job,
        k=kind,
        s=row.status,
        n=row.event_seq,
        tr=trace,
        digest=canonical_hash([str(job), row.event_seq, kind, row.status]),
    )
    await db.execute(
        text("""INSERT INTO fm.job_events(tenant_id,job_id,seq,kind,state)
        VALUES (:t,:id,:n,:k,:s)"""),
        args,
    )
    await db.execute(
        text("""INSERT INTO fm.audit_events(tenant_id,actor_membership_id,trace_id,kind,payload_sha256)
        VALUES (:t,:a,:tr,:k,:digest)"""),
        args,
    )


async def enqueue(
    db: AsyncSession,
    tenant: UUID,
    actor: UUID,
    consent: UUID,
    key: UUID,
    trace: str,
    *,
    kind: JobKind = "consent-review",
) -> UUID:
    if not await allowed(db, consent):
        raise AppError(code="FORBIDDEN", message="Active owned consent required", status_code=403)
    args = dict(t=tenant, a=actor, c=consent, k=f"{kind}:{actor}:{key}", kind=kind)
    job = await db.scalar(
        text("""INSERT INTO fm.jobs(tenant_id,actor_id,consent_id,run_key,status,due_at,kind)
        VALUES(:t,:a,:c,:k,'QUEUED',clock_timestamp(),:kind) ON CONFLICT(tenant_id,run_key) DO NOTHING RETURNING id"""),
        args,
    )
    if job is None:
        prior = (
            await db.execute(
                text("SELECT id,consent_id FROM fm.jobs WHERE tenant_id=:t AND run_key=:k"), args
            )
        ).one()
        if prior.consent_id != consent:
            raise AppError(code="CONFLICT", message="Idempotency key already used", status_code=409)
        return UUID(str(prior.id))
    job_id = UUID(str(job))
    await db.execute(
        text("""INSERT INTO fm.outbox(tenant_id,job_id,event_key,due_at)
        VALUES(:t,:id,:k,clock_timestamp())"""),
        args | {"id": job_id},
    )
    await emit(db, job_id, "accepted", trace)
    return job_id


async def terminal(db: AsyncSession, job: UUID, status: str, trace: str) -> None:
    await db.execute(
        text("""UPDATE fm.jobs SET status=:status,attempt_id=NULL,lease_until=NULL,
        result_ref=CASE WHEN :status='SUCCEEDED' AND kind='consent-review' THEN consent_id END
        WHERE id=:id"""),
        dict(id=job, status=status),
    )
    await db.execute(
        text(
            "UPDATE fm.outbox SET delivered_at=clock_timestamp() WHERE job_id=:id AND delivered_at IS NULL"
        ),
        {"id": job},
    )
    if status != "CANCELLED":
        await emit(db, job, "validated_result" if status == "SUCCEEDED" else "error", trace)
    await emit(db, job, "done", trace)


async def status(db: AsyncSession, job: UUID) -> str | None:
    value = await db.scalar(text("SELECT status FROM fm.jobs WHERE id=:id"), {"id": job})
    return None if value is None else str(value)


async def cancel(db: AsyncSession, job: UUID, trace: str) -> None:
    status = await db.scalar(
        text("SELECT status FROM fm.jobs WHERE id=:id FOR UPDATE"), {"id": job}
    )
    if status is None:
        raise AppError(code="NOT_FOUND", message="Job unavailable", status_code=404)
    if status == "CANCELLED":
        return
    if status not in ("QUEUED", "RUNNING"):
        raise AppError(code="CONFLICT", message="Job already finished", status_code=409)
    await terminal(db, job, "CANCELLED", trace)


async def claim(
    db: AsyncSession, trace: str, *, kind: JobKind = "consent-review"
) -> tuple[UUID, UUID] | None:
    """Claim the next due job of this kind (a worker only runs the kind it has a handler for)."""
    row = (
        await db.execute(
            text("""SELECT j.id,j.consent_id,j.attempt FROM fm.jobs j JOIN fm.outbox o
        ON o.job_id=j.id AND o.tenant_id=j.tenant_id WHERE o.delivered_at IS NULL AND j.kind=:kind
        AND ((j.status='QUEUED' AND j.due_at<=clock_timestamp())
        OR (j.status='RUNNING' AND j.lease_until<=clock_timestamp()))
        ORDER BY j.due_at,j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED"""),
            {"kind": kind},
        )
    ).one_or_none()
    if row is None:
        return None
    if row.attempt >= 3 or not await allowed(db, row.consent_id):
        await terminal(db, row.id, "FAILED", trace)
        return None
    token = uuid4()
    await db.execute(
        text("""UPDATE fm.jobs SET status='RUNNING',attempt=attempt+1,attempt_id=:token,
        lease_until=clock_timestamp()+interval '30 seconds' WHERE id=:id"""),
        dict(id=row.id, token=token),
    )
    await emit(db, row.id, "progress", trace)
    return row.id, token


async def heartbeat(db: AsyncSession, job: UUID, attempt: UUID) -> bool:
    return bool(
        await db.scalar(
            text("""UPDATE fm.jobs SET lease_until=clock_timestamp()+interval '30 seconds'
        WHERE id=:id AND status='RUNNING' AND attempt_id=:a AND lease_until>clock_timestamp() RETURNING true"""),
            dict(id=job, a=attempt),
        )
    )


async def finish(
    db: AsyncSession, job: UUID, attempt: UUID, trace: str, *, retryable: bool = False
) -> bool:
    row = (
        await db.execute(
            text("""SELECT consent_id,attempt FROM fm.jobs WHERE id=:id AND status='RUNNING'
        AND attempt_id=:a AND lease_until>clock_timestamp() FOR UPDATE"""),
            dict(id=job, a=attempt),
        )
    ).one_or_none()
    if row is None:
        return False
    if not await allowed(db, row.consent_id):
        await terminal(db, job, "FAILED", trace)
    elif retryable and row.attempt < 3:
        await db.execute(
            text("""UPDATE fm.jobs SET status='QUEUED',attempt_id=NULL,lease_until=NULL,
            due_at=clock_timestamp()+make_interval(secs=>power(2,attempt)::integer) WHERE id=:id"""),
            {"id": job},
        )
        await emit(db, job, "progress", trace)
    else:
        await terminal(db, job, "FAILED" if retryable else "SUCCEEDED", trace)
    return True
