"""CD-P08-02 ValkeyHealthStore against the real isolated test Valkey (no mocks, no fakes)."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from urllib.parse import urlparse, urlunparse

import pytest
import valkey.asyncio as valkey_async

from farmmargin.infrastructure.db_guard import assert_safe_test_valkey_url
from farmmargin.intelligence.providers.counters import ValkeyCounterStore
from farmmargin.intelligence.providers.gateway import (
    Budgets,
    Completion,
    ErrKind,
    Gateway,
    ProviderError,
    Status,
)
from farmmargin.intelligence.providers.health_store import (
    AUTH_COOLDOWN_S,
    MAX_COOLDOWN_S,
    STATE_GRACE_S,
    BreakerView,
    HealthStoreError,
    ValkeyHealthStore,
    breaker_key,
    kill_key,
)
from farmmargin.intelligence.providers.policy import (
    Allowlist,
    Capability,
    Cost,
    DataClass,
    Location,
    ModelEntry,
    Request,
)

pytestmark = [pytest.mark.db, pytest.mark.integration]

T0 = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
DAY = date(2026, 12, 10)
TENANT = "tenant-uuid-0001-secret"
P, M = "synth-local", "m-local"


def at(seconds: float) -> datetime:
    return T0 + timedelta(seconds=seconds)


def _url(test_valkey_url: str | None) -> str:
    if not test_valkey_url:
        pytest.skip("BLOCKED_EXTERNAL: FARMMARGIN_TEST_VALKEY_URL is not configured")
    return assert_safe_test_valkey_url(test_valkey_url)


@pytest.fixture
async def store(test_valkey_url: str | None) -> AsyncIterator[ValkeyHealthStore]:
    url = _url(test_valkey_url)
    prefix = f"fm:test:{uuid.uuid4().hex}"  # isolated keyspace per test, removed afterwards
    client = valkey_async.Valkey.from_url(url, socket_connect_timeout=5, socket_timeout=5)
    s = ValkeyHealthStore(client, prefix=prefix)
    try:
        yield s
    finally:
        keys = [k async for k in client.scan_iter(match=f"{prefix}:*")]
        if keys:
            await client.delete(*keys)
        await client.aclose()


def _worker(test_valkey_url: str | None, like: ValkeyHealthStore) -> ValkeyHealthStore:
    """A second worker: its own connection, the same keyspace."""
    client = valkey_async.Valkey.from_url(
        _url(test_valkey_url), socket_connect_timeout=5, socket_timeout=5
    )
    return ValkeyHealthStore(client, prefix=like._prefix)


async def _keys(s: ValkeyHealthStore) -> list[str]:
    return sorted([k.decode() async for k in s._client.scan_iter(match=f"{s._prefix}:*")])


def _dead(test_valkey_url: str | None) -> str:
    p = urlparse(_url(test_valkey_url))
    return urlunparse(
        p._replace(
            netloc=f"{p.netloc.rsplit('@', 1)[0]}@127.0.0.1:1" if "@" in p.netloc else "127.0.0.1:1"
        )
    )


# ---- kill flags -------------------------------------------------------------------------------
async def test_kill_flags_by_provider_and_model_persist_until_cleared(
    store: ValkeyHealthStore,
) -> None:
    assert not await store.is_killed(["synth-cloud", "synth-cloud/m-1"])
    await store.set_killed("synth-cloud/m-1")
    assert await store.is_killed(["synth-cloud", "synth-cloud/m-1"])
    assert not await store.is_killed(["synth-cloud", "synth-cloud/m-2"])
    await store.set_killed("synth-cloud")
    assert await store.is_killed(["synth-cloud", "synth-cloud/m-2"])
    for k in await _keys(store):
        assert await store._client.ttl(k) == -1  # an operator flag does not expire by itself
    await store.clear_killed("synth-cloud")
    await store.clear_killed("synth-cloud/m-1")
    assert not await store.is_killed(["synth-cloud", "synth-cloud/m-1"])
    assert await _keys(store) == []


async def test_a_kill_set_by_one_worker_is_seen_by_another(
    store: ValkeyHealthStore, test_valkey_url: str | None
) -> None:
    other = _worker(test_valkey_url, store)
    try:
        await store.set_killed(P)
        assert await other.is_killed([P, f"{P}/{M}"])
        await other.clear_killed(P)
        assert not await store.is_killed([P, f"{P}/{M}"])
    finally:
        await other.aclose()


# ---- breaker lifecycle (same rules as the in-memory store) ---------------------------------------
async def test_three_failures_open_then_one_probe_then_recovery(store: ValkeyHealthStore) -> None:
    for i in range(2):
        await store.fail(P, "", at(i), 30, force=False)
        assert await store.allow(P, "", at(i), 20)
    await store.fail(P, "", at(2), 30, force=False)
    assert await store.view(P, "", at(2)) == BreakerView("OPEN", 3, at(32))
    assert not await store.allow(P, "", at(31.9), 20)
    assert await store.allow(P, "", at(32), 20)
    assert (await store.view(P, "", at(32))).state == "HALF_OPEN"
    assert not await store.allow(P, "", at(33), 20)  # probe in flight
    await store.success(P, "", at(34))
    assert await store.view(P, "", at(34)) == BreakerView("CLOSED", 0, None)
    assert await _keys(store) == []
    assert await store.allow(P, "", at(34), 20) and await store.allow(P, "", at(34), 20)


async def test_failed_probe_reopens_and_probe_lease_expires(store: ValkeyHealthStore) -> None:
    await store.fail(P, "", T0, 30, force=True)
    assert await store.allow(P, "", at(30), 20)
    assert not await store.allow(P, "", at(49.9), 20)
    assert await store.allow(P, "", at(50), 20)  # the first prober vanished: lease over
    await store.fail(P, "", at(51), 30, force=False)  # a failed probe reopens at once
    assert not await store.allow(P, "", at(80.9), 20)
    assert await store.allow(P, "", at(81), 20)


async def test_release_frees_the_probe_and_ignores_unknown_breakers(
    store: ValkeyHealthStore,
) -> None:
    await store.fail(P, "", T0, 30, force=True)
    assert await store.allow(P, "", at(30), 20)
    await store.release(P, "")
    assert await store.allow(P, "", at(30), 20)
    await store.release("never-seen", "")
    assert await _keys(store) == [breaker_key(P, "", store._prefix)]


async def test_open_until_never_moves_earlier_and_stragglers_do_not_close_it(
    store: ValkeyHealthStore,
) -> None:
    await store.fail(P, "", T0, AUTH_COOLDOWN_S, force=True)
    await store.fail(P, "", at(5), 5, force=True)  # a short Retry-After arrives later
    await store.fail(P, "", at(-600), 30, force=True)  # a worker whose clock is 10 min slow
    assert (await store.view(P, "", at(5))).open_until == at(AUTH_COOLDOWN_S)
    await store.success(P, "", at(10))  # a call that began before the auth failure
    assert (await store.view(P, "", at(10))).state == "OPEN"
    await store.success(P, "", at(AUTH_COOLDOWN_S + 1))
    assert (await store.view(P, "", at(AUTH_COOLDOWN_S + 1))).state == "CLOSED"


async def test_cooldown_is_clamped_and_providers_are_separate(store: ValkeyHealthStore) -> None:
    await store.fail(P, "", T0, 10**12, force=True)
    assert (await store.view(P, "", T0)).open_until == at(MAX_COOLDOWN_S)
    await store.fail("other", "", T0, 0, force=True)  # a Retry-After of 0 still waits one second
    assert not await store.allow("other", "", at(0.5), 20)
    assert await store.allow("other", "", at(1), 20)
    assert await store.allow(P, "m-1", T0, 5)  # a model record is separate from the provider's


async def test_records_carry_a_ttl_so_stale_state_expires(store: ValkeyHealthStore) -> None:
    await store.fail(P, "", T0, 30, force=True)
    (key,) = await _keys(store)
    ttl_ms = await store._client.pttl(key)
    assert 0 < ttl_ms <= (30 + STATE_GRACE_S) * 1000
    assert ttl_ms > STATE_GRACE_S * 1000  # long enough to cover the whole cooldown
    await store.fail("lone", "", T0, 1, force=False)  # one stray failure also expires
    lone = breaker_key("lone", "", store._prefix)
    assert 0 < await store._client.pttl(lone) <= STATE_GRACE_S * 1000


async def test_keyspace_has_no_provider_or_model_names(store: ValkeyHealthStore) -> None:
    await store.set_killed("synth-cloud/m-1")
    await store.fail("synth-cloud", "m-1", T0, 30, force=True)
    keys = await _keys(store)
    assert sorted(keys) == sorted(
        [
            kill_key("synth-cloud/m-1", store._prefix),
            breaker_key("synth-cloud", "m-1", store._prefix),
        ]
    )
    assert all("synth" not in k.removeprefix(store._prefix) for k in keys)


# ---- races ------------------------------------------------------------------------------------
async def test_concurrent_failures_trip_exactly_once_and_lose_no_count(
    store: ValkeyHealthStore, test_valkey_url: str | None
) -> None:
    other = _worker(test_valkey_url, store)
    try:
        jobs = [(store if i % 2 else other).fail(P, "", at(5), 30, force=False) for i in range(60)]
        await asyncio.gather(*jobs)
        view = await store.view(P, "", at(5))
        assert view == BreakerView("OPEN", 60, at(35))  # every failure counted, one open window
        assert not await other.allow(P, "", at(34), 20)
    finally:
        await other.aclose()


async def test_concurrent_force_trips_keep_the_latest_open_until(
    store: ValkeyHealthStore, test_valkey_url: str | None
) -> None:
    other = _worker(test_valkey_url, store)
    try:
        nows = [at(s) for s in (3, 9, 1, 7, 5, 8, 2, 6, 4, 0)]  # skewed, unordered clocks
        jobs = [
            (store if i % 2 else other).fail(P, "", n, 30, force=True) for i, n in enumerate(nows)
        ]
        await asyncio.gather(*jobs)
        view = await store.view(P, "", at(9))
        assert view.open_until == at(9 + 30) and view.failures == 10
    finally:
        await other.aclose()


async def test_only_one_of_many_concurrent_callers_gets_the_probe(
    store: ValkeyHealthStore, test_valkey_url: str | None
) -> None:
    other = _worker(test_valkey_url, store)
    try:
        await store.fail(P, "", T0, 30, force=True)
        jobs = [(store if i % 2 else other).allow(P, "", at(31), 20) for i in range(60)]
        results = await asyncio.gather(*jobs)
        assert sum(results) == 1
    finally:
        await other.aclose()


async def test_success_racing_a_trip_never_leaves_a_half_written_record(
    store: ValkeyHealthStore,
) -> None:
    jobs = []
    for _i in range(40):
        jobs.append(store.fail(P, "", at(1), 30, force=True))
        jobs.append(store.success(P, "", at(1)))
    await asyncio.gather(*jobs)
    view = await store.view(P, "", at(1))
    # either order is possible, but the record is whole: closed with nothing, or open with a time
    assert (view.state == "CLOSED" and view.failures == 0) or (
        view.state == "OPEN" and view.open_until == at(31)
    )


# ---- fail closed ------------------------------------------------------------------------------
async def test_unreachable_valkey_raises_for_every_operation(
    test_valkey_url: str | None,
) -> None:
    dead = ValkeyHealthStore.from_url(_dead(test_valkey_url), timeout_s=0.5)
    try:
        calls = [
            dead.set_killed(P),
            dead.clear_killed(P),
            dead.is_killed([P]),
            dead.allow(P, "", T0, 5),
            dead.fail(P, "", T0, 30, force=True),
            dead.success(P, "", T0),
            dead.release(P, ""),
            dead.view(P, "", T0),
        ]
        for call in calls:
            with pytest.raises(HealthStoreError) as err:
                await call
            assert "127.0.0.1" not in str(err.value) and str(err.value).isidentifier()
    finally:
        await dead.aclose()


# ---- gateways on Valkey -----------------------------------------------------------------------
def _model() -> ModelEntry:
    return ModelEntry(
        provider=P,
        model_id=M,
        location=Location.LOCAL,
        cost=Cost.LOCAL,
        capabilities=frozenset({Capability.TEXT, Capability.JSON}),
        context_tokens=8000,
        max_output_tokens=1000,
        locales=frozenset({"te", "en-in"}),
        review_ref="SYNTHETIC-1",
        max_concurrency=1,
    )


def _request() -> Request:
    return Request(
        tenant_id=TENANT,
        data_class=DataClass.PUBLIC,
        capability=Capability.TEXT,
        locale="te-IN",
        prompt_tokens=100,
        max_output_tokens=200,
    )


class _Spy:
    def __init__(self, *script: BaseException) -> None:
        self.script = list(script)
        self.calls = 0

    async def __call__(self, e: ModelEntry, payload: object) -> Completion:
        self.calls += 1
        if self.script:
            raise self.script.pop(0)
        return Completion("ok", 100, 50)


async def _nosleep(_: float) -> None:
    return None


def _gateway(
    spy: _Spy, health: ValkeyHealthStore, now: list[datetime], counters: ValkeyCounterStore
) -> Gateway:
    return Gateway(
        Allowlist([_model()]),
        Budgets(10_000, 50, 100_000, 500),
        spy,
        lambda: now[0],
        sleep=_nosleep,
        rng=lambda: 0.0,
        counters=counters,
        health=health,
    )


async def test_gateways_share_kill_flags_and_breaker_trips_on_valkey(
    store: ValkeyHealthStore, test_valkey_url: str | None
) -> None:
    other = _worker(test_valkey_url, store)
    counters = ValkeyCounterStore(
        valkey_async.Valkey.from_url(_url(test_valkey_url)), prefix=f"{store._prefix}:budget"
    )
    now = [T0]
    spy_a, spy_b = _Spy(*[ProviderError(ErrKind.TRANSIENT)] * 3), _Spy()
    a, b = _gateway(spy_a, store, now, counters), _gateway(spy_b, other, now, counters)
    try:
        await store.set_killed(f"{P}/{M}")  # kill one model from worker A's store
        out = await b.complete(_request(), "x")  # worker B honours it
        assert ("KILLED", 1) in out.reasons and spy_b.calls == 0
        await other.clear_killed(f"{P}/{M}")

        for _ in range(3):
            await a.complete(_request(), "x")
        out = await b.complete(_request(), "x")  # B never failed, but the breaker is shared
        assert out.status is Status.UNAVAILABLE and ("BREAKER_OPEN", 1) in out.reasons
        assert spy_b.calls == 0
        assert await counters.usage(DAY, "t", TENANT) == (0, 3)  # denial gave its reservation back

        now[0] = at(31)  # B's probe succeeds and closes it for A as well
        assert (await b.complete(_request(), "x")).status is Status.OK
        assert (await a.complete(_request(), "x")).status is Status.OK
    finally:
        keys = [k async for k in counters._client.scan_iter(match=f"{store._prefix}:budget:*")]
        if keys:
            await counters._client.delete(*keys)
        await counters.aclose()
        await other.aclose()


async def test_rate_limit_retry_after_is_shared_and_clamped_on_valkey(
    store: ValkeyHealthStore, test_valkey_url: str | None
) -> None:
    other = _worker(test_valkey_url, store)
    counters = ValkeyCounterStore(
        valkey_async.Valkey.from_url(_url(test_valkey_url)), prefix=f"{store._prefix}:budget"
    )
    now = [T0]
    a = _gateway(_Spy(ProviderError(ErrKind.RATE_LIMITED, retry_after_s=90)), store, now, counters)
    b = _gateway(_Spy(), other, now, counters)
    try:
        await a.complete(_request(), "x")
        now[0] = at(89)
        assert ("BREAKER_OPEN", 1) in (await b.complete(_request(), "x")).reasons
        now[0] = at(91)
        assert (await b.complete(_request(), "x")).status is Status.OK
        worst = _gateway(
            _Spy(ProviderError(ErrKind.RATE_LIMITED, retry_after_s=10**12)), store, now, counters
        )
        await worst.complete(_request(), "x")
        assert (await store.view(P, "", at(91))).open_until == at(91 + MAX_COOLDOWN_S)
    finally:
        keys = [k async for k in counters._client.scan_iter(match=f"{store._prefix}:budget:*")]
        if keys:
            await counters._client.delete(*keys)
        await counters.aclose()
        await other.aclose()


async def test_unreachable_valkey_fails_closed_in_the_gateway(
    store: ValkeyHealthStore, test_valkey_url: str | None
) -> None:
    counters = ValkeyCounterStore(
        valkey_async.Valkey.from_url(_url(test_valkey_url)), prefix=f"{store._prefix}:budget"
    )
    dead = ValkeyHealthStore.from_url(_dead(test_valkey_url), timeout_s=0.5)

    class KillOkBreakerDown(ValkeyHealthStore):
        async def allow(self, provider: str, model: str, now: datetime, lease_s: float) -> bool:
            return await dead.allow(provider, model, now, lease_s)

    half = KillOkBreakerDown(store._client, prefix=store._prefix)
    try:
        spy = _Spy()
        out = await _gateway(spy, dead, [T0], counters).complete(_request(), "x")
        assert out.status is Status.UNAVAILABLE and out.reasons == (("KILL_SWITCH_UNAVAILABLE", 1),)
        gw = _gateway(spy, half, [T0], counters)
        for _ in range(2):  # twice: the concurrency slot is not leaked
            out = await gw.complete(_request(), "x")
            assert out.status is Status.UNAVAILABLE
            assert out.reasons == (("BREAKER_UNAVAILABLE", 1),)
        assert spy.calls == 0
        assert await counters.usage(DAY, "t", TENANT) == (0, 0)  # reservation handed back
    finally:
        keys = [k async for k in counters._client.scan_iter(match=f"{store._prefix}:budget:*")]
        if keys:
            await counters._client.delete(*keys)
        await counters.aclose()
        await dead.aclose()
