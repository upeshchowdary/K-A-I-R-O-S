"""Farm event log and season ledger reads (F01 events, F07 margin, C02 cashflow).

Only the verified farm owner (role `farmer`) may post or read. Each call names a consent that is
rechecked under a share lock in the same transaction as the write or read. Server time stamps
recording and availability; idempotent retries reuse the stored stamps, so a retry with identical
content replays and a retry with different content is a 409.
"""

from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, Context, denied
from farmmargin.application.crop_schedule import (
    ScheduleRejected,
    SeasonSchedule,
    reviewed_profiles,
    season_schedule,
)
from farmmargin.application.farm_ledger import (
    CASHFLOW_FIELDS,
    FARMER_QUALITY,
    FARMER_SOURCE,
    MARGIN,
    MARGIN_FIELDS,
    MIN_YEAR,
    RECORDS,
    SNAPSHOT_SECTIONS,
    FarmerKind,
    IntakeRejected,
    TargetNotFound,
    canonical_uuid,
    check_intake,
    outstanding_paise,
    similar_posting,
    write_scope,
)
from farmmargin.core.clock import Clock, local_india_date
from farmmargin.core.contracts import canonical_json, storable_text
from farmmargin.core.errors import AppError
from farmmargin.domain.farm import (
    ConsentGuard,
    ConsentRevokedError,
    EventRejected,
    FarmDigitalTwin,
    FarmEventInput,
    FieldGeometryVersion,
    IdempotencyConflict,
    RevisionConflict,
    SeasonState,
)
from farmmargin.domain.farm.events import EVENT_CONSENT_PURPOSE
from farmmargin.domain.farm.ledger import LedgerTotals, PostedEntry
from farmmargin.domain.outcomes import (
    SeasonCashflow,
    SeasonMargin,
    compute_season_margin,
    season_cashflow,
)
from farmmargin.infrastructure import farm_store
from farmmargin.infrastructure.consent import permits_processing

router = APIRouter(prefix="/api/v1", tags=["farm-ledger"])
PAYLOAD_LIMIT = 16_384
MAX_REVISION = 2**53  # past any real log, and within what the store can hold


class EventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent_id: UUID
    kind: FarmerKind
    effective_at: AwareDatetime
    expected_revision: Annotated[int | None, Field(ge=0)] = None
    payload: dict[str, Any]

    @field_validator("effective_at")
    @classmethod
    def convertible(cls, v: datetime) -> datetime:
        try:
            v.astimezone(UTC)  # the first and last hours of the calendar cannot be moved to UTC
        except OverflowError:
            raise ValueError("Not a usable instant") from None
        return v

    @field_validator("expected_revision")
    @classmethod
    def storable(cls, v: int | None) -> int | None:
        if v is not None and v > MAX_REVISION:
            raise ValueError("No such revision")
        return v

    @field_validator("payload")
    @classmethod
    def bounded(cls, v: dict[str, Any]) -> dict[str, Any]:
        try:
            size = len(canonical_json(v))
        except (TypeError, ValueError):
            raise ValueError("Payload must be canonical JSON without floats") from None
        if size > PAYLOAD_LIMIT:
            raise ValueError("Payload too large")
        if not storable_text(v):
            raise ValueError("Text holds characters that cannot be stored")
        return v


class EventOut(BaseModel):
    event_id: UUID
    sequence: int
    kind: str
    revision: int
    created: bool
    possible_duplicate_of: UUID | None = None  # an identical active posting already exists


def _missing() -> AppError:
    return AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)


def _rejected(code: str, exc: Exception, status: int = 422) -> AppError:
    return AppError(code=code, message=str(exc)[:200] or code, status_code=status)


async def _permits(
    ctx: Context, consent: UUID, farm: UUID, purposes: frozenset[str], fields: frozenset[str]
) -> bool:
    for purpose in sorted(purposes):
        if await permits_processing(
            ctx.db, consent_id=consent, farm_id=farm, purpose=purpose, fields=fields, version=1
        ):
            return True
    return False


async def _consented(
    ctx: Context, consent: UUID, farm: UUID, purposes: frozenset[str], fields: frozenset[str]
) -> None:
    if await _permits(ctx, consent, farm, purposes, fields):
        return
    raise AppError(
        code="CONSENT_REQUIRED", message="Active consent for this data required", status_code=403
    )


async def _twin(ctx: Context, farm: UUID, name: str, guard: ConsentGuard) -> FarmDigitalTwin:
    try:
        return await farm_store.load_twin(ctx.db, ctx.member.tenant_id, farm, name, guard)
    except farm_store.StoredLogCorrupt:
        raise AppError(
            code="LEDGER_INTEGRITY", message="Farm log failed integrity check", status_code=500
        ) from None


@router.post("/farms/{farm_id}/events", status_code=201)
async def post_event(
    farm_id: UUID,
    body: EventIn,
    ctx: Authorized,
    response: Response,
    clock: Annotated[Clock, Depends(get_clock)],
    idempotency_key: Annotated[UUID, Header()],
) -> EventOut:
    if ctx.member.role != "farmer":
        raise denied()
    name = await farm_store.owned_farm_name(ctx.db, farm_id, lock=True)
    if name is None:
        raise _missing()
    purpose = EVENT_CONSENT_PURPOSE.get(body.kind, "farm_twin_management")
    twin = await _twin(ctx, farm_id, name, ConsentGuard(granted_purposes=frozenset({purpose})))
    try:
        purposes, field = write_scope(body.kind, body.payload, twin.events)
    except TargetNotFound as exc:
        raise _rejected("UNKNOWN_TARGET", exc) from None
    await _consented(ctx, body.consent_id, farm_id, purposes, frozenset({field}))
    if body.kind == "SEASON_STARTED" and canonical_uuid(body.payload.get("season_id")) is None:
        raise AppError(
            code="INVALID_SEASON_ID", message="season_id must be a lower-case UUID", status_code=422
        )
    now: datetime = clock.now_utc()
    key = str(idempotency_key)
    prior = twin.find_by_idempotency(key)
    if prior is None:
        try:
            check_intake(body.kind, body.payload, body.effective_at, now)
        except IntakeRejected as exc:
            raise _rejected(exc.code, exc) from None
    snap = twin.snapshot_incremental(tenant_id=str(ctx.member.tenant_id))
    duplicate = similar_posting(snap, body.kind, body.payload, prior.event_id if prior else None)
    try:
        ev, created = twin.append(
            FarmEventInput(
                event_id=prior.event_id if prior else str(uuid4()),
                tenant_id=str(ctx.member.tenant_id),
                farm_id=str(farm_id),
                actor_id=str(ctx.member.membership_id),
                kind=body.kind,
                effective_at=body.effective_at,
                recorded_at=prior.recorded_at if prior else now,
                available_at=prior.available_at if prior else now,
                source=FARMER_SOURCE,
                quality=FARMER_QUALITY,
                idempotency_key=key,
                expected_revision=body.expected_revision,
                payload=body.payload,
            )
        )
    except IdempotencyConflict as exc:
        raise _rejected("IDEMPOTENCY_CONFLICT", exc, 409) from None
    except RevisionConflict as exc:
        raise _rejected("REVISION_CONFLICT", exc, 409) from None
    except ConsentRevokedError as exc:
        raise _rejected("CONSENT_REQUIRED", exc, 403) from None
    except (EventRejected, ValueError) as exc:
        raise _rejected("EVENT_REJECTED", exc) from None
    if created:
        await farm_store.insert_event(ctx.db, ctx.member.tenant_id, ev)
    out = EventOut(
        event_id=UUID(ev.event_id),
        sequence=ev.sequence,
        kind=ev.kind,
        revision=twin.current_revision,
        created=created,
        possible_duplicate_of=UUID(duplicate) if duplicate else None,
    )
    if created:
        await ctx.audit("FARM_EVENT_APPENDED", out)
    else:
        response.status_code = 200
    return out


async def _season(
    ctx: Context,
    season_id: UUID,
    consent: UUID,
    fields: frozenset[str],
    purposes: frozenset[str] = MARGIN,
) -> tuple[FarmDigitalTwin, str]:
    if ctx.member.role != "farmer":
        raise denied()
    farm = await farm_store.season_farm(ctx.db, season_id)
    name = None if farm is None else await farm_store.owned_farm_name(ctx.db, farm, lock=False)
    if farm is None or name is None:
        raise _missing()
    await _consented(ctx, consent, farm, purposes, fields)
    # Reads append nothing, so no processing purpose is granted to the loaded twin.
    twin = await _twin(ctx, farm, name, ConsentGuard(granted_purposes=frozenset()))
    return twin, str(season_id)


@router.get("/seasons/{season_id}/cashflow")
async def get_cashflow(
    season_id: UUID, consent_id: Annotated[UUID, Query()], ctx: Authorized
) -> SeasonCashflow:
    twin, sid = await _season(ctx, season_id, consent_id, CASHFLOW_FIELDS)
    return season_cashflow(twin.snapshot(tenant_id=twin.tenant_id), sid)


@router.get("/seasons/{season_id}/margin")
async def get_margin(
    season_id: UUID, consent_id: Annotated[UUID, Query()], ctx: Authorized
) -> SeasonMargin:
    twin, sid = await _season(ctx, season_id, consent_id, MARGIN_FIELDS)
    return compute_season_margin(twin.snapshot(tenant_id=twin.tenant_id), sid)


@router.get("/seasons/{season_id}/schedule")
async def get_schedule(
    season_id: UUID,
    consent_id: Annotated[UUID, Query()],
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    observed_stage: Annotated[str | None, Query(min_length=1, max_length=64)] = None,
) -> SeasonSchedule:
    """Stage and activity windows from the reviewed crop profile; calendar only, never advice to
    apply inputs. `observed_stage` is the stage the farmer sees in the field, if any."""
    twin, sid = await _season(ctx, season_id, consent_id, frozenset({"crop"}), RECORDS)
    season = twin.snapshot(tenant_id=twin.tenant_id).seasons.get(sid)
    if season is None:
        raise _missing()
    try:
        registry, catalog = reviewed_profiles()
    except (OSError, ValueError):
        raise AppError(
            code="REFERENCE_INTEGRITY", message="Crop profiles failed validation", status_code=500
        ) from None
    try:
        return season_schedule(
            season,
            registry,
            catalog,
            today=local_india_date(clock.now_utc()),
            observed_stage=observed_stage,
        )
    except ScheduleRejected as exc:
        raise _rejected(exc.code, exc) from None


class SnapshotMoney(BaseModel):
    totals: LedgerTotals
    entries: list[PostedEntry]  # every posting known at as_of, including corrected ones
    corrected_event_ids: list[str]
    outstanding_paise: dict[str, int]  # open credit bills and unpaid sales or subsidy, by posting


class SnapshotOut(BaseModel):
    """Farm records as the system knew them at `as_of`.

    `as_of` selects what had been recorded by that instant, not what happened by then: a July bill
    first entered in August is absent from a 31 July view. Sections the consent does not cover are
    null and listed in `withheld`, never shown as empty.
    """

    farm_id: UUID
    revision: int
    as_of: datetime
    basis: Literal["RECORDED_BY_AS_OF"] = "RECORDED_BY_AS_OF"
    fields: dict[str, FieldGeometryVersion] | None = None
    geometry_history: dict[str, list[FieldGeometryVersion]] | None = None
    seasons: dict[str, SeasonState] | None = None
    money: SnapshotMoney | None = None
    withheld: list[str]


@router.get("/farms/{farm_id}/snapshot")
async def get_snapshot(
    farm_id: UUID,
    consent_id: Annotated[UUID, Query()],
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
    as_of: Annotated[AwareDatetime | None, Query()] = None,
) -> SnapshotOut:
    if ctx.member.role != "farmer":
        raise denied()
    name = await farm_store.owned_farm_name(ctx.db, farm_id, lock=False)
    if name is None:
        raise _missing()
    if as_of is not None and as_of.year < MIN_YEAR:
        raise AppError(code="INVALID_AS_OF", message="as_of is too long ago", status_code=422)
    if as_of is not None and as_of > clock.now_utc():
        raise AppError(
            code="FUTURE_AS_OF", message="as_of cannot be in the future", status_code=422
        )
    allowed = {
        section
        for section, (purposes, fields) in SNAPSHOT_SECTIONS.items()
        if await _permits(ctx, consent_id, farm_id, purposes, fields)
    }
    if not allowed:
        raise AppError(
            code="CONSENT_REQUIRED",
            message="Active consent for this data required",
            status_code=403,
        )
    twin = await _twin(ctx, farm_id, name, ConsentGuard(granted_purposes=frozenset()))
    snap = twin.snapshot(tenant_id=twin.tenant_id, as_of=as_of)
    money = None
    if "money" in allowed:
        money = SnapshotMoney(
            totals=snap.totals,
            entries=list(snap.ledger.values()),
            corrected_event_ids=list(snap.corrected_event_ids),
            outstanding_paise=outstanding_paise(snap),
        )
    return SnapshotOut(
        farm_id=farm_id,
        revision=snap.revision,
        as_of=snap.as_of,
        fields=snap.fields if "fields" in allowed else None,
        geometry_history=snap.geometry_history if "fields" in allowed else None,
        seasons=snap.seasons if "seasons" in allowed else None,
        money=money,
        withheld=sorted(set(SNAPSHOT_SECTIONS) - allowed),
    )
