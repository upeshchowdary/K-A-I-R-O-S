"""Deterministic append-only EventLedger and Living Farm Digital Twin projector (F01).

Invariants:
- An event is committed only after it validates against the current projected state; a
  rejected event leaves the log, the idempotency index and the snapshot untouched.
- The projection folds events in ledger ``sequence`` order (a correction always follows its
  target). Late events are resolved by effective time through supersession rules, so an
  observation's winner never depends on arrival order.
- The incremental snapshot and a from-scratch rebuild produce the identical ``state_sha256``
  in any process (no unordered collections are hashed).
"""

import threading
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import Field

from farmmargin.core.contracts import Freshness, NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.money import Money
from farmmargin.core.numeric import StrictModel
from farmmargin.core.units import normalize_quantity
from farmmargin.domain.agronomy.profiles import RegionId, SeasonId
from farmmargin.domain.farm.events import (
    EVENT_CONSENT_PURPOSE,
    LEDGER_KINDS,
    OBSERVATION_KINDS,
    QUALITY_RANK,
    STATE_EDIT_KINDS,
    ConsentRevokedError,
    EventQuality,
    EventRejected,
    FarmEvent,
    FarmEventKind,
    IdempotencyConflict,
    RevisionConflict,
    TenantIsolationError,
)
from farmmargin.domain.farm.geometry import FieldGeometryVersion, build_geometry_version
from farmmargin.domain.farm.ledger import (
    LedgerTotals,
    PostedEntry,
    active_entries,
    build_entry,
    check_posting,
    check_reversal,
    ledger_totals,
)

_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
SpatialSupport = Literal["COARSE_GRID", "POINT", "STATION", "FIELD_SENSOR"]
_WEATHER_CAVEATS: dict[str, str] = {
    "COARSE_GRID": "Coarse grid estimate; not a direct field-level rainfall measurement.",
    "POINT": "Model point estimate; not a direct field-level measurement.",
    "STATION": "Nearest station reference; not measured on this field.",
    "FIELD_SENSOR": "On-field sensor measurement.",
}
_MIN_CLEAR_PIXEL_FRACTION = Decimal("0.50")


class ObservationState(StrictModel):
    """One observation candidate; the winner per key is chosen by quality, then recency."""

    observation_key: NonEmpty
    field_id: NonEmpty
    value: str | int | bool
    unit: NonEmpty | None = None
    quality: EventQuality
    effective_at: UTCInstant
    available_at: UTCInstant
    source: NonEmpty
    event_id: NonEmpty
    sequence: int = Field(ge=1)

    def precedence(self) -> tuple[int, datetime, datetime, int]:
        return (QUALITY_RANK[self.quality], self.effective_at, self.available_at, self.sequence)


class WeatherSignalState(StrictModel):
    """Weather reference bound to a farm, with explicit spatial support and staleness."""

    source_id: NonEmpty
    spatial_support: SpatialSupport = "COARSE_GRID"
    grid_resolution_deg: Decimal | None = None
    freshness: Freshness
    is_field_measurement: bool = False
    caveat: NonEmpty
    effective_at: UTCInstant
    source_version: NonEmpty


class FieldIndexState(StrictModel):
    """Satellite spectral index state with mandatory cloud-mask/staleness gating."""

    source_id: NonEmpty
    index_name: NonEmpty
    value: Decimal | None = None
    clear_pixel_fraction: Decimal | None = Field(default=None, ge=0, le=1)
    freshness: Freshness
    is_valid: bool
    caveat: NonEmpty | None = None
    effective_at: UTCInstant


class SeasonState(StrictModel):
    """Seasonal crop registration pinned to its creation geometry version."""

    season_id: NonEmpty
    field_id: NonEmpty
    crop_id: NonEmpty
    variety_id: NonEmpty | None = None
    region_id: RegionId
    season: SeasonId
    sowing_date: date
    geometry_version: int = Field(ge=1)
    status: Literal["ACTIVE", "CLOSED"] = "ACTIVE"
    closed_at: date | None = None
    planned_budget_paise: int | None = Field(default=None, ge=0)  # None: not recorded
    verified_outcome_event_id: NonEmpty | None = None
    harvested_kg: Decimal | None = Field(default=None, gt=0)


class FarmSnapshot(StrictModel):
    """Immutable projected state of a farm digital twin at a revision / as_of instant."""

    tenant_id: NonEmpty
    farm_id: NonEmpty
    farm_name: NonEmpty
    revision: int = Field(ge=0)
    as_of: UTCInstant
    fields: dict[str, FieldGeometryVersion] = Field(default_factory=dict)
    geometry_history: dict[str, list[FieldGeometryVersion]] = Field(default_factory=dict)
    seasons: dict[str, SeasonState] = Field(default_factory=dict)
    observations: dict[str, ObservationState] = Field(default_factory=dict)
    secondary_observations: dict[str, list[ObservationState]] = Field(default_factory=dict)
    weather: dict[str, WeatherSignalState] = Field(default_factory=dict)
    field_indices: dict[str, FieldIndexState] = Field(default_factory=dict)
    constraints: dict[str, Any] = Field(default_factory=dict)
    totals: LedgerTotals = Field(default_factory=LedgerTotals)
    committed_cash: Money = Field(default_factory=lambda: Money(amount_paise=0))
    ledger: dict[str, PostedEntry] = Field(default_factory=dict)
    corrected_event_ids: tuple[str, ...] = ()

    @property
    def state_sha256(self) -> str:
        """Process-independent hash; incremental projection and rebuild must match."""
        return canonical_hash(self.model_dump(mode="json"))


class ConsentGuard(StrictModel):
    """Active purpose grants and revocations per tenant/farm."""

    granted_purposes: frozenset[str] = Field(
        default_factory=lambda: frozenset(
            {
                "farm_twin_management",
                "soil_diagnostics",
                "remote_sensing_analytics",
                "agrometeorology_advisory",
                "farm_financial_ledger",
            }
        )
    )
    revoked_purposes: frozenset[str] = Field(default_factory=frozenset)

    def check_purpose(self, kind: FarmEventKind) -> None:
        purpose = EVENT_CONSENT_PURPOSE.get(kind, "farm_twin_management")
        if purpose in self.revoked_purposes or purpose not in self.granted_purposes:
            raise ConsentRevokedError(
                f"Processing blocked for revoked or ungranted consent purpose {purpose!r}"
            )


class FarmEventInput(StrictModel):
    """Validated command payload prior to sequence assignment in the ledger."""

    event_id: NonEmpty
    tenant_id: NonEmpty
    farm_id: NonEmpty
    actor_id: NonEmpty
    kind: FarmEventKind
    effective_at: UTCInstant
    recorded_at: UTCInstant
    available_at: UTCInstant
    source: NonEmpty
    quality: EventQuality
    idempotency_key: NonEmpty
    expected_revision: int | None = Field(default=None, ge=0)
    payload: dict[str, Any] = Field(default_factory=dict)


def _empty_snapshot(tenant_id: str, farm_id: str, farm_name: str) -> FarmSnapshot:
    return FarmSnapshot(
        tenant_id=tenant_id, farm_id=farm_id, farm_name=farm_name, revision=0, as_of=_EPOCH
    )


class FarmDigitalTwin:
    """Tenant-scoped farm twin: append-only log, fail-closed validation, incremental projection."""

    def __init__(
        self,
        *,
        tenant_id: str,
        farm_id: str,
        farm_name: str,
        consent: ConsentGuard | None = None,
    ) -> None:
        self.tenant_id = tenant_id
        self.farm_id = farm_id
        self.farm_name = farm_name
        self.consent = consent or ConsentGuard()
        self._events: list[FarmEvent] = []
        self._by_idempotency: dict[str, FarmEvent] = {}
        self._event_ids: set[str] = set()
        self._snapshot = _empty_snapshot(tenant_id, farm_id, farm_name)
        self._lock = threading.Lock()

    @classmethod
    def restore(
        cls,
        *,
        tenant_id: str,
        farm_id: str,
        farm_name: str,
        events: list[FarmEvent],
        consent: ConsentGuard,
    ) -> "FarmDigitalTwin":
        """Rebuild from a persisted log through the same validation path used on append.

        Stored events were authorized when written, so replay runs under the full historical grant;
        `consent` (the caller's current, verified grant) governs only what is appended next. A gap,
        reordering, foreign scope or any field that replays differently fails closed.
        """
        twin = cls(tenant_id=tenant_id, farm_id=farm_id, farm_name=farm_name)
        for expected, ev in enumerate(events, start=1):
            if ev.sequence != expected:
                raise EventRejected(f"Persisted farm log is not contiguous at sequence {expected}")
            got, created = twin._append(
                FarmEventInput(
                    **ev.model_dump(exclude={"sequence"}),
                ),
                last=False,
            )
            if not created or got != ev:
                raise EventRejected(f"Persisted farm event {ev.event_id!r} does not replay exactly")
        try:
            twin._snapshot = _finished(twin._snapshot)
        except (ValueError, ArithmeticError) as exc:
            raise EventRejected("Persisted farm log does not replay to a valid state") from exc
        twin.consent = consent
        return twin

    def find_by_idempotency(self, key: str) -> FarmEvent | None:
        return self._by_idempotency.get(key)

    @property
    def events(self) -> tuple[FarmEvent, ...]:
        return tuple(self._events)

    @property
    def current_revision(self) -> int:
        return len(self._events)

    def revoke_purpose(self, purpose: str) -> None:
        with self._lock:
            self.consent = ConsentGuard(
                granted_purposes=self.consent.granted_purposes,
                revoked_purposes=self.consent.revoked_purposes | {purpose},
            )

    def _assert_scope(self, tenant_id: str, farm_id: str) -> None:
        if tenant_id != self.tenant_id or farm_id != self.farm_id:
            raise TenantIsolationError("Access denied across tenant or farm boundary")

    def append(self, cmd: FarmEventInput) -> tuple[FarmEvent, bool]:
        """Commit one event atomically, or replay it idempotently. Returns (event, created)."""
        return self._append(cmd, last=True)

    def _append(self, cmd: FarmEventInput, *, last: bool) -> tuple[FarmEvent, bool]:
        """`last=False` only inside `restore`: see `apply_event`."""
        self._assert_scope(cmd.tenant_id, cmd.farm_id)
        with self._lock:
            self.consent.check_purpose(cmd.kind)
            existing = self._by_idempotency.get(cmd.idempotency_key)
            try:
                candidate = FarmEvent(
                    event_id=cmd.event_id,
                    tenant_id=cmd.tenant_id,
                    farm_id=cmd.farm_id,
                    actor_id=cmd.actor_id,
                    sequence=existing.sequence if existing else len(self._events) + 1,
                    kind=cmd.kind,
                    effective_at=cmd.effective_at,
                    recorded_at=cmd.recorded_at,
                    available_at=cmd.available_at,
                    source=cmd.source,
                    quality=cmd.quality,
                    idempotency_key=cmd.idempotency_key,
                    expected_revision=cmd.expected_revision,
                    payload=cmd.payload,
                )
            except ValueError as exc:
                if existing is not None:
                    raise IdempotencyConflict(
                        f"Idempotency key {cmd.idempotency_key!r} reused with different content"
                    ) from exc
                raise EventRejected(str(exc)) from exc
            if existing is not None:
                if existing.content_sha256 != candidate.content_sha256:
                    raise IdempotencyConflict(
                        f"Idempotency key {cmd.idempotency_key!r} reused with different content"
                    )
                return existing, False

            if cmd.kind in STATE_EDIT_KINDS:
                if cmd.expected_revision is None:
                    raise RevisionConflict(f"{cmd.kind} requires expected_revision")
                if cmd.expected_revision != self.current_revision:
                    raise RevisionConflict(
                        f"Stale revision {cmd.expected_revision} for {cmd.kind}; "
                        f"current is {self.current_revision}"
                    )
            if candidate.event_id in self._event_ids:
                raise EventRejected(f"Duplicate event_id {candidate.event_id!r}")

            base = self._snapshot
            validate_against_state(base, candidate)
            try:
                nxt = apply_event(
                    base,
                    candidate,
                    revision=candidate.sequence,
                    as_of=max(base.as_of, candidate.available_at),
                    last=last,
                )
            except (ValueError, ArithmeticError, KeyError, TypeError) as exc:
                raise EventRejected(f"{cmd.kind} rejected: {exc}") from exc

            self._events.append(candidate)
            self._by_idempotency[cmd.idempotency_key] = candidate
            self._event_ids.add(candidate.event_id)
            self._snapshot = nxt
            return candidate, True

    def snapshot_incremental(self, *, tenant_id: str) -> FarmSnapshot:
        """Current state maintained event-by-event on append (O(1) read)."""
        self._assert_scope(tenant_id, self.farm_id)
        return self._snapshot

    def snapshot(self, *, tenant_id: str, as_of: datetime | None = None) -> FarmSnapshot:
        """Latest state, or a point-in-time view excluding data not yet available at ``as_of``."""
        self._assert_scope(tenant_id, self.farm_id)
        if as_of is None:
            return self._snapshot
        return self.rebuild(tenant_id=tenant_id, as_of=as_of)

    def rebuild(self, *, tenant_id: str, as_of: datetime | None = None) -> FarmSnapshot:
        """Deterministic from-scratch replay of the log (audit / parity / as-of queries)."""
        self._assert_scope(tenant_id, self.farm_id)
        with self._lock:
            events = list(self._events)
        eligible = [e for e in events if as_of is None or e.available_at <= as_of]
        eff_as_of = as_of or max((e.available_at for e in eligible), default=_EPOCH)
        return project_events(
            tenant_id=self.tenant_id,
            farm_id=self.farm_id,
            farm_name=self.farm_name,
            events=eligible,
            as_of=eff_as_of,
        )


def project_events(
    *,
    tenant_id: str,
    farm_id: str,
    farm_name: str,
    events: list[FarmEvent],
    as_of: datetime,
) -> FarmSnapshot:
    snap = _empty_snapshot(tenant_id, farm_id, farm_name)
    for ev in sorted(events, key=lambda e: e.sequence):
        snap = apply_event(snap, ev, revision=ev.sequence, as_of=as_of, last=False)
    return _finished(snap)


def _finished(snap: FarmSnapshot) -> FarmSnapshot:
    """The validated state, with its totals, after a run of `last=False` steps."""
    state = {name: getattr(snap, name) for name in FarmSnapshot.model_fields}
    state["totals"] = ledger_totals(active_entries(snap.ledger, snap.corrected_event_ids))
    return FarmSnapshot(**state)


def _observation_event_ids(snap: FarmSnapshot) -> dict[str, str]:
    ids = {o.event_id: k for k, o in snap.observations.items()}
    for k, lst in snap.secondary_observations.items():
        ids.update({o.event_id: k for o in lst})
    return ids


def validate_against_state(snap: FarmSnapshot, ev: FarmEvent) -> None:
    """Fail-closed referential checks against the current full-state projection."""
    p = ev.payload
    seasons = snap.seasons

    def _field_known(fid: Any) -> None:
        if fid is not None and str(fid) not in snap.geometry_history:
            raise EventRejected(f"{ev.kind} references unknown field {fid!r}")

    if ev.kind == "SEASON_STARTED":
        fid = str(p["field_id"])
        _field_known(fid)
        gv = p["geometry_version"]
        if not isinstance(gv, int) or isinstance(gv, bool):
            raise EventRejected("geometry_version must be an integer")
        if not 1 <= gv <= len(snap.geometry_history[fid]):
            raise EventRejected(f"Field {fid!r} has no geometry version {gv}")
        if str(p["season_id"]) in seasons:
            raise EventRejected(f"Season {p['season_id']!r} already exists")
    elif ev.kind == "SEASON_CLOSED":
        season = seasons.get(str(p["season_id"]))
        if season is None or season.status != "ACTIVE":
            raise EventRejected(f"Season {p['season_id']!r} is not an active season")
        if date.fromisoformat(str(p["closed_at"])) < season.sowing_date:
            raise EventRejected("closed_at precedes sowing_date")
    elif ev.kind in LEDGER_KINDS or ev.kind == "OUTCOME_VERIFIED":
        season = seasons.get(str(p.get("season_id")))
        if season is None:
            raise EventRejected(f"{ev.kind} references unknown season {p.get('season_id')!r}")
        if ev.kind == "OUTCOME_VERIFIED":
            if ev.quality != "VERIFIED":
                raise EventRejected("OUTCOME_VERIFIED requires VERIFIED evidence quality")
            if season.verified_outcome_event_id is not None:
                raise EventRejected(
                    f"Season {season.season_id!r} already has a verified outcome; correct it first"
                )
        else:
            try:
                check_posting(
                    build_entry(ev.event_id, ev.kind, ev.quality, p),
                    snap.ledger,
                    snap.corrected_event_ids,
                )
            except ValueError as exc:
                raise EventRejected(str(exc)) from exc
    elif ev.kind == "EVENT_CORRECTED":
        target = str(p["target_event_id"])
        if target in snap.corrected_event_ids:
            raise EventRejected(f"Event {target!r} is already corrected")
        outcome_ids = {s.verified_outcome_event_id for s in snap.seasons.values()}
        if (
            target not in snap.ledger
            and target not in outcome_ids
            and target not in _observation_event_ids(snap)
        ):
            raise EventRejected(
                f"Event {target!r} is not a correctable ledger, outcome or observation event"
            )
        if target in snap.ledger:
            try:
                check_reversal(target, snap.ledger, snap.corrected_event_ids)
            except ValueError as exc:
                raise EventRejected(str(exc)) from exc
    elif ev.kind in OBSERVATION_KINDS or ev.kind == "FIELD_INDEX_UPDATED":
        _field_known(p.get("field_id"))
    elif ev.kind == "CONSTRAINT_UPDATED":
        cc = p.get("committed_cash_paise")
        if cc is not None and (not isinstance(cc, int) or isinstance(cc, bool) or cc < 0):
            raise EventRejected("committed_cash_paise must be a non-negative integer")


def _resolve_observations(
    key: str,
    pool: list[ObservationState],
    snap_obs: dict[str, ObservationState],
    sec: dict[str, list[ObservationState]],
) -> None:
    snap_obs.pop(key, None)
    sec.pop(key, None)
    if not pool:
        return
    ranked = sorted(pool, key=ObservationState.precedence)
    snap_obs[key] = ranked[-1]
    if len(ranked) > 1:
        sec[key] = sorted(ranked[:-1], key=lambda o: (o.effective_at, o.sequence))


def apply_event(
    snap: FarmSnapshot, ev: FarmEvent, *, revision: int, as_of: datetime, last: bool = True
) -> FarmSnapshot:
    """Pure fold of one event. Tolerates references not yet visible in an as-of view.

    Validating the whole state and adding up the whole ledger after every event makes a replay
    quadratic. With `last=False` both are left out; the caller must end with `_finished`.
    """
    fields = dict(snap.fields)
    geom_hist = {k: list(v) for k, v in snap.geometry_history.items()}
    seasons = dict(snap.seasons)
    observations = dict(snap.observations)
    sec_obs = {k: list(v) for k, v in snap.secondary_observations.items()}
    weather = dict(snap.weather)
    field_indices = dict(snap.field_indices)
    constraints = dict(snap.constraints)
    ledger = dict(snap.ledger)
    corrected = set(snap.corrected_event_ids)
    committed = snap.committed_cash

    p = ev.payload
    if ev.kind == "FIELD_GEOMETRY_VERSIONED":
        fid = str(p["field_id"])
        gv = build_geometry_version(
            fid,
            len(geom_hist.get(fid, [])) + 1,
            ev.effective_at,
            polygon_geojson=p.get("polygon_geojson"),
            manual_value=Decimal(str(p["manual_area"]))
            if p.get("manual_area") is not None
            else None,
            manual_unit=p.get("manual_unit"),
        )
        hist = geom_hist.setdefault(fid, [])
        hist.append(gv)
        # Current geometry is the latest-effective version (late edits never demote it).
        fields[fid] = max(hist, key=lambda g: (g.valid_from, g.version))
    elif ev.kind == "SEASON_STARTED":
        sid = str(p["season_id"])
        if sid not in seasons:
            seasons[sid] = SeasonState(
                season_id=sid,
                field_id=str(p["field_id"]),
                crop_id=str(p["crop_id"]),
                variety_id=p.get("variety_id"),
                region_id=p["region_id"],
                season=p["season"],
                sowing_date=date.fromisoformat(str(p["sowing_date"])),
                geometry_version=p["geometry_version"],
                planned_budget_paise=p.get("planned_budget_paise"),
            )
    elif ev.kind == "SEASON_CLOSED":
        sid = str(p["season_id"])
        if sid in seasons and seasons[sid].status == "ACTIVE":
            seasons[sid] = seasons[sid].model_copy(
                update={"status": "CLOSED", "closed_at": date.fromisoformat(str(p["closed_at"]))}
            )
    elif ev.kind in OBSERVATION_KINDS:
        fid = str(p.get("field_id", "farm"))
        okey = f"{fid}:{p.get('metric', ev.kind)}"
        obs = ObservationState(
            observation_key=okey,
            field_id=fid,
            value=p["value"],
            unit=p.get("unit"),
            quality=ev.quality,
            effective_at=ev.effective_at,
            available_at=ev.available_at,
            source=ev.source,
            event_id=ev.event_id,
            sequence=ev.sequence,
        )
        pool = [*([observations[okey]] if okey in observations else []), *sec_obs.get(okey, [])]
        _resolve_observations(okey, [*pool, obs], observations, sec_obs)
    elif ev.kind in LEDGER_KINDS:
        ledger[ev.event_id] = build_entry(ev.event_id, ev.kind, ev.quality, p)
    elif ev.kind == "EVENT_CORRECTED":
        target = str(p["target_event_id"])
        if target not in corrected:
            outcome_sid = next(
                (k for k, v in seasons.items() if v.verified_outcome_event_id == target), None
            )
            obs_key = None if target in ledger else _observation_event_ids(snap).get(target)
            if target in ledger:
                corrected.add(target)
            elif outcome_sid is not None:
                corrected.add(target)
                seasons[outcome_sid] = seasons[outcome_sid].model_copy(
                    update={"verified_outcome_event_id": None, "harvested_kg": None}
                )
            elif obs_key is not None:
                corrected.add(target)
                pool = [
                    o
                    for o in [
                        *([observations[obs_key]] if obs_key in observations else []),
                        *sec_obs.get(obs_key, []),
                    ]
                    if o.event_id != target
                ]
                _resolve_observations(obs_key, pool, observations, sec_obs)
    elif ev.kind == "OUTCOME_VERIFIED":
        sid = str(p["season_id"])
        if sid in seasons and seasons[sid].verified_outcome_event_id is None:
            harvested = normalize_quantity(
                Decimal(str(p["harvested_quantity"])),
                str(p["harvested_unit"]),
                expected_dimension="mass",
                source="manual",
            )
            seasons[sid] = seasons[sid].model_copy(
                update={"verified_outcome_event_id": ev.event_id, "harvested_kg": harvested.value}
            )
    elif ev.kind == "WEATHER_UPDATED":
        src_id = str(p.get("source_id", ev.source))
        support: SpatialSupport = p.get("spatial_support", "COARSE_GRID")
        weather[src_id] = WeatherSignalState(
            source_id=src_id,
            spatial_support=support,
            grid_resolution_deg=(
                Decimal(str(p["grid_resolution_deg"]))
                if p.get("grid_resolution_deg") is not None
                else None
            ),
            freshness=p.get("freshness", "UNKNOWN"),
            is_field_measurement=support == "FIELD_SENSOR",
            caveat=p.get("caveat") or _WEATHER_CAVEATS.get(str(support), "Unclassified support"),
            effective_at=ev.effective_at,
            source_version=str(p.get("source_version", "unknown")),
        )
    elif ev.kind == "FIELD_INDEX_UPDATED":
        fid = str(p.get("field_id", "farm"))
        idx_name = str(p.get("index_name", "ndvi"))
        cpf = (
            Decimal(str(p["clear_pixel_fraction"]))
            if p.get("clear_pixel_fraction") is not None
            else None
        )
        freshness: Freshness = p.get("freshness", "UNKNOWN")
        valid = bool(
            ev.quality in ("VERIFIED", "REPORTED")
            and freshness == "FRESH"
            and cpf is not None
            and cpf >= _MIN_CLEAR_PIXEL_FRACTION
            and p.get("value") is not None
        )
        field_indices[f"{fid}:{idx_name}"] = FieldIndexState(
            source_id=str(p.get("source_id", ev.source)),
            index_name=idx_name,
            value=Decimal(str(p["value"])) if valid else None,
            clear_pixel_fraction=cpf,
            freshness="STALE" if not valid and freshness == "FRESH" else freshness,
            is_valid=valid,
            caveat=p.get("caveat")
            or (
                None
                if valid
                else "Cloud-masked or stale satellite index; value withheld as UNKNOWN"
            ),
            effective_at=ev.effective_at,
        )
    elif ev.kind == "CONSTRAINT_UPDATED":
        constraints[str(p.get("constraint_id", "general"))] = p.get("value")
        if p.get("committed_cash_paise") is not None:
            committed = Money(amount_paise=int(p["committed_cash_paise"]))

    build = FarmSnapshot if last else FarmSnapshot.model_construct
    return build(
        tenant_id=snap.tenant_id,
        farm_id=snap.farm_id,
        farm_name=snap.farm_name,
        revision=revision,
        as_of=as_of,
        fields=fields,
        geometry_history=geom_hist,
        seasons=seasons,
        observations=observations,
        secondary_observations=sec_obs,
        weather=weather,
        field_indices=field_indices,
        constraints=constraints,
        totals=ledger_totals(active_entries(ledger, corrected)) if last else snap.totals,
        committed_cash=committed,
        ledger=ledger,
        corrected_event_ids=tuple(sorted(corrected)),
    )
