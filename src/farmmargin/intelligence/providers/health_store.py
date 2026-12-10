"""Provider kill switch and circuit breaker for the gateway (CD-P08-02), in process or shared.

Two kinds of state, both addressed by ids and never by raw text:

  kill flags   one flag per provider ("synth-cloud") or per model ("synth-cloud/m-1"). A flag stays
               until cleared (an operator decision, no TTL).
  breaker      one record per (provider, model); model "" is the provider-wide record, which is what
               the gateway uses today (an AUTH or 429 is the provider's, not one model's). A record
               holds the consecutive-failure count, the instant the breaker is open until, and the
               half-open probe lease.

Breaker rules (the same in memory and in Valkey):
  closed      open_until is unset: calls are allowed.
  open        now < open_until: calls are refused.
  half-open   now >= open_until: exactly one caller takes the probe lease and the rest are refused
              until it succeeds, fails, or the lease runs out (so a worker that dies holding the
              probe cannot block the others for ever).
  fail        counts a failure. It opens the breaker on `force` (429, auth), on reaching the
              threshold, or when the failure is the half-open probe. open_until never moves
              earlier: a worker with a slow clock, or a short Retry-After, cannot shorten a longer
              cooldown another worker set.
  success     closes the breaker, unless a cooldown is still running: a straggler that finished
              after a 429 or auth failure does not cancel a Retry-After.
  release     frees the probe lease without judging health (a refused request, a cancelled call).

Clocks: the store never reads a clock. Every operation takes `now` from the gateway clock, and the
Lua scripts only do arithmetic on their arguments. Two workers whose clocks differ by a few seconds
therefore disagree only by that much on when a cooldown ends. Valkey also expires each record by its
own TTL (cooldown plus a grace), so state nobody touches for a while is forgotten and cannot pin a
provider shut for ever.

Fail closed: `ValkeyHealthStore` raises `HealthStoreError` when Valkey is unreachable, slow or
answers with an error. The gateway then treats the entry as killed (reason KILL_SWITCH_UNAVAILABLE)
or the breaker as unavailable (BREAKER_UNAVAILABLE) and makes no provider call. Errors carry the
exception class name only, never a URL, key or provider text.

Not shared, by design: the per-model concurrency slots stay in the gateway process. A shared slot
would need a per-call lease with a TTL and an owner token released on every exit path, including a
crash; half of that is worse than none, and the daily budgets already bound cross-worker volume.
Valkey is assumed to be a single node (the kill check reads several keys at once).
"""

from __future__ import annotations

import hashlib
import math
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Protocol

import valkey.asyncio as valkey_async
from valkey.exceptions import ValkeyError

BREAKER_THRESHOLD = 3
BREAKER_COOLDOWN_S = 30.0
AUTH_COOLDOWN_S = 3600.0
MAX_COOLDOWN_S = 86_400.0
MIN_COOLDOWN_S = 1.0
MAX_LEASE_S = 3600.0
STATE_GRACE_S = 900.0  # a record outlives its cooldown by this much, then expires on its own
KEY_PREFIX = "fm:ai:health"

_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,255}$")


class HealthStoreError(Exception):
    """The shared store could not be used. Carries no provider, key or connection text."""


@dataclass(frozen=True)
class BreakerView:
    state: str  # CLOSED, OPEN or HALF_OPEN
    failures: int
    open_until: datetime | None


class HealthStore(Protocol):
    async def set_killed(self, name: str) -> None: ...

    async def clear_killed(self, name: str) -> None: ...

    async def is_killed(self, names: Sequence[str]) -> bool: ...

    async def allow(self, provider: str, model: str, now: datetime, lease_s: float) -> bool: ...

    async def fail(
        self, provider: str, model: str, now: datetime, cooldown_s: float, *, force: bool
    ) -> None: ...

    async def success(self, provider: str, model: str, now: datetime) -> None: ...

    async def release(self, provider: str, model: str) -> None: ...

    async def view(self, provider: str, model: str, now: datetime) -> BreakerView: ...


# ---- shared helpers -------------------------------------------------------------------------------
def clamp_cooldown(seconds: object, default: float = BREAKER_COOLDOWN_S) -> float:
    """A cooldown in [1 s, 1 day]. Missing, non-numeric or non-finite values use the default.

    A Retry-After of 0 or less still waits one second (never an instant retry loop); an enormous or
    infinite one is capped so a hostile or broken header cannot park a provider for good.
    """
    if isinstance(seconds, bool) or not isinstance(seconds, (int, float)):
        return min(max(default, MIN_COOLDOWN_S), MAX_COOLDOWN_S)
    if math.isnan(seconds):
        return min(max(default, MIN_COOLDOWN_S), MAX_COOLDOWN_S)
    return min(max(float(seconds), MIN_COOLDOWN_S), MAX_COOLDOWN_S)


def _name(value: str) -> str:
    if not isinstance(value, str) or not _NAME_RE.match(value):
        raise ValueError("invalid provider or model name")
    return value


def _pair(provider: str, model: str) -> tuple[str, str]:
    _name(provider)
    if model != "":
        _name(model)
    return provider, model


def _ms(now: datetime) -> int:
    if not isinstance(now, datetime) or now.tzinfo is None:
        raise ValueError("now must be a timezone-aware datetime")
    return int(now.astimezone(UTC).timestamp() * 1000)


def _lease_ms(lease_s: float) -> int:
    if (
        isinstance(lease_s, bool)
        or not isinstance(lease_s, (int, float))
        or not math.isfinite(lease_s)
        or not 0 < lease_s <= MAX_LEASE_S
    ):
        raise ValueError("lease must be a positive number of seconds")
    return max(1, int(lease_s * 1000))


def _cooldown_ms(cooldown_s: float) -> int:
    return int(clamp_cooldown(cooldown_s) * 1000)


def breaker_key(provider: str, model: str, prefix: str = KEY_PREFIX) -> str:
    digest = hashlib.sha256(f"{provider}\x00{model}".encode()).hexdigest()
    return f"{prefix}:b:{digest}"


def kill_key(name: str, prefix: str = KEY_PREFIX) -> str:
    return f"{prefix}:k:{hashlib.sha256(name.encode('utf-8')).hexdigest()}"


def _view(failures: int, open_until: int, now_ms: int) -> BreakerView:
    if open_until <= 0:
        return BreakerView("CLOSED", failures, None)
    until = datetime.fromtimestamp(open_until / 1000, UTC)
    return BreakerView("OPEN" if now_ms < open_until else "HALF_OPEN", failures, until)


# ---- in process -----------------------------------------------------------------------------------
@dataclass
class _Record:
    failures: int = 0
    open_until: int = 0  # ms; 0 means never tripped
    probe_until: int = 0  # ms; the half-open lease
    expires: int = 0  # ms; forgotten after this, like a Valkey TTL


@dataclass
class InMemoryHealthStore:
    """Single-process store. Atomic because no method awaits between its read and its write."""

    prefix: str = KEY_PREFIX
    threshold: int = BREAKER_THRESHOLD
    _killed: set[str] = field(default_factory=set)
    _records: dict[str, _Record] = field(default_factory=dict)

    def key_names(self) -> frozenset[str]:
        return frozenset(kill_key(n, self.prefix) for n in self._killed) | frozenset(self._records)

    def _live(self, key: str, now_ms: int) -> _Record | None:
        rec = self._records.get(key)
        if rec is not None and now_ms >= rec.expires:
            del self._records[key]
            return None
        return rec

    async def set_killed(self, name: str) -> None:
        self._killed.add(_name(name))

    async def clear_killed(self, name: str) -> None:
        self._killed.discard(_name(name))

    async def is_killed(self, names: Sequence[str]) -> bool:
        return any(_name(n) in self._killed for n in names)

    async def allow(self, provider: str, model: str, now: datetime, lease_s: float) -> bool:
        key = breaker_key(*_pair(provider, model), self.prefix)
        now_ms, lease = _ms(now), _lease_ms(lease_s)
        rec = self._live(key, now_ms)
        if rec is None or rec.open_until == 0:
            return True
        if now_ms < rec.open_until or rec.probe_until > now_ms:
            return False
        rec.probe_until = now_ms + lease
        rec.expires = now_ms + lease + int(STATE_GRACE_S * 1000)
        return True

    async def fail(
        self, provider: str, model: str, now: datetime, cooldown_s: float, *, force: bool
    ) -> None:
        key = breaker_key(*_pair(provider, model), self.prefix)
        now_ms, cooldown = _ms(now), _cooldown_ms(cooldown_s)
        rec = self._live(key, now_ms) or self._records.setdefault(key, _Record())
        rec.failures += 1
        half_open = 0 < rec.open_until <= now_ms
        if force or half_open or rec.failures >= self.threshold:
            rec.open_until = max(rec.open_until, now_ms + cooldown)
        rec.probe_until = 0
        rec.expires = now_ms + int(STATE_GRACE_S * 1000) + max(0, rec.open_until - now_ms)

    async def success(self, provider: str, model: str, now: datetime) -> None:
        key = breaker_key(*_pair(provider, model), self.prefix)
        now_ms = _ms(now)
        rec = self._live(key, now_ms)
        if rec is not None and now_ms < rec.open_until:
            return  # a cooldown is running: a straggler's success does not cancel it
        self._records.pop(key, None)

    async def release(self, provider: str, model: str) -> None:
        rec = self._records.get(breaker_key(*_pair(provider, model), self.prefix))
        if rec is not None:
            rec.probe_until = 0

    async def view(self, provider: str, model: str, now: datetime) -> BreakerView:
        now_ms = _ms(now)
        rec = self._live(breaker_key(*_pair(provider, model), self.prefix), now_ms)
        return (
            _view(rec.failures, rec.open_until, now_ms) if rec else BreakerView("CLOSED", 0, None)
        )


# ---- Valkey ---------------------------------------------------------------------------------------
# Every script works only on its arguments: no TIME call, no wall clock. Valkey runs a script
# atomically, so two workers tripping or probing at once cannot interleave.
#
# KEYS[1] = breaker hash (fields f failures, o open_until ms, p probe lease until ms)
# ARGV = now_ms, lease_ms, grace_ms. Returns 1 when the caller may call the provider.
_ALLOW_LUA = """
local now = tonumber(ARGV[1])
local v = redis.call('HMGET', KEYS[1], 'o', 'p')
local o = tonumber(v[1]) or 0
local p = tonumber(v[2]) or 0
if o == 0 then return 1 end
if now < o then return 0 end
if p > now then return 0 end
redis.call('HSET', KEYS[1], 'p', now + tonumber(ARGV[2]))
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]) + tonumber(ARGV[3]))
return 1
"""

# ARGV = now_ms, cooldown_ms, force (0/1), threshold, grace_ms. Returns the open_until in ms.
_FAIL_LUA = """
local now = tonumber(ARGV[1])
local v = redis.call('HMGET', KEYS[1], 'f', 'o')
local f = (tonumber(v[1]) or 0) + 1
local o = tonumber(v[2]) or 0
if tonumber(ARGV[3]) == 1 or f >= tonumber(ARGV[4]) or (o > 0 and now >= o) then
  local n = now + tonumber(ARGV[2])
  if n > o then o = n end
end
redis.call('HSET', KEYS[1], 'f', f, 'o', o, 'p', 0)
local keep = tonumber(ARGV[5])
if o > now then keep = keep + (o - now) end
redis.call('PEXPIRE', KEYS[1], keep)
return o
"""

# ARGV = now_ms. Returns 1 when the record was cleared, 0 when a cooldown is still running.
_SUCCESS_LUA = """
local o = tonumber(redis.call('HGET', KEYS[1], 'o')) or 0
if o > 0 and tonumber(ARGV[1]) < o then return 0 end
redis.call('DEL', KEYS[1])
return 1
"""

_RELEASE_LUA = """
if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('HSET', KEYS[1], 'p', 0) end
return 0
"""

_ERRORS = (ValkeyError, OSError, TimeoutError, ValueError, TypeError)


class ValkeyHealthStore:
    """Kill flags and breakers shared by every worker. Every failure is a HealthStoreError."""

    def __init__(
        self,
        client: valkey_async.Valkey,
        *,
        prefix: str = KEY_PREFIX,
        threshold: int = BREAKER_THRESHOLD,
    ) -> None:
        if not isinstance(threshold, int) or isinstance(threshold, bool) or threshold < 1:
            raise ValueError("threshold must be a positive integer")
        self._client = client
        self._prefix = prefix
        self._threshold = threshold
        self._allow = client.register_script(_ALLOW_LUA)
        self._fail = client.register_script(_FAIL_LUA)
        self._success = client.register_script(_SUCCESS_LUA)
        self._release = client.register_script(_RELEASE_LUA)

    @classmethod
    def from_url(cls, url: str, *, timeout_s: float = 1.0) -> ValkeyHealthStore:
        client = valkey_async.Valkey.from_url(
            url, socket_connect_timeout=timeout_s, socket_timeout=timeout_s
        )
        return cls(client)

    async def aclose(self) -> None:
        await self._client.aclose()

    async def set_killed(self, name: str) -> None:
        key = kill_key(_name(name), self._prefix)
        try:
            await self._client.set(key, "1")
        except _ERRORS as exc:
            raise HealthStoreError(type(exc).__name__) from None

    async def clear_killed(self, name: str) -> None:
        key = kill_key(_name(name), self._prefix)
        try:
            await self._client.delete(key)
        except _ERRORS as exc:
            raise HealthStoreError(type(exc).__name__) from None

    async def is_killed(self, names: Sequence[str]) -> bool:
        keys = [kill_key(_name(n), self._prefix) for n in names]
        if not keys:
            return False
        try:
            return int(await self._client.exists(*keys)) > 0
        except _ERRORS as exc:
            raise HealthStoreError(type(exc).__name__) from None

    async def allow(self, provider: str, model: str, now: datetime, lease_s: float) -> bool:
        key = breaker_key(*_pair(provider, model), self._prefix)
        args = [_ms(now), _lease_ms(lease_s), int(STATE_GRACE_S * 1000)]
        try:
            return int(await self._allow(keys=[key], args=args)) == 1
        except _ERRORS as exc:
            raise HealthStoreError(type(exc).__name__) from None

    async def fail(
        self, provider: str, model: str, now: datetime, cooldown_s: float, *, force: bool
    ) -> None:
        key = breaker_key(*_pair(provider, model), self._prefix)
        args = [
            _ms(now),
            _cooldown_ms(cooldown_s),
            1 if force else 0,
            self._threshold,
            int(STATE_GRACE_S * 1000),
        ]
        try:
            await self._fail(keys=[key], args=args)
        except _ERRORS as exc:
            raise HealthStoreError(type(exc).__name__) from None

    async def success(self, provider: str, model: str, now: datetime) -> None:
        key = breaker_key(*_pair(provider, model), self._prefix)
        try:
            await self._success(keys=[key], args=[_ms(now)])
        except _ERRORS as exc:
            raise HealthStoreError(type(exc).__name__) from None

    async def release(self, provider: str, model: str) -> None:
        key = breaker_key(*_pair(provider, model), self._prefix)
        try:
            await self._release(keys=[key], args=[])
        except _ERRORS as exc:
            raise HealthStoreError(type(exc).__name__) from None

    async def view(self, provider: str, model: str, now: datetime) -> BreakerView:
        key = breaker_key(*_pair(provider, model), self._prefix)
        now_ms = _ms(now)
        try:
            got = await self._client.hmget(key, ["f", "o"])  # type: ignore[misc]
            return _view(int(got[0] or 0), int(got[1] or 0), now_ms)
        except _ERRORS as exc:
            raise HealthStoreError(type(exc).__name__) from None
