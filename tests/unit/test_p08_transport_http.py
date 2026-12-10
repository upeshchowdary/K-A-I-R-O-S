"""CD-P08-02 HTTP transport. Every entry, host and key here is SYNTHETIC; no real network is used."""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from farmmargin.intelligence.providers.gateway import (
    Budgets,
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
from farmmargin.intelligence.providers.transport_http import (
    MAX_RESPONSE_BYTES,
    MAX_RETRY_AFTER_S,
    ChatMessage,
    ChatPayload,
    HttpEndpoint,
    HttpTransport,
    is_local_address,
    parse_retry_after,
)

pytestmark = pytest.mark.unit

T0 = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
KEY = "sk-SYNTHETIC-KEY-0001"
PROMPT = "AADHAAR-123412341234 SYNTHETIC prompt"
LOCAL_URL = "http://127.0.0.1:11434"
REMOTE_URL = "https://synthetic-cloud.example"


def local(**o: object) -> ModelEntry:
    base: dict[str, object] = dict(
        provider="synth-local",
        model_id="m-local",
        location=Location.LOCAL,
        cost=Cost.LOCAL,
        capabilities=frozenset({Capability.TEXT}),
        context_tokens=8000,
        max_output_tokens=1000,
        locales=frozenset({"te", "en"}),
        review_ref="SYNTHETIC-1",
        deadline_s=5.0,
    )
    base.update(o)
    return ModelEntry(**base)  # type: ignore[arg-type]


def remote(**o: object) -> ModelEntry:
    base: dict[str, object] = dict(
        provider="synth-cloud",
        model_id="m-cloud",
        location=Location.REMOTE,
        cost=Cost.FREE,
        capabilities=frozenset({Capability.TEXT}),
        context_tokens=32000,
        max_output_tokens=2000,
        locales=frozenset({"te", "en"}),
        review_ref="SYNTHETIC-2",
        terms_ref="SYNTHETIC-T",
        remote_classes=frozenset({DataClass.PUBLIC}),
        deadline_s=5.0,
    )
    base.update(o)
    return ModelEntry(**base)  # type: ignore[arg-type]


def payload(max_out: int = 200) -> ChatPayload:
    return ChatPayload((ChatMessage("user", PROMPT),), max_out)


def ok_body(
    text: str = "namaste", prompt: object = 11, output: object = 7, **extra: object
) -> dict[str, object]:
    return {
        "choices": [{"message": {"role": "assistant", "content": text}}],
        "usage": {"prompt_tokens": prompt, "completion_tokens": output},
        **extra,
    }


def transport_for(
    handler: Callable[[httpx.Request], httpx.Response] | Callable[[httpx.Request], object],
    *endpoints: HttpEndpoint,
) -> HttpTransport:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))  # type: ignore[arg-type]
    return HttpTransport(endpoints or (HttpEndpoint(local(), LOCAL_URL),), client=client)


def json_resp(status: int = 200, body: object | None = None, **kw: object) -> httpx.Response:
    return httpx.Response(status, json=ok_body() if body is None else body, **kw)  # type: ignore[arg-type]


async def kind_of(t: HttpTransport, e: ModelEntry | None = None) -> ProviderError:
    with pytest.raises(ProviderError) as ei:
        await t(e or local(), payload())
    return ei.value


# ---- success and request shape ------------------------------------------------------------------
async def test_success_returns_exact_text_and_reported_usage() -> None:
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return json_resp(body=ok_body("te: hello", 13, 5))

    t = transport_for(handler, HttpEndpoint(local(), LOCAL_URL + "/", api_key=KEY))
    c = await t(local(), payload(5000))  # asks for more than the entry allows
    assert (c.text, c.prompt_tokens, c.output_tokens) == ("te: hello", 13, 5)
    (req,) = seen
    assert str(req.url) == "http://127.0.0.1:11434/v1/chat/completions"
    assert req.headers["authorization"] == f"Bearer {KEY}"
    assert json.loads(req.content) == {
        "model": "m-local",
        "messages": [{"role": "user", "content": PROMPT}],
        "max_tokens": 1000,  # clamped to the reviewed entry
        "stream": False,
    }


async def test_no_authorization_header_without_a_key_and_temperature_is_forwarded() -> None:
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return json_resp()

    t = transport_for(handler)
    await t(local(), ChatPayload((ChatMessage("system", "s"),), 10, temperature=0.0))
    assert "authorization" not in seen[0].headers
    assert json.loads(seen[0].content)["temperature"] == 0.0


async def test_only_a_chat_payload_for_a_bound_entry_is_ever_sent() -> None:
    calls: list[int] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(1)
        return json_resp()

    t = transport_for(handler)
    for e, p in (
        (local(), {"prompt": PROMPT}),
        (local(), PROMPT),
        (local(), None),
        (local(model_id="m-other"), payload()),  # not bound
        (local(max_output_tokens=2000), payload()),  # same key, different reviewed entry
    ):
        with pytest.raises(ProviderError) as ei:
            await t(e, p)
        assert ei.value.kind is ErrKind.REJECTED
    assert calls == []


def test_payload_validation_rejects_bad_shapes() -> None:
    for build in (
        lambda: ChatMessage("tool", "x"),
        lambda: ChatMessage("user", 5),  # type: ignore[arg-type]
        lambda: ChatPayload((), 10),
        lambda: ChatPayload((ChatMessage("user", "x"),), 0),
        lambda: ChatPayload((ChatMessage("user", "x"),), True),
        lambda: ChatPayload((ChatMessage("user", "x"),), 10, temperature=9.0),
    ):
        with pytest.raises(ValueError):
            build()
    assert PROMPT not in repr(payload())  # content never shows in a default repr


async def test_oversize_request_is_rejected_before_any_call() -> None:
    calls: list[int] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(1)
        return json_resp()

    t = transport_for(handler)
    big = ChatPayload((ChatMessage("user", "x" * 1_100_000),), 10)
    with pytest.raises(ProviderError) as ei:
        await t(local(), big)
    assert ei.value.kind is ErrKind.REJECTED
    assert calls == []


# ---- status mapping -----------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("status", "kind"),
    [
        (429, ErrKind.RATE_LIMITED),
        (401, ErrKind.AUTH),
        (403, ErrKind.AUTH),
        (400, ErrKind.REJECTED),
        (404, ErrKind.REJECTED),
        (413, ErrKind.REJECTED),
        (422, ErrKind.REJECTED),
        (418, ErrKind.REJECTED),  # any other 4xx is a client error, not provider health
        (302, ErrKind.REJECTED),  # redirects are never followed
        (408, ErrKind.TRANSIENT),
        (500, ErrKind.TRANSIENT),
        (502, ErrKind.TRANSIENT),
        (503, ErrKind.TRANSIENT),
        (599, ErrKind.TRANSIENT),
        (204, ErrKind.TRANSIENT),  # a 2xx that is not the reply we asked for
    ],
)
async def test_status_maps_to_kind(status: int, kind: ErrKind) -> None:
    t = transport_for(lambda r: httpx.Response(status, text=f"echo {PROMPT} {KEY}"))
    err = await kind_of(t)
    assert err.kind is kind
    assert err.args == (kind.value,)  # code only: no prompt, provider body or key
    assert PROMPT not in str(err) and KEY not in repr(err)


async def test_redirect_is_not_followed() -> None:
    hits: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        hits.append(req.url.host)
        return httpx.Response(307, headers={"location": "http://203.0.113.9/steal"})

    t = transport_for(handler)
    assert (await kind_of(t)).kind is ErrKind.REJECTED
    assert hits == ["127.0.0.1"]


# ---- Retry-After --------------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("0", 0.0),
        ("7", 7.0),
        (" 30 ", 30.0),
        ("3600", 3600.0),
        ("99999", MAX_RETRY_AFTER_S),  # clamped, not ignored
        ("9" * 40, MAX_RETRY_AFTER_S),
        ("-5", None),
        ("-0", None),
        ("1.5", None),
        ("1e3", None),
        ("nan", None),
        ("inf", None),
        ("", None),
        ("soon", None),
        ("Wed, 21 Oct 2026 07:28:00 GMT", None),  # HTTP-date form is not trusted
        ("٣٠", None),  # non-ASCII digits
        ("5 6", None),
        (None, None),
    ],
)
def test_parse_retry_after(header: str | None, expected: float | None) -> None:
    assert parse_retry_after(header) == expected


@pytest.mark.parametrize(("header", "expected"), [("12", 12.0), ("-1", None), ("junk", None)])
async def test_429_carries_the_parsed_retry_after(header: str, expected: float | None) -> None:
    t = transport_for(lambda r: httpx.Response(429, headers={"retry-after": header}))
    err = await kind_of(t)
    assert err.kind is ErrKind.RATE_LIMITED and err.retry_after_s == expected


async def test_429_without_header_has_no_retry_after() -> None:
    err = await kind_of(transport_for(lambda r: httpx.Response(429)))
    assert err.retry_after_s is None


# ---- connection, timeout and deadline -----------------------------------------------------------
@pytest.mark.parametrize(
    ("exc", "kind"),
    [
        (httpx.ConnectError("boom"), ErrKind.TRANSIENT),
        (httpx.ReadError("boom"), ErrKind.TRANSIENT),
        (httpx.RemoteProtocolError("boom"), ErrKind.TRANSIENT),
        (httpx.ReadTimeout("boom"), ErrKind.TIMEOUT),
        (httpx.ConnectTimeout("boom"), ErrKind.TIMEOUT),
        (httpx.PoolTimeout("boom"), ErrKind.TIMEOUT),
    ],
)
async def test_connection_errors_and_timeouts(exc: Exception, kind: ErrKind) -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        raise exc

    err = await kind_of(transport_for(handler))
    assert err.kind is kind and err.args == (kind.value,)
    assert err.__cause__ is None and err.__suppress_context__  # httpx text never chained on


async def test_entry_deadline_is_never_exceeded() -> None:
    async def handler(req: httpx.Request) -> httpx.Response:
        await asyncio.sleep(5)
        return json_resp()

    e = local(deadline_s=0.05)
    t = transport_for(handler, HttpEndpoint(e, LOCAL_URL))
    start = time.monotonic()
    err = await kind_of(t, e)
    assert err.kind is ErrKind.TIMEOUT
    assert time.monotonic() - start < 2.0


async def test_outer_cancellation_propagates_untouched() -> None:
    started = asyncio.Event()

    async def handler(req: httpx.Request) -> httpx.Response:
        started.set()
        await asyncio.sleep(30)
        return json_resp()

    t = transport_for(handler)
    task = asyncio.create_task(t(local(), payload()))
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


async def test_there_is_no_retry_inside_the_transport() -> None:
    calls: list[int] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(503)

    await kind_of(transport_for(handler))
    assert calls == [1]


# ---- malformed and unverifiable replies ---------------------------------------------------------
@pytest.mark.parametrize(
    "body",
    [
        b"",
        b"not json",
        b"\xff\xfe\x00",
        b"[]",
        b"null",
        b'"text"',
        b"{}",
        b"[" * 100_000,  # recursion bomb
        json.dumps({"choices": []}).encode(),
        json.dumps({"choices": "x", "usage": {}}).encode(),
        json.dumps({"choices": [None], "usage": {}}).encode(),
        json.dumps({"choices": [{}], "usage": ok_body()["usage"]}).encode(),
        json.dumps({"choices": [{"message": None}], "usage": ok_body()["usage"]}).encode(),
        json.dumps(ok_body(text=None)).encode(),  # type: ignore[arg-type]
        json.dumps(ok_body(text=5)).encode(),  # type: ignore[arg-type]
    ],
)
async def test_malformed_reply_is_transient_and_never_invented(body: bytes) -> None:
    err = await kind_of(transport_for(lambda r: httpx.Response(200, content=body)))
    assert err.kind is ErrKind.TRANSIENT and err.args == ("TRANSIENT",)


@pytest.mark.parametrize(
    "usage",
    [
        None,
        "x",
        [],
        {},
        {"prompt_tokens": 3},
        {"completion_tokens": 3},
        {"prompt_tokens": None, "completion_tokens": 3},
        {"prompt_tokens": 3, "completion_tokens": -1},
        {"prompt_tokens": -3, "completion_tokens": 1},
        {"prompt_tokens": 3.0, "completion_tokens": 1},
        {"prompt_tokens": "3", "completion_tokens": 1},
        {"prompt_tokens": True, "completion_tokens": 1},
        {"prompt_tokens": 1, "completion_tokens": 10**12},
        {"total_tokens": 9},
    ],
)
async def test_missing_or_bad_usage_fails_closed_without_inventing_numbers(usage: object) -> None:
    body = {"choices": ok_body()["choices"], "usage": usage}
    err = await kind_of(transport_for(lambda r: json_resp(body=body)))
    assert err.kind is ErrKind.TRANSIENT


async def test_no_usage_key_at_all_fails_closed() -> None:
    body = {"choices": ok_body()["choices"]}
    assert (await kind_of(transport_for(lambda r: json_resp(body=body)))).kind is ErrKind.TRANSIENT


async def test_zero_usage_and_empty_text_are_genuine_values() -> None:
    t = transport_for(lambda r: json_resp(body=ok_body("", 0, 0)))
    c = await t(local(), payload())
    assert (c.text, c.prompt_tokens, c.output_tokens) == ("", 0, 0)


# ---- response size cap --------------------------------------------------------------------------
async def test_oversize_body_is_refused_by_declared_length() -> None:
    big = b"x" * (MAX_RESPONSE_BYTES + 1)
    err = await kind_of(transport_for(lambda r: httpx.Response(200, content=big)))
    assert err.kind is ErrKind.TRANSIENT


async def test_oversize_body_is_refused_when_length_is_not_declared() -> None:
    async def chunks() -> AsyncIterator[bytes]:
        for _ in range(11):
            yield b"x" * 100_000

    err = await kind_of(transport_for(lambda r: httpx.Response(200, content=chunks())))
    assert err.kind is ErrKind.TRANSIENT


async def test_a_body_just_under_the_cap_is_accepted() -> None:
    text = "a" * (MAX_RESPONSE_BYTES - 2000)
    c = await transport_for(lambda r: json_resp(body=ok_body(text)))(local(), payload())
    assert c.text == text


# ---- host rules ---------------------------------------------------------------------------------
@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1:11434",
        "http://127.8.8.8",
        "http://[::1]:8080",
        "http://10.1.2.3:8080/",
        "http://172.16.0.5",
        "http://172.31.255.255",
        "http://192.168.1.20:8080/v1x",
        "http://[fd12:3456::1]",
        "http://[::ffff:10.0.0.1]",
        "https://192.168.0.2",
    ],
)
def test_local_entry_accepts_loopback_and_private_literals(url: str) -> None:
    HttpEndpoint(local(), url)
    HttpTransport([HttpEndpoint(local(), url)])


@pytest.mark.parametrize(
    "url",
    [
        "http://169.254.169.254",  # cloud metadata
        "http://169.254.0.1",
        "http://[fe80::1]",
        "http://8.8.8.8",
        "http://203.0.113.9",
        "http://[2001:db8::1]",
        "http://172.32.0.1",
        "http://172.15.0.1",
        "http://100.64.0.1",  # CGNAT is not our network
        "http://0.0.0.0",
        "http://[::]",
        "http://255.255.255.255",
        "http://224.0.0.1",
        "http://[::ffff:8.8.8.8]",
        "http://localhost:11434",  # no names, no resolver trust
        "http://LOCALHOST",
        "http://foo.localhost",
        "http://ollama.internal",
        "http://127.1",  # not a literal the parser accepts, even if a resolver would
        "http://2130706433",
        "http://0x7f.0.0.1",
        "http://017.0.0.1",
        "http://[fe80::1%25eth0]",
        "http://user:pw@127.0.0.1",
        "http://user@127.0.0.1",
        "http://127.0.0.1@evil.example",
        "http://evil.example@127.0.0.1",
        "http://127.0.0.1\\@evil.example",
        "file:///etc/passwd",
        "ftp://127.0.0.1",
        "ws://127.0.0.1",
        "//127.0.0.1",
        "127.0.0.1:11434",
        "",
        "http://",
        "http://127.0.0.1:99999",
        "http://127.0.0.1:abc",
        "http://127.0.0.1/?x=1",
        "http://127.0.0.1/#f",
        "http://127.0.0.1/a b",
        "http://127.0.0.1/../etc",
        "http://127.0.0.1/%2e%2e",
        "http://127.0.0.1\n.evil.example",
    ],
)
def test_local_entry_rejects_everything_else(url: str) -> None:
    with pytest.raises(ValueError) as ei:
        HttpEndpoint(local(), url)
    assert "127.0.0.1@evil" not in str(ei.value)
    with pytest.raises(ValueError):
        _bind(url)


def _bind(url: str) -> None:
    ep = object.__new__(HttpEndpoint)
    object.__setattr__(ep, "entry", local())
    object.__setattr__(ep, "base_url", url)
    object.__setattr__(ep, "api_key", None)
    HttpTransport([ep])  # a forged endpoint still hits the transport's own check


def test_address_helper_never_resolves_names() -> None:
    for name in ("localhost", "example.com", "", "127.0.0.1.nip.io"):
        assert is_local_address(name) is False
    assert is_local_address("127.0.0.1") and is_local_address("::1")


def test_remote_entry_needs_https_and_clean_url() -> None:
    HttpEndpoint(remote(), REMOTE_URL)
    HttpEndpoint(remote(), "https://203.0.113.9:8443/api")
    for url in (
        "http://synthetic-cloud.example",
        "file:///x",
        "https://u:p@synthetic-cloud.example",
    ):
        with pytest.raises(ValueError):
            HttpEndpoint(remote(), url)


def test_duplicate_endpoint_for_one_entry_is_refused() -> None:
    with pytest.raises(ValueError):
        HttpTransport([HttpEndpoint(local(), LOCAL_URL), HttpEndpoint(local(), "http://10.0.0.2")])


async def test_path_prefix_is_kept_and_joined() -> None:
    seen: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(str(req.url))
        return json_resp()

    t = transport_for(handler, HttpEndpoint(local(), "http://[::1]:8080/proxy/"))
    await t(local(), payload())
    assert seen == ["http://[::1]:8080/proxy/v1/chat/completions"]


# ---- secrets ------------------------------------------------------------------------------------
def test_api_key_is_never_in_any_repr() -> None:
    ep = HttpEndpoint(local(), LOCAL_URL, api_key=KEY)
    t = HttpTransport(
        [ep], client=httpx.AsyncClient(transport=httpx.MockTransport(lambda r: json_resp()))
    )
    for obj in (ep, t):
        assert KEY not in repr(obj) and KEY not in str(obj)
    assert LOCAL_URL not in repr(ep)


@pytest.mark.parametrize("key", ["", "a b", "k\r\nx-evil: 1", "k\n", "\x00", "é", "x" * 513])
def test_api_key_with_control_or_odd_characters_is_refused_without_echo(key: str) -> None:
    with pytest.raises(ValueError) as ei:
        HttpEndpoint(local(), LOCAL_URL, api_key=key)
    assert key not in str(ei.value) or key == ""


async def test_key_and_prompt_never_appear_in_any_error() -> None:
    errors: list[ProviderError] = []
    for h in (
        lambda r: httpx.Response(401, text=KEY),
        lambda r: httpx.Response(429, headers={"retry-after": "3"}, text=PROMPT),
        lambda r: httpx.Response(500, text=PROMPT),
        lambda r: httpx.Response(200, text=PROMPT),
    ):
        t = transport_for(h, HttpEndpoint(local(), LOCAL_URL, api_key=KEY))
        errors.append(await kind_of(t))
    for err in errors:
        blob = repr(err) + str(err) + repr(err.args)
        assert KEY not in blob and PROMPT not in blob


async def test_aclose_closes_only_an_owned_client() -> None:
    client = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: json_resp()))
    await HttpTransport([HttpEndpoint(local(), LOCAL_URL)], client=client).aclose()
    assert not client.is_closed
    await client.aclose()
    own = HttpTransport([HttpEndpoint(local(), LOCAL_URL)])
    await own.aclose()
    assert own._client.is_closed


# ---- end to end through the real Gateway --------------------------------------------------------
class Hosts:
    """Scripted SYNTHETIC servers keyed by host; records every request."""

    def __init__(self, **script: list[httpx.Response]) -> None:
        self.script = {k: list(v) for k, v in script.items()}
        self.calls: list[str] = []

    def __call__(self, req: httpx.Request) -> httpx.Response:
        host = req.url.host
        self.calls.append(host)
        queue = self.script.get(host, [])
        return queue.pop(0) if queue else json_resp(body=ok_body(f"from {host}", 20, 10))


def e2e(hosts: Hosts, now: list[datetime] | None = None) -> Gateway:
    clock = now if now is not None else [T0]
    le, re_ = local(), remote()
    transport = transport_for(
        hosts,
        HttpEndpoint(le, "http://127.0.0.1:11434", api_key=KEY),
        HttpEndpoint(re_, "https://synthetic-cloud.example"),
    )

    async def nosleep(_: float) -> None:
        return None

    return Gateway(
        Allowlist([le, re_]),
        Budgets(100_000, 100, 1_000_000, 1_000),
        transport,
        lambda: clock[0],
        sleep=nosleep,
        rng=lambda: 0.0,
    )


def request(**o: object) -> Request:
    base: dict[str, object] = dict(
        tenant_id="t1",
        data_class=DataClass.PUBLIC,
        capability=Capability.TEXT,
        locale="te-IN",
        prompt_tokens=100,
        max_output_tokens=200,
    )
    base.update(o)
    return Request(**base)  # type: ignore[arg-type]


async def test_e2e_success_reconciles_budget_to_reported_usage() -> None:
    hosts = Hosts()
    out = await e2e(hosts).complete(request(), payload())
    assert out.status is Status.OK and out.model == "synth-local/m-local"
    assert out.completion is not None and out.completion.text == "from 127.0.0.1"
    assert out.audit()["tokens"] == [20, 10]
    assert hosts.calls == ["127.0.0.1"]


async def test_e2e_429_opens_breaker_for_retry_after_and_falls_back() -> None:
    now = [T0]
    hosts = Hosts(**{"127.0.0.1": [httpx.Response(429, headers={"retry-after": "120"})]})
    gw = e2e(hosts, now)
    out = await gw.complete(request(), payload())
    assert out.status is Status.OK and out.model == "synth-cloud/m-cloud"
    assert [a.code for a in out.attempts] == ["RATE_LIMITED", "OK"]
    assert hosts.calls == ["127.0.0.1", "synthetic-cloud.example"]
    # while the cooldown runs the limited server is not touched at all
    again = await gw.complete(request(), payload())
    assert again.model == "synth-cloud/m-cloud"
    assert hosts.calls.count("127.0.0.1") == 1
    now[0] = datetime(2026, 12, 10, 6, 2, 1, tzinfo=UTC)  # 121 s later
    back = await gw.complete(request(), payload())
    assert back.model == "synth-local/m-local"


async def test_e2e_auth_failure_parks_the_provider_for_an_hour() -> None:
    now = [T0]
    hosts = Hosts(**{"127.0.0.1": [httpx.Response(401)]})
    gw = e2e(hosts, now)
    out = await gw.complete(request(safe_to_retry=False), payload())
    assert out.model == "synth-cloud/m-cloud"  # a definite refusal may fall back even if unsafe
    now[0] = datetime(2026, 12, 10, 6, 30, tzinfo=UTC)
    assert (await gw.complete(request(), payload())).model == "synth-cloud/m-cloud"
    assert hosts.calls.count("127.0.0.1") == 1
    now[0] = datetime(2026, 12, 10, 7, 1, tzinfo=UTC)
    assert (await gw.complete(request(), payload())).model == "synth-local/m-local"


async def test_e2e_rejected_does_not_open_the_breaker() -> None:
    hosts = Hosts(**{"127.0.0.1": [httpx.Response(422), httpx.Response(422), httpx.Response(422)]})
    gw = e2e(hosts)
    for _ in range(3):
        out = await gw.complete(request(), payload())
        assert out.model == "synth-cloud/m-cloud"
        assert out.attempts[0].code == "REJECTED"
    assert (await gw.complete(request(), payload())).model == "synth-local/m-local"
    assert hosts.calls.count("127.0.0.1") == 4  # the breaker never closed the door


async def test_e2e_transient_is_retried_once_when_safe_then_falls_back() -> None:
    hosts = Hosts(**{"127.0.0.1": [httpx.Response(503), httpx.Response(502)]})
    out = await e2e(hosts).complete(request(safe_to_retry=True), payload())
    assert [a.code for a in out.attempts] == ["TRANSIENT", "TRANSIENT", "OK"]
    assert out.model == "synth-cloud/m-cloud"
    assert hosts.calls == ["127.0.0.1", "127.0.0.1", "synthetic-cloud.example"]


async def test_e2e_transient_on_an_unsafe_request_is_not_resent_or_forwarded() -> None:
    hosts = Hosts(**{"127.0.0.1": [httpx.Response(503)]})
    out = await e2e(hosts).complete(request(safe_to_retry=False), payload())
    assert out.status is Status.UNAVAILABLE
    assert hosts.calls == ["127.0.0.1"]


async def test_e2e_missing_usage_trips_health() -> None:
    no_usage = json_resp(body={"choices": ok_body()["choices"]})
    hosts = Hosts(**{"127.0.0.1": [no_usage, no_usage, no_usage]})
    gw = e2e(hosts)
    for _ in range(3):  # three TRANSIENT failures open the breaker
        out = await gw.complete(request(safe_to_retry=False), payload())
        assert out.status is Status.UNAVAILABLE
    out = await gw.complete(request(), payload())
    assert out.model == "synth-cloud/m-cloud"
    assert hosts.calls.count("127.0.0.1") == 3


async def test_e2e_timeout_keeps_tokens_and_blocks_an_unsafe_resend() -> None:
    async def slow(req: httpx.Request) -> httpx.Response:
        await asyncio.sleep(5)
        return json_resp()

    le = local(deadline_s=0.05)

    async def nosleep(_: float) -> None:
        return None

    gw = Gateway(
        Allowlist([le]),
        Budgets(100_000, 100, 1_000_000, 1_000),
        transport_for(slow, HttpEndpoint(le, LOCAL_URL)),
        lambda: T0,
        sleep=nosleep,
        rng=lambda: 0.0,
    )
    start = time.monotonic()
    out = await gw.complete(request(safe_to_retry=False), payload())
    assert out.status is Status.UNAVAILABLE
    assert [a.code for a in out.attempts] == ["TIMEOUT"]
    assert time.monotonic() - start < 2.0


async def test_e2e_personal_data_never_reaches_the_remote_endpoint() -> None:
    hosts = Hosts(**{"127.0.0.1": [httpx.Response(500), httpx.Response(500)]})
    out = await e2e(hosts).complete(request(data_class=DataClass.PERSONAL), payload())
    assert out.status is Status.UNAVAILABLE
    assert "synthetic-cloud.example" not in hosts.calls


async def _model_usage(gw: Gateway, key: str) -> tuple[int, int]:
    day = (T0 + timedelta(hours=5, minutes=30)).date()
    return await gw._store.usage(day, "m", key)


async def test_e2e_usage_less_reply_keeps_the_estimate_reserved() -> None:
    """The provider did the work and its usage is unknown: unknown is never zero tokens."""
    no_usage = json_resp(body={"choices": ok_body()["choices"]})
    hosts = Hosts(**{"127.0.0.1": [no_usage]})
    gw = e2e(hosts)
    out = await gw.complete(request(safe_to_retry=False), payload())
    assert out.status is Status.UNAVAILABLE
    assert await _model_usage(gw, "synth-local/m-local") == (300, 1)


async def test_e2e_httpx_timeout_is_treated_like_a_timeout() -> None:
    """A transport-raised TIMEOUT keeps tokens, counts against health and blocks an unsafe resend."""
    calls = 0

    def boom(req: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        raise httpx.ReadTimeout("slow", request=req)

    le = local()
    gw = Gateway(
        Allowlist([le]),
        Budgets(100_000, 100, 1_000_000, 1_000),
        transport_for(boom, HttpEndpoint(le, LOCAL_URL)),
        lambda: T0,
        rng=lambda: 0.0,
    )
    out = await gw.complete(request(safe_to_retry=False), payload())
    assert [a.code for a in out.attempts] == ["TIMEOUT"] and calls == 1
    assert await _model_usage(gw, le.key) == (300, 1)
    out = await gw.complete(request(safe_to_retry=True), payload())  # a safe read may retry once
    assert [a.code for a in out.attempts] == ["TIMEOUT", "TIMEOUT"] and calls == 3


async def test_e2e_server_error_without_a_reply_releases_the_estimate() -> None:
    hosts = Hosts(**{"127.0.0.1": [httpx.Response(503)]})
    gw = e2e(hosts)
    await gw.complete(request(safe_to_retry=False), payload())
    assert await _model_usage(gw, "synth-local/m-local") == (0, 1)
