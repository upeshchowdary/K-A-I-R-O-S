"""F01/F07 farmer-facing ledger rules: which events a farmer may post and which consent each needs.

Persisted consents are purpose- and field-scoped (`farm_records`: area/crop; `margin_analysis`:
area/crop/expenses/sales). Every write and read names one consent and is rechecked inside its own
transaction. Kinds that carry provider, laboratory or reviewer authority (weather, indices, soil
verification, verified outcomes) are never accepted from the farmer route. Farmer entries are always
REPORTED; nothing posted here can claim VERIFIED quality.
"""

from typing import Literal
from uuid import UUID

from farmmargin.domain.farm import FarmEvent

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
