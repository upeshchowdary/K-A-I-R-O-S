"""Public AP mandi price report for one market-day (F04), read live from data.gov.in.

Two reviewed OGD resources feed it: the variety-wise history (`YYYY-MM-DD`) and the current-day
export (`current`). Each read goes through the same manifest, alias and batch gates as ingestion,
and nothing is stored: a day that fails them is unavailable, never partial. Finished reports stay
in a small in-process cache so that a page view does not cost a provider call.

Only the validated day reaches the provider. Failures are reduced to a code before they are logged
or raised, because provider exceptions can carry a request URL and with it the API key.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import urlencode

import httpx
from pydantic import SecretStr

from farmmargin.core.clock import Clock, local_india_date
from farmmargin.core.telemetry import emit_structured_event
from farmmargin.domain.sources.aliases import load_alias_table
from farmmargin.domain.sources.batch import (
    AliasMap,
    ParsedTable,
    PartitionKey,
    RawPayload,
    SourceFetchError,
    evaluate_batch,
    schema_drift,
)
from farmmargin.domain.sources.manifest import SourceManifest, load_manifest
from farmmargin.infrastructure.providers.http import FetchPolicy, FetchRequest, build_client, fetch
from farmmargin.infrastructure.providers.ogd import (
    OgdMarketAdapter,
    OgdRequestConfig,
    OgdStateScope,
)

_ROOT = Path(__file__).resolve().parents[3]
_BASE_URL = "https://api.data.gov.in/resource"
_STATE = OgdStateScope(provider_name="Andhra Pradesh", state_id="IN-AP")
CURRENT = "current"
MAX_AGE_DAYS = 40
RETRY_AFTER_SECONDS = 10


@dataclass(frozen=True)
class _Resource:
    source_id: str
    resource_id: str
    page_limit: int


_HISTORY = _Resource("ogd_market_prices", "35985678-0d79-46b4-9ed6-6f13308a1d24", 50_000)
_CURRENT = _Resource("ogd_market_current", "9ef84268-d588-465a-a308-a864a43d0070", 10_000)


class InvalidMarketDay(ValueError):
    """The requested day is malformed, in the future or too old."""


class MarketReportUnavailable(RuntimeError):
    """No trustworthy report can be given now. Carries a code only, never provider text."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def requested_day(raw: str, today: date) -> date | None:
    """The validated market-day, or None for the current-day export."""
    if raw == CURRENT:
        return None
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", raw) is None:
        raise InvalidMarketDay("Use day=current or day=YYYY-MM-DD.")
    try:
        day = date.fromisoformat(raw)
    except ValueError:
        raise InvalidMarketDay("That calendar day does not exist.") from None
    if day > today:
        raise InvalidMarketDay("That day is in the future.")
    if (today - day).days > MAX_AGE_DAYS:
        raise InvalidMarketDay(f"Only the last {MAX_AGE_DAYS} days are available.")
    return day


def latest_state_partition(table: ParsedTable, today: date) -> tuple[date, ParsedTable]:
    """Newest dated AP day in the current export, which may still hold an earlier day."""
    state = table.columns.index("State")
    arrival = table.columns.index("Arrival_Date")
    if any(len(row) != len(table.columns) for row in table.rows):
        raise MarketReportUnavailable("MALFORMED_EXPORT")
    partitions: dict[date, list[tuple[str, ...]]] = {}
    for row in table.rows:
        if row[state].strip().casefold() == _STATE.provider_name.casefold():
            day = datetime.strptime(row[arrival].strip(), "%d/%m/%Y").date()
            if day <= today:
                partitions.setdefault(day, []).append(row)
    if not partitions:
        raise MarketReportUnavailable("NOT_PUBLISHED_YET")
    day = max(partitions)
    return day, ParsedTable(columns=table.columns, rows=tuple(partitions[day]))


def build_report(
    adapter: OgdMarketAdapter, payload: RawPayload, day: date, *, current: bool
) -> dict[str, object]:
    """Reviewed rows of one market-day. Prices are INR/quintal decimal text, never floats."""
    table = adapter.parse(payload)
    if current:
        if schema_drift(adapter.manifest, table.columns):
            raise MarketReportUnavailable("SCHEMA_DRIFT")
        day, table = latest_state_partition(table, day)
    plan = evaluate_batch(
        adapter.manifest, table, adapter.normalizer(_partition(adapter, day)), payload.fetched_at
    )
    if plan.status == "QUARANTINED":
        raise MarketReportUnavailable(plan.reason or "QUARANTINED")
    rows: list[dict[str, str | None]] = []
    for record in plan.records:
        values = dict(record.values)
        if values["price_status"] != "REPORTED":
            continue
        row: dict[str, str | None] = {
            **dict(record.reported),
            "id": values["market_id"],
            "crop": values["crop_id"],
            "variety": values["variety_id"],
            "grade": values["grade_id"],
        }
        for role in ("min", "modal", "max"):
            price = values[f"{role}_inr_per_kg"]
            row[role] = None if price is None else str(Decimal(price) * 100)
        rows.append(row)
    return {
        "day": str(day),
        "checked": payload.fetched_at.isoformat(),
        "rows": rows,
        "rejected": len(plan.rejections),
    }


def _partition(adapter: OgdMarketAdapter, day: date) -> PartitionKey:
    return PartitionKey(
        source_id=adapter.manifest.source_id,
        partition=f"{day}.{_STATE.state_id}",
        requested_version="market-page",
    )


class ProviderPacer:
    """Spaces provider calls evenly; a caller that would queue too long is refused instead."""

    def __init__(
        self,
        *,
        interval_seconds: float = 6.0,
        max_wait_seconds: float = 30.0,
        monotonic: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._interval = interval_seconds
        self._max_wait = max_wait_seconds
        self._monotonic = monotonic
        self._sleep = sleep
        self._next = 0.0

    async def turn(self) -> None:
        now = self._monotonic()
        start = max(now, self._next)
        if start - now > self._max_wait:
            raise MarketReportUnavailable("PROVIDER_BUSY")
        self._next = start + self._interval
        if start > now:
            await self._sleep(start - now)


class MarketReportReader(Protocol):
    async def read(self, day: date, *, current: bool) -> bytes:
        """One report as JSON text; raises when the day cannot be read and validated."""


class OgdMarketReportReader:
    """Reads one day from data.gov.in. The reviewed tables are loaded once."""

    def __init__(
        self,
        api_key: SecretStr,
        clock: Clock,
        *,
        pacer: ProviderPacer | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._clock = clock
        self._pacer = pacer or ProviderPacer()
        self._transport = transport
        self._policy = FetchPolicy(total_deadline_seconds=30, max_attempts=2)
        self._aliases: AliasMap | None = None
        self._adapters: dict[str, OgdMarketAdapter] = {}
        self._loading = asyncio.Lock()

    async def prepare(self) -> None:
        """Loads both tables ahead of the first question; seconds of work on a small server."""
        for resource in (_CURRENT, _HISTORY):
            await self._adapter(resource)

    async def _adapter(self, resource: _Resource) -> OgdMarketAdapter:
        async with self._loading:
            adapter = self._adapters.get(resource.source_id)
            if adapter is None:
                adapter = await asyncio.to_thread(self._load, resource)
                self._adapters[resource.source_id] = adapter
            return adapter

    async def read(self, day: date, *, current: bool) -> bytes:
        resource = _CURRENT if current else _HISTORY
        adapter = await self._adapter(resource)
        request = (
            self._current_request(day) if current else adapter.request(_partition(adapter, day))
        )
        await self._pacer.turn()
        async with build_client(self._transport) as client:
            payload = await fetch(
                client, adapter.manifest, request,
                clock=self._clock, policy=self._policy, sleep=self._before_retry,
            )  # fmt: skip
        # Parsing and validation are CPU work; off the loop, health checks keep answering.
        return await asyncio.to_thread(self._render, adapter, payload, day, current)

    async def _before_retry(self, delay: float) -> None:
        await asyncio.sleep(delay)
        await self._pacer.turn()

    def _load(self, resource: _Resource) -> OgdMarketAdapter:
        manifest: SourceManifest = load_manifest(
            _ROOT / f"data/manifests/{resource.source_id}.yaml"
        )
        if not manifest.runnable(allow_synthetic=False):
            raise MarketReportUnavailable("SOURCE_DISABLED")
        if self._aliases is None:
            self._aliases = load_alias_table(_ROOT / "data/reference/market_aliases/IN-AP.yaml")
        config = OgdRequestConfig(
            base_url=_BASE_URL,
            resource_id=resource.resource_id,
            date_filter_field="Arrival_Date",
            page_limit=resource.page_limit,
            state=_STATE,
        )
        return OgdMarketAdapter(manifest, config, self._api_key, self._aliases, ())

    def _current_request(self, day: date) -> FetchRequest:
        # The current-day resource names its filters in lower case, unlike the history resource.
        query = urlencode(
            {
                "api-key": self._api_key.get_secret_value(),
                "format": "csv",
                "limit": _CURRENT.page_limit,
                "offset": 0,
                "filters[state]": _STATE.provider_name,
                "filters[arrival_date]": day.strftime("%d/%m/%Y"),
            }
        )
        return FetchRequest(url=f"{_BASE_URL}/{_CURRENT.resource_id}?{query}")

    @staticmethod
    def _render(adapter: OgdMarketAdapter, payload: RawPayload, day: date, current: bool) -> bytes:
        return json.dumps(build_report(adapter, payload, day, current=current)).encode("ascii")


@dataclass(frozen=True)
class CachePolicy:
    recent_ttl_seconds: float = 15 * 60
    older_ttl_seconds: float = 6 * 3600
    recent_days: int = 3
    stale_seconds: float = 6 * 3600  # how long past expiry a good report may cover a failure
    failure_seconds: float = 5
    max_entries: int = 48  # every day a caller may ask for (41), the current export, some slack


@dataclass(frozen=True)
class _Entry:
    body: bytes
    fresh_until: float
    usable_until: float


class MarketReportService:
    """Bounded cache with one provider read per key, however many callers wait for it."""

    def __init__(
        self,
        reader: MarketReportReader | None,
        *,
        clock: Clock,
        logger: logging.Logger,
        cache: CachePolicy | None = None,
        request_seconds: float = 45,
        read_seconds: float = 90,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self._reader = reader
        self._clock = clock
        self._logger = logger
        self._cache = cache or CachePolicy()
        self._request_seconds = request_seconds
        self._read_seconds = read_seconds
        self._monotonic = monotonic
        self._entries: OrderedDict[str, _Entry] = OrderedDict()
        self._reads: dict[str, asyncio.Task[bytes | None]] = {}
        self._retry_at: dict[str, float] = {}
        self._warming: asyncio.Task[None] | None = None

    def warm(self) -> None:
        """Starts loading what the first read needs; nobody waits for it and nothing is fetched."""
        prepare = getattr(self._reader, "prepare", None)
        if prepare is not None and self._warming is None:
            self._warming = asyncio.create_task(self._prepare(prepare))

    async def _prepare(self, prepare: Callable[[], Awaitable[None]]) -> None:
        try:
            await prepare()
        except Exception as exc:  # the first read tries again and reports it
            emit_structured_event(
                self._logger,
                event="market_report.prepare",
                trace_id="00000000",
                outcome="unavailable",
                error_code=_failure_code(exc),
            )

    async def report(self, raw_day: str) -> bytes:
        """JSON text of the report for `current` or `YYYY-MM-DD`."""
        today = local_india_date(self._clock.now_utc())
        day = requested_day(raw_day, today)
        if self._reader is None:
            raise MarketReportUnavailable("NOT_CONFIGURED")
        key = CURRENT if day is None else day.isoformat()
        entry = self._entries.get(key)
        if entry is not None and self._monotonic() < entry.fresh_until:
            self._entries.move_to_end(key)
            return entry.body
        body = None
        if self._monotonic() >= self._retry_at.get(key, float("-inf")):
            body = await self._join_read(self._reader, key, day, today)
        if body is not None:
            return body
        # The read failed or is slow. An older good report still states its own day and check time.
        entry = self._entries.get(key)
        if entry is not None and self._monotonic() < entry.usable_until:
            return entry.body
        raise MarketReportUnavailable("PROVIDER_UNAVAILABLE")

    async def close(self) -> None:
        reads: list[asyncio.Task[Any]] = list(self._reads.values())
        if self._warming is not None:
            reads.append(self._warming)
        for read in reads:
            read.cancel()
        await asyncio.gather(*reads, return_exceptions=True)

    async def _join_read(
        self, reader: MarketReportReader, key: str, day: date | None, today: date
    ) -> bytes | None:
        read = self._reads.get(key)
        if read is None:
            read = asyncio.create_task(self._read(reader, key, day, today))
            self._reads[key] = read
            read.add_done_callback(lambda _: self._reads.pop(key, None))
        try:
            # Shielded: one caller leaving or timing out must not cancel the read for the others,
            # and a slow read still fills the cache for the next request.
            return await asyncio.wait_for(asyncio.shield(read), self._request_seconds)
        except TimeoutError:
            return None

    async def _read(
        self, reader: MarketReportReader, key: str, day: date | None, today: date
    ) -> bytes | None:
        started = self._monotonic()
        code: str | None = None
        body: bytes | None = None
        try:
            async with asyncio.timeout(self._read_seconds):
                body = await reader.read(day or today, current=day is None)
        except Exception as exc:  # reduced to a code: the message may contain the request URL
            code = _failure_code(exc)
        now = self._monotonic()
        if body is None:
            self._retry_at = {k: at for k, at in self._retry_at.items() if at > now}
            self._retry_at[key] = now + self._cache.failure_seconds
        else:
            self._retry_at.pop(key, None)
            self._store(key, body, now, recent=self._is_recent(day, today))
        emit_structured_event(
            self._logger,
            event="market_report.read",
            trace_id="00000000",
            outcome="ok" if code is None else "unavailable",
            duration_ms=(now - started) * 1000.0,
            error_code=code,
        )
        return body

    def _is_recent(self, day: date | None, today: date) -> bool:
        return day is None or (today - day).days < self._cache.recent_days

    def _store(self, key: str, body: bytes, now: float, *, recent: bool) -> None:
        ttl = self._cache.recent_ttl_seconds if recent else self._cache.older_ttl_seconds
        self._entries[key] = _Entry(body, now + ttl, now + ttl + self._cache.stale_seconds)
        self._entries.move_to_end(key)
        for old in [k for k, entry in self._entries.items() if entry.usable_until <= now]:
            del self._entries[old]
        while len(self._entries) > self._cache.max_entries:
            self._entries.popitem(last=False)


def _failure_code(exc: Exception) -> str:
    if isinstance(exc, MarketReportUnavailable):
        return exc.code
    if isinstance(exc, SourceFetchError):
        return exc.kind
    return "TIMEOUT" if isinstance(exc, TimeoutError) else "READ_FAILED"
