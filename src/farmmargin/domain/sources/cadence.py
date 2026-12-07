"""Which monthly partitions are due, and under which requested version (CD-P03-05).

A run key is (source, partition, requested_version), and a finished run key replays without a
provider request. So the version decides what gets re-fetched:
- A month that may still change (it ended fewer than `settle_after_days` ago, or has not ended)
  is requested again each UTC day under version `dYYYYMMDD`. POWER fills recent days late:
  verified 2026-12-07, when only 1 Dec of December had a rain value. Late values arrive as new
  revisions, never overwrites.
- An older month is requested once more under version `s<N>d`, after which it replays. A later
  provider reprocessing needs a new reviewed version, never a silent refetch.
"""

from datetime import date, timedelta

from pydantic import Field, model_validator

from farmmargin.core.numeric import StrictModel


def month_start(day: date) -> date:
    return day.replace(day=1)


def next_month(first: date) -> date:
    return (first.replace(day=28) + timedelta(days=4)).replace(day=1)


class MonthlyCadence(StrictModel):
    history_start: date  # first month requested (an operator choice, recorded in the config)
    settle_after_days: int = Field(ge=1, le=366)  # provisional until provider latency is measured

    @model_validator(mode="after")
    def first_of_month(self) -> "MonthlyCadence":
        if self.history_start.day != 1:
            raise ValueError("history_start must be the first day of a month")
        return self

    def due(self, today: date) -> tuple[tuple[date, str], ...]:
        """(month, requested_version) for every month from history_start to today's month."""
        if today < self.history_start:
            return ()
        out: list[tuple[date, str]] = []
        month = self.history_start
        while month <= today:
            last_day = next_month(month) - timedelta(days=1)
            settled = (today - last_day).days > self.settle_after_days
            out.append((month, f"s{self.settle_after_days}d" if settled else f"d{today:%Y%m%d}"))
            month = next_month(month)
        return tuple(out)
