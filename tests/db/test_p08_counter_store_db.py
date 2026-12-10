"""CD-P08-02 ValkeyCounterStore against the real isolated test Valkey (no mocks, no fakes)."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime
from urllib.parse import urlparse, urlunparse

import pytest
import valkey.asyncio as valkey_async

from farmmargin.infrastructure.db_guard import assert_safe_test_valkey_url
from farmmargin.intelligence.providers.counters import (
    COUNTER_TTL_S,
    CounterStoreError,
    Scope,
    ValkeyCounterStore,
    counter_key,
)
from farmmargin.intelligence.providers.gateway import Budgets, Completion, Gateway, Status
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

DAY = date(2026, 12, 10)
TENANT = "tenant-uuid-0001-secret"
KEYS = [("g", ""), ("t", TENANT), ("m", "p/m")]


def _url(test_valkey_url: str | None) -> str:
    if not test_valkey_url:
        pytest.skip("BLOCKED_EXTERNAL: FARMMARGIN_TEST_VALKEY_URL is not configured")
    return assert_safe_test_valkey_url(test_valkey_url)


@pytest.fixture
async def store(test_valkey_url: str | None) -> AsyncIterator[ValkeyCounterStore]:
    url = _url(test_valkey_url)
    prefix = f"fm:test:{uuid.uuid4().hex}"  # isolated keyspace per test, removed afterwards
    client = valkey_async.Valkey.from_url(url, socket_connect_timeout=5, socket_timeout=5)
    s = ValkeyCounterStore(client, prefix=prefix)
    try:
        yield s
    finally:
        keys = [k async for k in client.scan_iter(match=f"{prefix}:*")]
        if keys:
            await client.delete(*keys)
        await client.aclose()


async def _keys(s: ValkeyCounterStore) -> list[str]:
    return sorted([k.decode() async for k in s._client.scan_iter(match=f"{s._prefix}:*")])


def _scopes(tok: int = 1000, req: int = 1000) -> list[Scope]:
    return [
        Scope("g", "", 100_000, 100_000),
        Scope("t", TENANT, tok, req),
        Scope("m", "p/m", 100_000, 100_000),
    ]


async def test_many_concurrent_reserves_never_exceed_the_cap(store: ValkeyCounterStore) -> None:
    one = [Scope("t", TENANT, 1000, 1000)]
    results = await asyncio.gather(*(store.reserve(DAY, one, 100) for _ in range(80)))
    assert sum(r.granted for r in results) == 10
    assert await store.usage(DAY, "t", TENANT) == (1000, 10)


async def test_two_workers_share_one_cap(store: ValkeyCounterStore, test_valkey_url: str) -> None:
    other = ValkeyCounterStore(
        valkey_async.Valkey.from_url(
            _url(test_valkey_url), socket_connect_timeout=5, socket_timeout=5
        ),
        prefix=store._prefix,
    )
    try:
        one = [Scope("t", TENANT, 1000, 1000)]
        jobs = [(store if i % 2 else other).reserve(DAY, one, 100) for i in range(60)]
        results = await asyncio.gather(*jobs)
        assert sum(r.granted for r in results) == 10
        assert await other.usage(DAY, "t", TENANT) == (1000, 10)
    finally:
        await other.aclose()


async def test_denied_multi_scope_reserve_leaves_every_scope_untouched(
    store: ValkeyCounterStore,
) -> None:
    await store.reserve(DAY, [Scope("m", "p/m", 100, 1)], 100)  # model scope full
    before = {k: await store.usage(DAY, *k) for k in KEYS}
    tight = [Scope("g", "", 5000, 50), Scope("t", TENANT, 1000, 10), Scope("m", "p/m", 100, 1)]
    out = await store.reserve(DAY, tight, 10)
    assert not out.granted and out.denied_kind == "m"
    assert {k: await store.usage(DAY, *k) for k in KEYS} == before
    assert await store.usage(DAY, "g", "") == (0, 0)  # earlier scopes were never touched


async def test_concurrent_multi_scope_reserves_stay_all_or_nothing(
    store: ValkeyCounterStore,
) -> None:
    mixed = [
        Scope("g", "", 100_000, 100_000),
        Scope("t", TENANT, 100_000, 100_000),
        Scope("m", "p/m", 500, 100),
    ]
    results = await asyncio.gather(*(store.reserve(DAY, mixed, 100) for _ in range(40)))
    granted = sum(r.granted for r in results)
    assert granted == 5
    for k in KEYS:  # every scope saw exactly the granted reservations, none of the denied
        assert await store.usage(DAY, *k) == (granted * 100, granted)


async def test_ttl_is_set_and_refreshed(store: ValkeyCounterStore) -> None:
    await store.reserve(DAY, _scopes(), 100)
    keys = await _keys(store)
    assert len(keys) == 3
    for k in keys:
        ttl = await store._client.ttl(k)
        assert 24 * 3600 < ttl <= COUNTER_TTL_S
    await store._client.expire(keys[0], 60)
    await store.adjust(DAY, KEYS, -10)
    assert await store._client.ttl(keys[0]) > 24 * 3600  # a settle refreshes it


async def test_reconcile_release_and_clamp(store: ValkeyCounterStore) -> None:
    await store.reserve(DAY, _scopes(), 300)
    await store.adjust(DAY, KEYS, -150)
    assert await store.usage(DAY, "t", TENANT) == (150, 1)
    await store.adjust(DAY, KEYS, 1500)  # over the 1000 cap: recorded, not refused
    assert await store.usage(DAY, "t", TENANT) == (1650, 1)
    assert not (await store.reserve(DAY, _scopes(), 1)).granted
    await store.release(DAY, KEYS, 1650)
    for k in KEYS:
        assert await store.usage(DAY, *k) == (0, 0)
    await store.adjust(DAY, KEYS, -999, -9)  # below zero: clamped
    await store.release(DAY, KEYS, 50, 5)
    for k in KEYS:
        assert await store.usage(DAY, *k) == (0, 0)


async def test_days_are_separate_keys(store: ValkeyCounterStore) -> None:
    one = [Scope("t", TENANT, 100, 5)]
    assert (await store.reserve(DAY, one, 100)).granted
    assert not (await store.reserve(DAY, one, 1)).granted
    assert (await store.reserve(date(2026, 12, 11), one, 100)).granted


async def test_keyspace_has_no_raw_tenant_id(store: ValkeyCounterStore) -> None:
    await store.reserve(DAY, _scopes(), 100)
    keys = await _keys(store)
    assert counter_key("t", TENANT, DAY, store._prefix) in keys
    assert all(TENANT not in k and "tenant" not in k.removeprefix(store._prefix) for k in keys)


def _dead(test_valkey_url: str | None) -> str:
    p = urlparse(_url(test_valkey_url))
    return urlunparse(
        p._replace(
            netloc=f"{p.netloc.rsplit('@', 1)[0]}@127.0.0.1:1" if "@" in p.netloc else "127.0.0.1:1"
        )
    )


async def test_unreachable_valkey_fails_closed(test_valkey_url: str | None) -> None:
    dead = ValkeyCounterStore.from_url(_dead(test_valkey_url), timeout_s=0.5)
    try:
        with pytest.raises(CounterStoreError):
            await dead.reserve(DAY, _scopes(), 1)
        with pytest.raises(CounterStoreError):
            await dead.adjust(DAY, KEYS, 1)
        with pytest.raises(CounterStoreError):
            await dead.usage(DAY, "t", TENANT)
    finally:
        await dead.aclose()


def _model() -> ModelEntry:
    return ModelEntry(
        provider="synth-local",
        model_id="m-local",
        location=Location.LOCAL,
        cost=Cost.LOCAL,
        capabilities=frozenset({Capability.TEXT, Capability.JSON}),
        context_tokens=8000,
        max_output_tokens=1000,
        locales=frozenset({"te", "en-in"}),
        review_ref="SYNTHETIC-1",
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
    def __init__(self) -> None:
        self.calls = 0

    async def __call__(self, e: ModelEntry, payload: object) -> Completion:
        self.calls += 1
        return Completion("ok", 100, 50)


async def _nosleep(_: float) -> None:
    return None


def _gateway(spy: _Spy, counters: ValkeyCounterStore, budgets: Budgets) -> Gateway:
    return Gateway(
        Allowlist([_model()]),
        budgets,
        spy,
        lambda: datetime(2026, 12, 10, 6, 0, tzinfo=UTC),
        sleep=_nosleep,
        rng=lambda: 0.0,
        counters=counters,
    )


async def test_gateways_on_valkey_share_budget_and_fail_closed_when_it_is_down(
    store: ValkeyCounterStore, test_valkey_url: str | None
) -> None:
    b = Budgets(700, 50, 100_000, 500)  # est 300, actual 150: three calls fit
    s1, s2 = _Spy(), _Spy()
    g1, g2 = _gateway(s1, store, b), _gateway(s2, store, b)
    assert (await g1.complete(_request(), "x")).status is Status.OK
    assert (await g2.complete(_request(), "x")).status is Status.OK
    assert (await g1.complete(_request(), "x")).status is Status.OK
    out = await g2.complete(_request(), "x")
    assert out.status is Status.UNAVAILABLE and ("BUDGET_T", 1) in out.reasons
    assert (s1.calls, s2.calls) == (2, 1)
    assert await store.usage(DAY, "t", TENANT) == (450, 3)

    dead = ValkeyCounterStore.from_url(_dead(test_valkey_url), timeout_s=0.5)
    try:
        spy = _Spy()
        down = await _gateway(spy, dead, b).complete(_request(), "x")
        assert down.status is Status.UNAVAILABLE and ("BUDGET_UNAVAILABLE", 1) in down.reasons
        assert spy.calls == 0
    finally:
        await dead.aclose()
