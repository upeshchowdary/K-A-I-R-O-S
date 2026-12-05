"""Deterministic and injectable UTC clock helpers.

All stored instants are timezone-aware UTC. Local Indian calendar dates use Asia/Kolkata
explicitly while keeping date-only values distinct from UTC timestamps.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Protocol
from zoneinfo import ZoneInfo

INDIA_TZ = ZoneInfo("Asia/Kolkata")


class Clock(Protocol):
    """Injectable clock contract for deterministic testing."""

    def now_utc(self) -> datetime:
        """Return a timezone-aware UTC datetime."""


class SystemClock:
    """Production/local wall clock returning UTC-aware instants."""

    def now_utc(self) -> datetime:
        return datetime.now(UTC)


class FixedClock:
    """Deterministic test clock pinned to a timezone-aware UTC instant."""

    def __init__(self, instant: datetime) -> None:
        if instant.tzinfo is None or instant.utcoffset() is None:
            raise ValueError("FixedClock requires a timezone-aware datetime")
        self._instant = instant.astimezone(UTC)

    def now_utc(self) -> datetime:
        return self._instant


def to_utc(value: datetime) -> datetime:
    """Normalize a timezone-aware datetime to UTC; reject naive datetimes."""
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Naive datetimes are forbidden; provide timezone-aware datetime")
    return value.astimezone(UTC)


def local_india_date(instant: datetime) -> date:
    """Convert a timezone-aware instant into an explicit Asia/Kolkata calendar date."""
    return to_utc(instant).astimezone(INDIA_TZ).date()
