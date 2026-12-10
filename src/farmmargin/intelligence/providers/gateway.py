"""Provider gateway: budgets, circuit breaker, one bounded retry, no silent egress (CD-P08-02).

Daily token/request budgets live in a CounterStore (counters.py). The default is in-process, so
each worker enforces its own copy; pass a ValkeyCounterStore and every worker shares one exact
count. If the shared store cannot be reached the gateway fails closed: no provider call, the
reason BUDGET_UNAVAILABLE and Status.UNAVAILABLE (models exist, none may serve now).

The kill switch and the circuit breaker live in a HealthStore (health_store.py). The default is
in-process; pass a ValkeyHealthStore and every worker sees the same kill flags and the same breaker.
If that store cannot be reached the gateway fails closed the same way: reason
KILL_SWITCH_UNAVAILABLE (the kill check failed) or BREAKER_UNAVAILABLE (the breaker check failed),
no provider call, any budget already reserved given back. A breaker update after a call that did
happen cannot undo the call: it is dropped, and the next check fails closed if the store is down.
The `killed` field below is a static in-process list that applies in addition to the store's flags.
Per-model concurrency slots stay in this process (see health_store.py for why).

The gateway never stores or logs prompt text, never keeps provider error text, never rotates
accounts, and never calls a model the policy did not clear for that exact request.
"""

from __future__ import annotations

import asyncio
import contextlib
import random
import time
from collections import Counter
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from enum import StrEnum

from farmmargin.intelligence.providers.counters import (
    CounterStore,
    CounterStoreError,
    InMemoryCounterStore,
    Scope,
)
from farmmargin.intelligence.providers.health_store import (
    AUTH_COOLDOWN_S,
    BREAKER_COOLDOWN_S,
    HealthStore,
    HealthStoreError,
    InMemoryHealthStore,
    clamp_cooldown,
)
from farmmargin.intelligence.providers.policy import (
    Allowlist,
    ModelEntry,
    Request,
    candidates,
)

# A failure after which the provider certainly did not act on the request, so another model may be
# tried even when the request is not safe to repeat. A timeout or dropped call is unknown.
DEFINITE_REFUSAL = frozenset({"RATE_LIMITED", "AUTH", "REJECTED"})
MAX_CALLS = 3  # one try, one safe retry, one fallback: never more
PROBE_MARGIN_S = 10.0  # a half-open probe lease outlasts the call's own deadline by this much
_IST = timedelta(hours=5, minutes=30)


class Status(StrEnum):
    OK = "OK"
    UNAVAILABLE = "UNAVAILABLE"  # eligible models exist but none could serve now
    DETERMINISTIC_ONLY = "DETERMINISTIC_ONLY"  # policy allows no model: answer without an LLM


class ErrKind(StrEnum):
    RATE_LIMITED = "RATE_LIMITED"
    TRANSIENT = "TRANSIENT"
    TIMEOUT = "TIMEOUT"
    AUTH = "AUTH"
    REJECTED = "REJECTED"  # the request itself was refused; says nothing about provider health


class ProviderError(Exception):
    """Raised by a transport. Its message is dropped on purpose: it may echo the prompt."""

    def __init__(
        self, kind: ErrKind, retry_after_s: float | None = None, *, charged: bool = False
    ) -> None:
        super().__init__(kind.value)
        self.kind = kind
        self.retry_after_s = retry_after_s
        # True when the provider did the work but its usage is unknown or unusable: the estimate
        # stays reserved (unknown is never zero)
        self.charged = charged


@dataclass(frozen=True)
class Completion:
    text: str = field(repr=False)  # model output may echo private data: never in a default repr
    prompt_tokens: int
    output_tokens: int


Transport = Callable[[ModelEntry, object], Awaitable[Completion]]


@dataclass(frozen=True)
class Budgets:
    tenant_daily_tokens: int
    tenant_daily_requests: int
    global_daily_tokens: int
    global_daily_requests: int

    def __post_init__(self) -> None:
        for v in (
            self.tenant_daily_tokens,
            self.tenant_daily_requests,
            self.global_daily_tokens,
            self.global_daily_requests,
        ):
            if not isinstance(v, int) or isinstance(v, bool) or v <= 0:
                raise ValueError("budgets must be positive integers")


@dataclass(frozen=True)
class Attempt:
    model: str
    code: str


@dataclass(frozen=True)
class Outcome:
    status: Status
    completion: Completion | None
    model: str | None
    attempts: tuple[Attempt, ...]
    reasons: tuple[tuple[str, int], ...]
    data_class: str

    def audit(self) -> dict[str, object]:
        """Safe to log: codes and counts only, no prompt, no response, no provider text."""
        c = self.completion
        return {
            "status": self.status.value,
            "model": self.model,
            "data_class": self.data_class,
            "attempts": [[a.model, a.code] for a in self.attempts],
            "reasons": [list(r) for r in self.reasons],
            "tokens": [c.prompt_tokens, c.output_tokens] if c else None,
        }


@dataclass
class _Reservation:
    day: date
    tenant: str
    model: ModelEntry
    est: int
    keys: tuple[tuple[str, str], ...]
    closed: bool = False


@dataclass
class Gateway:
    allowlist: Allowlist
    budgets: Budgets
    transport: Transport
    clock: Callable[[], datetime]
    killed: frozenset[str] = frozenset()  # provider names or "provider/model" ids
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep
    rng: Callable[[], float] = random.random
    mono: Callable[[], float] = time.monotonic
    counters: CounterStore | None = None  # None: private in-process counters
    health: HealthStore | None = None  # None: private in-process kill flags and breakers
    _store: CounterStore = field(init=False, repr=False)
    _health: HealthStore = field(init=False, repr=False)
    _inflight: Counter[str] = field(default_factory=Counter)

    def __post_init__(self) -> None:
        self._store = self.counters if self.counters is not None else InMemoryCounterStore()
        self._health = self.health if self.health is not None else InMemoryHealthStore()

    # ---- accounting -------------------------------------------------------------------------
    def _now(self) -> datetime:
        n = self.clock()
        if n.tzinfo is None:
            raise ValueError("clock must be timezone-aware")
        return n.astimezone(UTC)

    def _day(self, now: datetime) -> date:
        return (now + _IST).date()  # a farmer's day, not UTC

    async def _reserve(
        self, e: ModelEntry, r: Request, now: datetime
    ) -> tuple[_Reservation | None, str]:
        if e.provider in self.killed or e.key in self.killed:
            return None, "KILLED"
        try:
            if await self._health.is_killed((e.provider, e.key)):
                return None, "KILLED"
        except HealthStoreError:
            return None, "KILL_SWITCH_UNAVAILABLE"  # fail closed: an unknown flag is not "healthy"
        if self._inflight[e.key] >= e.max_concurrency:
            return None, "CONCURRENCY"
        self._inflight[e.key] += 1  # taken before any await so concurrent tasks cannot overshoot
        day, est = self._day(now), r.estimate
        scopes = (
            Scope("g", "", self.budgets.global_daily_tokens, self.budgets.global_daily_requests),
            Scope(
                "t",
                r.tenant_id,
                self.budgets.tenant_daily_tokens,
                self.budgets.tenant_daily_requests,
            ),
            Scope("m", e.key, e.daily_token_cap, e.daily_request_cap),
        )
        keys = tuple((s.kind, s.ident) for s in scopes)
        try:
            granted = await self._store.reserve(day, scopes, est, 1)
        except CounterStoreError:
            self._inflight[e.key] -= 1
            return None, "BUDGET_UNAVAILABLE"  # fail closed: no count, no call
        except BaseException:
            self._inflight[e.key] -= 1
            raise
        if not granted.granted:
            self._inflight[e.key] -= 1
            return None, f"BUDGET_{(granted.denied_kind or '').upper()}"
        # after the budget check: allow() may take the half-open probe lease
        try:
            allowed = await self._health.allow(e.provider, "", now, e.deadline_s + PROBE_MARGIN_S)
        except HealthStoreError:
            self._inflight[e.key] -= 1
            await self._give_back(day, keys, est, requests=1)  # no provider call was made
            return None, "BREAKER_UNAVAILABLE"
        except BaseException:
            self._inflight[e.key] -= 1
            await self._give_back(day, keys, est, requests=1)
            raise
        if not allowed:
            self._inflight[e.key] -= 1
            await self._give_back(day, keys, est, requests=1)
            return None, "BREAKER_OPEN"
        return _Reservation(day, r.tenant_id, e, est, keys), ""

    async def _give_back(
        self, day: date, keys: tuple[tuple[str, str], ...], tokens: int, *, requests: int
    ) -> None:
        # on failure the reservation stays counted: can over-count, never over-spend
        with contextlib.suppress(CounterStoreError):
            await self._store.release(day, keys, tokens, requests)

    def _close(self, res: _Reservation, *, actual: int | None, keep: bool) -> int:
        """Free the in-flight slot and return the token delta to settle. Requests stay counted."""
        if res.closed:
            return 0
        res.closed = True
        self._inflight[res.model.key] -= 1
        if actual is not None:
            return actual - res.est  # reconcile to what the provider reports, over or under
        return 0 if keep else -res.est  # unknown outcome (timeout, cancel): never undercount

    async def _settle(self, res: _Reservation, delta: int) -> None:
        if delta == 0:
            return
        # on failure the estimate stays reserved: can over-count, never let spend pass a cap
        with contextlib.suppress(CounterStoreError):
            await self._store.adjust(res.day, res.keys, delta)

    async def _breaker_fail(
        self, e: ModelEntry, now: datetime, cooldown_s: float, *, force: bool
    ) -> None:
        # the call already happened: a lost update cannot undo it, and the next check fails closed
        with contextlib.suppress(HealthStoreError):
            await self._health.fail(e.provider, "", now, cooldown_s, force=force)

    async def _breaker_success(self, e: ModelEntry, now: datetime) -> None:
        with contextlib.suppress(HealthStoreError):
            await self._health.success(e.provider, "", now)

    async def _breaker_release(self, e: ModelEntry) -> None:
        with contextlib.suppress(HealthStoreError):
            await self._health.release(e.provider, "")

    async def _provider_error(
        self, res: _Reservation, err: ProviderError
    ) -> tuple[str, Completion | None, bool]:
        e = res.model
        now = self._now()  # after the call: the cooldown runs from the failure
        delta = self._close(res, actual=None, keep=err.charged)  # charged: tokens stay reserved
        if err.kind is ErrKind.RATE_LIMITED:
            # honour the limit (clamped to 1 s .. 1 day), no retry, no rotation
            await self._breaker_fail(
                e, now, clamp_cooldown(err.retry_after_s, BREAKER_COOLDOWN_S), force=True
            )
        elif err.kind is ErrKind.AUTH:
            await self._breaker_fail(e, now, AUTH_COOLDOWN_S, force=True)
        elif err.kind is ErrKind.TRANSIENT:
            await self._breaker_fail(e, now, BREAKER_COOLDOWN_S, force=False)
        else:
            await self._breaker_release(e)
        await self._settle(res, delta)  # breaker state is final before the settle may suspend
        return err.kind.value, None, err.kind is ErrKind.TRANSIENT

    # ---- one provider call --------------------------------------------------------------------
    async def _invoke(
        self, e: ModelEntry, r: Request, payload: object, res: _Reservation, timeout_s: float
    ) -> tuple[str, Completion | None, bool]:
        try:
            comp = await asyncio.wait_for(self.transport(e, payload), timeout=timeout_s)
            if not (
                isinstance(comp, Completion)
                and isinstance(comp.text, str)
                and all(
                    isinstance(n, int) and not isinstance(n, bool) and n >= 0
                    for n in (comp.prompt_tokens, comp.output_tokens)
                )
            ):
                raise ProviderError(ErrKind.REJECTED, charged=True)  # unverifiable: never returned
        except (TimeoutError, ProviderError) as err:
            if isinstance(err, ProviderError) and err.kind is not ErrKind.TIMEOUT:
                return await self._provider_error(res, err)
            now = self._now()  # a timeout, however it was raised, has an unknown outcome
            self._close(res, actual=None, keep=True)  # nothing to settle: tokens stay reserved
            await self._breaker_fail(e, now, BREAKER_COOLDOWN_S, force=False)
            return "TIMEOUT", None, True
        except Exception:  # unknown failure: no text kept, not retried, counts against health
            now = self._now()
            self._close(res, actual=None, keep=True)
            await self._breaker_fail(e, now, BREAKER_COOLDOWN_S, force=False)
            return "ERROR", None, False
        except BaseException:  # cancellation: free the slot, keep tokens, let it propagate
            self._close(res, actual=None, keep=True)
            await self._breaker_release(e)
            raise
        delta = self._close(res, actual=comp.prompt_tokens + comp.output_tokens, keep=False)
        await self._breaker_success(e, self._now())
        await self._settle(res, delta)
        return "OK", comp, False

    # ---- public -----------------------------------------------------------------------------
    async def complete(self, r: Request, payload: object) -> Outcome:
        cands, why = candidates(self.allowlist, r)
        reasons: Counter[str] = Counter(why)
        attempts: list[Attempt] = []
        dc = r.data_class.value
        if not cands:
            return Outcome(Status.DETERMINISTIC_ONLY, None, None, (), _sorted(reasons), dc)
        end = self.mono() + r.deadline_s
        calls, retried = 0, False
        for e in cands:
            while calls < MAX_CALLS:
                left = end - self.mono()
                if left <= 0:
                    reasons["DEADLINE"] += 1
                    return Outcome(
                        Status.UNAVAILABLE, None, None, tuple(attempts), _sorted(reasons), dc
                    )
                res, why1 = await self._reserve(e, r, self._now())
                if res is None:
                    reasons[why1] += 1
                    break
                calls += 1
                code, comp, can_retry = await self._invoke(
                    e, r, payload, res, min(e.deadline_s, left)
                )
                attempts.append(Attempt(e.key, code))
                if comp is not None:
                    return Outcome(Status.OK, comp, e.key, tuple(attempts), _sorted(reasons), dc)
                reasons[code] += 1
                if can_retry and r.safe_to_retry and not retried and calls < MAX_CALLS:
                    retried = True
                    await self.sleep(min(1.0, 0.2 * (1.0 + self.rng())))
                    continue
                if not r.safe_to_retry and code not in DEFINITE_REFUSAL:
                    return Outcome(
                        Status.UNAVAILABLE, None, None, tuple(attempts), _sorted(reasons), dc
                    )
                break
            if calls >= MAX_CALLS:
                break
        return Outcome(Status.UNAVAILABLE, None, None, tuple(attempts), _sorted(reasons), dc)


def _sorted(c: Counter[str]) -> tuple[tuple[str, int], ...]:
    return tuple(sorted(c.items()))
