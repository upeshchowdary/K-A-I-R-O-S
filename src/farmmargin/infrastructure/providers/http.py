"""Bounded, allowlisted HTTPS reads for reviewed source manifests (MASTER_SPEC §6.2).

Never logs or returns request URLs, headers or payload text: URLs may carry provider keys.
"""

import asyncio
import hashlib
import logging
import random
import ssl
from collections.abc import Awaitable, Callable
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import cast

import certifi
import httpx
from pydantic import Field

from farmmargin.core.clock import Clock, to_utc
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.batch import FetchErrorKind, RawPayload, SourceFetchError
from farmmargin.domain.sources.manifest import MediaType, SourceManifest

# httpx logs every request URL at INFO, and a provider URL may carry a key.
logging.getLogger("httpx").setLevel(logging.WARNING)

_SIGNATURES: dict[str, Callable[[bytes], bool]] = {
    "application/json": lambda b: b.removeprefix(b"\xef\xbb\xbf").lstrip()[:1] in (b"{", b"["),
    "application/xml": lambda b: b.removeprefix(b"\xef\xbb\xbf").lstrip()[:1] == b"<",
    "text/xml": lambda b: b.removeprefix(b"\xef\xbb\xbf").lstrip()[:1] == b"<",
    "application/pdf": lambda b: b.startswith(b"%PDF-"),
    "application/zip": lambda b: b.startswith(b"PK\x03\x04"),
    "application/gzip": lambda b: b.startswith(b"\x1f\x8b"),
    "image/tiff": lambda b: b[:4] in (b"II*\x00", b"MM\x00*"),
    "text/csv": lambda b: _utf8_text(b),
    # HTML report pages (e.g. DES web APY): valid UTF-8 whose first non-space byte is "<".
    "text/html": lambda b: _utf8_text(b) and b.removeprefix(b"\xef\xbb\xbf").lstrip()[:1] == b"<",
    # Generic binary / GRIB is accepted only as a GRIB2 stream (magic "GRIB", edition 2).
    "application/octet-stream": lambda b: b.startswith(b"GRIB") and b[7:8] == b"\x02",
    "application/grib": lambda b: b.startswith(b"GRIB") and b[7:8] == b"\x02",
    "application/x-grib": lambda b: b.startswith(b"GRIB") and b[7:8] == b"\x02",
}
_RETRY_STATUS = {408, 425, 429, 500, 502, 503, 504}


def _utf8_text(body: bytes) -> bool:
    try:
        body.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return b"\x00" not in body


class FetchRequest(StrictModel):
    url: str
    headers: tuple[tuple[str, str], ...] = ()
    conditional_get_across_versions: bool = True


class Validators(StrictModel):
    etag: str | None = None
    last_modified: str | None = None


class FetchPolicy(StrictModel):
    total_deadline_seconds: float = Field(default=60.0, gt=0, le=3600)
    max_attempts: int = Field(default=3, ge=1, le=10)
    backoff_base_seconds: float = Field(default=1.0, gt=0, le=60)
    backoff_cap_seconds: float = Field(default=30.0, gt=0, le=600)


# Extra intermediates a provider fails to send, pinned by SHA-256 of the DER bytes. Verification
# still has to end at a certifi root (here ISRG Root X1); nothing is ever trusted on its own.
PINNED_INTERMEDIATES: dict[str, str] = {
    "letsencrypt-root-yr-by-x1.pem": (
        "072639d0b140d5bffae16ad9c3f6cc6086040621f51ee61a6d46a8915c07cf76"
    ),
}
_TRUST_DIR = Path(__file__).resolve().parents[4] / "data" / "trust"


def tls_context_with(names: tuple[str, ...]) -> ssl.SSLContext:
    """certifi roots plus pinned intermediates, loaded as untrusted chain helpers.

    OpenSSL only accepts a chain that ends at a self-signed root in the store, so a pinned
    cross-sign cannot become a trust anchor; a fingerprint mismatch refuses to build the context.
    """
    ctx = ssl.create_default_context(cafile=certifi.where())
    # Python 3.13+ sets PARTIAL_CHAIN by default, which would let a pinned cross-sign act as an
    # anchor on its own; clear it so every chain must still end at a self-signed certifi root.
    ctx.verify_flags &= ~ssl.VERIFY_X509_PARTIAL_CHAIN
    for name in names:
        expected = PINNED_INTERMEDIATES.get(name)
        if expected is None:
            raise SourceFetchError("NOT_PERMITTED", "Intermediate is not pinned")
        text = (_TRUST_DIR / name).read_text(encoding="ascii")
        der = ssl.PEM_cert_to_DER_cert(text[text.index("-----BEGIN CERTIFICATE-----") :])
        if hashlib.sha256(der).hexdigest() != expected:
            raise SourceFetchError("NOT_PERMITTED", "Pinned intermediate fingerprint mismatch")
        ctx.load_verify_locations(cadata=der)
    return ctx


def build_client(
    transport: httpx.AsyncBaseTransport | None = None, *, verify: ssl.SSLContext | None = None
) -> httpx.AsyncClient:
    """Shared pool: no redirects, no ambient proxy/netrc credentials, explicit timeouts."""
    return httpx.AsyncClient(
        transport=transport,
        verify=verify if verify is not None else True,
        follow_redirects=False,
        trust_env=False,
        timeout=httpx.Timeout(connect=5.0, read=20.0, write=10.0, pool=5.0),
        limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
        headers={"User-Agent": "farmmargin-ingest/0.1"},
    )


def check_egress(manifest: SourceManifest, url: str) -> httpx.URL:
    try:
        parsed = httpx.URL(url)
    except (httpx.InvalidURL, TypeError):
        raise SourceFetchError("NOT_PERMITTED", "Malformed source URL") from None
    if (
        parsed.scheme != "https"
        or parsed.userinfo
        or parsed.fragment
        or parsed.port not in (None, 443)
        or parsed.host not in manifest.egress_hosts
    ):
        raise SourceFetchError("NOT_PERMITTED", "URL outside the manifest egress allowlist")
    return parsed


def _retry_after(response: httpx.Response, clock: Clock) -> float | None:
    value = response.headers.get("Retry-After")
    if value is None:
        return None
    if value.strip().isdigit():
        return float(value.strip())
    try:
        return max(0.0, (to_utc(parsedate_to_datetime(value)) - clock.now_utc()).total_seconds())
    except (TypeError, ValueError, IndexError):
        return None


async def _read_once(
    client: httpx.AsyncClient,
    manifest: SourceManifest,
    url: httpx.URL,
    headers: dict[str, str],
    previous: Validators | None,
    clock: Clock,
) -> RawPayload:
    async with client.stream("GET", url, headers=headers) as response:
        status = response.status_code
        if status == 304:
            if previous is None:
                raise SourceFetchError("UNAVAILABLE", "Unexpected 304 without validators")
            return RawPayload(
                outcome="NOT_MODIFIED", content=b"", sha256=None, media_type=None,
                fetched_at=clock.now_utc(), etag=previous.etag, last_modified=previous.last_modified,
            )  # fmt: skip
        if status == 204:
            return RawPayload(
                outcome="NO_CONTENT", content=b"", sha256=None, media_type=None,
                fetched_at=clock.now_utc(),
            )  # fmt: skip
        if status in (401, 403):
            raise SourceFetchError("AUTH", f"Provider refused credentials ({status})")
        if status in _RETRY_STATUS:
            kind: FetchErrorKind = "RATE_LIMITED" if status == 429 else "UNAVAILABLE"
            raise SourceFetchError(
                kind, f"Transient provider status {status}", retryable=True,
                retry_after_seconds=_retry_after(response, clock),
            )  # fmt: skip
        has_range = any(k.lower() == "range" for k in headers)
        if status != 200 and not (status == 206 and has_range):
            raise SourceFetchError("UNAVAILABLE", f"Provider status {status}")
        media = response.headers.get("Content-Type", "").split(";")[0].strip().lower()
        if media not in manifest.media_types:
            raise SourceFetchError("CONTENT_REJECTED", "Content type not allowed by manifest")
        declared = response.headers.get("Content-Length")
        if declared is not None and (not declared.isdigit() or int(declared) > manifest.max_bytes):
            raise SourceFetchError("CONTENT_REJECTED", "Declared size exceeds manifest bound")
        chunks: list[bytes] = []
        size = 0
        # aiter_bytes yields decoded bytes, so the bound also stops decompression bombs.
        async for chunk in response.aiter_bytes():
            size += len(chunk)
            if size > manifest.max_bytes:
                raise SourceFetchError("CONTENT_REJECTED", "Body exceeds manifest bound")
            chunks.append(chunk)
        body = b"".join(chunks)
        if not body:
            raise SourceFetchError("CONTENT_REJECTED", "Empty body with 200 status")
        if not _SIGNATURES[media](body[:65536] if media not in ("text/csv", "text/html") else body):
            raise SourceFetchError("CONTENT_REJECTED", "Body signature does not match type")
        return RawPayload(
            outcome="CONTENT", content=body, sha256=hashlib.sha256(body).hexdigest(),
            media_type=cast(MediaType, media), fetched_at=clock.now_utc(),
            etag=response.headers.get("ETag"), last_modified=response.headers.get("Last-Modified"),
        )  # fmt: skip


async def fetch(
    client: httpx.AsyncClient,
    manifest: SourceManifest,
    request: FetchRequest,
    *,
    clock: Clock,
    previous: Validators | None = None,
    policy: FetchPolicy | None = None,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    rng: random.Random | None = None,
) -> RawPayload:
    """GET once per attempt; retry only transient read failures inside the total deadline."""
    policy = policy or FetchPolicy()
    rng = rng or random.Random()
    url = check_egress(manifest, request.url)
    headers = dict(request.headers)
    if previous and previous.etag:
        headers["If-None-Match"] = previous.etag
    if previous and previous.last_modified:
        headers["If-Modified-Since"] = previous.last_modified
    loop = asyncio.get_running_loop()
    deadline = loop.time() + policy.total_deadline_seconds
    for attempt in range(1, policy.max_attempts + 1):
        remaining = deadline - loop.time()
        try:
            if remaining <= 0:
                raise SourceFetchError("TIMEOUT", "Total deadline exhausted", retryable=True)
            async with asyncio.timeout(remaining):
                return await _read_once(client, manifest, url, headers, previous, clock)
        except SourceFetchError as exc:
            error = exc
        except (TimeoutError, httpx.TimeoutException):
            error = SourceFetchError("TIMEOUT", "Provider read timed out", retryable=True)
        except httpx.DecodingError:
            error = SourceFetchError("CONTENT_REJECTED", "Undecodable content encoding")
        except httpx.TransportError:
            # Includes truncated bodies: a partial fetch is never returned as content.
            error = SourceFetchError(
                "UNAVAILABLE", "Transport failure or partial body", retryable=True
            )
        if not error.retryable or attempt == policy.max_attempts:
            raise error
        backoff = min(policy.backoff_cap_seconds, policy.backoff_base_seconds * 2 ** (attempt - 1))
        delay = error.retry_after_seconds
        delay = backoff * (0.5 + rng.random() / 2) if delay is None else delay
        if loop.time() + delay >= deadline:
            raise error
        await sleep(delay)
    raise AssertionError("unreachable")
