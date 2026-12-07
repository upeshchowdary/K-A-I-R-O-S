"""Paced dispatch of planned partitions for one rate-limited source (CD-P03-03).

Partitions run one at a time, in plan order, with at most `requests_per_minute` provider
requests per minute. A partition that was already finished replays from the run ledger without a
provider request, so re-running a plan is the cache, and replays do not use up the rate. A rate-limit or authorization failure stops the dispatch: the
remaining partitions are reported as NOT_STARTED, never silently skipped.
"""

import asyncio
import time
from collections.abc import Awaitable, Callable, Sequence
from typing import Literal

from farmmargin.application.ingestion import RunSummary
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.domain.sources.manifest import SourceManifest

StopReason = Literal["RATE_LIMITED", "AUTH", "NOT_PERMITTED", "DISABLED"]
_STOPPING: dict[str, StopReason] = {
    "RATE_LIMITED": "RATE_LIMITED", "AUTH": "AUTH", "NOT_PERMITTED": "NOT_PERMITTED",
}  # fmt: skip


class DispatchReport(StrictModel):
    runs: tuple[RunSummary, ...]
    not_started: tuple[str, ...]  # run keys left when the dispatch stopped early
    stopped_by: StopReason | None


async def dispatch(
    manifest: SourceManifest,
    partitions: Sequence[PartitionKey],
    run: Callable[[PartitionKey], Awaitable[RunSummary]],
    *,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    monotonic: Callable[[], float] = time.monotonic,
) -> DispatchReport:
    if manifest.requests_per_minute is None:
        raise ValueError("Dispatch needs the manifest's reviewed requests_per_minute")
    keys = [k.run_key for k in partitions]
    if len(set(keys)) != len(keys):
        raise ValueError("Duplicate partitions in a dispatch plan")
    if any(k.source_id != manifest.source_id for k in partitions):
        raise ValueError("Every partition must belong to the manifest's source")
    interval = 60.0 / manifest.requests_per_minute
    runs: list[RunSummary] = []
    last_start: float | None = None
    for index, key in enumerate(partitions):
        if last_start is not None:
            wait = last_start + interval - monotonic()
            if wait > 0:
                await sleep(wait)
        started = monotonic()
        summary = await run(key)
        runs.append(summary)
        if not summary.replayed:  # only real provider requests count against the rate
            last_start = started
        stop = (
            "DISABLED" if summary.status == "DISABLED" else _STOPPING.get(summary.error_code or "")
        )
        if stop is not None:
            return DispatchReport(runs=tuple(runs), not_started=tuple(keys[index + 1:]),
                                  stopped_by=stop)  # fmt: skip
    return DispatchReport(runs=tuple(runs), not_started=(), stopped_by=None)
