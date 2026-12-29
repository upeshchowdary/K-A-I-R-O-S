"""Public mandi price report: script-identical output, day rules, cache, failure and key safety.

The provider is an httpx mock transport serving synthetic rows under real reviewed names.
"""

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from urllib.parse import parse_qs

import httpx
import pytest
from pydantic import SecretStr

from farmmargin.application.market_report import (
    CachePolicy,
    InvalidMarketDay,
    MarketReportReader,
    MarketReportService,
    MarketReportUnavailable,
    OgdMarketReportReader,
    ProviderPacer,
    requested_day,
)
from farmmargin.core.clock import FixedClock
from farmmargin.core.config import load_settings
from farmmargin.infrastructure.probes import ReadinessReport
from farmmargin.main import create_app

pytestmark = pytest.mark.unit
KEY = "synthetickey0123456789"
NOW = datetime(2026, 12, 24, 20, 0, tzinfo=UTC)  # already 25 December in India
TODAY = date(2026, 12, 25)
CLOCK = FixedClock(NOW)
LOGGER = logging.getLogger("test.market_report")

HISTORY_CSV = """State,District,Market,Commodity,Variety,Grade,Arrival_Date,Min_Price,Max_Price,Modal_Price,Commodity_Code
Andhra Pradesh,Kurnool,Adoni APMC,Ajwan,Ajwan,FAQ,{day},9000,12500.50,11000,137
Andhra Pradesh,Kurnool,Adoni  APMC,Ajwan,Other,Local,{day},,,10250.75,137
Andhra Pradesh,Prakasam,Addanki APMC,Arhar(Tur/Red Gram)(Whole),,,{day},7000,7400,7200,49
Andhra Pradesh,Kurnool,Adoni APMC,Arhar(Tur/Red Gram)(Whole),Local,FAQ,{day},7100,7600,7300,49
Andhra Pradesh,West Godavari,Achanta APMC,Ajwan,Ajwan,FAQ,{day},9100,9300,9200,137
Andhra Pradesh,Kurnool,Unknown Yard,Ajwan,Ajwan,FAQ,{day},9100,9300,9200,137
"""
ROWS = [
    {"district": "Kurnool", "market": "Adoni APMC", "id": "IN-AP.mkt.adoni-apmc", "crop": "ajwan",
     "variety": "ajwan.ajwan", "grade": "faq", "min": "9000", "modal": "11000", "max": "12500.500"},
    {"district": "Kurnool", "market": "Adoni APMC", "id": "IN-AP.mkt.adoni-apmc", "crop": "ajwan",
     "variety": "ajwan.other", "grade": "local", "min": None, "modal": "10250.7500", "max": None},
    {"district": "Prakasam", "market": "Addanki APMC", "id": "IN-AP.mkt.addanki-apmc",
     "crop": "red-gram-arhar-tur-whole", "variety": None, "grade": None, "min": "7000",
     "modal": "7200", "max": "7400"},
    {"district": "Kurnool", "market": "Adoni APMC", "id": "IN-AP.mkt.adoni-apmc",
     "crop": "red-gram-arhar-tur-whole", "variety": "red-gram-arhar-tur-whole.local",
     "grade": "faq", "min": "7100", "modal": "7300", "max": "7600"},
    {"district": "West Godavari", "market": "Achanta APMC", "id": "IN-AP.mkt.achanta-apmc",
     "crop": "ajwan", "variety": "ajwan.ajwan", "grade": "faq", "min": "9100", "modal": "9200",
     "max": "9300"},
]  # fmt: skip


def history_csv(day: date) -> str:
    return HISTORY_CSV.format(day=day.strftime("%d/%m/%Y"))


def current_csv(day: date) -> str:
    """The current-day resource: other price column names, no commodity code."""
    lines = history_csv(day).replace("_Price", "_x0020_Price").splitlines()
    return "".join(line.rsplit(",", 1)[0] + "\n" for line in lines)


def csv_response(text: str) -> httpx.Response:
    return httpx.Response(200, headers={"Content-Type": "text/csv"}, content=text.encode())


class Provider:
    """Fake data.gov.in: records requests and answers from a callable."""

    def __init__(self, answer: Callable[[httpx.Request], httpx.Response]) -> None:
        self.answer = answer
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return self.answer(request)

    def reader(self, key: str = KEY) -> OgdMarketReportReader:
        return OgdMarketReportReader(
            SecretStr(key),
            CLOCK,
            pacer=ProviderPacer(interval_seconds=0),
            transport=httpx.MockTransport(self),
        )


class StubReader:
    """Reader double whose outcome, delay and call count the test controls."""

    def __init__(self) -> None:
        self.calls: list[tuple[date, bool]] = []
        self.error: Exception | None = None
        self.gate: asyncio.Event | None = None

    async def read(self, day: date, *, current: bool) -> bytes:
        self.calls.append((day, current))
        if self.gate is not None:
            await self.gate.wait()
        if self.error is not None:
            raise self.error
        return b'{"n": %d}' % len(self.calls)


class Timer:
    now = 1000.0

    def __call__(self) -> float:
        return self.now


def service(
    reader: MarketReportReader | None,
    timer: Timer | None = None,
    *,
    cache: CachePolicy | None = None,
    request_seconds: float = 45,
) -> MarketReportService:
    return MarketReportService(
        reader,
        clock=CLOCK,
        logger=LOGGER,
        cache=cache,
        request_seconds=request_seconds,
        monotonic=timer or Timer(),
    )


class StubProbe:
    async def check_readiness(self) -> ReadinessReport:
        return ReadinessReport(ready=True, checks=[])

    async def close(self) -> None:
        return None


@asynccontextmanager
async def api(
    *, key: str | None = KEY, reports: MarketReportService | None = None
) -> AsyncIterator[httpx.AsyncClient]:
    settings = load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/farmmargin_test",
        valkey_url="valkey://:pw@127.0.0.1:6380/0",
        ogd_api_key=key,
    )
    app = create_app(settings, dependency_probe=StubProbe(), clock=CLOCK)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
            base_url="http://testserver",
        ) as client,
    ):
        if reports is not None:
            app.state.market_reports = reports
        yield client


async def test_a_day_is_the_scripts_json() -> None:
    day = date(2026, 12, 20)
    provider = Provider(lambda _: csv_response(history_csv(day)))
    async with api(reports=service(provider.reader())) as client:
        response = await client.get("/api/v1/market-report", params={"day": "2026-12-20"})
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/json"
    # `rows` and `rejected` were checked against scripts/market_report.py on this same table.
    assert response.json() == {
        "day": "2026-12-20",
        "checked": "2026-12-24T20:00:00+00:00",
        "rows": ROWS,
        "rejected": 1,
    }
    (request,) = provider.requests
    assert request.url.host == "api.data.gov.in"
    query = parse_qs(request.url.query.decode())
    assert query["filters[Arrival_Date]"] == ["20/12/2026"]
    assert query["filters[State]"] == ["Andhra Pradesh"]


async def test_current_uses_the_newest_ap_day_in_the_export() -> None:
    text = current_csv(date(2026, 12, 24))
    older = current_csv(date(2026, 12, 23)).splitlines(keepends=True)[1:]
    future = current_csv(date(2026, 12, 26)).splitlines(keepends=True)[1:]
    other_state = "Telangana,X,Y,Z,,,25/12/2026,1,1,1\n"
    provider = Provider(lambda _: csv_response(text + "".join(older + future) + other_state))
    body = json.loads(await service(provider.reader()).report("current"))
    assert body["day"] == "2026-12-24" and body["rows"] == ROWS and body["rejected"] == 1
    query = parse_qs(provider.requests[0].url.query.decode())
    assert query["filters[arrival_date]"] == ["25/12/2026"]  # India date, not the UTC date


async def test_a_day_without_rows_is_an_empty_report_but_an_empty_current_export_is_not() -> None:
    header = history_csv(TODAY).splitlines(keepends=True)[0]
    body = json.loads(
        await service(Provider(lambda _: csv_response(header)).reader()).report("2026-12-20")
    )
    assert (body["rows"], body["rejected"]) == ([], 0)
    header = current_csv(TODAY).splitlines(keepends=True)[0]
    with pytest.raises(MarketReportUnavailable):
        await service(Provider(lambda _: csv_response(header)).reader()).report("current")


@pytest.mark.parametrize(
    "text",
    [
        history_csv(date(2026, 12, 20)).replace("Modal_Price", "Modal"),  # schema drift
        history_csv(date(2026, 12, 19)),  # another day than the one asked for
        history_csv(date(2026, 12, 20)).replace("Adoni", "Nowhere"),  # too many rejected rows
        "<html>busy</html>",
    ],
)
async def test_a_table_that_fails_the_gates_is_unavailable_not_partial(text: str) -> None:
    provider = Provider(lambda _: csv_response(text))
    with pytest.raises(MarketReportUnavailable):
        await service(provider.reader()).report("2026-12-20")


def test_requested_day_uses_the_india_calendar_and_forty_days() -> None:
    assert requested_day("current", TODAY) is None
    assert requested_day("2026-12-25", TODAY) == TODAY
    oldest = TODAY - timedelta(days=40)
    assert requested_day(oldest.isoformat(), TODAY) == oldest
    for bad in ((oldest - timedelta(days=1)).isoformat(), "2026-12-26"):
        with pytest.raises(InvalidMarketDay):
            requested_day(bad, TODAY)


@pytest.mark.parametrize(
    "day",
    ["", "Current", "2026-02-30", "20261220", "2026-W51-1", "2026-12-20 ", "2026-12-20\n",
     "../../.env", "\uff12\uff10\uff12\uff16-12-20", "2026-12-26", "2026-11-14"],
)  # fmt: skip
async def test_a_bad_day_is_400_and_never_reaches_the_provider(day: str) -> None:
    reader = StubReader()
    async with api(reports=service(reader)) as client:
        response = await client.get("/api/v1/market-report", params={"day": day})
        missing = await client.get("/api/v1/market-report")
    assert response.status_code == missing.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_MARKET_DAY"
    assert reader.calls == []


@pytest.mark.parametrize("key", [None, ""])
async def test_without_a_key_the_app_runs_and_the_route_is_503(key: str | None) -> None:
    async with api(key=key) as client:
        assert (await client.get("/api/v1/health/live")).status_code == 200
        response = await client.get("/api/v1/market-report", params={"day": "current"})
    assert response.status_code == 503
    assert response.headers["retry-after"] == "10"
    assert response.json()["error"]["retryable"] is True


async def test_cache_hits_until_the_age_of_the_day_allows_a_new_read() -> None:
    reader, timer = StubReader(), Timer()
    reports = service(reader, timer)
    days = ("current", "2026-12-23", "2026-12-22")  # two recent keys, then the first older day
    for day in days * 2:
        await reports.report(day)
    assert len(reader.calls) == 3
    timer.now += 15 * 60
    for day in days:
        await reports.report(day)
    assert len(reader.calls) == 5  # only the recent two again
    timer.now += 6 * 3600
    await reports.report("2026-12-22")
    assert len(reader.calls) == 6


async def test_the_cache_is_bounded() -> None:
    reader = StubReader()
    reports = service(reader, cache=CachePolicy(max_entries=2))
    for day in ("2026-12-20", "2026-12-19", "2026-12-18", "2026-12-20"):
        await reports.report(day)
    assert len(reader.calls) == 4


async def test_callers_share_one_read_and_one_leaving_does_not_stop_it() -> None:
    reader = StubReader()
    reader.gate = asyncio.Event()
    reports = service(reader)
    callers = [asyncio.create_task(reports.report("current")) for _ in range(5)]
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    callers[0].cancel()
    reader.gate.set()
    results = await asyncio.gather(*callers, return_exceptions=True)
    assert isinstance(results[0], asyncio.CancelledError)
    assert results[1:] == [b'{"n": 1}'] * 4
    assert len(reader.calls) == 1


async def test_an_old_report_covers_a_failure_for_six_hours_only() -> None:
    reader, timer = StubReader(), Timer()
    reports = service(reader, timer)
    first = await reports.report("current")
    reader.error = RuntimeError("down")
    timer.now += 15 * 60 + 1
    assert await reports.report("current") == first
    assert await reports.report("current") == first
    assert len(reader.calls) == 2  # the failure itself is remembered for a few seconds
    timer.now += 5
    assert await reports.report("current") == first
    assert len(reader.calls) == 3
    timer.now += 6 * 3600
    with pytest.raises(MarketReportUnavailable):
        await reports.report("current")
    reader.error = None
    timer.now += 5
    assert await reports.report("current") == b'{"n": 5}'


async def test_a_slow_read_is_unavailable_now_and_ready_for_the_next_request() -> None:
    reader = StubReader()
    reader.gate = asyncio.Event()
    reports = service(reader, request_seconds=0.01)
    with pytest.raises(MarketReportUnavailable):
        await reports.report("current")
    reader.gate.set()
    await asyncio.sleep(0.01)
    assert await reports.report("current") == b'{"n": 1}'
    assert len(reader.calls) == 1


async def test_the_app_stops_while_a_read_is_running() -> None:
    reader = StubReader()
    reader.gate = asyncio.Event()
    reports = service(reader, request_seconds=0.01)
    with pytest.raises(MarketReportUnavailable):
        await reports.report("current")
    await asyncio.wait_for(reports.close(), 1)


async def test_provider_calls_are_six_seconds_apart_and_a_long_queue_is_refused() -> None:
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)

    pacer = ProviderPacer(monotonic=Timer(), sleep=sleep)
    for _ in range(6):
        await pacer.turn()
    assert waits == [6, 12, 18, 24, 30]
    with pytest.raises(MarketReportUnavailable, match="PROVIDER_BUSY"):
        await pacer.turn()


@pytest.mark.parametrize("key", [KEY, "wrong shape & secret"])
async def test_the_key_never_leaves_in_a_response_or_log(
    key: str, caplog: pytest.LogCaptureFixture, capfd: pytest.CaptureFixture[str]
) -> None:
    caplog.set_level(logging.DEBUG)

    def broken(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"cannot reach {request.url}", request=request)

    answers = [
        lambda _: httpx.Response(403, text="bad key"),
        lambda _: csv_response(history_csv(date(2026, 12, 20))),
        broken,
    ]
    secret = key.split()[0]
    for answer in answers:
        reports = service(Provider(answer).reader(key))
        async with api(key=key, reports=reports) as client:
            response = await client.get("/api/v1/market-report", params={"day": "2026-12-20"})
        assert response.status_code in (200, 503)
        assert secret not in response.text + str(response.headers)
    out, err = capfd.readouterr()
    assert secret not in caplog.text + out + err
    assert "market_report.read" in caplog.text


async def test_the_tables_are_loaded_while_the_server_wakes_without_asking_the_provider() -> None:
    provider = Provider(lambda _: csv_response(history_csv(TODAY)))
    reader = provider.reader()
    reports = service(reader)
    reports.warm()
    reports.warm()  # a second call starts nothing new
    assert reports._warming is not None
    await reports._warming
    assert set(reader._adapters) == {"ogd_market_current", "ogd_market_prices"}
    assert provider.requests == []
    await reports.close()


async def test_a_failed_warm_up_does_not_stop_the_first_read() -> None:
    class Weak(StubReader):
        async def prepare(self) -> None:
            raise RuntimeError("https://example.invalid/?api-key=" + KEY)

    reports = service(Weak())
    reports.warm()
    assert await reports.report("current") == b'{"n": 1}'
    await reports.close()
