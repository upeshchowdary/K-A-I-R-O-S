"""Provider gateway: budgets, circuit breaker, one bounded retry, no silent egress (CD-P08-02).

State is in-process. A deployment with several workers needs a shared counter store before the
daily budgets are exact across them; until then each worker enforces its own copy.

The gateway never stores or logs prompt text, never keeps provider error text, never rotates
accounts, and never calls a model the policy did not clear for that exact request.
"""

from __future__ import annotations

import asyncio
import random
import time
from collections import Counter
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from enum import StrEnum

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
BREAKER_THRESHOLD = 3
BREAKER_COOLDOWN_S = 30.0
AUTH_COOLDOWN_S = 3600.0
MAX_COOLDOWN_S = 86_400.0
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

    def __init__(self, kind: ErrKind, retry_after_s: float | None = None) -> None:
        super().__init__(kind.value)
        self.kind = kind
        self.retry_after_s = retry_after_s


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
class _Breaker:
    state: str = "CLOSED"
    failures: int = 0
    open_until: datetime | None = None
    probing: bool = False

    def allow(self, now: datetime) -> bool:
        if self.state == "OPEN" and self.open_until is not None and now >= self.open_until:
            self.state, self.probing = "HALF_OPEN", False
        if self.state == "CLOSED":
            return True
        if self.state == "HALF_OPEN" and not self.probing:
            self.probing = True  # exactly one probe
            return True
        return False

    def success(self) -> None:
        self.state, self.failures, self.open_until, self.probing = "CLOSED", 0, None, False

    def release(self) -> None:
        self.probing = False

    def fail(self, now: datetime, cooldown_s: float, *, force: bool) -> None:
        self.probing = False
        self.failures += 1
        if force or self.state == "HALF_OPEN" or self.failures >= BREAKER_THRESHOLD:
            self.state = "OPEN"
            self.open_until = now + timedelta(seconds=min(cooldown_s, MAX_COOLDOWN_S))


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
    _tokens: Counter[tuple[date, str, str]] = field(default_factory=Counter)
    _reqs: Counter[tuple[date, str, str]] = field(default_factory=Counter)
    _inflight: Counter[str] = field(default_factory=Counter)
    _breakers: dict[str, _Breaker] = field(default_factory=dict)

    # ---- accounting -------------------------------------------------------------------------
    def _now(self) -> datetime:
        n = self.clock()
        if n.tzinfo is None:
            raise ValueError("clock must be timezone-aware")
        return n.astimezone(UTC)

    def _day(self, now: datetime) -> date:
        return (now + _IST).date()  # a farmer's day, not UTC

    def _reserve(self, e: ModelEntry, r: Request, now: datetime) -> tuple[_Reservation | None, str]:
        if e.provider in self.killed or e.key in self.killed:
            return None, "KILLED"
        if self._inflight[e.key] >= e.max_concurrency:
            return None, "CONCURRENCY"
        day, est = self._day(now), r.estimate
        scopes = (
            (("g", ""), self.budgets.global_daily_tokens, self.budgets.global_daily_requests),
            (
                ("t", r.tenant_id),
                self.budgets.tenant_daily_tokens,
                self.budgets.tenant_daily_requests,
            ),
            (("m", e.key), e.daily_token_cap, e.daily_request_cap),
        )
        for (kind, name), tok_cap, req_cap in scopes:
            if (
                self._tokens[(day, kind, name)] + est > tok_cap
                or self._reqs[(day, kind, name)] + 1 > req_cap
            ):
                return None, f"BUDGET_{kind.upper()}"
        br = self._breakers.setdefault(e.provider, _Breaker())
        if not br.allow(now):  # last: allow() may take the single half-open probe slot
            return None, "BREAKER_OPEN"
        keys = tuple(s[0] for s in scopes)
        for kind, name in keys:
            self._tokens[(day, kind, name)] += est
            self._reqs[(day, kind, name)] += 1
        self._inflight[e.key] += 1
        return _Reservation(day, r.tenant_id, e, est, keys), ""

    def _close(self, res: _Reservation, *, actual: int | None, keep: bool) -> None:
        """Release the in-flight slot and settle tokens. Requests stay counted: the attempt happened."""
        if res.closed:
            return
        res.closed = True
        self._inflight[res.model.key] -= 1
        if actual is not None:
            delta = actual - res.est  # reconcile to what the provider reports, over or under
        elif keep:
            delta = 0  # outcome unknown (timeout, cancel): never undercount
        else:
            delta = -res.est
        for kind, name in res.keys:
            self._tokens[(res.day, kind, name)] += delta

    # ---- one provider call --------------------------------------------------------------------
    async def _invoke(
        self, e: ModelEntry, r: Request, payload: object, res: _Reservation, timeout_s: float
    ) -> tuple[str, Completion | None, bool]:
        br = self._breakers[e.provider]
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
                raise ProviderError(ErrKind.REJECTED)  # unverifiable response is never returned
        except TimeoutError:
            now = self._now()
            self._close(res, actual=None, keep=True)
            br.fail(now, BREAKER_COOLDOWN_S, force=False)
            return "TIMEOUT", None, True
        except ProviderError as err:
            now = self._now()  # after the call: the cooldown runs from the failure
            self._close(res, actual=None, keep=False)
            if err.kind is ErrKind.RATE_LIMITED:
                wait = BREAKER_COOLDOWN_S if err.retry_after_s is None else err.retry_after_s
                br.fail(now, max(1.0, wait), force=True)  # honour the limit, no retry, no rotation
            elif err.kind is ErrKind.AUTH:
                br.fail(now, AUTH_COOLDOWN_S, force=True)
            elif err.kind is ErrKind.TRANSIENT:
                br.fail(now, BREAKER_COOLDOWN_S, force=False)
            else:
                br.release()
            return err.kind.value, None, err.kind is ErrKind.TRANSIENT
        except Exception:  # unknown failure: no text kept, not retried, counts against health
            now = self._now()
            self._close(res, actual=None, keep=True)
            br.fail(now, BREAKER_COOLDOWN_S, force=False)
            return "ERROR", None, False
        except BaseException:  # cancellation: free the slot, keep tokens, let it propagate
            self._close(res, actual=None, keep=True)
            br.release()
            raise
        self._close(res, actual=comp.prompt_tokens + comp.output_tokens, keep=False)
        br.success()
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
                res, why1 = self._reserve(e, r, self._now())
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
