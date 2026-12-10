"""CD-P08-02 shared daily counters: in-memory store semantics and the gateway's use of a store."""

from __future__ import annotations

import asyncio
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta

import pytest

from farmmargin.intelligence.providers.counters import (
    COUNTER_TTL_S,
    CounterStoreError,
    InMemoryCounterStore,
    ReserveResult,
    Scope,
    counter_key,
)
from farmmargin.intelligence.providers.gateway import (
    Budgets,
    Completion,
    ErrKind,
    Gateway,
    ProviderError,
    Status,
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

pytestmark = pytest.mark.unit

DAY = date(2026, 12, 10)
TENANT = "tenant-uuid-0001-secret"


def scopes(tok: int = 1000, req: int = 10) -> list[Scope]:
    return [Scope("g", "", 5000, 50), Scope("t", TENANT, tok, req), Scope("m", "p/m", 5000, 50)]


KEYS = [("g", ""), ("t", TENANT), ("m", "p/m")]


# ---- reserve ----------------------------------------------------------------------------------
async def test_reserve_counts_every_scope_and_denies_over_cap() -> None:
    s = InMemoryCounterStore()
    assert (await s.reserve(DAY, scopes(), 400)) == ReserveResult(True, None)
    assert (await s.reserve(DAY, scopes(), 400)).granted
    denied = await s.reserve(DAY, scopes(), 400)  # 1200 > 1000 on the tenant scope
    assert denied == ReserveResult(False, "t")
    for kind, ident in KEYS:
        assert await s.usage(DAY, kind, ident) == (800, 2)


async def test_denied_reserve_changes_no_scope_and_names_the_first_over_cap() -> None:
    s = InMemoryCounterStore()
    await s.reserve(DAY, [Scope("m", "p/m", 100, 1)], 100)  # model scope is full
    before = {k: await s.usage(DAY, *k) for k in KEYS}
    tight = [Scope("g", "", 5000, 50), Scope("t", TENANT, 1000, 10), Scope("m", "p/m", 100, 1)]
    out = await s.reserve(DAY, tight, 10)  # g and t have room, m does not
    assert out == ReserveResult(False, "m")
    assert {k: await s.usage(DAY, *k) for k in KEYS} == before
    wide = [Scope("g", "", 1, 1), Scope("t", TENANT, 1, 1)]  # both would be exceeded: first wins
    assert (await s.reserve(DAY, wide, 5)).denied_kind == "g"


async def test_request_cap_is_checked_as_well_as_token_cap() -> None:
    s = InMemoryCounterStore()
    one = [Scope("t", TENANT, 10_000, 1)]
    assert (await s.reserve(DAY, one, 1)).granted
    assert (await s.reserve(DAY, one, 1)) == ReserveResult(False, "t")


async def test_exactly_at_cap_is_allowed() -> None:
    s = InMemoryCounterStore()
    assert (await s.reserve(DAY, [Scope("t", TENANT, 500, 2)], 500)).granted
    assert not (await s.reserve(DAY, [Scope("t", TENANT, 500, 2)], 1)).granted


async def test_concurrent_reserves_never_exceed_the_cap() -> None:
    s = InMemoryCounterStore()
    one = [Scope("t", TENANT, 1000, 1000)]
    results = await asyncio.gather(*(s.reserve(DAY, one, 100) for _ in range(40)))
    assert sum(r.granted for r in results) == 10
    assert await s.usage(DAY, "t", TENANT) == (1000, 10)


@pytest.mark.parametrize(("tokens", "requests"), [(-1, 1), (1, -1), (True, 1), (1.5, 1), ("1", 1)])
async def test_reserve_rejects_bad_amounts(tokens: object, requests: object) -> None:
    with pytest.raises(ValueError, match="non-negative"):
        await InMemoryCounterStore().reserve(DAY, scopes(), tokens, requests)  # type: ignore[arg-type]


async def test_reserve_rejects_bad_scopes() -> None:
    s = InMemoryCounterStore()
    with pytest.raises(ValueError):
        await s.reserve(DAY, [], 1)
    with pytest.raises(ValueError):
        await s.reserve(DAY, [Scope("t", "a", 1, 1), Scope("t", "a", 1, 1)], 1)
    with pytest.raises(ValueError):
        await s.reserve(DAY, [Scope("t", "a", 0, 1)], 1)


# ---- IST day ----------------------------------------------------------------------------------
async def test_each_day_has_its_own_counters() -> None:
    s = InMemoryCounterStore()
    one = [Scope("t", TENANT, 100, 5)]
    assert (await s.reserve(DAY, one, 100)).granted
    assert not (await s.reserve(DAY, one, 1)).granted
    assert (await s.reserve(DAY + timedelta(days=1), one, 100)).granted  # new day, fresh count
    assert await s.usage(DAY, "t", TENANT) == (100, 1)


async def test_old_days_are_forgotten() -> None:
    s = InMemoryCounterStore()
    await s.reserve(DAY, [Scope("t", TENANT, 100, 5)], 10)
    assert len(s.key_names()) == 1
    await s.reserve(DAY + timedelta(days=5), [Scope("g", "", 100, 5)], 10)
    assert counter_key("t", TENANT, DAY) not in s.key_names()


def test_ttl_is_a_little_over_a_day() -> None:
    assert 24 * 3600 < COUNTER_TTL_S <= 26 * 3600


# ---- reconcile / release ----------------------------------------------------------------------
async def test_adjust_down_up_and_requests_stay_counted() -> None:
    s = InMemoryCounterStore()
    await s.reserve(DAY, scopes(), 300)
    await s.adjust(DAY, KEYS, -150)  # call used less than the estimate
    assert await s.usage(DAY, "t", TENANT) == (150, 1)
    await s.adjust(DAY, KEYS, 600)  # used more: recorded even past the 1000 cap
    assert await s.usage(DAY, "t", TENANT) == (750, 1)
    await s.adjust(DAY, KEYS, 400)
    assert await s.usage(DAY, "t", TENANT) == (1150, 1)  # over cap by the error, not refused
    assert not (await s.reserve(DAY, scopes(), 1)).granted  # but it blocks what comes next


async def test_release_gives_back_tokens_and_the_request() -> None:
    s = InMemoryCounterStore()
    await s.reserve(DAY, scopes(), 300)
    await s.release(DAY, KEYS, 300)
    for k in KEYS:
        assert await s.usage(DAY, *k) == (0, 0)


async def test_counters_never_go_negative() -> None:
    s = InMemoryCounterStore()
    await s.adjust(DAY, KEYS, -500, -3)  # nothing reserved at all
    await s.reserve(DAY, scopes(), 100)
    await s.release(DAY, KEYS, 900, 9)  # more than was ever reserved
    await s.adjust(DAY, KEYS, -1)
    for k in KEYS:
        assert await s.usage(DAY, *k) == (0, 0)


async def test_adjust_rejects_non_integer_and_duplicate_scopes() -> None:
    s = InMemoryCounterStore()
    with pytest.raises(ValueError):
        await s.adjust(DAY, KEYS, 1.5)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        await s.adjust(DAY, [KEYS[0], KEYS[0]], 1)


# ---- key hygiene ------------------------------------------------------------------------------
async def test_keys_never_contain_the_raw_tenant_id_or_text() -> None:
    s = InMemoryCounterStore()
    await s.reserve(DAY, scopes(), 100)
    assert len(s.key_names()) == 3
    for k in s.key_names():
        assert TENANT not in k and "tenant" not in k
        assert k.startswith("fm:ai:budget:") and k.endswith(":2026-12-10")
    assert counter_key("t", TENANT, DAY) in s.key_names()
    assert counter_key("t", TENANT, DAY) != counter_key("t", TENANT + "x", DAY)
    assert counter_key("t", "a", DAY) != counter_key("m", "a", DAY)


# ---- gateway integration ----------------------------------------------------------------------
T0 = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)


def entry() -> ModelEntry:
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


def request(tenant: str = TENANT) -> Request:
    return Request(
        tenant_id=tenant,
        data_class=DataClass.PUBLIC,
        capability=Capability.TEXT,
        locale="te-IN",
        prompt_tokens=100,
        max_output_tokens=200,
    )


class Spy:
    def __init__(self, *script: object) -> None:
        self.script = list(script)
        self.calls = 0

    async def __call__(self, e: ModelEntry, payload: object) -> Completion:
        self.calls += 1
        step = self.script.pop(0) if self.script else Completion("ok", 100, 50)
        if isinstance(step, BaseException):
            raise step
        return step  # type: ignore[return-value]


async def _nosleep(_: float) -> None:
    return None


def gateway(spy: Spy, budgets: Budgets, **kw: object) -> Gateway:
    return Gateway(
        Allowlist([entry()]),
        budgets,
        spy,
        lambda: T0,
        sleep=_nosleep,
        rng=lambda: 0.0,
        **kw,  # type: ignore[arg-type]
    )


BUDGET = Budgets(10_000, 50, 100_000, 500)


async def test_two_gateways_sharing_a_store_share_one_budget() -> None:
    store = InMemoryCounterStore()
    b = Budgets(700, 50, 100_000, 500)  # est 300, actual 150: three calls fit, the fourth not
    a, c = gateway(Spy(), b, counters=store), gateway(Spy(), b, counters=store)
    assert (await a.complete(request(), "x")).status is Status.OK
    assert (await c.complete(request(), "x")).status is Status.OK
    assert (await a.complete(request(), "x")).status is Status.OK
    out = await c.complete(request(), "x")
    assert out.status is Status.UNAVAILABLE and ("BUDGET_T", 1) in out.reasons
    assert await store.usage(date(2026, 12, 10), "t", TENANT) == (450, 3)
    solo = gateway(Spy(), b)  # default store is private to the gateway
    assert (await solo.complete(request(), "x")).status is Status.OK


async def test_store_usage_follows_reconcile_and_failed_call_release() -> None:
    store = InMemoryCounterStore()
    spy = Spy(Completion("big", 600, 300), ProviderError(ErrKind.REJECTED))
    g = gateway(spy, Budgets(100_000, 50, 100_000, 500), counters=store)
    await g.complete(request(), "x")  # est 300, actual 900
    assert await store.usage(DAY, "t", TENANT) == (900, 1)
    await g.complete(request(), "x")  # refused: tokens given back, request stays counted
    assert await store.usage(DAY, "t", TENANT) == (900, 2)


async def test_breaker_denial_leaves_the_store_untouched() -> None:
    store = InMemoryCounterStore()
    spy = Spy(*[ProviderError(ErrKind.AUTH)])
    g = gateway(spy, BUDGET, counters=store)
    await g.complete(request(), "x")  # AUTH opens the breaker
    before = await store.usage(DAY, "t", TENANT)
    out = await g.complete(request(), "x")
    assert ("BREAKER_OPEN", 1) in out.reasons and spy.calls == 1
    assert await store.usage(DAY, "t", TENANT) == before


class DownStore:
    """A shared store that cannot be reached."""

    async def reserve(
        self, day: date, scopes: Sequence[Scope], tokens: int, requests: int = 1
    ) -> ReserveResult:
        raise CounterStoreError("ConnectionError")

    async def adjust(
        self, day: date, scopes: Sequence[tuple[str, str]], td: int, rd: int = 0
    ) -> None:
        raise CounterStoreError("ConnectionError")

    async def release(
        self, day: date, scopes: Sequence[tuple[str, str]], tokens: int, requests: int = 1
    ) -> None:
        raise CounterStoreError("ConnectionError")

    async def usage(self, day: date, kind: str, ident: str) -> tuple[int, int]:
        raise CounterStoreError("ConnectionError")


async def test_unreachable_store_fails_closed_without_a_provider_call() -> None:
    spy = Spy()
    g = gateway(spy, BUDGET, counters=DownStore())
    out = await g.complete(request(), "x")
    assert out.status is Status.UNAVAILABLE and out.completion is None
    assert ("BUDGET_UNAVAILABLE", 1) in out.reasons
    assert spy.calls == 0
    assert (await g.complete(request(), "x")).status is Status.UNAVAILABLE  # slot not leaked


class SettleDownStore(InMemoryCounterStore):
    async def adjust(
        self, day: date, scopes: Sequence[tuple[str, str]], td: int, rd: int = 0
    ) -> None:
        raise CounterStoreError("TimeoutError")


async def test_failed_settle_keeps_the_estimate_and_still_returns_the_answer() -> None:
    store = SettleDownStore()
    g = gateway(Spy(), BUDGET, counters=store)
    out = await g.complete(request(), "x")  # est 300, actual 150, settle fails
    assert out.status is Status.OK
    assert await store.usage(DAY, "t", TENANT) == (300, 1)  # over-counted, never under
