"""F01/F07 farmer-facing ledger rules: which events a farmer may post and which consent each needs.

Persisted consents are purpose- and field-scoped (`farm_records`: area/crop; `margin_analysis`:
area/crop/expenses/sales). Every write and read names one consent and is rechecked inside its own
transaction. Kinds that carry provider, laboratory or reviewer authority (weather, indices, soil
verification, verified outcomes) are never accepted from the farmer route. Farmer entries are always
REPORTED; nothing posted here can claim VERIFIED quality.

Intake rules for new farmer entries (real-world guards, provisional policy):
- Dates are India calendar dates (Asia/Kolkata), written exactly as YYYY-MM-DD. A money date or a
  season close date is the India date of `effective_at`, so nothing lands on a future day.
- Phones drift: `effective_at` may run up to MAX_CLOCK_SKEW ahead of the server, never more.
- A season may be registered before sowing (pre-sowing costs need a season), at most
  MAX_SOWING_LEAD ahead.
- A date before MIN_YEAR (sowing: MIN_SOWING_YEAR) is refused as a typo.
- One farmer entry above MAX_ENTRY_PAISE (Rs 1 crore) is refused as an implausible typo backstop.
- An entry identical to an active one is accepted but flagged, since double taps are common and
  two identical purchases are also real.
"""

import re
from datetime import date, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

from farmmargin.core.clock import local_india_date
from farmmargin.domain.farm import FarmEvent, FarmSnapshot
from farmmargin.domain.farm.ledger import active_entries, build_entry, net_paise, paid_paise

FarmerKind = Literal[
    "FIELD_GEOMETRY_VERSIONED",
    "SEASON_STARTED",
    "SEASON_CLOSED",
    "EXPENSE_POSTED",
    "SALE_POSTED",
    "EVENT_CORRECTED",
]
FARMER_SOURCE = "farmer_api"
FARMER_QUALITY: Literal["REPORTED"] = "REPORTED"
RECORDS = frozenset({"farm_records", "margin_analysis"})
MARGIN = frozenset({"margin_analysis"})

_WRITE_SCOPE: dict[str, tuple[frozenset[str], str]] = {
    "FIELD_GEOMETRY_VERSIONED": (RECORDS, "area"),
    "SEASON_STARTED": (RECORDS, "crop"),
    "SEASON_CLOSED": (RECORDS, "crop"),
    "EXPENSE_POSTED": (MARGIN, "expenses"),
    "SALE_POSTED": (MARGIN, "sales"),
}
CASHFLOW_FIELDS = frozenset({"expenses", "sales"})
MARGIN_FIELDS = frozenset({"area", "crop", "expenses", "sales"})  # per-ha uses area, crop gaps
# Snapshot sections and the consent each needs. Money shows only with both directions, because
# totals mix costs and receipts. Provider and lab data (weather, indices, observations) are not in
# the farmer consent taxonomy, so the farmer snapshot never shows them.
SNAPSHOT_SECTIONS: dict[str, tuple[frozenset[str], frozenset[str]]] = {
    "fields": (RECORDS, frozenset({"area"})),
    "seasons": (RECORDS, frozenset({"crop"})),
    "money": (MARGIN, frozenset({"expenses", "sales"})),
}


class TargetNotFound(LookupError):
    """EVENT_CORRECTED names an event that is not on this farm's log."""


def write_scope(
    kind: str, payload: dict[str, object], log: tuple[FarmEvent, ...]
) -> tuple[frozenset[str], str]:
    """(accepted purposes, required field) for posting `kind`; a correction inherits its target's."""
    if kind == "EVENT_CORRECTED":
        target = payload.get("target_event_id")
        hit = next((e for e in log if e.event_id == target), None)
        if hit is None:
            raise TargetNotFound("Correction target is not on this farm's log")
        if hit.kind not in _WRITE_SCOPE:
            raise TargetNotFound("Correction target was not posted through the farmer route")
        return _WRITE_SCOPE[hit.kind]
    return _WRITE_SCOPE[kind]


def canonical_uuid(value: object) -> str | None:
    """Lower-case hyphenated UUID text, or None when `value` is not exactly that."""
    if not isinstance(value, str):
        return None
    try:
        parsed = UUID(value)
    except ValueError:
        return None
    return value if str(parsed) == value else None


MAX_CLOCK_SKEW = timedelta(minutes=5)
MAX_SOWING_LEAD = timedelta(days=120)
MAX_ENTRY_PAISE = 1_000_000_000
MIN_YEAR = 2000  # an older date on a farmer entry is a typo (0026 for 2026)
MIN_SOWING_YEAR = 1900  # orchards and palms stand for decades
_ISO_DATE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
MONEY_KINDS = frozenset({"EXPENSE_POSTED", "SALE_POSTED"})


class IntakeRejected(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _iso_date(payload: dict[str, Any], name: str) -> date | None:
    value = payload.get(name)
    if value is None:
        return None
    if not isinstance(value, str) or not _ISO_DATE.match(value):
        raise IntakeRejected("INVALID_DATE", f"{name} must be a YYYY-MM-DD date")
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise IntakeRejected("INVALID_DATE", f"{name} is not a calendar date") from None


def _paise_cap(payload: dict[str, Any], name: str) -> None:
    value = payload.get(name)
    if isinstance(value, int) and not isinstance(value, bool) and value > MAX_ENTRY_PAISE:
        raise IntakeRejected("AMOUNT_IMPLAUSIBLE", f"{name} exceeds the per-entry limit")


def check_intake(kind: str, payload: dict[str, Any], effective_at: datetime, now: datetime) -> None:
    """Real-world date and amount guards for a new farmer entry; raises IntakeRejected."""
    if effective_at > now + MAX_CLOCK_SKEW:
        raise IntakeRejected("FUTURE_EFFECTIVE_AT", "Actuals cannot be in the future")
    if effective_at.year < MIN_YEAR:
        raise IntakeRejected("INVALID_DATE", "effective_at is too long ago to be right")
    day = local_india_date(effective_at)
    if kind in MONEY_KINDS:
        _paise_cap(payload, "amount_paise")
        on = _iso_date(payload, "occurred_on")
        if on is not None and on != day:
            raise IntakeRejected(
                "DATE_MISMATCH", "occurred_on must be the India date of effective_at"
            )
    elif kind == "SEASON_CLOSED":
        on = _iso_date(payload, "closed_at")
        if on is not None and on != day:
            raise IntakeRejected(
                "DATE_MISMATCH", "closed_at must be the India date of effective_at"
            )
    elif kind == "SEASON_STARTED":
        _paise_cap(payload, "planned_budget_paise")
        sown = _iso_date(payload, "sowing_date")
        if sown is not None and sown > local_india_date(now + MAX_SOWING_LEAD):
            raise IntakeRejected("SOWING_TOO_FAR", "sowing_date is too far in the future")
        if sown is not None and sown.year < MIN_SOWING_YEAR:
            raise IntakeRejected("INVALID_DATE", "sowing_date is too long ago to be right")


def similar_posting(
    snap: FarmSnapshot, kind: str, payload: dict[str, Any], exclude: str | None = None
) -> str | None:
    """First active posting identical in kind, season, category, amount, date and link."""
    if kind not in MONEY_KINDS:
        return None
    try:
        new = build_entry("candidate", kind, "REPORTED", payload)
    except ValueError:
        return None
    fields = ("direction", "season_id", "category", "amount_paise", "occurred_on", "settlement")
    links = ("refund_of", "settles")
    for e in active_entries(snap.ledger, snap.corrected_event_ids):
        if e.event_id != exclude and all(getattr(e, f) == getattr(new, f) for f in fields + links):
            return e.event_id
    return None


def outstanding_paise(snap: FarmSnapshot) -> dict[str, int]:
    """Still owed (credit bill) or still to come (trader, subsidy) per open PENDING posting."""
    active = active_entries(snap.ledger, snap.corrected_event_ids)
    left = {
        e.event_id: net_paise(e) - paid_paise(e.event_id, active)
        for e in active
        if e.settlement == "PENDING" and e.settles is None
    }
    return {k: v for k, v in left.items() if v > 0}
