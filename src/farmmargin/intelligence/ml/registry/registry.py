"""Model registry states and reviewer-only promotion (MASTER_SPEC §9.1, §9.5). No auto-promote.

An entry is a registered model card. Its state comes only from appended events, in order per
(target, series scope):
- REGISTERED: the card is recorded; nothing serves it.
- SUBMIT -> CANDIDATE: someone asks for review.
- PROMOTE -> CHAMPION: a reviewer action, never automatic. The reviewer must be a different person
  from whoever registered or submitted it. The card must be evaluated on REAL data whose every
  source has reviewed training rights (a SYNTHETIC-evaluated card is never champion), and it must
  pass `beats_baselines`. The review expires (at most 366 days); an expired champion is not served
  and callers fall back to the baseline.
- One champion per (target, scope): a promotion names the champion it replaces, and that entry
  becomes RETIRED in the same event, so there is never zero-then-two or two at once.
- RETIRE (reviewer, with a reason) ends the champion with no replacement: the baseline serves.
- REJECT (reviewer, with a reason) ends a candidate. REJECTED is final.
- Rollback: a reviewer re-promotes a RETIRED entry; the same checks apply again.
Actors are people (user ids), not memberships, so one person holding two roles cannot self-review.
"""

from datetime import datetime, timedelta
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel
from farmmargin.intelligence.ml.registry.card import (
    ModelCard,
    ModelTarget,
    Scope,
    Sha256,
    Slug,
    beats_baselines,
    card_sha256,
)

MAX_REVIEW_VALIDITY = timedelta(days=366)
State = Literal["REGISTERED", "CANDIDATE", "CHAMPION", "RETIRED", "REJECTED"]
Action = Literal["SUBMIT", "PROMOTE", "REJECT", "RETIRE"]
RESULT: dict[str, State] = {
    "REGISTER": "REGISTERED",
    "SUBMIT": "CANDIDATE",
    "PROMOTE": "CHAMPION",
    "REJECT": "REJECTED",
    "RETIRE": "RETIRED",
}
_FROM: dict[Action, frozenset[State]] = {
    "SUBMIT": frozenset({"REGISTERED"}),
    "PROMOTE": frozenset({"CANDIDATE", "RETIRED"}),
    "REJECT": frozenset({"CANDIDATE"}),
    "RETIRE": frozenset({"CHAMPION"}),
}


class RegistryRejected(ValueError):
    def __init__(self, code: str, message: str, status: int = 422) -> None:
        super().__init__(message[:250])
        self.code = code
        self.status = status


class EntryKey(StrictModel):
    model_id: Slug
    version: Slug


class Entry(StrictModel):
    card: ModelCard
    card_sha256: Sha256
    registered_by: NonEmpty  # person id
    registered_at: UTCInstant

    @model_validator(mode="after")
    def hashed(self) -> "Entry":
        if card_sha256(self.card) != self.card_sha256:
            raise ValueError("Card hash does not match the card")
        return self

    @property
    def key(self) -> EntryKey:
        return EntryKey(model_id=self.card.model_id, version=self.card.version)


class RegistryEvent(StrictModel):
    key: EntryKey
    target: ModelTarget
    series_scope: Scope
    scope_seq: int = Field(ge=1)
    action: Action
    actor: NonEmpty  # person id
    at: UTCInstant
    replaces: EntryKey | None = None  # PROMOTE only: the champion it demotes, if any
    review_valid_until: UTCInstant | None = None
    gate_sha256: Sha256 | None = None  # PROMOTE only: hash of the evaluated metrics block
    reason: NonEmpty | None = None

    @model_validator(mode="after")
    def shaped(self) -> "RegistryEvent":
        promote = self.action == "PROMOTE"
        if promote != (self.review_valid_until is not None) or promote != (
            self.gate_sha256 is not None
        ):
            raise ValueError("Only a promotion carries a review expiry and gate hash")
        if not promote and self.replaces is not None:
            raise ValueError("Only a promotion replaces a champion")
        if (self.action in ("REJECT", "RETIRE")) != (self.reason is not None):
            raise ValueError("Reject and retire need a reason; other actions take none")
        return self


class Champion(StrictModel):
    entry: Entry
    promoted_at: UTCInstant
    promoted_by: NonEmpty
    review_valid_until: UTCInstant
    status: Literal["ACTIVE", "REVIEW_EXPIRED"]


class Registry:
    """Entries and their events, replayed and re-checked on load; fails closed on any illegal row."""

    def __init__(self, entries: list[Entry], events: list[RegistryEvent]) -> None:
        self._entries: dict[EntryKey, Entry] = {}
        for e in entries:
            if e.key in self._entries:
                raise RegistryRejected("REGISTRY_INTEGRITY", "Duplicate model version", 500)
            self._entries[e.key] = e
        self._state: dict[EntryKey, State] = dict.fromkeys(self._entries, "REGISTERED")
        self._submitter: dict[EntryKey, str] = {}
        self._champion: dict[tuple[str, str], RegistryEvent] = {}
        self._seq: dict[tuple[str, str], int] = {}
        self._log: list[RegistryEvent] = []
        for ev in sorted(events, key=lambda v: (v.target, v.series_scope, v.scope_seq)):
            try:
                expected = self.decide(
                    ev.key,
                    ev.action,
                    actor=ev.actor,
                    at=ev.at,
                    review_valid_until=ev.review_valid_until,
                    reason=ev.reason,
                )
            except RegistryRejected as exc:
                raise RegistryRejected("REGISTRY_INTEGRITY", f"Stored event: {exc}", 500) from None
            if expected != ev:
                raise RegistryRejected("REGISTRY_INTEGRITY", "Stored event does not replay", 500)
            self._apply(ev)
            self._log.append(ev)

    def entry(self, key: EntryKey) -> Entry:
        if key not in self._entries:
            raise RegistryRejected("UNKNOWN_MODEL", "No such model version", 404)
        return self._entries[key]

    def state(self, key: EntryKey) -> State:
        self.entry(key)
        return self._state[key]

    def register(self, card: ModelCard, *, actor: str, at: datetime) -> Entry:
        entry = Entry(
            card=card, card_sha256=card_sha256(card), registered_by=actor, registered_at=at
        )
        if entry.key in self._entries:
            raise RegistryRejected("ALREADY_REGISTERED", "This model version is registered", 409)
        return entry

    def decide(
        self,
        key: EntryKey,
        action: Action,
        *,
        actor: str,
        at: datetime,
        review_valid_until: datetime | None = None,
        reason: str | None = None,
    ) -> RegistryEvent:
        """The next event for `key`, or RegistryRejected naming the rule that refuses it."""
        entry = self.entry(key)
        card = entry.card
        state = self._state[key]
        if state not in _FROM[action]:
            raise RegistryRejected(
                "ILLEGAL_TRANSITION", f"{action} is not allowed from {state}", 409
            )
        scope = (card.target, card.series_scope)
        if action in ("REJECT", "RETIRE") and not reason:
            raise RegistryRejected("REASON_REQUIRED", f"{action} needs a reason")
        if action != "PROMOTE" and review_valid_until is not None:
            raise RegistryRejected("INVALID_REVIEW_EXPIRY", "Only a promotion has a review expiry")
        replaces: EntryKey | None = None
        gate_sha: str | None = None
        if action == "PROMOTE":
            if actor in (entry.registered_by, self._submitter.get(key)):
                raise RegistryRejected(
                    "SELF_REVIEW", "A different person must promote this model", 403
                )
            if card.data_kind != "REAL":
                raise RegistryRejected(
                    "SYNTHETIC_EVIDENCE", "A model judged on synthetic data cannot be champion"
                )
            if not all(s.authorized for s in card.data_sources):
                raise RegistryRejected(
                    "UNAUTHORIZED_DATA", "Every training source needs reviewed training rights"
                )
            gate = beats_baselines(card)
            if not gate.passed:
                raise RegistryRejected("BASELINES_NOT_BEATEN", ";".join(gate.failures))
            if review_valid_until is None or not (
                at < review_valid_until <= at + MAX_REVIEW_VALIDITY
            ):
                raise RegistryRejected(
                    "INVALID_REVIEW_EXPIRY", "review_valid_until must be within 366 days"
                )
            current = self._champion.get(scope)
            replaces = None if current is None else current.key
            gate_sha = gate.evidence_sha256
        try:
            return RegistryEvent(
                key=key,
                target=card.target,
                series_scope=card.series_scope,
                scope_seq=self._seq.get(scope, 0) + 1,
                action=action,
                actor=actor,
                at=at,
                replaces=replaces,
                review_valid_until=review_valid_until,
                gate_sha256=gate_sha,
                reason=reason,
            )
        except ValueError as exc:
            raise RegistryRejected("INVALID_EVENT", str(exc)) from None

    def _apply(self, ev: RegistryEvent) -> None:
        scope = (ev.target, ev.series_scope)
        self._seq[scope] = ev.scope_seq
        if ev.action == "SUBMIT":
            self._submitter[ev.key] = ev.actor
        if ev.action == "PROMOTE":
            if ev.replaces is not None:
                self._state[ev.replaces] = "RETIRED"
            self._champion[scope] = ev
        if ev.action == "RETIRE":
            self._champion.pop(scope, None)
        self._state[ev.key] = RESULT[ev.action]

    @property
    def events(self) -> tuple[RegistryEvent, ...]:
        return tuple(self._log)

    def with_entry(self, entry: Entry) -> "Registry":
        return Registry([*self._entries.values(), entry], self._log)

    def append(self, ev: RegistryEvent) -> "Registry":
        """A new registry with `ev` added; it is replayed, so it must be what `decide` returns."""
        return Registry(list(self._entries.values()), [*self._log, ev])

    def champion(self, target: str, series_scope: str, now: datetime) -> Champion | None:
        """The champion for a scope; REVIEW_EXPIRED is not to be served."""
        ev = self._champion.get((target, series_scope))
        if ev is None or ev.review_valid_until is None:
            return None
        return Champion(
            entry=self._entries[ev.key],
            promoted_at=ev.at,
            promoted_by=ev.actor,
            review_valid_until=ev.review_valid_until,
            status="ACTIVE" if now < ev.review_valid_until else "REVIEW_EXPIRED",
        )
