"""HTTP transport for OpenAI-compatible ``/v1/chat/completions`` servers (CD-P08-02).

This is what local Ollama and llama.cpp servers speak. The Gateway owns budgets, the breaker and the
single bounded retry, so this class makes exactly one HTTP call per invocation and only translates
the outcome into the Gateway's vocabulary:

    429 -> RATE_LIMITED (Retry-After honoured)      401, 403 -> AUTH
    400, 404, 413, 422 and other 4xx, 3xx -> REJECTED   408, 5xx, connection errors -> TRANSIENT
    httpx timeout or the entry deadline -> TIMEOUT
    anything unparseable or unverifiable -> TRANSIENT

``safe_to_retry`` is a property of the Request, not of the transport: the Gateway reads it and only
resends after a TRANSIENT result. The transport therefore never retries and never decides it.

Missing usage: the Gateway reconciles budgets to the provider-reported token counts and the
Completion type has no "unknown" value, so a reply without integer, non-negative prompt and
completion counts is TRANSIENT. Counts are never estimated or defaulted: an invented number would
silently corrupt the daily budgets. TRANSIENT (not REJECTED) also means an unsafe request is not
handed to another model after a call the provider may have acted on, and a server that never
reports usage trips the breaker instead of being used unmetered.

Hosts: a LOCAL entry may only be called on a literal loopback or RFC 1918 / ULA address. Hostnames
(including ``localhost``) are refused because accepting one means trusting a resolver, and no DNS is
done here; write ``127.0.0.1`` or ``[::1]``. Link-local (169.254.0.0/16, the cloud metadata
address), CGNAT, unspecified and public addresses are refused. The URL actually requested is rebuilt
from the validated parts, so what was checked is what is sent. A REMOTE entry must use https.

Nothing here logs. Error messages are the kind code only: never the prompt, the provider body, the
URL or the API key.
"""

from __future__ import annotations

import asyncio
import ipaddress
import json
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Final
from urllib.parse import urlsplit

import httpx

from farmmargin.intelligence.providers.gateway import Completion, ErrKind, ProviderError
from farmmargin.intelligence.providers.policy import Location, ModelEntry

MAX_RESPONSE_BYTES: Final = 1_000_000
MAX_REQUEST_BYTES: Final = 1_000_000
MAX_RETRY_AFTER_S: Final = 3600.0  # the Gateway clamps again; this stops absurd provider values
MAX_REPORTED_TOKENS: Final = 100_000_000
CHAT_PATH: Final = "/v1/chat/completions"

_ROLES = frozenset({"system", "user", "assistant"})
_PATH_RE = re.compile(r"(?:/[A-Za-z0-9._~-]+)*/?")
_RETRY_AFTER_RE = re.compile(r"[0-9]+", re.ASCII)
_KEY_RE = re.compile(r"^[\x21-\x7e]{1,512}$")  # printable ASCII, no spaces or control characters
_LOCAL_NETS = tuple(
    ipaddress.ip_network(n)
    for n in (
        "127.0.0.0/8",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
        "::1/128",
        "fc00::/7",
    )
)


def is_local_address(host: str) -> bool:
    """True only for a literal loopback or private-network IP. No name is ever resolved."""
    if "%" in host:  # scope ids hide which interface is meant
        return False
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return any(ip.version == n.version and ip in n for n in _LOCAL_NETS)


def parse_retry_after(value: str | None) -> float | None:
    """Delta-seconds only. Missing, negative, fractional, dated or garbage values give None."""
    if value is None:
        return None
    v = value.strip()
    if not _RETRY_AFTER_RE.fullmatch(v):
        return None
    return MAX_RETRY_AFTER_S if len(v) > 12 else min(float(int(v)), MAX_RETRY_AFTER_S)


@dataclass(frozen=True)
class ChatMessage:
    role: str
    content: str = field(repr=False)  # may carry private data

    def __post_init__(self) -> None:
        if self.role not in _ROLES or not isinstance(self.content, str):
            raise ValueError("invalid chat message")


@dataclass(frozen=True)
class ChatPayload:
    """The only payload shape this transport sends. Nothing else is read from the caller."""

    messages: tuple[ChatMessage, ...]
    max_output_tokens: int
    temperature: float | None = None

    def __post_init__(self) -> None:
        t = self.temperature
        ok = (
            bool(self.messages)
            and all(isinstance(m, ChatMessage) for m in self.messages)
            and isinstance(self.max_output_tokens, int)
            and not isinstance(self.max_output_tokens, bool)
            and self.max_output_tokens > 0
            and (t is None or (isinstance(t, float) and 0.0 <= t <= 2.0))
        )
        if not ok:
            raise ValueError("invalid chat payload")


@dataclass(frozen=True)
class _Target:
    base: str  # scheme://host[:port][/prefix], rebuilt from validated parts


def _parse_target(url: str, location: Location) -> _Target:
    if not isinstance(url, str) or not url or any(ord(c) <= 0x20 or ord(c) >= 0x7F for c in url):
        raise ValueError("endpoint url refused: SHAPE")
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        raise ValueError("endpoint url refused: SHAPE") from None
    scheme = parts.scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError("endpoint url refused: SCHEME")
    if "@" in parts.netloc or "\\" in url:
        raise ValueError("endpoint url refused: USERINFO")
    if parts.query or parts.fragment or "?" in url or "#" in url:
        raise ValueError("endpoint url refused: QUERY_OR_FRAGMENT")
    host = parts.hostname
    if not host or not _PATH_RE.fullmatch(parts.path) or {".", ".."} & set(parts.path.split("/")):
        raise ValueError("endpoint url refused: SHAPE")
    if location is Location.LOCAL:
        if not is_local_address(host):
            raise ValueError("endpoint url refused: LOCAL_HOST_NOT_LOOPBACK_OR_PRIVATE")
    elif scheme != "https":
        raise ValueError("endpoint url refused: REMOTE_NEEDS_HTTPS")
    shown = f"[{host}]" if ":" in host else host
    netloc = shown if port is None else f"{shown}:{port}"
    return _Target(f"{scheme}://{netloc}{parts.path.rstrip('/')}")


@dataclass(frozen=True)
class HttpEndpoint:
    """Binds one allowlisted model entry to one server. The host is validated at construction."""

    entry: ModelEntry
    base_url: str = field(repr=False)  # a URL can carry secrets: never shown
    api_key: str | None = field(default=None, repr=False)

    def __post_init__(self) -> None:
        _parse_target(self.base_url, self.entry.location)
        if self.api_key is not None and not (
            isinstance(self.api_key, str) and _KEY_RE.fullmatch(self.api_key)
        ):
            raise ValueError("endpoint api key refused: SHAPE")


class HttpTransport:
    """Gateway transport: ``await transport(entry, payload) -> Completion``."""

    def __init__(
        self, endpoints: Iterable[HttpEndpoint], *, client: httpx.AsyncClient | None = None
    ) -> None:
        self._bound: dict[str, tuple[HttpEndpoint, str]] = {}
        for ep in endpoints:
            key = ep.entry.key
            if key in self._bound:
                raise ValueError("duplicate endpoint for one model entry")
            target = _parse_target(ep.base_url, ep.entry.location)
            self._bound[key] = (ep, target.base + CHAT_PATH)
        self._owns_client = client is None
        # trust_env off: a proxy variable must never reroute a LOCAL call through another host.
        self._client = client or httpx.AsyncClient(
            follow_redirects=False,
            trust_env=False,
            limits=httpx.Limits(max_connections=8, max_keepalive_connections=4),
        )

    def __repr__(self) -> str:
        return f"HttpTransport(endpoints={len(self._bound)})"

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    async def __call__(self, entry: ModelEntry, payload: object) -> Completion:
        bound = self._bound.get(entry.key)
        if bound is None or bound[0].entry != entry or not isinstance(payload, ChatPayload):
            raise ProviderError(ErrKind.REJECTED)  # never call a model nobody bound and reviewed
        ep, url = bound
        body = json.dumps(
            {
                "model": entry.model_id,
                "messages": [{"role": m.role, "content": m.content} for m in payload.messages],
                "max_tokens": min(payload.max_output_tokens, entry.max_output_tokens),
                "stream": False,
                **({} if payload.temperature is None else {"temperature": payload.temperature}),
            },
            ensure_ascii=True,
            separators=(",", ":"),
            allow_nan=False,
        ).encode("ascii")
        if len(body) > MAX_REQUEST_BYTES:
            raise ProviderError(ErrKind.REJECTED)
        headers = {
            "content-type": "application/json",
            "accept": "application/json",
            "accept-encoding": "identity",
        }
        if ep.api_key is not None:
            headers["authorization"] = f"Bearer {ep.api_key}"
        try:
            # The Gateway cancels at min(entry deadline, time left); this bounds a direct caller.
            async with asyncio.timeout(entry.deadline_s):
                return await self._post(url, body, headers, entry.deadline_s)
        except TimeoutError:
            raise ProviderError(ErrKind.TIMEOUT) from None

    async def _post(
        self, url: str, body: bytes, headers: dict[str, str], timeout_s: float
    ) -> Completion:
        try:
            async with self._client.stream(
                "POST",
                url,
                content=body,
                headers=headers,
                timeout=httpx.Timeout(timeout_s),
                follow_redirects=False,
            ) as resp:
                self._check_status(resp)
                raw = await _read_capped(resp)
        except httpx.TimeoutException:
            raise ProviderError(ErrKind.TIMEOUT) from None
        except httpx.HTTPError:
            raise ProviderError(ErrKind.TRANSIENT) from None
        return _parse_completion(raw)

    @staticmethod
    def _check_status(resp: httpx.Response) -> None:
        s = resp.status_code
        if s == 200:
            return
        if s == 429:
            raise ProviderError(
                ErrKind.RATE_LIMITED, parse_retry_after(resp.headers.get("retry-after"))
            )
        if s in (401, 403):
            raise ProviderError(ErrKind.AUTH)
        if s == 408 or s >= 500 or 200 < s < 300:
            raise ProviderError(ErrKind.TRANSIENT)
        raise ProviderError(ErrKind.REJECTED)  # 400, 404, 413, 422, other 4xx, 1xx, 3xx


async def _read_capped(resp: httpx.Response) -> bytes:
    declared = resp.headers.get("content-length")
    d = declared.strip() if declared is not None else ""
    if d.isascii() and d.isdigit() and int(d) > MAX_RESPONSE_BYTES:
        raise ProviderError(ErrKind.TRANSIENT, charged=True)
    chunks: list[bytes] = []
    total = 0
    async for chunk in resp.aiter_bytes():  # decoded bytes, so a compressed bomb is capped too
        total += len(chunk)
        if total > MAX_RESPONSE_BYTES:
            raise ProviderError(ErrKind.TRANSIENT, charged=True)
        chunks.append(chunk)
    return b"".join(chunks)


def _count(v: object) -> int | None:
    if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= MAX_REPORTED_TOKENS:
        return None
    return v


def _parse_completion(raw: bytes) -> Completion:
    try:
        doc = json.loads(raw)
    except (ValueError, RecursionError):
        raise ProviderError(ErrKind.TRANSIENT, charged=True) from None
    if not isinstance(doc, dict):
        raise ProviderError(ErrKind.TRANSIENT, charged=True)
    choices = doc.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        raise ProviderError(ErrKind.TRANSIENT, charged=True)
    message = choices[0].get("message")
    text = message.get("content") if isinstance(message, dict) else None
    if not isinstance(text, str):
        raise ProviderError(ErrKind.TRANSIENT, charged=True)
    usage = doc.get("usage")
    if not isinstance(usage, dict):
        raise ProviderError(ErrKind.TRANSIENT, charged=True)
    prompt, output = _count(usage.get("prompt_tokens")), _count(usage.get("completion_tokens"))
    if prompt is None or output is None:
        raise ProviderError(ErrKind.TRANSIENT, charged=True)
    return Completion(text, prompt, output)
