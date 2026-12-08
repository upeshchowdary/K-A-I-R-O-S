"""Pure source-batch contracts and validation (MASTER_SPEC §6.2). No I/O."""

import hashlib
import unicodedata
from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, model_validator

from farmmargin.core.clock import to_utc
from farmmargin.core.contracts import Freshness, NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.manifest import MediaType, SourceId, SourceManifest

Token = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._=-]{0,127}$")]
FetchErrorKind = Literal[
    "UNAVAILABLE", "AUTH", "TIMEOUT", "RATE_LIMITED", "INVALID_SCHEMA", "CONTENT_REJECTED",
    "NOT_PERMITTED",
]  # fmt: skip
RejectReason = Literal[
    "MALFORMED", "MISSING_REQUIRED", "INVALID_VALUE", "INVALID_UNIT", "UNMAPPED_ALIAS",
    "AMBIGUOUS_ALIAS", "CONFLICTING_DUPLICATE", "FUTURE_AVAILABILITY", "FUTURE_EFFECTIVE", "OUT_OF_PARTITION",
]  # fmt: skip
MissingReason = Literal["BLANK", "NOT_REPORTED", "SOURCE_CLOSED"]
# Clock skew tolerated between a provider's publication stamp and our fetch time.
PUBLICATION_SKEW = timedelta(minutes=5)


class PartitionKey(StrictModel):
    """Unique ingestion job key (source, partition, requested_version)."""

    source_id: SourceId
    partition: Token
    requested_version: Token

    @property
    def run_key(self) -> str:
        return f"{self.source_id}/{self.partition}/{self.requested_version}"


class SourceFetchError(Exception):
    """Typed provider failure. `detail` must never contain URLs, keys or payload text."""

    def __init__(
        self,
        kind: FetchErrorKind,
        detail: str,
        *,
        retryable: bool = False,
        retry_after_seconds: float | None = None,
    ) -> None:
        super().__init__(f"{kind}: {detail}")
        self.kind: FetchErrorKind = kind
        self.detail = detail[:200]
        self.retryable = retryable
        self.retry_after_seconds = retry_after_seconds


class RawPayload(StrictModel):
    outcome: Literal["CONTENT", "NOT_MODIFIED", "NO_CONTENT"]
    content: bytes
    sha256: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")] | None
    media_type: MediaType | None
    fetched_at: UTCInstant
    etag: Annotated[str, Field(max_length=512)] | None = None
    last_modified: Annotated[str, Field(max_length=128)] | None = None

    @model_validator(mode="after")
    def consistent(self) -> "RawPayload":
        if self.outcome == "CONTENT":
            if self.media_type is None or self.sha256 != hashlib.sha256(self.content).hexdigest():
                raise ValueError("Content payload requires media type and matching SHA-256")
        elif self.content or self.sha256 is not None:
            raise ValueError("Bodiless outcomes carry no content")
        return self


class ParsedTable(StrictModel):
    columns: tuple[str, ...]
    rows: tuple[tuple[str, ...], ...]


class RowError(ValueError):
    """Raised by adapter normalizers to reject one row with a typed reason."""

    def __init__(self, reason: RejectReason, detail: str = "") -> None:
        super().__init__(detail or reason)
        self.reason: RejectReason = reason


class RowRejection(StrictModel):
    row_number: int = Field(ge=1)
    reason: RejectReason
    natural_key: tuple[str, ...] | None
    raw: tuple[str, ...]


class CanonicalRecord(StrictModel):
    """Normalized exact text values. `None` is missing, never zero, and needs a reason."""

    natural_key: tuple[NonEmpty, ...] = Field(min_length=1)
    values: tuple[tuple[NonEmpty, NonEmpty | None], ...]
    missing: tuple[tuple[NonEmpty, MissingReason], ...] = ()
    effective_at: UTCInstant
    source_published_at: UTCInstant | None = None
    source_updated_at: UTCInstant | None = None
    # Lineage: labels exactly as the source reported them (e.g. the district a row was filed
    # under). Kept for audit and date-effective history, never part of the fact or its hash.
    reported: tuple[tuple[NonEmpty, NonEmpty], ...] = ()

    @model_validator(mode="after")
    def consistent(self) -> "CanonicalRecord":
        names = [name for name, _ in self.values]
        if names != sorted(set(names)):
            raise ValueError("Values must be unique and sorted by field name")
        absent = {name for name, value in self.values if value is None}
        reasons = [name for name, _ in self.missing]
        if len(set(reasons)) != len(reasons) or set(reasons) != absent:
            raise ValueError("Every missing value needs exactly one reason")
        if list(self.reported) != sorted(set(self.reported)):
            raise ValueError("Reported labels must be unique and sorted")
        return self

    @property
    def content_sha256(self) -> str:
        # Publication stamps are metadata; identical facts re-published are not a revision.
        return canonical_hash(
            {"k": self.natural_key, "v": self.values, "m": self.missing, "e": self.effective_at}
        )


Normalizer = Callable[[Mapping[str, str | None], int], CanonicalRecord]


class BatchPlan(StrictModel):
    status: Literal["PUBLISHABLE", "NO_DATA", "QUARANTINED"]
    reason: Literal["SCHEMA_DRIFT", "REJECT_THRESHOLD", "NO_ACCEPTED_ROWS"] | None
    records: tuple[CanonicalRecord, ...]
    rejections: tuple[RowRejection, ...]
    rows_total: int = Field(ge=0)
    duplicates: int = Field(ge=0)
    conflicts: int = Field(ge=0)
    drift: tuple[str, ...]
    missing_by_field: tuple[tuple[str, int], ...]
    latest_effective_at: UTCInstant | None


def schema_drift(manifest: SourceManifest, columns: Iterable[str]) -> tuple[str, ...]:
    cols = list(columns)
    expected = {f.name for f in manifest.fields}
    issues = [f"duplicate:{c}" for c in sorted({c for c in cols if cols.count(c) > 1})]
    issues += [f"missing:{c}" for c in sorted(expected - set(cols))]
    issues += [f"unexpected:{c}" for c in sorted(set(cols) - expected)]
    return tuple(issues)


def evaluate_batch(
    manifest: SourceManifest, table: ParsedTable, normalize: Normalizer, fetched_at: datetime
) -> BatchPlan:
    """Validate a parsed table. Nothing here is published; callers publish atomically."""
    fetched_at = to_utc(fetched_at)
    drift = schema_drift(manifest, table.columns)
    total = len(table.rows)
    if drift:
        return _plan("QUARANTINED", "SCHEMA_DRIFT", (), (), total, 0, 0, drift)
    if total == 0:
        return _plan("NO_DATA", None, (), (), 0, 0, 0, ())
    required = {f.name for f in manifest.fields if f.required}
    rejections: list[RowRejection] = []
    candidates: list[tuple[int, tuple[str, ...], CanonicalRecord]] = []
    for number, row in enumerate(table.rows, start=1):
        if len(row) != len(table.columns):
            rejections.append(
                RowRejection(row_number=number, reason="MALFORMED", natural_key=None, raw=row)
            )
            continue
        cells = {c: (v.strip() or None) for c, v in zip(table.columns, row, strict=True)}
        raw_key = tuple(cells[k] or "" for k in manifest.natural_key)
        reason: RejectReason | None = None
        if any(cells[name] is None for name in required):
            reason = "MISSING_REQUIRED"
        else:
            try:
                record = normalize(cells, number)
            except RowError as exc:
                reason = exc.reason
            except (ValueError, ArithmeticError):  # decimal.InvalidOperation is ArithmeticError
                reason = "INVALID_VALUE"
            else:
                published = record.source_published_at
                if published is not None and published > fetched_at + PUBLICATION_SKEW:
                    reason = "FUTURE_AVAILABILITY"
                elif record.effective_at > fetched_at and not manifest.allows_future_effective:
                    reason = "FUTURE_EFFECTIVE"
                else:
                    candidates.append((number, row, record))
        if reason is not None:
            rejections.append(
                RowRejection(row_number=number, reason=reason, natural_key=raw_key, raw=row)
            )
    by_key: dict[tuple[str, ...], list[tuple[int, tuple[str, ...], CanonicalRecord]]] = defaultdict(
        list
    )
    for item in candidates:
        by_key[item[2].natural_key].append(item)
    records: list[CanonicalRecord] = []
    duplicates = conflicts = 0
    for key, items in by_key.items():
        if len({item[2].content_sha256 for item in items}) > 1:
            conflicts += 1
            rejections += [
                RowRejection(row_number=n, reason="CONFLICTING_DUPLICATE", natural_key=key, raw=r)
                for n, r, _ in items
            ]
        else:
            duplicates += len(items) - 1
            lineage = sorted({pair for _, _, record in items for pair in record.reported})
            records.append(items[0][2].model_copy(update={"reported": tuple(lineage)}))
    rejections.sort(key=lambda r: r.row_number)
    if Decimal(len(rejections)) / Decimal(total) > manifest.max_rejected_fraction:
        return _plan(
            "QUARANTINED", "REJECT_THRESHOLD", (), rejections, total, duplicates, conflicts, ()
        )
    if not records:
        return _plan(
            "QUARANTINED", "NO_ACCEPTED_ROWS", (), rejections, total, duplicates, conflicts, ()
        )
    return _plan("PUBLISHABLE", None, records, rejections, total, duplicates, conflicts, ())


def _plan(
    status: Literal["PUBLISHABLE", "NO_DATA", "QUARANTINED"],
    reason: Literal["SCHEMA_DRIFT", "REJECT_THRESHOLD", "NO_ACCEPTED_ROWS"] | None,
    records: Iterable[CanonicalRecord],
    rejections: Iterable[RowRejection],
    total: int,
    duplicates: int,
    conflicts: int,
    drift: tuple[str, ...],
) -> BatchPlan:
    kept = tuple(records)
    missing: dict[str, int] = defaultdict(int)
    for record in kept:
        for name, _ in record.missing:
            missing[name] += 1
    return BatchPlan(
        status=status,
        reason=reason,
        records=kept,
        rejections=tuple(rejections),
        rows_total=total,
        duplicates=duplicates,
        conflicts=conflicts,
        drift=drift,
        missing_by_field=tuple(sorted(missing.items())),
        latest_effective_at=max((r.effective_at for r in kept), default=None),
    )


def freshness(
    latest_effective_at: datetime | None, now: datetime, stale_after_seconds: int | None
) -> Freshness:
    """Unknown cadence or no data is UNKNOWN, never assumed fresh."""
    if latest_effective_at is None or stale_after_seconds is None:
        return "UNKNOWN"
    age = to_utc(now) - to_utc(latest_effective_at)
    return "STALE" if age > timedelta(seconds=stale_after_seconds) else "FRESH"


class MarketDateWindow(StrictModel):
    start: date
    end: date

    @model_validator(mode="after")
    def ordered(self) -> "MarketDateWindow":
        if self.end < self.start:
            raise ValueError("Market date window ends before its start")
        return self


class AliasEntry(StrictModel):
    kind: Literal["market", "crop", "variety", "district", "state", "grade"]
    alias: NonEmpty
    canonical_id: NonEmpty
    reviewed_by: NonEmpty
    # Parent canonical ID for names that repeat across regions (a market within its district).
    scope: NonEmpty | None = None
    market_dates: MarketDateWindow | None = None


def _fold(text: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


class AliasMap:
    """Reviewed alias lookup. Unknown or multi-target aliases are rejected, never guessed."""

    def __init__(self, entries: Iterable[AliasEntry]) -> None:
        self._targets: dict[tuple[str, str | None, str], list[AliasEntry]] = defaultdict(list)
        for entry in entries:
            self._targets[(entry.kind, entry.scope, _fold(entry.alias))].append(entry)

    def resolve(
        self, kind: str, raw: str, scope: str | None = None, *, on: date | None = None
    ) -> str:
        targets = {
            entry.canonical_id
            for entry in self._targets.get((kind, scope, _fold(raw)), [])
            if entry.market_dates is None
            or (on is not None and entry.market_dates.start <= on <= entry.market_dates.end)
        }
        if not targets:
            raise RowError("UNMAPPED_ALIAS")
        if len(targets) > 1:
            raise RowError("AMBIGUOUS_ALIAS")
        return next(iter(targets))
