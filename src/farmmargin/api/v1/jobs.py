import json
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Header, Query
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy import text

from farmmargin.api.v1.identity import Authorized
from farmmargin.core.errors import AppError
from farmmargin.infrastructure import jobs

router = APIRouter(prefix="/api/v1/jobs", tags=["jobs"])


class ReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent_id: UUID


class Job(BaseModel):
    id: UUID
    status: Literal["QUEUED", "RUNNING", "FAILED", "SUCCEEDED", "CANCELLED"]
    attempt: int
    result_ref: UUID | None


@router.get("/{job_id}")
async def get_job(job_id: UUID, ctx: Authorized) -> Job:
    row = (
        (
            await ctx.db.execute(
                text("SELECT id,status,attempt,result_ref FROM fm.jobs WHERE id=:id"),
                {"id": job_id},
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise AppError(code="NOT_FOUND", message="Job unavailable", status_code=404)
    result = Job.model_validate(row)
    if result.result_ref and not await jobs.allowed(ctx.db, result.result_ref):
        result.result_ref = None
    return result


@router.post("/consent-review", status_code=202)
async def request_review(
    body: ReviewRequest, ctx: Authorized, idempotency_key: Annotated[UUID, Header()]
) -> Job:
    job = await jobs.enqueue(
        ctx.db,
        ctx.member.tenant_id,
        ctx.member.membership_id,
        body.consent_id,
        idempotency_key,
        ctx.trace_id,
    )
    return await get_job(job, ctx)


@router.post("/{job_id}/cancel")
async def cancel_job(job_id: UUID, ctx: Authorized) -> Job:
    await jobs.cancel(ctx.db, job_id, ctx.trace_id)
    return await get_job(job_id, ctx)


@router.get("/{job_id}/events", responses={200: {"content": {"text/event-stream": {}}}})
async def events(
    job_id: UUID,
    ctx: Authorized,
    last_event_id: Annotated[int, Header(ge=0, le=2**63 - 1)] = 0,
    limit: Annotated[int, Query(ge=1, le=128)] = 64,
) -> Response:
    await get_job(job_id, ctx)
    rows = await ctx.db.execute(
        text("""SELECT seq,kind,state FROM fm.job_events WHERE job_id=:id AND seq>:seq
        ORDER BY seq LIMIT :limit"""),
        dict(id=job_id, seq=last_event_id, limit=limit),
    )
    frames = [
        f"id: {r.seq}\nevent: {r.kind}\ndata: {json.dumps({'state': r.state})}\n\n" for r in rows
    ]
    return Response(
        "retry: 1000\n\n" + "".join(frames),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store"},
    )
