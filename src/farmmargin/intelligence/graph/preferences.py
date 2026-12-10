"""Opt-in farmer preferences: closed registry, event-sourced fold, consent gate (MASTER_SPEC 7.5).

Memory layer (c) is "opt-in user preferences with provenance/review and retention". This module is
the pure domain core: no storage, no clock, no database. A store persists the immutable events as
append-only rows and calls `check_append` before inserting; readers call `fold`.

Rules (each one is tested):
- Closed registry. Only the keys in `PreferenceKey` exist and each has a typed validator over a
  closed value set. Free text is never accepted (no names, no instructions to a model), so a
  prompt-injection string cannot be stored as a value. A bad key or value is rejected when the
  event is built, never dropped later.
- Lifecycle. PROPOSED (with provenance: source, evidence id, time, actor) -> CONFIRMED (only a
  farmer or reviewer who is authorized on this farm, never the model, never a shared-phone
  bystander) -> REVOKED (anyone but the model may revoke, authorized or not: a revoke only
  removes personalization, so a shared-phone bystander can at worst make the farmer re-state).
  A CONFIRMED event must name the PROPOSED event it confirms and repeat its key and value, so a
  value nobody proposed cannot be confirmed and the provenance (source) comes from the proposal.
- Order. Events sort by (at, kind rank, event_id). `at` is the time the server recorded the event,
  never a device clock. At the same instant REVOKED beats CONFIRMED beats PROPOSED (a tie is
  resolved towards removing data), and between two events of the same kind the larger event_id
  wins, so the result never depends on input order.
- Effective value. The latest CONFIRMED event of a key is the candidate. It is returned only if no
  REVOKED of that key sorts at or after it and it has not expired. A revoke hides every earlier
  or same-time confirmation (so replaying an old event cannot resurrect it) but not a later
  re-confirmation. An expired latest confirmation never falls back to an older value.
- Retention. A confirmed value lives 365 days, 90 days when it originated from an OBSERVED
  proposal, counted from the confirmation; a later confirmation renews it. At exactly the expiry
  instant it is already expired.
- Consent. Proposing and confirming need a granted "personalization" consent decision for this
  tenant and farm; revoking never does. A read without consent returns nothing.
- Idempotency. The same event_id with identical content is one event; with different content it
  is an integrity error. Events in the future beyond `CLOCK_SKEW` are rejected.
- Scope. Every event carries tenant and farm; a fold or append across different ones is refused.

Errors carry a short code only, never the offending value, a tenant id or a farm id. The
dataclass reprs leave tenant and farm out. Quiet hours are a preference for non-urgent
notifications only; a safety alert is not suppressed by them (the notifier decides, not this
module).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta, timezone
from enum import StrEnum

IST = timezone(timedelta(hours=5, minutes=30), "IST")  # India has no DST
CLOCK_SKEW = timedelta(minutes=5)
RETENTION_DEFAULT = timedelta(days=365)
RETENTION_OBSERVED = timedelta(days=90)
PERSONALIZATION_PURPOSE = "personalization"
MAX_MANDIS = 5
MAX_EVENTS = 5000
MIN_QUIET = timedelta(minutes=60)
MAX_QUIET = timedelta(hours=12)  # a longer window would silence the farmer for the whole day

_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$")
_LANG = re.compile(r"^([a-z]{2})(-[a-z]{2})?$")
_QUIET = re.compile(r"^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$")

# Reviewed configuration, extend by review only. Listing a language here says the farmer may ask for
# it; it does not claim the product supports it (that is the capability matrix's job).
LANGUAGES = frozenset({"en", "te", "hi", "ta", "kn", "ml", "mr", "gu", "bn", "pa", "or"})
# Same tokens as core.units.FACTORS. A bag or bigha has no fixed size, so neither is offered.
AREA_UNITS = frozenset({"acre", "ha", "cent", "gunta"})
WEIGHT_UNITS = frozenset({"kg", "quintal", "tonne"})
CHANNELS = frozenset({"voice", "text"})
EXPLAIN_LEVELS = frozenset({"brief", "standard", "detailed"})
_ALIASES = {
    "hectare": "ha", "hectares": "ha", "acres": "acre", "cents": "cent", "guntha": "gunta",
    "guntas": "gunta", "gunthas": "gunta", "quintals": "quintal", "qtl": "quintal",
    "tonnes": "tonne", "ton": "tonne", "tons": "tonne", "kgs": "kg", "kilogram": "kg",
}  # fmt: skip


class PreferenceError(ValueError):
    """Carries a short code only."""


class PreferenceKey(StrEnum):
    RESPONSE_LANGUAGE = "response_language"
    AREA_UNIT = "area_unit"
    WEIGHT_UNIT = "weight_unit"
    CHANNEL = "channel"
    QUIET_HOURS = "notification_quiet_hours"
    PREFERRED_MANDIS = "preferred_mandi_ids"
    EXPLAIN_LEVEL = "explain_level"


class Kind(StrEnum):
    PROPOSED = "PROPOSED"
    CONFIRMED = "CONFIRMED"
    REVOKED = "REVOKED"


class Source(StrEnum):
    FARMER_STATED = "FARMER_STATED"
    OBSERVED = "OBSERVED"
    IMPORTED = "IMPORTED"


class ActorRole(StrEnum):
    FARMER = "FARMER"  # the farm owner or a member the farm has given preference rights
    REVIEWER = "REVIEWER"  # staff reviewer
    SYSTEM = "SYSTEM"  # server job, observation, consent cascade
    MEMBER = "MEMBER"  # someone else using the device or farm (family, worker): no rights
    MODEL = "MODEL"  # an LLM: may never write a preference event


@dataclass(frozen=True)
class Actor:
    """Server-resolved actor. `authorized` means: verified for this farm with preference rights.

    On a shared phone the second person is a MEMBER, or a FARMER whose session was not verified
    (`authorized=False`); neither can confirm, and neither can state a preference.
    """

    actor_id: str
    role: ActorRole
    authorized: bool

    def __post_init__(self) -> None:
        _id(self.actor_id, "actor_id")
        if not isinstance(self.role, ActorRole) or not isinstance(self.authorized, bool):
            raise PreferenceError("BAD_actor")

    @property
    def can_decide(self) -> bool:
        return self.authorized and self.role in (ActorRole.FARMER, ActorRole.REVIEWER)


@dataclass(frozen=True)
class ConsentDecision:
    """Typed view of the farm's consent decision; the caller resolves it from the consent store."""

    tenant_id: str = field(repr=False)
    farm_id: str = field(repr=False)
    purpose: str
    granted: bool

    def __post_init__(self) -> None:
        _id(self.tenant_id, "tenant_id")
        _id(self.farm_id, "farm_id")
        if not isinstance(self.purpose, str) or not isinstance(self.granted, bool):
            raise PreferenceError("BAD_consent")


def has_consent(consent: ConsentDecision, tenant_id: str, farm_id: str) -> bool:
    return (
        consent.granted
        and consent.purpose == PERSONALIZATION_PURPOSE
        and consent.tenant_id == tenant_id
        and consent.farm_id == farm_id
    )


def require_consent(consent: ConsentDecision, tenant_id: str, farm_id: str) -> None:
    if not has_consent(consent, tenant_id, farm_id):
        raise PreferenceError("NO_CONSENT")


@dataclass(frozen=True)
class QuietHours:
    """A daily window in IST, minutes after midnight. start > end spans midnight."""

    start_minute: int
    end_minute: int

    def __post_init__(self) -> None:
        for m in (self.start_minute, self.end_minute):
            if not isinstance(m, int) or isinstance(m, bool) or not 0 <= m < 1440:
                raise PreferenceError("BAD_value")
        span = timedelta(minutes=(self.end_minute - self.start_minute) % 1440)
        if not MIN_QUIET <= span <= MAX_QUIET:
            raise PreferenceError("BAD_value")

    def contains(self, instant: datetime) -> bool:
        """True if the instant is inside the window on the IST clock; start in, end out."""
        if instant.tzinfo is None:
            raise PreferenceError("NAIVE_TIME")
        local = instant.astimezone(IST)
        m = local.hour * 60 + local.minute
        if self.start_minute < self.end_minute:
            return self.start_minute <= m < self.end_minute
        return m >= self.start_minute or m < self.end_minute

    def text(self) -> str:
        s, e = self.start_minute, self.end_minute
        return f"{s // 60:02d}:{s % 60:02d}-{e // 60:02d}:{e % 60:02d}"


Value = str | QuietHours | tuple[str, ...]


def _token(raw: object, allowed: frozenset[str], aliases: bool = False) -> str:
    if not isinstance(raw, str):
        raise PreferenceError("BAD_value")
    v = raw.strip().lower()  # farmers type "Acre", " KG "
    if aliases:
        v = _ALIASES.get(v, v)
    if v not in allowed:
        raise PreferenceError("BAD_value")
    return v


def _language(raw: object) -> str:
    if not isinstance(raw, str):
        raise PreferenceError("BAD_value")
    m = _LANG.match(raw.strip().lower().replace("_", "-"))  # te, te-IN, hi_IN
    if m is None:
        raise PreferenceError("BAD_value")
    return _token(m.group(1), LANGUAGES)


def _quiet(raw: object) -> QuietHours:
    if isinstance(raw, QuietHours):
        return QuietHours(raw.start_minute, raw.end_minute)  # re-validates
    if not isinstance(raw, str):
        raise PreferenceError("BAD_value")
    m = _QUIET.match(raw.strip())
    if m is None:
        raise PreferenceError("BAD_value")
    h1, m1, h2, m2 = (int(g) for g in m.groups())
    if h1 > 23 or h2 > 23 or m1 > 59 or m2 > 59:
        raise PreferenceError("BAD_value")
    return QuietHours(h1 * 60 + m1, h2 * 60 + m2)


def _mandis(raw: object) -> tuple[str, ...]:
    if not isinstance(raw, (list, tuple)) or not 1 <= len(raw) <= MAX_MANDIS:
        raise PreferenceError("BAD_value")
    out = tuple(raw)
    for x in out:
        if not isinstance(x, str) or not _ID.match(x):
            raise PreferenceError("BAD_value")
    if len(set(out)) != len(out):
        raise PreferenceError("BAD_value")
    return out  # order is the farmer's priority


def validate_value(key: PreferenceKey, raw: object) -> Value:
    """The canonical typed value for `key`, or PreferenceError("BAD_value")."""
    if key is PreferenceKey.RESPONSE_LANGUAGE:
        return _language(raw)
    if key is PreferenceKey.AREA_UNIT:
        return _token(raw, AREA_UNITS, aliases=True)
    if key is PreferenceKey.WEIGHT_UNIT:
        return _token(raw, WEIGHT_UNITS, aliases=True)
    if key is PreferenceKey.CHANNEL:
        return _token(raw, CHANNELS)
    if key is PreferenceKey.EXPLAIN_LEVEL:
        return _token(raw, EXPLAIN_LEVELS)
    if key is PreferenceKey.QUIET_HOURS:
        return _quiet(raw)
    return _mandis(raw)


def parse_key(raw: str) -> PreferenceKey:
    """Registry key from a stored name; an unknown name is rejected, never skipped."""
    try:
        return PreferenceKey(raw)
    except ValueError:
        raise PreferenceError("BAD_key") from None


def serialize_value(value: Value) -> str | list[str]:
    """JSON-safe form for storage; `validate_value(key, serialize_value(v)) == v`."""
    if isinstance(value, QuietHours):
        return value.text()
    if isinstance(value, tuple):
        return list(value)
    return value


def _id(v: object, name: str) -> None:
    if not isinstance(v, str) or not _ID.match(v):
        raise PreferenceError(f"BAD_{name}")


def _aware(t: object) -> datetime:
    if not isinstance(t, datetime) or t.tzinfo is None:
        raise PreferenceError("BAD_at")
    return t.astimezone(UTC)


@dataclass(frozen=True)
class PreferenceEvent:
    """One immutable row of the preference log. Build it; construction validates everything."""

    event_id: str
    tenant_id: str = field(repr=False)
    farm_id: str = field(repr=False)
    kind: Kind
    key: PreferenceKey
    at: datetime  # server-recorded time, UTC
    actor: Actor
    value: Value | None = None  # PROPOSED and CONFIRMED; None for REVOKED
    source: Source | None = None  # PROPOSED only
    evidence_id: str | None = None  # PROPOSED only: message, observation or import batch
    proposal_id: str | None = None  # CONFIRMED only

    def __post_init__(self) -> None:
        for name in ("event_id", "tenant_id", "farm_id"):
            _id(getattr(self, name), name)
        if not isinstance(self.kind, Kind):
            raise PreferenceError("BAD_kind")
        if not isinstance(self.key, PreferenceKey):  # unknown key: no coercion from a string
            raise PreferenceError("BAD_key")
        object.__setattr__(self, "at", _aware(self.at))
        if not isinstance(self.actor, Actor):
            raise PreferenceError("BAD_actor")
        if self.actor.role is ActorRole.MODEL:
            raise PreferenceError("MODEL_ACTOR")
        if self.kind is Kind.REVOKED:
            if (self.value, self.source, self.evidence_id, self.proposal_id) != (None,) * 4:
                raise PreferenceError("BAD_revoke")
            return  # any non-model actor may revoke: it only removes personalization
        if self.value is None:
            raise PreferenceError("BAD_value")
        object.__setattr__(self, "value", validate_value(self.key, self.value))
        if self.kind is Kind.CONFIRMED:
            if (self.source, self.evidence_id) != (None, None) or self.proposal_id is None:
                raise PreferenceError("BAD_confirm")
            _id(self.proposal_id, "proposal_id")
            if not self.actor.can_decide:
                raise PreferenceError("NOT_AUTHORIZED")  # model and bystanders never confirm
            return
        if self.proposal_id is not None or self.source is None or self.evidence_id is None:
            raise PreferenceError("BAD_proposal")
        _id(self.evidence_id, "evidence_id")
        if not isinstance(self.source, Source):
            raise PreferenceError("BAD_source")
        role = self.actor.role
        allowed = {
            Source.FARMER_STATED: self.actor.role is ActorRole.FARMER and self.actor.authorized,
            Source.OBSERVED: role is ActorRole.SYSTEM,
            Source.IMPORTED: role in (ActorRole.SYSTEM, ActorRole.REVIEWER),
        }[self.source]
        if not allowed:
            raise PreferenceError("NOT_AUTHORIZED")

    @property
    def order(self) -> tuple[datetime, int, str]:
        return (self.at, _RANK[self.kind], self.event_id)


_RANK = {Kind.PROPOSED: 0, Kind.CONFIRMED: 1, Kind.REVOKED: 2}


@dataclass(frozen=True)
class Preference:
    key: PreferenceKey
    value: Value
    source: Source
    confirmed_at: datetime
    expires_at: datetime
    event_id: str


@dataclass(frozen=True)
class PreferenceSet:
    tenant_id: str = field(repr=False)
    farm_id: str = field(repr=False)
    as_of: datetime
    items: tuple[Preference, ...] = ()  # sorted by key

    def get(self, key: PreferenceKey) -> Preference | None:
        return next((p for p in self.items if p.key is key), None)


def retention_for(source: Source) -> timedelta:
    return RETENTION_OBSERVED if source is Source.OBSERVED else RETENTION_DEFAULT


def _collect(
    events: Iterable[PreferenceEvent],
    tenant_id: str,
    farm_id: str,
    now: datetime,
    erased_ids: frozenset[str],
) -> dict[str, PreferenceEvent]:
    """Deduplicated, scope-checked, skew-checked, cross-referenced events by id."""
    now = _aware(now)
    by_id: dict[str, PreferenceEvent] = {}
    n = 0
    for e in events:
        n += 1
        if n > MAX_EVENTS:
            raise PreferenceError("TOO_MANY_EVENTS")
        if not isinstance(e, PreferenceEvent):
            raise PreferenceError("BAD_event")
        if e.tenant_id != tenant_id or e.farm_id != farm_id:
            raise PreferenceError("SCOPE_MISMATCH")
        if e.event_id in erased_ids:
            continue  # an erased event stays erased even if a backup or replay brings it back
        if e.at > now + CLOCK_SKEW:
            raise PreferenceError("FUTURE_EVENT")
        prior = by_id.get(e.event_id)
        if prior is None:
            by_id[e.event_id] = e
        elif prior != e:
            raise PreferenceError("EVENT_ID_CONFLICT")
    orphaned: list[str] = []
    for e in list(by_id.values()):
        if e.kind is not Kind.CONFIRMED:
            continue
        p = by_id.get(e.proposal_id or "")
        if p is None:
            if e.proposal_id in erased_ids:
                orphaned.append(e.event_id)  # its proposal was erased: nothing backs it now
                continue
            raise PreferenceError("CONFIRM_NO_PROPOSAL")
        if p.kind is not Kind.PROPOSED or p.key is not e.key or p.value != e.value:
            raise PreferenceError("CONFIRM_MISMATCH")
        if p.at > e.at:
            raise PreferenceError("CONFIRM_BEFORE_PROPOSAL")
    for eid in orphaned:
        del by_id[eid]
    return by_id


def fold(
    events: Iterable[PreferenceEvent],
    now: datetime,
    *,
    tenant_id: str,
    farm_id: str,
    erased_ids: frozenset[str] = frozenset(),
) -> PreferenceSet:
    """Deterministic reducer: the confirmed, unrevoked, unexpired value of each key at `now`.

    The result does not depend on the order of `events` or on duplicates. Raises PreferenceError
    on mixed scope, a future-dated event, a conflicting duplicate id or a broken confirmation.
    """
    _id(tenant_id, "tenant_id")
    _id(farm_id, "farm_id")
    now = _aware(now)
    by_id = _collect(events, tenant_id, farm_id, now, erased_ids)
    ordered = sorted(by_id.values(), key=lambda e: e.order)
    out: list[Preference] = []
    for key in PreferenceKey:
        mine = [e for e in ordered if e.key is key]
        confirmed = [e for e in mine if e.kind is Kind.CONFIRMED]
        if not confirmed:
            continue
        latest = confirmed[-1]  # sorted, so the last has the greatest (at, rank, id)
        if any(r.kind is Kind.REVOKED and r.order > latest.order for r in mine):
            continue  # a same-instant revoke sorts after the confirmation, so it wins
        proposal = by_id[latest.proposal_id or ""]
        source = proposal.source or Source.FARMER_STATED
        expires = latest.at + retention_for(source)
        if now >= expires:
            continue
        assert latest.value is not None  # a CONFIRMED event always has a value (construction)
        out.append(Preference(key, latest.value, source, latest.at, expires, latest.event_id))
    return PreferenceSet(tenant_id, farm_id, now, tuple(out))


def check_append(
    history: Iterable[PreferenceEvent],
    event: PreferenceEvent,
    now: datetime,
    consent: ConsentDecision,
    *,
    erased_ids: frozenset[str] = frozenset(),
    known_market_ids: frozenset[str] | None = None,
) -> None:
    """Raise PreferenceError unless appending `event` to `history` keeps the log foldable.

    The store calls this inside the same transaction as the insert. Re-appending an identical
    event is accepted (the insert must then be a no-op). Proposing and confirming need consent;
    a revoke never does. `known_market_ids` is the reviewed market catalog: the registry checks
    the shape of a mandi id, only the catalog knows whether the market exists.
    """
    if event.event_id in erased_ids:
        raise PreferenceError("ERASED_EVENT")
    if event.kind is not Kind.REVOKED:
        require_consent(consent, event.tenant_id, event.farm_id)
    if (
        known_market_ids is not None
        and event.key is PreferenceKey.PREFERRED_MANDIS
        and event.kind is not Kind.REVOKED
        and not set(event.value if isinstance(event.value, tuple) else ()) <= known_market_ids
    ):
        raise PreferenceError("UNKNOWN_MARKET")
    _collect([*history, event], event.tenant_id, event.farm_id, now, erased_ids)


ContextValue = str | list[str] | dict[str, str]


def export_for_context(prefs: PreferenceSet) -> dict[str, ContextValue]:
    """Only validated typed values, keyed by registry name: what get_preferences returns.

    No ids, no provenance, no free text. Quiet hours are explicit about their clock.
    """
    out: dict[str, ContextValue] = {}
    for p in prefs.items:
        v = p.value
        if isinstance(v, QuietHours):
            s, e = v.text().split("-")
            out[p.key.value] = {"start": s, "end": e, "tz": "Asia/Kolkata"}
        else:
            out[p.key.value] = serialize_value(v)
    return out


def read_for_context(
    events: Iterable[PreferenceEvent],
    now: datetime,
    consent: ConsentDecision,
    *,
    tenant_id: str,
    farm_id: str,
    erased_ids: frozenset[str] = frozenset(),
) -> dict[str, ContextValue]:
    """Consent-gated read for the context builder: {} when the farm has not opted in."""
    _id(tenant_id, "tenant_id")
    _id(farm_id, "farm_id")
    if not has_consent(consent, tenant_id, farm_id):
        return {}
    return export_for_context(
        fold(events, now, tenant_id=tenant_id, farm_id=farm_id, erased_ids=erased_ids)
    )


@dataclass(frozen=True)
class Tombstone:
    """Erase this event's payload. The id stays on record so a replay or backup restore is inert."""

    event_id: str
    tenant_id: str = field(repr=False)
    farm_id: str = field(repr=False)


def erase(
    events: Iterable[PreferenceEvent], *, tenant_id: str, farm_id: str
) -> tuple[Tombstone, ...]:
    """Erasure of a farm's preferences, as data for the store (this module deletes nothing).

    One tombstone per distinct event id, sorted. The store deletes the stored values and
    provenance of those ids, keeps the ids, and passes them back as `erased_ids` to `fold`,
    `read_for_context` and `check_append`. Another farm's or tenant's event is a SCOPE_MISMATCH.
    """
    _id(tenant_id, "tenant_id")
    _id(farm_id, "farm_id")
    ids: set[str] = set()
    for e in events:
        if not isinstance(e, PreferenceEvent):
            raise PreferenceError("BAD_event")
        if e.tenant_id != tenant_id or e.farm_id != farm_id:
            raise PreferenceError("SCOPE_MISMATCH")
        ids.add(e.event_id)
    return tuple(Tombstone(i, tenant_id, farm_id) for i in sorted(ids))
