"""Daily token/request counters for the provider gateway (CD-P08-02), in process or shared.

A budget scope is (kind, id): ("g", "") global, ("t", tenant) one tenant, ("m", "provider/model")
one model. Every counter belongs to one IST day, so a new day starts from zero by key, and each key
carries a TTL a little over 24 h so finished days expire on their own.

Operations (all-or-nothing, never partial):
  reserve  admit one request of `tokens` against every scope, or change nothing and name the first
           scope (in the order given) that would be exceeded.
  adjust   move tokens/requests by a signed delta (reconcile to the provider's real usage, give a
           failed call's estimate back). A counter is clamped at zero, never negative. Reconciling
           upward may push a counter past its cap by exactly the estimate error: the call already
           happened, so the excess is recorded (later reserves see it and are denied), not refused.
  release  undo a reservation completely (tokens and the request count).

Key hygiene: key names are built by `counter_key` from a SHA-256 of the scope id, so no raw tenant
id (and no prompt text, which never reaches this module) appears in the keyspace.

Fail closed: `ValkeyCounterStore` raises `CounterStoreError` when Valkey is unreachable, slow or
returns an error. The gateway then treats the budget as unavailable and makes NO provider call
(Status.UNAVAILABLE, reason BUDGET_UNAVAILABLE). A failed settle after a call leaves the estimate
reserved, which can only over-count, never let spend exceed a cap.

Not shared across workers, by design: per-model concurrency slots, the kill switch and the circuit
breaker stay in the gateway process. Valkey is assumed to be a single node (the three keys of one
reserve are used in one Lua script, which a cluster would require to share a slot).
"""

from __future__ import annotations

import hashlib
from collections.abc import Awaitable, Sequence
from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol, cast

import valkey.asyncio as valkey_async
from valkey.exceptions import ValkeyError

COUNTER_TTL_S = 25 * 3600  # a little over one IST day; refreshed on every write
KEY_PREFIX = "fm:ai:budget"
_KEEP_DAYS = 2  # in-memory store forgets counters older than this many days


class CounterStoreError(Exception):
    """The shared store could not be used. Carries no provider, tenant or connection text."""


@dataclass(frozen=True)
class Scope:
    kind: str
    ident: str
    tokens_cap: int
    requests_cap: int


@dataclass(frozen=True)
class ReserveResult:
    granted: bool
    denied_kind: str | None  # kind of the first scope that would be exceeded, else None


class CounterStore(Protocol):
    async def reserve(
        self, day: date, scopes: Sequence[Scope], tokens: int, requests: int = 1
    ) -> ReserveResult: ...

    async def adjust(
        self,
        day: date,
        scopes: Sequence[tuple[str, str]],
        tokens_delta: int,
        requests_delta: int = 0,
    ) -> None: ...

    async def release(
        self, day: date, scopes: Sequence[tuple[str, str]], tokens: int, requests: int = 1
    ) -> None: ...

    async def usage(self, day: date, kind: str, ident: str) -> tuple[int, int]: ...


def counter_key(kind: str, ident: str, day: date, prefix: str = KEY_PREFIX) -> str:
    digest = hashlib.sha256(ident.encode("utf-8")).hexdigest()
    return f"{prefix}:{kind}:{digest}:{day.isoformat()}"


def _int(v: object, *, allow_zero: bool) -> int:
    if not isinstance(v, int) or isinstance(v, bool) or v < (0 if allow_zero else 1):
        raise ValueError("counter amounts must be non-negative integers")
    return v


def _check_reserve(scopes: Sequence[Scope], tokens: int, requests: int) -> None:
    _int(tokens, allow_zero=True)
    _int(requests, allow_zero=True)
    if not scopes:
        raise ValueError("at least one scope is required")
    seen: set[tuple[str, str]] = set()
    for s in scopes:
        if (s.kind, s.ident) in seen or not s.kind:
            raise ValueError("scopes must be distinct and named")
        seen.add((s.kind, s.ident))
        _int(s.tokens_cap, allow_zero=False)
        _int(s.requests_cap, allow_zero=False)


def _check_adjust(
    scopes: Sequence[tuple[str, str]], tokens_delta: int, requests_delta: int
) -> None:
    for d in (tokens_delta, requests_delta):
        if not isinstance(d, int) or isinstance(d, bool):
            raise ValueError("deltas must be integers")
    if len(set(scopes)) != len(scopes):
        raise ValueError("scopes must be distinct")


class InMemoryCounterStore:
    """Single-process store. Atomic because no method awaits between its read and its write."""

    def __init__(self, prefix: str = KEY_PREFIX) -> None:
        self._prefix = prefix
        self._data: dict[str, list[int]] = {}
        self._days: dict[str, date] = {}

    def key_names(self) -> frozenset[str]:
        return frozenset(self._data)

    def _slot(self, kind: str, ident: str, day: date) -> list[int]:
        key = counter_key(kind, ident, day, self._prefix)
        self._days[key] = day
        return self._data.setdefault(key, [0, 0])

    def _prune(self, day: date) -> None:
        for key in [k for k, d in self._days.items() if (day - d).days > _KEEP_DAYS]:
            del self._days[key]
            del self._data[key]

    async def reserve(
        self, day: date, scopes: Sequence[Scope], tokens: int, requests: int = 1
    ) -> ReserveResult:
        _check_reserve(scopes, tokens, requests)
        self._prune(day)
        for s in scopes:
            used_t, used_r = self._slot(s.kind, s.ident, day)
            if used_t + tokens > s.tokens_cap or used_r + requests > s.requests_cap:
                return ReserveResult(False, s.kind)
        for s in scopes:
            slot = self._slot(s.kind, s.ident, day)
            slot[0] += tokens
            slot[1] += requests
        return ReserveResult(True, None)

    async def adjust(
        self,
        day: date,
        scopes: Sequence[tuple[str, str]],
        tokens_delta: int,
        requests_delta: int = 0,
    ) -> None:
        _check_adjust(scopes, tokens_delta, requests_delta)
        for kind, ident in scopes:
            slot = self._slot(kind, ident, day)
            slot[0] = max(0, slot[0] + tokens_delta)
            slot[1] = max(0, slot[1] + requests_delta)

    async def release(
        self, day: date, scopes: Sequence[tuple[str, str]], tokens: int, requests: int = 1
    ) -> None:
        await self.adjust(
            day, scopes, -_int(tokens, allow_zero=True), -_int(requests, allow_zero=True)
        )

    async def usage(self, day: date, kind: str, ident: str) -> tuple[int, int]:
        t, r = self._data.get(counter_key(kind, ident, day, self._prefix), [0, 0])
        return t, r


# KEYS = one hash per scope (fields t, r). ARGV = ttl, tokens, requests, then cap_t, cap_r per scope.
# Returns 0 when granted (every scope updated) or the 1-based index of the first scope over a cap
# (nothing updated). Redis/Valkey runs a script atomically, so concurrent reserves cannot both pass.
_RESERVE_LUA = """
local ttl = tonumber(ARGV[1])
local tokens = tonumber(ARGV[2])
local reqs = tonumber(ARGV[3])
for i = 1, #KEYS do
  local used_t = tonumber(redis.call('HGET', KEYS[i], 't') or '0')
  local used_r = tonumber(redis.call('HGET', KEYS[i], 'r') or '0')
  if used_t + tokens > tonumber(ARGV[2 + 2 * i]) or used_r + reqs > tonumber(ARGV[3 + 2 * i]) then
    return i
  end
end
for i = 1, #KEYS do
  redis.call('HINCRBY', KEYS[i], 't', tokens)
  redis.call('HINCRBY', KEYS[i], 'r', reqs)
  redis.call('EXPIRE', KEYS[i], ttl)
end
return 0
"""

# ARGV = ttl, tokens_delta, requests_delta. Counters are clamped at zero after the move.
_ADJUST_LUA = """
local ttl = tonumber(ARGV[1])
local dt = tonumber(ARGV[2])
local dr = tonumber(ARGV[3])
for i = 1, #KEYS do
  if redis.call('HINCRBY', KEYS[i], 't', dt) < 0 then redis.call('HSET', KEYS[i], 't', 0) end
  if redis.call('HINCRBY', KEYS[i], 'r', dr) < 0 then redis.call('HSET', KEYS[i], 'r', 0) end
  redis.call('EXPIRE', KEYS[i], ttl)
end
return 0
"""


class ValkeyCounterStore:
    """Counters shared by every worker. Every failure surfaces as CounterStoreError (fail closed)."""

    def __init__(
        self,
        client: valkey_async.Valkey,
        *,
        prefix: str = KEY_PREFIX,
        ttl_s: int = COUNTER_TTL_S,
    ) -> None:
        if not isinstance(ttl_s, int) or isinstance(ttl_s, bool) or ttl_s <= 24 * 3600:
            raise ValueError("ttl must be a little over one day")
        self._client = client
        self._prefix = prefix
        self._ttl = ttl_s
        self._reserve = client.register_script(_RESERVE_LUA)
        self._adjust = client.register_script(_ADJUST_LUA)

    @classmethod
    def from_url(cls, url: str, *, timeout_s: float = 1.0) -> ValkeyCounterStore:
        client = valkey_async.Valkey.from_url(
            url, socket_connect_timeout=timeout_s, socket_timeout=timeout_s
        )
        return cls(client)

    async def aclose(self) -> None:
        await self._client.aclose()

    async def reserve(
        self, day: date, scopes: Sequence[Scope], tokens: int, requests: int = 1
    ) -> ReserveResult:
        _check_reserve(scopes, tokens, requests)
        keys = [counter_key(s.kind, s.ident, day, self._prefix) for s in scopes]
        args: list[int] = [self._ttl, tokens, requests]
        for s in scopes:
            args += [s.tokens_cap, s.requests_cap]
        try:
            denied = int(await self._reserve(keys=keys, args=args))
        except (ValkeyError, OSError, TimeoutError, ValueError, TypeError) as exc:
            raise CounterStoreError(type(exc).__name__) from None
        if denied == 0:
            return ReserveResult(True, None)
        return ReserveResult(False, scopes[denied - 1].kind)

    async def adjust(
        self,
        day: date,
        scopes: Sequence[tuple[str, str]],
        tokens_delta: int,
        requests_delta: int = 0,
    ) -> None:
        _check_adjust(scopes, tokens_delta, requests_delta)
        if not scopes or (tokens_delta == 0 and requests_delta == 0):
            return
        keys = [counter_key(k, i, day, self._prefix) for k, i in scopes]
        try:
            await self._adjust(keys=keys, args=[self._ttl, tokens_delta, requests_delta])
        except (ValkeyError, OSError, TimeoutError, ValueError, TypeError) as exc:
            raise CounterStoreError(type(exc).__name__) from None

    async def release(
        self, day: date, scopes: Sequence[tuple[str, str]], tokens: int, requests: int = 1
    ) -> None:
        await self.adjust(
            day, scopes, -_int(tokens, allow_zero=True), -_int(requests, allow_zero=True)
        )

    async def usage(self, day: date, kind: str, ident: str) -> tuple[int, int]:
        key = counter_key(kind, ident, day, self._prefix)
        try:
            got = await cast("Awaitable[list[Any]]", self._client.hmget(key, ["t", "r"]))
            t, r = got
            return int(t or 0), int(r or 0)
        except (ValkeyError, OSError, TimeoutError, ValueError, TypeError) as exc:
            raise CounterStoreError(type(exc).__name__) from None
