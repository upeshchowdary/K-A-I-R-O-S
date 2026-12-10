"""CD-P08-02 provider policy. Every model entry here is SYNTHETIC test data, not a real review."""

from __future__ import annotations

import asyncio
import dataclasses
from datetime import UTC, datetime, timedelta

import pytest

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
    candidates,
    classify,
    entry_problems,
)

pytestmark = pytest.mark.unit

T0 = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
PII = "AADHAAR-123412341234"


def local(**o: object) -> ModelEntry:
    base = dict(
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
    base.update(o)
    return ModelEntry(**base)  # type: ignore[arg-type]


def remote(**o: object) -> ModelEntry:
    base = dict(
        provider="synth-cloud",
        model_id="m-cloud",
        location=Location.REMOTE,
        cost=Cost.FREE,
        capabilities=frozenset({Capability.TEXT, Capability.VISION}),
        context_tokens=32000,
        max_output_tokens=2000,
        locales=frozenset({"te", "en"}),
        review_ref="SYNTHETIC-2",
        terms_ref="SYNTHETIC-T",
        remote_classes=frozenset({DataClass.PUBLIC, DataClass.SYNTHETIC}),
    )
    base.update(o)
    return ModelEntry(**base)  # type: ignore[arg-type]


def req(**o: object) -> Request:
    base = dict(
        tenant_id="t1",
        data_class=DataClass.PUBLIC,
        capability=Capability.TEXT,
        locale="te-IN",
        prompt_tokens=100,
        max_output_tokens=200,
    )
    base.update(o)
    return Request(**base)  # type: ignore[arg-type]


BUDGET = Budgets(10_000, 50, 100_000, 500)


class Spy:
    """Transport double: records every egress and replays a script of results."""

    def __init__(self, *script: object) -> None:
        self.script = list(script)
        self.calls: list[str] = []
        self.payloads: list[object] = []

    async def __call__(self, e: ModelEntry, payload: object) -> Completion:
        self.calls.append(e.key)
        self.payloads.append(payload)
        step = self.script.pop(0) if self.script else Completion("ok", 100, 50)
        if isinstance(step, BaseException):
            raise step
        if callable(step):
            return await step()  # type: ignore[no-any-return]
        return step  # type: ignore[return-value]


def gw(
    spy: Spy, *entries: ModelEntry, clock: list[datetime] | None = None, **kw: object
) -> Gateway:
    now = clock if clock is not None else [T0]

    async def nosleep(_: float) -> None:
        return None

    return Gateway(
        Allowlist(entries),
        kw.pop("budgets", BUDGET),  # type: ignore[arg-type]
        spy,
        lambda: now[0],
        sleep=nosleep,
        rng=lambda: 0.0,
        **kw,  # type: ignore[arg-type]
    )


# ---- classification and allowlist -------------------------------------------------------------
def test_classification_is_highest_and_unknown_is_restricted() -> None:
    assert classify("PUBLIC", "SYNTHETIC") is DataClass.PUBLIC
    assert classify("PUBLIC", DataClass.PERSONAL, "INTERNAL") is DataClass.PERSONAL
    for bad in ((), (None,), ("public",), ("secret",), ("PUBLIC", "nonsense")):
        assert classify(*bad) is DataClass.RESTRICTED


@pytest.mark.parametrize(
    ("entry", "code"),
    [
        (lambda: remote(cost=Cost.UNKNOWN), "COST_NOT_FREE"),
        (lambda: remote(cost=Cost.PAID), "COST_NOT_FREE"),
        (lambda: remote(terms_ref=" "), "TERMS_REF"),
        (lambda: remote(review_ref=""), "REVIEW_REF"),
        (lambda: remote(remote_classes=frozenset({DataClass.PERSONAL})), "REMOTE_CLASSES"),
        (lambda: remote(remote_classes=frozenset({DataClass.RESTRICTED})), "REMOTE_CLASSES"),
        (lambda: remote(remote_classes=frozenset()), "REMOTE_CLASSES"),
        (lambda: remote(remote_classes=frozenset({DataClass.INTERNAL})), "INTERNAL_NEEDS_APPROVAL"),
        (lambda: local(remote_classes=frozenset({DataClass.PUBLIC})), "REMOTE_CLASSES_ON_LOCAL"),
        (lambda: local(cost=Cost.FREE), "LOCATION_COST_MISMATCH"),
        (lambda: remote(cost=Cost.LOCAL), "LOCATION_COST_MISMATCH"),
        (lambda: remote(context_tokens=0), "TOKENS"),
        (lambda: remote(max_output_tokens=32000), "TOKENS"),
        (lambda: remote(locales=frozenset({"TE"})), "LOCALES"),
        (lambda: remote(capabilities=frozenset()), "CAPABILITIES"),
        (lambda: remote(max_concurrency=0), "CAPS"),
        (lambda: remote(deadline_s=0), "DEADLINE"),
        (lambda: remote(model_id="bad id with spaces"), "ID"),
    ],
)
def test_bad_entries_are_refused_at_construction(entry: object, code: str) -> None:
    e = entry()  # type: ignore[operator]
    assert code in entry_problems(e)
    with pytest.raises(ValueError, match=code):
        Allowlist([e])


def test_duplicates_refused_and_empty_allowlist_is_valid() -> None:
    with pytest.raises(ValueError, match="DUPLICATE"):
        Allowlist([local(), local()])
    assert Allowlist([]).entries == ()


def test_internal_remote_needs_explicit_approval() -> None:
    e = remote(remote_classes=frozenset({DataClass.INTERNAL}), approval_ref="OWNER-2026-12-10")
    assert entry_problems(e) == []


def test_local_sorted_before_remote() -> None:
    a = Allowlist([remote(), local()])
    assert [x.location for x in a.entries] == [Location.LOCAL, Location.REMOTE]


# ---- eligibility --------------------------------------------------------------------------------
def test_eligibility_reasons() -> None:
    a = Allowlist([local(), remote()])
    ok, _ = candidates(a, req())
    assert [e.key for e in ok] == ["synth-local/m-local", "synth-cloud/m-cloud"]
    ok, why = candidates(a, req(data_class=DataClass.PERSONAL))
    assert [e.location for e in ok] == [Location.LOCAL] and why == {"DATA_CLASS": 1}
    ok, why = candidates(a, req(capability=Capability.VISION))
    assert [e.key for e in ok] == ["synth-cloud/m-cloud"] and why == {"CAPABILITY": 1}
    ok, why = candidates(a, req(locale="ta-IN"))
    assert ok == [] and why == {"LOCALE": 2}  # a language not reviewed is not served
    ok, why = candidates(a, req(prompt_tokens=7900))
    assert [e.key for e in ok] == ["synth-cloud/m-cloud"] and why == {"CONTEXT": 1}
    ok, _ = candidates(a, req(locale="en_IN"))
    assert len(ok) == 2  # underscore form and region fall back to the language


@pytest.mark.parametrize(
    "bad",
    [
        {"tenant_id": " "},
        {"prompt_tokens": -1},
        {"max_output_tokens": 0},
        {"prompt_tokens": True},
        {"deadline_s": 0},
        {"deadline_s": 999},
        {"data_class": "PUBLIC"},
        {"capability": "text"},
        {"safe_to_retry": 1},
    ],
)
def test_request_validation(bad: dict[str, object]) -> None:
    with pytest.raises(ValueError, match="invalid provider request"):
        req(**bad)


# ---- no egress ----------------------------------------------------------------------------------
@pytest.mark.parametrize("dc", [DataClass.PERSONAL, DataClass.RESTRICTED])
async def test_private_data_never_reaches_remote_even_when_local_is_down(dc: DataClass) -> None:
    spy = Spy(ProviderError(ErrKind.TRANSIENT), ProviderError(ErrKind.TRANSIENT))
    g = gw(spy, local(), remote())
    out = await g.complete(req(data_class=dc, safe_to_retry=True), PII)
    assert out.status is Status.UNAVAILABLE and out.completion is None
    assert set(spy.calls) == {"synth-local/m-local"}  # the cloud model was never called


async def test_no_local_model_means_deterministic_only_with_zero_egress() -> None:
    spy = Spy()
    out = await gw(spy, remote()).complete(req(data_class=DataClass.PERSONAL), PII)
    assert out.status is Status.DETERMINISTIC_ONLY and spy.calls == []
    out = await gw(spy).complete(req(), "x")  # empty allowlist
    assert out.status is Status.DETERMINISTIC_ONLY and spy.calls == []


async def test_unsupported_capability_makes_no_call() -> None:
    spy = Spy()
    out = await gw(spy, local()).complete(req(capability=Capability.ASR), "x")
    assert out.status is Status.DETERMINISTIC_ONLY and spy.calls == []


async def test_public_goes_local_first_and_reports_usage() -> None:
    spy = Spy(Completion("namaste", 90, 40))
    out = await gw(spy, remote(), local()).complete(req(), "hello")
    assert out.status is Status.OK and out.model == "synth-local/m-local"
    assert out.completion == Completion("namaste", 90, 40) and spy.payloads == ["hello"]


# ---- failure handling ---------------------------------------------------------------------------
async def test_rate_limit_opens_breaker_no_retry_and_falls_back() -> None:
    spy = Spy(ProviderError(ErrKind.RATE_LIMITED, retry_after_s=60))
    g = gw(spy, local(), remote(), clock=(now := [T0]))
    out = await g.complete(req(safe_to_retry=True), "x")
    assert out.status is Status.OK and out.model == "synth-cloud/m-cloud"
    assert spy.calls == ["synth-local/m-local", "synth-cloud/m-cloud"]  # not retried on the 429
    out2 = await g.complete(req(), "x")  # breaker still open: local is skipped without a call
    assert out2.model == "synth-cloud/m-cloud" and spy.calls.count("synth-local/m-local") == 1
    now[0] = T0 + timedelta(seconds=61)
    out3 = await g.complete(req(), "x")  # half-open probe succeeds and closes it
    assert out3.model == "synth-local/m-local"
    assert (await g.complete(req(), "x")).model == "synth-local/m-local"


async def test_transient_read_is_retried_once_then_succeeds() -> None:
    spy = Spy(ProviderError(ErrKind.TRANSIENT))
    out = await gw(spy, local()).complete(req(safe_to_retry=True), "x")
    assert out.status is Status.OK and len(spy.calls) == 2
    assert [a.code for a in out.attempts] == ["TRANSIENT", "OK"]


async def test_unsafe_request_is_never_retried() -> None:
    spy = Spy(ProviderError(ErrKind.TRANSIENT), ProviderError(ErrKind.TRANSIENT))
    out = await gw(spy, local()).complete(req(safe_to_retry=False), "x")
    assert out.status is Status.UNAVAILABLE and len(spy.calls) == 1


async def test_total_calls_are_capped_at_three() -> None:
    spy = Spy(*[ProviderError(ErrKind.TRANSIENT)] * 10)
    e2 = remote(provider="synth-b", model_id="m-b")
    out = await gw(spy, local(), remote(), e2).complete(req(safe_to_retry=True), "x")
    assert out.status is Status.UNAVAILABLE and len(spy.calls) == 3


async def test_rejected_request_does_not_open_breaker_or_retry() -> None:
    spy = Spy(*[ProviderError(ErrKind.REJECTED)] * 5)
    g = gw(spy, local())
    for _ in range(5):
        out = await g.complete(req(safe_to_retry=True), "x")
        assert out.status is Status.UNAVAILABLE
    assert len(spy.calls) == 5  # one call each, breaker never opened


async def test_auth_failure_disables_provider_for_an_hour() -> None:
    spy = Spy(ProviderError(ErrKind.AUTH))
    g = gw(spy, local(), clock=(now := [T0]))
    await g.complete(req(), "x")
    now[0] = T0 + timedelta(minutes=59)
    assert ("BREAKER_OPEN", 1) in (await g.complete(req(), "x")).reasons
    assert len(spy.calls) == 1
    now[0] = T0 + timedelta(minutes=61)
    assert (await g.complete(req(), "x")).status is Status.OK


async def test_three_transient_failures_open_the_breaker_then_it_recovers() -> None:
    spy = Spy(*[ProviderError(ErrKind.TRANSIENT)] * 3)
    g = gw(spy, local(), clock=(now := [T0]))
    for _ in range(3):
        await g.complete(req(), "x")
    assert len(spy.calls) == 3
    out = await g.complete(req(), "x")
    assert out.status is Status.UNAVAILABLE and len(spy.calls) == 3  # open: no call
    now[0] = T0 + timedelta(seconds=31)
    assert (await g.complete(req(), "x")).status is Status.OK  # probe closes it
    assert len(spy.calls) == 4


async def test_half_open_allows_only_one_probe() -> None:
    gate = asyncio.Event()

    async def slow() -> Completion:
        await gate.wait()
        return Completion("ok", 10, 10)

    spy = Spy(*[ProviderError(ErrKind.TRANSIENT)] * 3, slow)
    g = gw(spy, local(max_concurrency=5), clock=(now := [T0]))
    for _ in range(3):
        await g.complete(req(), "x")
    now[0] = T0 + timedelta(seconds=31)
    first = asyncio.create_task(g.complete(req(), "x"))
    await asyncio.sleep(0)
    second = await g.complete(req(), "x")  # probe already in flight
    assert second.status is Status.UNAVAILABLE and ("BREAKER_OPEN", 1) in second.reasons
    gate.set()
    assert (await first).status is Status.OK


async def test_timeout_is_enforced_and_retried_for_reads() -> None:
    async def hang() -> Completion:
        await asyncio.sleep(5)
        return Completion("late", 1, 1)

    spy = Spy(hang)
    out = await gw(spy, local(deadline_s=0.05)).complete(req(safe_to_retry=True), "x")
    assert out.status is Status.OK and [a.code for a in out.attempts] == ["TIMEOUT", "OK"]


async def test_request_deadline_caps_total_time() -> None:
    async def hang() -> Completion:
        await asyncio.sleep(5)
        return Completion("late", 1, 1)

    spy = Spy(hang, hang, hang)
    out = await gw(spy, local(deadline_s=30)).complete(req(deadline_s=0.05), "x")
    assert out.status is Status.UNAVAILABLE and len(spy.calls) == 1


async def test_malformed_completion_is_never_returned() -> None:
    spy = Spy(Completion("ok", -1, 5))
    out = await gw(spy, local()).complete(req(), "x")
    assert out.status is Status.UNAVAILABLE and out.completion is None


async def test_cancellation_frees_the_slot_and_propagates() -> None:
    async def hang() -> Completion:
        await asyncio.sleep(5)
        return Completion("x", 1, 1)

    spy = Spy(hang)
    g = gw(spy, local(max_concurrency=1))
    t = asyncio.create_task(g.complete(req(), "x"))
    await asyncio.sleep(0.01)
    t.cancel()
    with pytest.raises(asyncio.CancelledError):
        await t
    assert (await g.complete(req(), "x")).status is Status.OK  # slot was released


# ---- budgets ------------------------------------------------------------------------------------
async def test_tenant_budget_blocks_then_resets_on_the_indian_day() -> None:
    b = Budgets(
        tenant_daily_tokens=700,
        tenant_daily_requests=50,
        global_daily_tokens=100_000,
        global_daily_requests=500,
    )
    start = datetime(2026, 12, 10, 18, 29, tzinfo=UTC)  # 23:59 IST
    spy = Spy()
    g = gw(spy, local(), budgets=b, clock=(now := [start]))
    assert (await g.complete(req(), "x")).status is Status.OK  # est 300, actual 150
    assert (await g.complete(req(), "x")).status is Status.OK
    assert (await g.complete(req(), "x")).status is Status.OK
    out = await g.complete(req(), "x")  # 450 used + 300 > 700
    assert out.status is Status.UNAVAILABLE and ("BUDGET_T", 1) in out.reasons
    other = await g.complete(req(tenant_id="t2"), "x")
    assert other.status is Status.OK  # another tenant is unaffected
    now[0] = start + timedelta(minutes=2)  # 00:01 IST next day
    assert (await g.complete(req(), "x")).status is Status.OK


async def test_global_and_model_request_caps() -> None:
    g = gw(Spy(), local(daily_request_cap=2))
    assert (await g.complete(req(), "x")).status is Status.OK
    assert (await g.complete(req(), "x")).status is Status.OK
    out = await g.complete(req(), "x")
    assert out.status is Status.UNAVAILABLE and ("BUDGET_M", 1) in out.reasons
    g2 = gw(Spy(), local(), budgets=Budgets(10_000, 50, 100_000, 1))
    assert (await g2.complete(req(), "x")).status is Status.OK
    assert ("BUDGET_G", 1) in (await g2.complete(req(tenant_id="t2"), "x")).reasons


async def test_actual_usage_above_estimate_is_counted() -> None:
    b = Budgets(1000, 50, 100_000, 500)
    g = gw(Spy(Completion("big", 600, 300)), local(), budgets=b)  # est 300, actual 900
    assert (await g.complete(req(), "x")).status is Status.OK
    out = await g.complete(req(), "x")  # 900 + 300 > 1000
    assert out.status is Status.UNAVAILABLE and ("BUDGET_T", 1) in out.reasons


async def test_failed_call_releases_tokens_but_timeout_keeps_them() -> None:
    b = Budgets(400, 50, 100_000, 500)  # room for one 300-token request
    spy = Spy(ProviderError(ErrKind.REJECTED))
    g = gw(spy, local(), budgets=b)
    await g.complete(req(), "x")
    assert (await g.complete(req(), "x")).status is Status.OK  # tokens were released

    async def hang() -> Completion:
        await asyncio.sleep(5)
        return Completion("late", 1, 1)

    g2 = gw(Spy(hang), local(deadline_s=0.05), budgets=b)
    await g2.complete(req(), "x")
    assert ("BUDGET_T", 1) in (await g2.complete(req(), "x")).reasons  # outcome unknown: kept


async def test_concurrency_cap() -> None:
    gate = asyncio.Event()

    async def slow() -> Completion:
        await gate.wait()
        return Completion("ok", 1, 1)

    g = gw(Spy(slow), local(max_concurrency=1))
    first = asyncio.create_task(g.complete(req(), "x"))
    await asyncio.sleep(0)
    out = await g.complete(req(), "x")
    assert out.status is Status.UNAVAILABLE and ("CONCURRENCY", 1) in out.reasons
    gate.set()
    assert (await first).status is Status.OK


async def test_kill_switch_by_provider_and_by_model() -> None:
    spy = Spy()
    out = await gw(spy, local(), killed=frozenset({"synth-local"})).complete(req(), "x")
    assert out.status is Status.UNAVAILABLE and spy.calls == []
    out = await gw(spy, local(), remote(), killed=frozenset({"synth-local/m-local"})).complete(
        req(), "x"
    )
    assert out.model == "synth-cloud/m-cloud"


def test_naive_clock_refused() -> None:
    g = Gateway(Allowlist([local()]), BUDGET, Spy(), lambda: datetime(2026, 1, 1))
    with pytest.raises(ValueError, match="timezone-aware"):
        g._now()


# ---- privacy of records -------------------------------------------------------------------------
async def test_audit_and_outcome_never_carry_prompt_or_provider_text() -> None:
    spy = Spy(RuntimeError(f"upstream echoed {PII}"), ProviderError(ErrKind.TRANSIENT))
    out = await gw(spy, local(), remote()).complete(
        req(data_class=DataClass.PUBLIC, safe_to_retry=True), f"prompt with {PII}"
    )
    assert out.status is Status.OK
    assert PII not in repr(out.audit()) and PII not in repr(
        dataclasses.replace(out, completion=None)
    )
    assert "ERROR" in [a.code for a in out.attempts]
    assert PII not in repr(req())  # the request holds metadata only


# ---- cooldown runs from the failure, not from the call start ------------------------------------
def _slow_fail(now: list[datetime], secs: float, err: BaseException) -> object:
    async def step() -> Completion:
        now[0] = now[0] + timedelta(seconds=secs)  # the provider took this long to answer
        raise err

    return step


async def test_rate_limit_cooldown_starts_when_the_429_arrives() -> None:
    now = [T0]
    spy = Spy(_slow_fail(now, 25, ProviderError(ErrKind.RATE_LIMITED, retry_after_s=60)))
    g = gw(spy, local(), clock=now)
    await g.complete(req(), "x")  # 429 lands at T0+25, so the limit runs to T0+85
    now[0] = T0 + timedelta(seconds=25 + 59)
    out = await g.complete(req(), "x")
    assert ("BREAKER_OPEN", 1) in out.reasons and len(spy.calls) == 1
    now[0] = T0 + timedelta(seconds=25 + 61)
    assert (await g.complete(req(), "x")).status is Status.OK


async def test_timeouts_still_open_the_breaker_when_the_call_is_slow() -> None:
    now = [T0]

    async def hang() -> Completion:
        now[0] = now[0] + timedelta(seconds=30)  # the clock moves while the call hangs
        await asyncio.sleep(5)
        return Completion("late", 1, 1)

    spy = Spy(hang, hang, hang)
    g = gw(spy, local(deadline_s=0.05), clock=now)
    for _ in range(3):
        await g.complete(req(), "x")
    out = await g.complete(req(), "x")  # a cooldown measured from the call start would be over
    assert ("BREAKER_OPEN", 1) in out.reasons and len(spy.calls) == 3


# ---- unsafe requests: fallback only after a definite refusal ------------------------------------
@pytest.mark.parametrize(
    ("err", "falls_back"),
    [
        (ProviderError(ErrKind.RATE_LIMITED), True),
        (ProviderError(ErrKind.AUTH), True),
        (ProviderError(ErrKind.REJECTED), True),
        (ProviderError(ErrKind.TRANSIENT), False),
        (RuntimeError("boom"), False),
    ],
)
async def test_unsafe_request_falls_back_only_after_a_definite_refusal(
    err: BaseException, falls_back: bool
) -> None:
    spy = Spy(err)
    out = await gw(spy, local(), remote()).complete(req(safe_to_retry=False), "x")
    assert (len(spy.calls) == 2) is falls_back
    assert (out.status is Status.OK) is falls_back


async def test_unsafe_request_is_not_resent_after_a_timeout() -> None:
    async def hang() -> Completion:
        await asyncio.sleep(5)
        return Completion("late", 1, 1)

    spy = Spy(hang)
    out = await gw(spy, local(deadline_s=0.05), remote()).complete(req(safe_to_retry=False), "x")
    assert out.status is Status.UNAVAILABLE and len(spy.calls) == 1


async def test_default_repr_of_outcome_hides_model_output() -> None:
    out = await gw(Spy(Completion(f"echo {PII}", 5, 5)), local()).complete(req(), "x")
    assert out.completion is not None and PII in out.completion.text
    assert PII not in repr(out) and PII not in repr(out.audit())
