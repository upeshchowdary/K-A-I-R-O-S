"""Fail-closed MCP facade dispatcher (MASTER_SPEC 7.6).

The facade is not a security boundary by itself: handlers must still enforce ownership, consent and
approvals. What it guarantees is the contract around them: the actor is resolved by the server and
never read from arguments; an unknown tool and a forbidden tool look the same; arguments are exactly
typed; a result is checked for tenant, freshness, size and JSON-safety before any model sees it;
errors never carry handler text; write tools are off by default and never reachable by a model.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from enum import StrEnum

from farmmargin.intelligence.context.builder import ToolSchema, canonical_json
from farmmargin.intelligence.graph.policy import CallGuard
from farmmargin.intelligence.mcp.registry import (
    CURSOR_RE,
    ID_RE,
    KEY_RE,
    MAX_LIST,
    MAX_OBJECT_KEYS,
    MAX_OBJECT_STR,
    MAX_RANGE_DAYS,
    MAX_TEXT,
    SPECS,
    Arg,
    ArgType,
    Kind,
    ToolSpec,
    schema_text,
)

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TRACE_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


class Channel(StrEnum):
    MODEL = "MODEL"  # an LLM-driven caller: reads and previews only
    SERVICE = "SERVICE"  # an authenticated application service


@dataclass(frozen=True)
class Actor:
    """Resolved by the server from the authenticated session, never from tool arguments."""

    tenant_id: str
    actor_id: str
    scopes: frozenset[str]
    channel: Channel


@dataclass(frozen=True)
class HandlerResult:
    tenant_id: str  # the tenant the data belongs to; must equal the actor's
    data: Mapping[str, object]
    evidence: tuple[str, ...]
    as_of: datetime
    expires_at: datetime | None
    quality: Mapping[str, object] = field(default_factory=dict)


Handler = Callable[[Actor, Mapping[str, object], str], Awaitable[HandlerResult]]


@dataclass(frozen=True)
class Envelope:
    status: str  # OK | STALE | ERROR
    data: Mapping[str, object] | None
    evidence: tuple[str, ...]
    as_of: datetime | None
    expires_at: datetime | None
    quality: Mapping[str, object]
    errors: tuple[str, ...]
    trace_id: str


def _fail(trace_id: str, *codes: str) -> Envelope:
    return Envelope("ERROR", None, (), None, None, {}, tuple(codes), trace_id)


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _parse_date(v: object) -> date | None:
    if not isinstance(v, str) or not _DATE_RE.match(v):
        return None
    try:
        return date.fromisoformat(v)
    except ValueError:
        return None


def _valid(arg: Arg, v: object) -> bool:
    t = arg.type
    if t is ArgType.ID:
        return isinstance(v, str) and ID_RE.match(v) is not None
    if t is ArgType.ID_LIST:
        return (isinstance(v, list | tuple) and 1 <= len(v) <= MAX_LIST and len(set(v)) == len(v)
                and all(isinstance(x, str) and ID_RE.match(x) for x in v))  # fmt: skip
    if t is ArgType.DATE:
        return _parse_date(v) is not None
    if t is ArgType.DATE_RANGE:
        if not isinstance(v, str) or v.count("/") != 1:
            return False
        a, b = (_parse_date(p) for p in v.split("/"))
        return (
            a is not None and b is not None and a <= b and (b - a) <= timedelta(days=MAX_RANGE_DAYS)
        )
    if t is ArgType.INT:
        return _is_int(v) and arg.low <= int(v) <= arg.high  # type: ignore[call-overload]
    if t is ArgType.ENUM:
        return isinstance(v, str) and v in arg.choices
    if t is ArgType.CURSOR:
        return isinstance(v, str) and CURSOR_RE.match(v) is not None
    if t is ArgType.TEXT:
        return isinstance(v, str) and 1 <= len(v) <= MAX_TEXT and "\x00" not in v
    if t is ArgType.OBJECT:
        if not isinstance(v, dict) or not 1 <= len(v) <= MAX_OBJECT_KEYS:
            return False
        return all(
            isinstance(k, str) and KEY_RE.match(k)
            and (x is None or isinstance(x, bool | int)
                 or (isinstance(x, str) and len(x) <= MAX_OBJECT_STR))  # floats refused: money
            for k, x in v.items()
        )  # fmt: skip
    return False


def validate_args(spec: ToolSpec, args: Mapping[str, object]) -> tuple[str, ...]:
    """Names of invalid, missing or unexpected arguments (never their values)."""
    bad = [k for k in args if k not in {a.name for a in spec.args}]
    for a in spec.args:
        if a.name not in args:
            if a.required:
                bad.append(a.name)
        elif not _valid(a, args[a.name]):
            bad.append(a.name)
    return tuple(sorted(set(bad)))


class Facade:
    def __init__(
        self,
        handlers: Mapping[str, Handler],
        clock: Callable[[], datetime],
        enabled_writes: frozenset[str] = frozenset(),
    ) -> None:
        unknown = set(handlers) - set(SPECS)
        if unknown:
            raise ValueError(f"handlers for unregistered tools: {sorted(unknown)}")
        bad_writes = {
            w for w in enabled_writes if w not in SPECS or SPECS[w].kind is not Kind.WRITE
        }
        if bad_writes:
            raise ValueError(f"not write tools: {sorted(bad_writes)}")
        self._handlers = dict(handlers)
        self._clock = clock
        self._writes = enabled_writes

    def _visible(self, spec: ToolSpec, actor: Actor) -> bool:
        if spec.name not in self._handlers or spec.scope not in actor.scopes:
            return False  # a tool with no real handler is never advertised
        if actor.channel is Channel.MODEL:
            return spec.model_visible and spec.kind is not Kind.WRITE
        return spec.kind is not Kind.WRITE or spec.name in self._writes

    def list_tools(self, actor: Actor, model_id: str = "") -> tuple[ToolSchema, ...]:
        return tuple(
            ToolSchema(s.name, s.scope, schema_text(s))
            for s in SPECS.values()
            if self._visible(s, actor)
        )

    async def call(
        self,
        actor: Actor,
        tool: str,
        args: Mapping[str, object],
        trace_id: str,
        guard: CallGuard | None = None,
    ) -> Envelope:
        if not _TRACE_RE.match(trace_id):
            return _fail("invalid-trace", "BAD_TRACE_ID")
        spec = SPECS.get(tool)
        if spec is None or not self._visible(spec, actor):
            # unknown, unscoped, model-hidden and unimplemented tools are indistinguishable
            if spec and actor.channel is Channel.SERVICE and spec.scope in actor.scopes \
                    and spec.kind is Kind.WRITE and spec.name in self._handlers:  # fmt: skip
                return _fail(trace_id, "WRITE_DISABLED")
            return _fail(trace_id, "NOT_FOUND")
        if guard is not None and actor.channel is Channel.MODEL:
            verdict = guard.allow(tool, dict(args), is_write=spec.kind is Kind.WRITE)
            if verdict != "OK":
                return _fail(trace_id, verdict)
        bad = validate_args(spec, args)
        if bad:
            return _fail(trace_id, "SCHEMA_MISMATCH:" + ",".join(bad))
        try:
            res = await asyncio.wait_for(
                self._handlers[tool](actor, dict(args), trace_id), timeout=spec.deadline_s
            )
        except TimeoutError:
            return _fail(trace_id, "TIMEOUT")
        except Exception:  # handler text must never reach the caller
            return _fail(trace_id, "INTERNAL")
        return self._check(spec, actor, res, trace_id)

    def _check(self, spec: ToolSpec, actor: Actor, res: HandlerResult, trace_id: str) -> Envelope:
        if res.tenant_id != actor.tenant_id:
            return _fail(trace_id, "CROSS_TENANT")
        now = self._clock()
        if res.as_of.tzinfo is None or res.as_of > now:
            return _fail(trace_id, "HANDLER_CONTRACT")
        if res.expires_at is not None and res.expires_at.tzinfo is None:
            return _fail(trace_id, "HANDLER_CONTRACT")
        try:
            body = canonical_json(res.data)
            canonical_json(list(res.evidence))
            canonical_json(dict(res.quality))
        except (TypeError, ValueError):
            return _fail(trace_id, "HANDLER_CONTRACT")
        if len(body.encode("utf-8")) > spec.max_output_bytes:
            return _fail(
                trace_id, "OUTPUT_TOO_LARGE"
            )  # never truncated: a cut value is a wrong value
        quality = dict(res.quality) | {
            "content_trust": "UNTRUSTED_TEXT" if spec.untrusted_output else "STRUCTURED"
        }
        if res.expires_at is not None and res.expires_at <= now:
            return Envelope(
                "STALE", None, (), res.as_of, res.expires_at, quality, ("EXPIRED",), trace_id
            )
        return Envelope(
            "OK", res.data, res.evidence, res.as_of, res.expires_at, quality, (), trace_id
        )
