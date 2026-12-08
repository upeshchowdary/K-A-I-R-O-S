"""Which partitions are due, and under which requested version (CD-P03-05).

A run key is (source, partition, requested_version), and a finished run key replays without a
provider request. The version therefore decides what is fetched again:
- **Mutable** partitions (recent days or months that a provider may still fill in or correct) get
  a version per UTC/IST day, `dYYYYMMDD`. They are requested once a day, and changed values become
  new revisions, never overwrites. Verified 2026-12-07: POWER had filled values only up to
  1 Dec on 7 Dec, so its recent values arrive late.
- **Settled** partitions get the schedule's reviewed `settled_version` tag (e.g. `s45d`). They are
  fetched once more after settling and then replay. If a provider reprocesses history, bumping
  the tag in the reviewed config (e.g. `s45d-r2`) re-requests every settled partition. That is
  an explicit decision, never a silent refetch, and caching never hides a legitimate revision.
- **Immutable** model runs (a published forecast cycle) have one version, planned only after the
  provider's publication lag.
"""

from datetime import UTC, date, datetime, timedelta

from pydantic import Field, model_validator

from farmmargin.core.numeric import StrictModel

Tag = str


def month_start(day: date) -> date:
    return day.replace(day=1)


def next_month(first: date) -> date:
    return (first.replace(day=28) + timedelta(days=4)).replace(day=1)


class _Settling(StrictModel):
    settle_after_days: int = Field(ge=1, le=3660)  # provisional until provider latency is measured
    settled_version: Tag = Field(pattern=r"^s[0-9A-Za-z._=-]{1,62}$")

    def version(self, last_day: date, today: date) -> str:
        if (today - last_day).days > self.settle_after_days:
            return self.settled_version
        return f"d{today:%Y%m%d}"


class MonthlyCadence(_Settling):
    history_start: date  # first month requested (an operator choice, recorded in the config)

    @model_validator(mode="after")
    def first_of_month(self) -> "MonthlyCadence":
        if self.history_start.day != 1:
            raise ValueError("history_start must be the first day of a month")
        return self

    def due(self, today: date) -> tuple[tuple[date, str], ...]:
        """(month, requested_version) for every month from history_start to today's month."""
        out: list[tuple[date, str]] = []
        month = self.history_start
        while month <= today:
            out.append((month, self.version(next_month(month) - timedelta(days=1), today)))
            month = next_month(month)
        return tuple(out)


class DailyCadence(_Settling):
    history_start: date

    def due(self, today: date) -> tuple[tuple[date, str], ...]:
        """(day, requested_version) for every day from history_start to today, newest first."""
        if today < self.history_start:
            return ()
        days = (today - self.history_start).days
        return tuple((day, self.version(day, today))
                     for day in (today - timedelta(days=i) for i in range(days + 1)))  # fmt: skip


class CycleCadence(StrictModel):
    cycle_hours: tuple[int, ...] = Field(min_length=1)  # e.g. (0, 6, 12, 18) or (0, 12)
    fallback_cycle_hours: tuple[int, ...] = (0,)  # used when resource-constrained
    lookback_hours: int = Field(ge=6, le=240)  # how far back to fill missed cycles
    publish_lag_hours: int = Field(ge=0, le=24)  # do not plan a run before it can be complete
    lead_step_hours: int = Field(ge=1, le=24)
    max_lead_hours: int = Field(ge=1, le=384)
    retention_days: int = Field(default=365, ge=7, le=3650)
    backtest_retention_days: int = Field(default=1095, ge=30, le=7300)

    @model_validator(mode="after")
    def synoptic(self) -> "CycleCadence":
        if any(h not in (0, 6, 12, 18) for h in (*self.cycle_hours, *self.fallback_cycle_hours)):
            raise ValueError("Cycles start at 00, 06, 12 or 18 UTC")
        if self.max_lead_hours % self.lead_step_hours:
            raise ValueError("Leads must divide evenly")
        if self.backtest_retention_days < self.retention_days:
            raise ValueError("Backtest retention must be at least operational retention")
        return self

    def due(self, now: datetime, *, constrained: bool = False) -> tuple[tuple[datetime, int], ...]:
        """(init, lead) pairs, newest run first; runs younger than the publication lag wait."""
        if now.tzinfo is None:
            raise ValueError("now must be timezone-aware")
        now = now.astimezone(UTC)
        hours = self.fallback_cycle_hours if constrained else self.cycle_hours
        start = (now - timedelta(hours=self.lookback_hours)).replace(minute=0, second=0,
                                                                     microsecond=0)  # fmt: skip
        out: list[tuple[datetime, int]] = []
        t = now.replace(minute=0, second=0, microsecond=0)
        while t >= start:
            if t.hour in hours and t + timedelta(hours=self.publish_lag_hours) <= now:
                leads = range(self.lead_step_hours, self.max_lead_hours + 1, self.lead_step_hours)
                out.extend((t, lead) for lead in leads)
            t -= timedelta(hours=1)
        return tuple(out)


class ChirpsCadence(StrictModel):
    """Dual prelim/final CHIRPS v3 schedule respecting SAT (~2d) vs RNL (~3w) publication lags."""

    history_start: date
    prelim_lag_days: int = Field(default=2, ge=1, le=14)
    final_lag_days: int = Field(default=25, ge=7, le=120)
    prelim_tag: str = Field(default="prelim-v3", pattern=r"^prelim[0-9A-Za-z._=-]{0,55}$")
    final_tag: str = Field(default="final-rnl-v3", pattern=r"^final[0-9A-Za-z._=-]{0,56}$")

    @model_validator(mode="after")
    def ordered_lags(self) -> "ChirpsCadence":
        if self.final_lag_days <= self.prelim_lag_days:
            raise ValueError("final_lag_days must exceed prelim_lag_days")
        return self

    def due(self, today: date) -> tuple[tuple[date, str], ...]:
        """(day, version) pairs newest first; recent prelim and older final revisions stay distinct."""
        latest = today - timedelta(days=self.prelim_lag_days)
        if latest < self.history_start:
            return ()
        days = (latest - self.history_start).days
        out: list[tuple[date, str]] = []
        for i in range(days + 1):
            day = latest - timedelta(days=i)
            age = (today - day).days
            tag = self.final_tag if age >= self.final_lag_days else self.prelim_tag
            out.append((day, tag))
        return tuple(out)
