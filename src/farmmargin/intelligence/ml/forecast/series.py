"""M01 point-in-time mandi price series, features and labels (MASTER_SPEC §9.2, §9.3 step 1).

P05-T01. Pure. A series is one market x crop x variety x grade. Unlike grades or varieties are
never combined. "Known at t" mirrors `fm.source_records_as_of`: for each market day, the highest
revision whose `available_at <= t`. A feature therefore cannot change when anything published
after the issue time is added or corrected (the leakage tests prove this).
- A documented closure (SOURCE_CLOSED) stays distinct from a day with no report (NOT_REPORTED).
  Neither is forward-filled, and neither is zero.
- Lags are calendar days before the issue date, in India time. Rolling windows end on the issue
  date and include it only if that day's price was already published at the issue time.
- Prices are mandi-reported modal INR/kg, not a farmer's sale price.
"""

from bisect import bisect_left, bisect_right
from collections.abc import Iterable, Sequence
from datetime import UTC, date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Final, Literal, NamedTuple

from pydantic import AwareDatetime, Field, model_validator

from farmmargin.core.contracts import NonEmpty, canonical_hash
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel

IST = timezone(timedelta(hours=5, minutes=30), "IST")
FEATURE_VERSION: Final = "m01-features-2026-12"
LAGS = (1, 3, 7, 14, 28)
SUPPORT_WINDOW_DAYS = 365
DayStatus = Literal["REPORTED", "SOURCE_CLOSED", "NOT_REPORTED"]


class SeriesKey(StrictModel):
    market_id: NonEmpty
    crop_id: NonEmpty
    variety_id: NonEmpty  # "UNSPECIFIED" when the source gives none
    grade_id: NonEmpty


class PriceRevision(StrictModel):
    key: SeriesKey
    market_date: date
    revision: int = Field(gt=0)
    available_at: AwareDatetime
    status: Literal["REPORTED", "SOURCE_CLOSED"]
    modal_inr_per_kg: ExactDecimal | None

    @model_validator(mode="after")
    def consistent(self) -> "PriceRevision":
        if (self.status == "REPORTED") != (self.modal_inr_per_kg is not None):
            raise ValueError("A reported day has a modal price; a closed day has none")
        if self.modal_inr_per_kg is not None and self.modal_inr_per_kg <= 0:
            raise ValueError("A zero or negative mandi price is not a price")
        if self.available_at < datetime.combine(self.market_date, time(), IST):
            raise ValueError("A price cannot be published before its market day begins")
        return self


class Observed(NamedTuple):
    status: Literal["REPORTED", "SOURCE_CLOSED"]
    modal: Decimal | None
    revision: int
    available_at: datetime


class SeriesHistory:
    """Every published revision of one series, answering 'what was known at time t'."""

    def __init__(self, key: SeriesKey, revisions: Iterable[PriceRevision]) -> None:
        self.key = key
        days: dict[date, dict[int, PriceRevision]] = {}
        for r in revisions:
            if r.key != key:
                raise ValueError("One series per history: unlike markets or grades never combine")
            if r.revision in days.setdefault(r.market_date, {}):
                raise ValueError(f"Duplicate revision {r.revision} for {r.market_date}")
            days[r.market_date][r.revision] = r
        self._days = {d: sorted(v.values(), key=lambda r: r.revision) for d, v in days.items()}
        self._dates = sorted(self._days)

    def at(self, day: date, t: datetime) -> Observed | None:
        """The highest revision of `day` published by `t`; None if nothing was."""
        for r in reversed(self._days.get(day, ())):
            if r.available_at <= t:
                return Observed(r.status, r.modal_inr_per_kg, r.revision, r.available_at)
        return None

    def dates_between(self, first: date, last: date) -> Sequence[date]:
        return self._dates[bisect_left(self._dates, first) : bisect_right(self._dates, last)]


def issue_date_of(t: datetime) -> date:
    return t.astimezone(IST).date()


def median(values: Sequence[Decimal]) -> Decimal:
    s, n = sorted(values), len(values)
    if n == 0:
        raise ValueError("median of nothing")
    mid = n // 2
    return s[mid] if n % 2 else WORK_CONTEXT.divide(s[mid - 1] + s[mid], Decimal(2))


class Lag(StrictModel):
    days: int
    market_date: date
    status: DayStatus
    modal_inr_per_kg: Decimal | None


class FeatureRow(StrictModel):
    feature_version: Literal["m01-features-2026-12"] = FEATURE_VERSION
    key: SeriesKey
    issue_time: AwareDatetime
    issue_date: date
    horizon_days: int = Field(ge=1)
    target_date: date
    lags: tuple[Lag, ...]
    last_reported_date: date | None
    last_reported_modal: Decimal | None
    last_reported_age_days: int | None
    median_7: Decimal | None
    median_28: Decimal | None
    mad_28: Decimal | None
    reported_7: int
    reported_28: int
    closed_28: int
    same_weekday_date: date | None  # latest reported day on the target's weekday, <= 28 days back
    same_weekday_modal: Decimal | None
    target_weekday: int  # Monday 0 (a known future calendar fact)
    target_month: int
    reported_365: int
    data_cutoff: AwareDatetime | None  # latest publication among the inputs used
    inputs_sha256: str


def features(history: SeriesHistory, issue_time: datetime, horizon_days: int) -> FeatureRow:
    """Features for a forecast issued at `issue_time`, using only what was published by then."""
    if horizon_days < 1:
        raise ValueError("A forecast horizon is at least one day")
    issue = issue_date_of(issue_time)
    target = issue + timedelta(days=horizon_days)
    known: dict[date, Observed] = {}
    for d in history.dates_between(issue - timedelta(days=SUPPORT_WINDOW_DAYS - 1), issue):
        o = history.at(d, issue_time)
        if o is not None:
            known[d] = o

    def price(d: date) -> Decimal | None:
        o = known.get(d)
        return None if o is None else o.modal

    def window(days: int) -> list[Decimal]:
        span = (issue - timedelta(days=i) for i in range(days))
        return [p for p in map(price, span) if p is not None]

    lags = tuple(
        Lag(
            days=k,
            market_date=(d := issue - timedelta(days=k)),
            status=known[d].status if d in known else "NOT_REPORTED",
            modal_inr_per_kg=price(d),
        )
        for k in LAGS
    )
    reported = sorted(d for d, o in known.items() if o.status == "REPORTED")
    last = reported[-1] if reported else None
    w7, w28 = window(7), window(28)
    m28 = median(w28) if w28 else None
    weekday = next(
        (
            d
            for k in range(1, 5)
            if (d := target - timedelta(days=7 * k)) <= issue and price(d) is not None
        ),
        None,
    )
    used = sorted(known.items())
    return FeatureRow(
        key=history.key,
        issue_time=issue_time.astimezone(UTC),
        issue_date=issue,
        horizon_days=horizon_days,
        target_date=target,
        lags=lags,
        last_reported_date=last,
        last_reported_modal=None if last is None else price(last),
        last_reported_age_days=None if last is None else (issue - last).days,
        median_7=median(w7) if w7 else None,
        median_28=m28,
        mad_28=None if m28 is None else median([abs(p - m28) for p in w28]),
        reported_7=len(w7),
        reported_28=len(w28),
        closed_28=sum(
            1
            for i in range(28)
            if (o := known.get(issue - timedelta(days=i))) and o.status == "SOURCE_CLOSED"
        ),
        same_weekday_date=weekday,
        same_weekday_modal=None if weekday is None else price(weekday),
        target_weekday=target.weekday(),
        target_month=target.month,
        reported_365=len(reported),
        data_cutoff=max((o.available_at for _, o in used), default=None),
        inputs_sha256=canonical_hash([[d.isoformat(), o.revision] for d, o in used]),
    )


class Label(StrictModel):
    """The later actual modal price for a target day, as published by `as_of`."""

    target_date: date
    status: DayStatus
    modal_inr_per_kg: Decimal | None
    revision: int | None


def label(history: SeriesHistory, target_date: date, as_of: datetime) -> Label:
    o = history.at(target_date, as_of)
    if o is None:
        return Label(
            target_date=target_date, status="NOT_REPORTED", modal_inr_per_kg=None, revision=None
        )
    return Label(
        target_date=target_date, status=o.status, modal_inr_per_kg=o.modal, revision=o.revision
    )
