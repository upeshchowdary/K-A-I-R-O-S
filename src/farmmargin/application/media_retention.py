"""P06 farm media retention rules (pure): when a record is erased and when its bytes may go.

- A record is erased once the `farm_media` consent it was stored under has lapsed: CONSENT_REVOKED
  when it was revoked before it expired, otherwise CONSENT_EXPIRED (the database trigger applies
  the same rule and refuses any other reason).
- Stored objects are shared by hash across farms. An object is released (deleted) only when at
  least one record names it and every record of every farm that names it is erased. A dry run
  counts what a full run would do, treating lapsed but not yet erased records as erased.
- An object no record names is an orphan (an insert that failed after the bytes were written). It
  is deleted only after a grace period by file time; a time in the future counts as new.
- A crashed write's temporary file follows the same grace period.
Every decision returns a reason; nothing here touches the database or the file system.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

POLICY_VERSION = "fm-media-retention-2026-12"
DEFAULT_GRACE = timedelta(hours=24)
MIN_GRACE = timedelta(hours=1)
MAX_GRACE = timedelta(days=30)

ErasureReason = Literal["CONSENT_REVOKED", "CONSENT_EXPIRED"]
ObjectAction = Literal["RELEASE", "DELETE_ORPHAN", "KEEP_REFERENCED", "KEEP_YOUNG"]


def _aware(value: datetime, name: str) -> None:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{name} must be timezone-aware")


def lapse_reason(
    revoked_at: datetime | None, expires_at: datetime, now: datetime
) -> ErasureReason | None:
    """Why a consent no longer covers its media, or None while it is still active."""
    for value, name in ((expires_at, "expires_at"), (now, "now")):
        _aware(value, name)
    if revoked_at is not None:
        _aware(revoked_at, "revoked_at")
        if revoked_at < expires_at:
            return "CONSENT_REVOKED"
    if expires_at <= now:
        return "CONSENT_EXPIRED"
    return None


@dataclass(frozen=True)
class ObjectRefs:
    """How many records of all farms name one stored hash."""

    total: int  # every record, erased or not
    unerased: int  # records without an erasure (live or lapsed)
    live: int  # unerased records whose consent is still active

    def __post_init__(self) -> None:
        if not 0 <= self.live <= self.unerased <= self.total:
            raise ValueError("Reference counts must satisfy 0 <= live <= unerased <= total")


NO_REFS = ObjectRefs(0, 0, 0)


def validate_grace(grace: timedelta) -> timedelta:
    if not MIN_GRACE <= grace <= MAX_GRACE:
        raise ValueError("Grace period must be between 1 hour and 30 days")
    return grace


def is_aged(modified_at: datetime, now: datetime, grace: timedelta) -> bool:
    """Older than the grace period by file time (a future file time is never aged)."""
    _aware(modified_at, "modified_at")
    _aware(now, "now")
    return now - modified_at >= validate_grace(grace)


def classify_object(
    refs: ObjectRefs,
    modified_at: datetime,
    now: datetime,
    grace: timedelta,
    *,
    dry_run: bool,
) -> ObjectAction:
    """What to do with one stored object, given who still names its hash."""
    if refs.total > 0:
        remaining = refs.live if dry_run else refs.unerased
        return "KEEP_REFERENCED" if remaining > 0 else "RELEASE"
    return "DELETE_ORPHAN" if is_aged(modified_at, now, grace) else "KEEP_YOUNG"


class _Counts(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ErasureCounts(_Counts):
    consent_revoked: int = Field(default=0, ge=0)
    consent_expired: int = Field(default=0, ge=0)

    def add(self, reason: ErasureReason) -> None:
        if reason == "CONSENT_REVOKED":
            self.consent_revoked += 1
        else:
            self.consent_expired += 1


class ObjectCounts(_Counts):
    scanned: int = Field(default=0, ge=0)
    released: int = Field(default=0, ge=0)  # every record naming it is erased
    orphans_deleted: int = Field(default=0, ge=0)
    partials_deleted: int = Field(default=0, ge=0)
    kept_referenced: int = Field(default=0, ge=0)
    kept_young: int = Field(default=0, ge=0)  # orphans and partials inside the grace period
    busy: int = Field(default=0, ge=0)  # an upload of the same bytes holds the lock; next run
    already_gone: int = Field(default=0, ge=0)
    refused: int = Field(default=0, ge=0)  # a link or non-regular entry where an object belongs
    ignored: int = Field(default=0, ge=0)  # not in the store layout; never touched


class RetentionReport(_Counts):
    """Counts only: no media id, hash, file name, farm or tenant identifier."""

    policy_version: str = POLICY_VERSION
    dry_run: bool
    grace_hours: int
    erasures: ErasureCounts = Field(default_factory=ErasureCounts)
    objects: ObjectCounts = Field(default_factory=ObjectCounts)
