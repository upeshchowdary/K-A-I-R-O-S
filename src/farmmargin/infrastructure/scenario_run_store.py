"""PostgreSQL F02 scenario runs (migration 024_scenario_runs): requester-only, farm-owner-only RLS
while the run's `margin_analysis` consent is active. The request is append-only; the result is
written once, after the run's job has SUCCEEDED (trigger-enforced).

Loaded requests and results are re-hashed and re-validated, so an edited row fails closed.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError
from farmmargin.domain.scenarios import ScenarioComparison, ScenarioRequest, SimulationSettings

SeedSource = Literal["CLIENT", "DERIVED_FROM_REQUEST_SHA256"]
Outcome = Literal["SUCCEEDED", "TIMED_OUT"]


class StoredRunCorrupt(RuntimeError):
    """A stored request or result no longer matches its hash or contract."""


@dataclass(frozen=True)
class StoredRun:
    run_id: UUID
    farm_id: UUID
    consent_id: UUID
    job_id: UUID
    job_status: str
    actor_id: UUID
    submission_sha256: str
    request: ScenarioRequest
    request_sha256: str
    settings: SimulationSettings
    seed_source: SeedSource
    created_at: datetime
    result: ScenarioComparison | None
    outcome: Outcome | None
    finished_at: datetime | None


_COLS = """r.id,r.farm_id,r.consent_id,r.job_id,j.status AS job_status,r.actor_membership_id,
    r.submission_sha256,r.request,r.request_sha256,r.settings,r.seed_source,r.created_at,
    r.result,r.result_sha256,r.outcome,r.finished_at"""


def _run(r: Any) -> StoredRun:
    m = r._mapping
    if canonical_hash(m["request"]) != m["request_sha256"] or (
        m["result"] is not None and canonical_hash(m["result"]) != m["result_sha256"]
    ):
        raise StoredRunCorrupt("Stored scenario run failed integrity check")
    try:
        request = ScenarioRequest.model_validate_json(canonical_json(m["request"]))
        settings = SimulationSettings.model_validate_json(canonical_json(m["settings"]))
        result = (
            None
            if m["result"] is None
            else ScenarioComparison.model_validate_json(canonical_json(m["result"]))
        )
    except ValueError:
        raise StoredRunCorrupt("Stored scenario run failed validation") from None
    return StoredRun(
        run_id=m["id"],
        farm_id=m["farm_id"],
        consent_id=m["consent_id"],
        job_id=m["job_id"],
        job_status=m["job_status"],
        actor_id=m["actor_membership_id"],
        submission_sha256=m["submission_sha256"],
        request=request,
        request_sha256=m["request_sha256"],
        settings=settings,
        seed_source=m["seed_source"],
        created_at=m["created_at"],
        result=result,
        outcome=m["outcome"],
        finished_at=m["finished_at"],
    )


async def _one(db: AsyncSession, where: str, args: dict[str, Any]) -> StoredRun | None:
    r = (
        await db.execute(
            text(f"""SELECT {_COLS} FROM fm.scenario_runs r JOIN fm.jobs j
            ON j.tenant_id=r.tenant_id AND j.id=r.job_id WHERE {where}"""),
            args,
        )
    ).first()
    return None if r is None else _run(r)


async def get(db: AsyncSession, run_id: UUID) -> StoredRun | None:
    return await _one(db, "r.id=:v", {"v": run_id})


async def by_idempotency(db: AsyncSession, key: str) -> StoredRun | None:
    return await _one(db, "r.idempotency_key=:v", {"v": key})


async def for_job(db: AsyncSession, job_id: UUID) -> StoredRun | None:
    return await _one(db, "r.job_id=:v", {"v": job_id})


async def lock(db: AsyncSession, farm: UUID) -> None:
    """Serialize run submissions of one farm (idempotency lookup and insert are one step)."""
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"fm.scenario_runs:{farm}"},
    )


async def insert_run(
    db: AsyncSession,
    *,
    tenant: UUID,
    actor: UUID,
    run_id: UUID,
    farm: UUID,
    consent_id: UUID,
    job_id: UUID,
    idempotency_key: str,
    submission_sha256: str,
    request: ScenarioRequest,
    request_sha256: str,
    settings: SimulationSettings,
    seed_source: SeedSource,
) -> None:
    doc = request.model_dump(mode="json")
    if canonical_hash(doc) != request_sha256:
        raise ValueError("Request hash does not describe the request")
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.scenario_runs(tenant_id,id,farm_id,consent_id,job_id,
                actor_membership_id,idempotency_key,submission_sha256,request,request_sha256,
                settings,seed_source,created_at) VALUES (:t,:id,:farm,:consent,:job,:actor,:idem,
                :sub,CAST(:req AS jsonb),:req_sha,CAST(:settings AS jsonb),:seed,
                clock_timestamp())"""),
                dict(
                    t=tenant,
                    id=run_id,
                    farm=farm,
                    consent=consent_id,
                    job=job_id,
                    actor=actor,
                    idem=idempotency_key,
                    sub=submission_sha256,
                    req=canonical_json(doc),
                    req_sha=request_sha256,
                    settings=canonical_json(settings.model_dump(mode="json")),
                    seed=seed_source,
                ),
            )
    except IntegrityError:
        raise AppError(
            code="WRITE_CONFLICT",
            message="Another request changed this record; reload and retry",
            status_code=409,
            retryable=True,
        ) from None


async def record_result(
    db: AsyncSession, run_id: UUID, result: ScenarioComparison, outcome: Outcome
) -> None:
    """Write the run's result once; the caller has just finished its job as SUCCEEDED."""
    doc = result.model_dump(mode="json")
    written = await db.scalar(
        text("""UPDATE fm.scenario_runs SET result=CAST(:doc AS jsonb),result_sha256=:sha,
        outcome=:outcome,finished_at=clock_timestamp() WHERE id=:id AND result IS NULL
        RETURNING true"""),
        dict(id=run_id, doc=canonical_json(doc), sha=canonical_hash(doc), outcome=outcome),
    )
    if written is not True:
        raise StoredRunCorrupt("Scenario run result already recorded or run not visible")
