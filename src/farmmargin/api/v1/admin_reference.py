"""Restricted reference review (`/admin/...`): F03 catalog products and label rule versions, F11
scheme rule versions.

Authors (operator, agronomist reviewer) post drafts; a different agronomist reviewer approves or
publishes the latest draft, or ends a live entry. Every call needs an `Idempotency-Key`: a retry
with the same request replays the stored revision (200), a different request under the same key is
a 409. Farmers and other roles get 403. See `application/reference_review.py` for the rules.
"""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.application.reference_review import (
    AUTHOR_ROLES,
    RefAction,
    ReferenceRow,
    RefKind,
    ReviewRejected,
    check_draft,
    check_review,
    document_sha256,
)
from farmmargin.core.clock import Clock
from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.core.errors import AppError
from farmmargin.infrastructure import reference_store

router = APIRouter(prefix="/api/v1/admin", tags=["reference-review"])
DOCUMENT_LIMIT = 65_536


class DraftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(ge=0)
    document: dict[str, Any]

    @field_validator("document")
    @classmethod
    def bounded(cls, v: dict[str, Any]) -> dict[str, Any]:
        try:
            size = len(canonical_json(v))
        except (TypeError, ValueError):
            raise ValueError("Document must be canonical JSON without floats") from None
        if size > DOCUMENT_LIMIT:
            raise ValueError("Document too large")
        return v


class ReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ref_key: str = Field(min_length=1, max_length=256)
    revision: int = Field(ge=1)
    action: RefAction
    review_valid_until: AwareDatetime | None = None


class RevisionOut(BaseModel):
    kind: RefKind
    ref_key: str
    revision: int
    action: RefAction
    reviews_revision: int | None
    document_sha256: str
    recorded_at: AwareDatetime
    created: bool


def _out(row: ReferenceRow, created: bool) -> RevisionOut:
    return RevisionOut(
        kind=row.kind,
        ref_key=row.ref_key,
        revision=row.revision,
        action=row.action,
        reviews_revision=row.reviews_revision,
        document_sha256=document_sha256(row.document),
        recorded_at=row.recorded_at,
        created=created,
    )


async def _write(
    ctx: Context,
    clock: Clock,
    kind: RefKind,
    idempotency_key: UUID,
    request: BaseModel,
    response: Response,
) -> RevisionOut:
    if ctx.member.role not in AUTHOR_ROLES:
        raise denied()
    key = str(idempotency_key)
    request_sha = canonical_hash({"kind": kind, "request": request.model_dump(mode="json")})
    await reference_store.lock_kind(ctx.db, ctx.member.tenant_id, kind)
    try:
        prior = await reference_store.by_idempotency(ctx.db, key)
        if prior is not None:
            if prior.request_sha256 != request_sha or prior.row.actor_id != str(
                ctx.member.membership_id
            ):
                raise AppError(
                    code="IDEMPOTENCY_CONFLICT",
                    message="Idempotency-Key reused with a different request",
                    status_code=409,
                )
            response.status_code = 200
            return _out(prior.row, created=False)
        rows = await reference_store.load(ctx.db, kind)
    except reference_store.StoredReferenceCorrupt:
        raise AppError(
            code="REFERENCE_INTEGRITY",
            message="Reference log failed integrity check",
            status_code=500,
        ) from None
    now = clock.now_utc()
    actor = str(ctx.member.membership_id)
    try:
        if isinstance(request, DraftIn):
            ref, document = check_draft(
                kind, rows, request.document, request.expected_revision, ctx.member.role
            )
            action: RefAction = "DRAFT"
            reviews: int | None = None
        else:
            assert isinstance(request, ReviewIn)
            ref, action, reviews = request.ref_key, request.action, request.revision
            document = check_review(
                kind,
                rows,
                ref,
                request.revision,
                request.action,
                actor=actor,
                role=ctx.member.role,
                now=now,
                review_valid_until=request.review_valid_until,
            )
    except ReviewRejected as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=exc.status) from None
    row = ReferenceRow(
        kind=kind,
        ref_key=ref,
        revision=1 + sum(1 for r in rows if r.ref_key == ref),
        action=action,
        reviews_revision=reviews,
        document=document,
        actor_id=actor,
        recorded_at=now,
    )
    await reference_store.insert(ctx.db, ctx.member.tenant_id, row, key, request_sha)
    out = _out(row, created=True)
    await ctx.audit("REFERENCE_REVISION_APPENDED", out)
    return out


IdemKey = Annotated[UUID, Header()]
Now = Annotated[Clock, Depends(get_clock)]


@router.post("/catalog/revisions", status_code=201)
async def draft_product(
    body: DraftIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RevisionOut:
    return await _write(ctx, clock, "CATALOG_PRODUCT", idempotency_key, body, response)


@router.post("/catalog/reviews", status_code=201)
async def review_product(
    body: ReviewIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RevisionOut:
    return await _write(ctx, clock, "CATALOG_PRODUCT", idempotency_key, body, response)


@router.post("/label-rules/revisions", status_code=201)
async def draft_label_rule(
    body: DraftIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RevisionOut:
    return await _write(ctx, clock, "LABEL_RULE", idempotency_key, body, response)


@router.post("/label-rules/reviews", status_code=201)
async def review_label_rule(
    body: ReviewIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RevisionOut:
    return await _write(ctx, clock, "LABEL_RULE", idempotency_key, body, response)


@router.post("/scheme-rules/revisions", status_code=201)
async def draft_scheme_rule(
    body: DraftIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RevisionOut:
    return await _write(ctx, clock, "SCHEME_RULE", idempotency_key, body, response)


@router.post("/scheme-rules/reviews", status_code=201)
async def review_scheme_rule(
    body: ReviewIn, ctx: Authorized, clock: Now, idempotency_key: IdemKey, response: Response
) -> RevisionOut:
    return await _write(ctx, clock, "SCHEME_RULE", idempotency_key, body, response)
