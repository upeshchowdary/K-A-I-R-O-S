"""CD-P08-02 shared kill switch and circuit breaker: in-memory store semantics and gateway use."""

from __future__ import annotations

import asyncio
import dataclasses
import math
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta

import pytest

from farmmargin.intelligence.providers.counters import InMemoryCounterStore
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
    BREAKER_COOLDOWN_S,
    MAX_COOLDOWN_S,
    STATE_GRACE_S,
    BreakerView,
    HealthStoreError,
    InMemoryHealthStore,
    breaker_key,
    clamp_cooldown,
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

pytestmark = pytest.mark.unit

T0 = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
DAY = date(2026, 12, 10)
TENANT = "tenant-uuid-0001-secret"
P, M = "synth-local", "m-local"


def at(seconds: float) -> datetime:
    return T0 + timedelta(seconds=seconds)


# ---- clamp ------------------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("raw", "want"),
    [
        (60, 60.0),
        (0, 1.0),
        (-5, 1.0),
        (0.2, 1.0),
        (10**12, MAX_COOLDOWN_S),
        (math.inf, MAX_COOLDOWN_S),
        (-math.inf, 1.0),
        (math.nan, BREAKER_COOLDOWN_S),
        (None, BREAKER_COOLDOWN_S),
        ("60", BREAKER_COOLDOWN_S),
        (True, BREAKER_COOLDOWN_S),
    ],
)
def test_clamp_cooldown(raw: object, want: float) -> None:
    assert clamp_cooldown(raw) == want


# ---- kill flags -------------------------------------------------------------------------------
async def test_kill_by_provider_and_by_model_set_and_clear() -> None:
    s = InMemoryHealthStore()
    assert not await s.is_killed(["synth-cloud", "synth-cloud/m-1"])
    await s.set_killed("synth-cloud/m-1")
    assert await s.is_killed(["synth-cloud", "synth-cloud/m-1"])
    assert not await s.is_killed(["synth-cloud", "synth-cloud/m-2"])  # only that model
    await s.set_killed("synth-cloud")
    assert await s.is_killed(["synth-cloud", "synth-cloud/m-2"])  # the whole provider
    await s.clear_killed("synth-cloud")
    await s.clear_killed("synth-cloud/m-1")
    await s.clear_killed("never-set")  # clearing what is not set is harmless
    assert not await s.is_killed(["synth-cloud", "synth-cloud/m-1"])
    assert not await s.is_killed([])


@pytest.mark.parametrize("bad", ["", " ", "a b", "-lead", "x" * 300, "a\nb", "a\x00b"])
async def test_bad_names_are_refused(bad: str) -> None:
    s = InMemoryHealthStore()
    with pytest.raises(ValueError, match="invalid"):
        await s.set_killed(bad)
    with pytest.raises(ValueError, match="invalid"):
        await s.is_killed([bad])
    with pytest.raises(ValueError, match="invalid"):
        await s.allow(bad, "", T0, 5)


# ---- breaker ----------------------------------------------------------------------------------
async def test_three_failures_open_then_half_open_one_probe_then_recovery() -> None:
    s = InMemoryHealthStore()
    for i in range(2):
        await s.fail(P, "", at(i), 30, force=False)
        assert await s.allow(P, "", at(i), 20)  # below the threshold: still closed
    await s.fail(P, "", at(2), 30, force=False)
    assert await s.view(P, "", at(2)) == BreakerView("OPEN", 3, at(32))
    assert not await s.allow(P, "", at(31.9), 20)
    assert await s.allow(P, "", at(32), 20)  # half-open: one probe
    assert (await s.view(P, "", at(32))).state == "HALF_OPEN"
    assert not await s.allow(P, "", at(33), 20)  # the probe is in flight
    await s.success(P, "", at(34))
    assert await s.view(P, "", at(34)) == BreakerView("CLOSED", 0, None)
    assert await s.allow(P, "", at(34), 20) and await s.allow(P, "", at(34), 20)


async def test_failed_probe_reopens_for_a_fresh_cooldown() -> None:
    s = InMemoryHealthStore()
    await s.fail(P, "", T0, 30, force=True)
    assert await s.allow(P, "", at(31), 20)
    await s.fail(P, "", at(32), 30, force=False)  # the probe fails: one failure is enough
    assert not await s.allow(P, "", at(61.9), 20)
    assert await s.allow(P, "", at(62), 20)


async def test_probe_lease_expires_so_a_dead_worker_cannot_block_others() -> None:
    s = InMemoryHealthStore()
    await s.fail(P, "", T0, 30, force=True)
    assert await s.allow(P, "", at(30), 20)  # takes the probe, then the worker dies
    assert not await s.allow(P, "", at(49.9), 20)
    assert await s.allow(P, "", at(50), 20)  # lease over: someone else probes


async def test_release_frees_the_probe_without_judging_health() -> None:
    s = InMemoryHealthStore()
    await s.fail(P, "", T0, 30, force=True)
    assert await s.allow(P, "", at(30), 20)
    await s.release(P, "")
    assert (await s.view(P, "", at(30))).state == "HALF_OPEN"
    assert await s.allow(P, "", at(30), 20)
    await s.release("never-seen", "")  # nothing to release is harmless


async def test_open_until_never_moves_earlier() -> None:
    s = InMemoryHealthStore()
    await s.fail(P, "", T0, AUTH_COOLDOWN_S, force=True)
    await s.fail(P, "", at(5), 5, force=True)  # a short Retry-After arriving later
    assert (await s.view(P, "", at(5))).open_until == at(AUTH_COOLDOWN_S)
    await s.fail(P, "", at(-600), 30, force=True)  # a worker whose clock runs 10 min slow
    assert (await s.view(P, "", at(5))).open_until == at(AUTH_COOLDOWN_S)
    assert not await s.allow(P, "", at(AUTH_COOLDOWN_S - 1), 20)


async def test_a_straggler_success_does_not_cancel_a_running_cooldown() -> None:
    s = InMemoryHealthStore()
    await s.fail(P, "", T0, 60, force=True)  # 429 with Retry-After
    await s.success(P, "", at(10))  # a call that began before the 429 finishes fine
    assert (await s.view(P, "", at(10))).state == "OPEN"
    assert not await s.allow(P, "", at(59), 20)
    await s.success(P, "", at(61))
    assert (await s.view(P, "", at(61))).state == "CLOSED"


async def test_force_opens_at_once_and_cooldown_is_clamped() -> None:
    s = InMemoryHealthStore()
    await s.fail(P, "", T0, 10**12, force=True)
    assert (await s.view(P, "", T0)).open_until == at(MAX_COOLDOWN_S)
    await s.fail("other", "", T0, 0, force=True)  # a Retry-After of 0 still waits a second
    assert not await s.allow("other", "", at(0.5), 20)
    assert await s.allow("other", "", at(1), 20)


async def test_providers_and_models_have_separate_breakers() -> None:
    s = InMemoryHealthStore()
    await s.fail("a", "", T0, 60, force=True)
    await s.fail("b", "m1", T0, 60, force=True)
    assert not await s.allow("a", "", T0, 5) and await s.allow("a", "m1", T0, 5)
    assert not await s.allow("b", "m1", T0, 5)
    assert await s.allow("b", "m2", T0, 5) and await s.allow("b", "", T0, 5)


async def test_idle_state_expires_on_its_own() -> None:
    s = InMemoryHealthStore()
    await s.fail(P, "", T0, 30, force=True)
    assert not await s.allow(P, "", at(29), 5)
    later = at(30 + STATE_GRACE_S + 1)
    assert await s.allow(P, "", later, 5)  # forgotten: nobody touched it for the grace period
    assert s.key_names() == frozenset()
    await s.fail(P, "", T0, 1, force=False)  # one stray failure
    assert (await s.view(P, "", at(STATE_GRACE_S + 2))).failures == 0  # stale count is gone


async def test_naive_or_bad_arguments_are_refused() -> None:
    s = InMemoryHealthStore()
    naive = datetime(2026, 12, 10, 6, 0)
    with pytest.raises(ValueError, match="timezone-aware"):
        await s.allow(P, "", naive, 5)
    for bad in (0, -1, math.nan, math.inf, True, 3601):
        with pytest.raises(ValueError, match="lease"):
            await s.allow(P, "", T0, bad)


async def test_keys_never_contain_provider_or_model_names() -> None:
    s = InMemoryHealthStore()
    await s.set_killed("synth-cloud/m-1")
    await s.fail("synth-cloud", "m-1", T0, 30, force=True)
    keys = s.key_names()
    assert len(keys) == 2
    for k in keys:
        assert "synth" not in k and "m-1" not in k and k.startswith("fm:ai:health:")
    assert breaker_key("a", "bc") != breaker_key("ab", "c")  # no ambiguous join
    assert breaker_key("a", "") != breaker_key("a", "a")
    assert kill_key("a") != kill_key("a/b")


# ---- gateway ----------------------------------------------------------------------------------
def entry(provider: str = P, model: str = M, **kw: object) -> ModelEntry:
    base: dict[str, object] = {
        "provider": provider,
        "model_id": model,
        "location": Location.LOCAL,
        "cost": Cost.LOCAL,
        "capabilities": frozenset({Capability.TEXT, Capability.JSON}),
        "context_tokens": 8000,
        "max_output_tokens": 1000,
        "locales": frozenset({"te", "en-in"}),
        "review_ref": "SYNTHETIC-1",
    }
    return ModelEntry(**{**base, **kw})  # type: ignore[arg-type]


def request(**kw: object) -> Request:
    base: dict[str, object] = {
        "tenant_id": TENANT,
        "data_class": DataClass.PUBLIC,
        "capability": Capability.TEXT,
        "locale": "te-IN",
        "prompt_tokens": 100,
        "max_output_tokens": 200,
    }
    return Request(**{**base, **kw})  # type: ignore[arg-type]


class Spy:
    def __init__(self, *script: object) -> None:
        self.script = list(script)
        self.calls: list[str] = []

    async def __call__(self, e: ModelEntry, payload: object) -> Completion:
        self.calls.append(e.key)
        step = self.script.pop(0) if self.script else Completion("ok", 100, 50)
        if isinstance(step, BaseException):
            raise step
        if callable(step):
            return await step()  # type: ignore[no-any-return]
        return step  # type: ignore[return-value]


async def _nosleep(_: float) -> None:
    return None


BUDGET = Budgets(10_000, 50, 100_000, 500)


def gateway(
    spy: Spy, *entries: ModelEntry, clock: list[datetime] | None = None, **kw: object
) -> Gateway:
    now = clock if clock is not None else [T0]
    return Gateway(
        Allowlist(list(entries) or [entry()]),
        BUDGET,
        spy,
        lambda: now[0],
        sleep=_nosleep,
        rng=lambda: 0.0,
        **kw,  # type: ignore[arg-type]
    )


async def test_kill_flag_in_a_shared_store_blocks_every_gateway_until_cleared() -> None:
    health = InMemoryHealthStore()
    spy_a, spy_b = Spy(), Spy()
    a, b = gateway(spy_a, health=health), gateway(spy_b, health=health)
    await health.set_killed(P)  # an operator kills the provider once
    for g in (a, b):
        out = await g.complete(request(), "x")
        assert out.status is Status.UNAVAILABLE and ("KILLED", 1) in out.reasons
    assert spy_a.calls == [] and spy_b.calls == []
    await health.clear_killed(P)
    assert (await a.complete(request(), "x")).status is Status.OK
    assert (await b.complete(request(), "x")).status is Status.OK


async def test_kill_by_model_leaves_the_other_model_serving() -> None:
    health = InMemoryHealthStore()
    spy = Spy()
    g = gateway(
        spy,
        entry(),
        entry(
            "synth-b",
            "m-b",
            location=Location.REMOTE,
            cost=Cost.FREE,
            terms_ref="SYNTHETIC-T",
            remote_classes=frozenset({DataClass.PUBLIC}),
        ),
        health=health,
    )
    await health.set_killed(f"{P}/{M}")
    out = await g.complete(request(), "x")
    assert out.status is Status.OK and out.model == "synth-b/m-b"
    assert ("KILLED", 1) in out.reasons and spy.calls == ["synth-b/m-b"]


async def test_static_killed_list_still_applies_with_a_store() -> None:
    spy = Spy()
    g = gateway(spy, health=InMemoryHealthStore(), killed=frozenset({P}))
    out = await g.complete(request(), "x")
    assert ("KILLED", 1) in out.reasons and spy.calls == []


async def test_a_trip_on_one_gateway_is_seen_by_the_other_and_recovery_is_shared() -> None:
    health = InMemoryHealthStore()
    now = [T0]
    spy_a, spy_b = Spy(*[ProviderError(ErrKind.TRANSIENT)] * 3), Spy()
    a, b = gateway(spy_a, health=health, clock=now), gateway(spy_b, health=health, clock=now)
    for _ in range(3):
        await a.complete(request(), "x")
    out = await b.complete(request(), "x")  # b never failed, but the breaker is shared
    assert out.status is Status.UNAVAILABLE and ("BREAKER_OPEN", 1) in out.reasons
    assert spy_b.calls == []
    now[0] = at(31)
    assert (await b.complete(request(), "x")).status is Status.OK  # b's probe closes it for both
    assert (await a.complete(request(), "x")).status is Status.OK
    assert len(spy_a.calls) == 4 and len(spy_b.calls) == 1


async def test_only_one_probe_across_gateways_when_half_open() -> None:
    health = InMemoryHealthStore()
    now = [T0]
    gate = asyncio.Event()

    async def slow() -> Completion:
        await gate.wait()
        return Completion("ok", 10, 10)

    spy_a = Spy(*[ProviderError(ErrKind.TRANSIENT)] * 3, slow)
    a = gateway(spy_a, entry(max_concurrency=5), health=health, clock=now)
    b = gateway(Spy(), entry(max_concurrency=5), health=health, clock=now)
    for _ in range(3):
        await a.complete(request(), "x")
    now[0] = at(31)
    first = asyncio.create_task(a.complete(request(), "x"))
    await asyncio.sleep(0)
    second = await b.complete(request(), "x")  # a holds the probe lease
    assert second.status is Status.UNAVAILABLE and ("BREAKER_OPEN", 1) in second.reasons
    gate.set()
    assert (await first).status is Status.OK


async def test_retry_after_is_shared_and_clamped() -> None:
    health = InMemoryHealthStore()
    now = [T0]
    spy = Spy(ProviderError(ErrKind.RATE_LIMITED, retry_after_s=90))
    a, b = gateway(spy, health=health, clock=now), gateway(Spy(), health=health, clock=now)
    await a.complete(request(), "x")
    now[0] = at(89)
    assert ("BREAKER_OPEN", 1) in (await b.complete(request(), "x")).reasons
    now[0] = at(91)
    assert (await b.complete(request(), "x")).status is Status.OK


@pytest.mark.parametrize(
    ("retry_after", "open_for"),
    [(None, 30.0), (0, 1.0), (-7.0, 1.0), (math.nan, 30.0), (10**12, MAX_COOLDOWN_S)],
)
async def test_odd_retry_after_values_are_clamped(
    retry_after: float | None, open_for: float
) -> None:
    health = InMemoryHealthStore()
    g = gateway(Spy(ProviderError(ErrKind.RATE_LIMITED, retry_after_s=retry_after)), health=health)
    await g.complete(request(), "x")
    assert (await health.view(P, "", T0)).open_until == at(open_for)


async def test_rejected_request_frees_the_probe_but_does_not_trip() -> None:
    health = InMemoryHealthStore()
    spy = Spy(ProviderError(ErrKind.REJECTED))
    g = gateway(spy, health=health)
    await g.complete(request(), "x")
    assert (await health.view(P, "", T0)) == BreakerView("CLOSED", 0, None)


async def test_breaker_denial_releases_the_budget_reservation() -> None:
    health, counters = InMemoryHealthStore(), InMemoryCounterStore()
    await health.fail(P, "", T0, 60, force=True)
    spy = Spy()
    g = gateway(spy, health=health, counters=counters)
    out = await g.complete(request(), "x")
    assert ("BREAKER_OPEN", 1) in out.reasons and spy.calls == []
    assert await counters.usage(DAY, "t", TENANT) == (0, 0)


# ---- fail closed ------------------------------------------------------------------------------
class DownHealth(InMemoryHealthStore):
    """A shared store that cannot be reached for the operations named in `down`."""

    def __init__(self, *down: str) -> None:
        super().__init__()
        self.down = set(down)
        self.calls: list[str] = []

    def _check(self, op: str) -> None:
        self.calls.append(op)
        if op in self.down:
            raise HealthStoreError("ConnectionError")

    async def is_killed(self, names: Sequence[str]) -> bool:
        self._check("is_killed")
        return await super().is_killed(names)

    async def allow(self, provider: str, model: str, now: datetime, lease_s: float) -> bool:
        self._check("allow")
        return await super().allow(provider, model, now, lease_s)

    async def fail(
        self, provider: str, model: str, now: datetime, cooldown_s: float, *, force: bool
    ) -> None:
        self._check("fail")
        await super().fail(provider, model, now, cooldown_s, force=force)

    async def success(self, provider: str, model: str, now: datetime) -> None:
        self._check("success")
        await super().success(provider, model, now)

    async def release(self, provider: str, model: str) -> None:
        self._check("release")
        await super().release(provider, model)


async def test_unreachable_kill_switch_is_treated_as_killed_with_its_own_reason() -> None:
    health, counters, spy = DownHealth("is_killed"), InMemoryCounterStore(), Spy()
    g = gateway(spy, entry(max_concurrency=1), health=health, counters=counters)
    for _ in range(2):  # twice: the concurrency slot must not leak either
        out = await g.complete(request(), "x")
        assert out.status is Status.UNAVAILABLE and out.completion is None
        assert out.reasons == (("KILL_SWITCH_UNAVAILABLE", 1),)
    assert spy.calls == [] and await counters.usage(DAY, "t", TENANT) == (0, 0)
    assert "allow" not in health.calls  # nothing was reserved or probed


async def test_unreachable_breaker_makes_no_call_and_releases_the_reservation() -> None:
    health, counters, spy = DownHealth("allow"), InMemoryCounterStore(), Spy()
    g = gateway(spy, entry(max_concurrency=1), health=health, counters=counters)
    for _ in range(2):
        out = await g.complete(request(), "x")
        assert out.status is Status.UNAVAILABLE and out.reasons == (("BREAKER_UNAVAILABLE", 1),)
    assert spy.calls == []
    assert await counters.usage(DAY, "t", TENANT) == (0, 0)  # no call: tokens and request returned
    assert await counters.usage(DAY, "m", f"{P}/{M}") == (0, 0)


async def test_breaker_outage_after_the_call_keeps_the_answer_and_the_budget() -> None:
    health, counters = DownHealth("success"), InMemoryCounterStore()
    g = gateway(Spy(), health=health, counters=counters)
    out = await g.complete(request(), "x")  # est 300, actual 150; the success update is lost
    assert out.status is Status.OK and out.completion is not None
    assert await counters.usage(DAY, "t", TENANT) == (150, 1)  # the call happened and is counted


async def test_failure_record_lost_after_a_failed_call_does_not_hide_the_failure_or_budget() -> (
    None
):
    health, counters = DownHealth("fail"), InMemoryCounterStore()
    g = gateway(Spy(ProviderError(ErrKind.TRANSIENT)), health=health, counters=counters)
    out = await g.complete(request(), "x")
    assert out.status is Status.UNAVAILABLE and out.attempts[0].code == "TRANSIENT"
    assert await counters.usage(DAY, "t", TENANT) == (0, 1)  # tokens back, request stays counted


async def test_cancel_while_checking_the_breaker_frees_slot_and_budget() -> None:
    counters = InMemoryCounterStore()

    class Cancelled(InMemoryHealthStore):
        async def allow(self, provider: str, model: str, now: datetime, lease_s: float) -> bool:
            raise asyncio.CancelledError

    spy = Spy()
    g = gateway(spy, entry(max_concurrency=1), health=Cancelled(), counters=counters)
    with pytest.raises(asyncio.CancelledError):
        await g.complete(request(), "x")
    assert await counters.usage(DAY, "t", TENANT) == (0, 0) and spy.calls == []
    assert g._inflight[f"{P}/{M}"] == 0


async def test_default_gateway_keeps_private_in_process_state() -> None:
    a, b = gateway(Spy(ProviderError(ErrKind.AUTH))), gateway(Spy())
    await a.complete(request(), "x")
    assert ("BREAKER_OPEN", 1) in (await a.complete(request(), "x")).reasons
    assert (await b.complete(request(), "x")).status is Status.OK  # b has its own breaker


async def test_clock_must_be_aware_for_the_gateway_with_a_store() -> None:
    g = Gateway(Allowlist([entry()]), BUDGET, Spy(), lambda: datetime(2026, 1, 1))
    with pytest.raises(ValueError, match="timezone-aware"):
        await g.complete(request(), "x")


def test_error_text_is_class_name_only() -> None:
    assert str(HealthStoreError("TimeoutError")) == "TimeoutError"
    assert dataclasses.is_dataclass(BreakerView)
