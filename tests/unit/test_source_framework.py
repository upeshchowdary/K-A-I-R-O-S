"""CD-P03-01 common source framework: manifests, batch gates, safe fetch, raw store, CSV."""

import asyncio
import hashlib
from collections.abc import Callable, Mapping
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from tests.source_fixtures import HOST, T0, manifest, normalize

from farmmargin.core.clock import FixedClock
from farmmargin.domain.sources.batch import (
    AliasEntry,
    AliasMap,
    CanonicalRecord,
    ParsedTable,
    PartitionKey,
    RawPayload,
    RowError,
    SourceFetchError,
    evaluate_batch,
    freshness,
)
from farmmargin.domain.sources.manifest import SourceManifest, load_manifest
from farmmargin.infrastructure.providers.http import (
    FetchPolicy,
    FetchRequest,
    Validators,
    build_client,
    fetch,
)
from farmmargin.infrastructure.providers.raw_store import RawStore
from farmmargin.infrastructure.providers.tabular import parse_csv

pytestmark = pytest.mark.unit


def table(
    *rows: tuple[str, ...], cols: tuple[str, ...] = ("market", "date", "modal", "arrivals")
) -> ParsedTable:
    return ParsedTable(columns=cols, rows=rows)


# --- manifests -------------------------------------------------------------------------------


def test_manifest_status_rules() -> None:
    assert manifest().runnable(allow_synthetic=True)
    assert not manifest().runnable(allow_synthetic=False)
    for bad in (
        dict(status="ENABLED"),  # unverified, reserved host
        dict(status="ENABLED", last_verified_at=T0),  # reserved host still forbidden
        dict(status="BLOCKED_EXTERNAL"),  # needs a recorded blocker
        dict(egress_hosts=("data.gov.in",)),  # synthetic fixtures cannot name live hosts
        dict(natural_key=("arrivals",)),  # optional field cannot be a key
        dict(max_rejected_fraction=0.5),  # floats forbidden
        dict(source_id="../etc"),
    ):
        with pytest.raises(ValueError):
            manifest(**bad)
    live = manifest(status="ENABLED", last_verified_at=T0, egress_hosts=("api.data.gov.in",))
    assert live.runnable(allow_synthetic=False)
    blocked = manifest(status="BLOCKED_EXTERNAL", blockers=("BLK-006 no key",))
    assert not blocked.runnable(allow_synthetic=True)


def test_manifest_yaml_loader(tmp_path: Path) -> None:
    path = tmp_path / "synthetic_market.yaml"
    path.write_text(
        """schema_version: "1"
source_id: synthetic_market
title: t
authority: a
status: BLOCKED_EXTERNAL
blockers: [no access]
owner: o
license_ref: l
redistribution: UNKNOWN
permitted_purposes: [tests]
egress_hosts: []
media_types: [text/csv]
max_bytes: 10
fields: [{name: k, kind: text, required: true}]
natural_key: [k]
refresh: daily
max_rejected_fraction: "0"
allows_future_effective: false
last_verified_at: null
""",
        encoding="utf-8",
    )
    assert load_manifest(path).status == "BLOCKED_EXTERNAL"
    path.write_text(path.read_text().replace('"0"', "0.1"), encoding="utf-8")
    with pytest.raises(ValueError):
        load_manifest(path)
    other = tmp_path / "other_source.yaml"
    other.write_text(path.read_text().replace("0.1", '"0"'), encoding="utf-8")
    with pytest.raises(ValueError, match="match file name"):
        load_manifest(other)


def test_partition_key_rejects_traversal() -> None:
    assert PartitionKey(
        source_id="synthetic_market", partition="2026-12-05", requested_version="v1"
    ).run_key == ("synthetic_market/2026-12-05/v1")
    for bad in ("../x", "a/b", "", ".hidden"):
        with pytest.raises(ValueError):
            PartitionKey(source_id="synthetic_market", partition=bad, requested_version="v1")


# --- batch gates -----------------------------------------------------------------------------


def test_publishable_batch_keeps_missing_as_missing() -> None:
    plan = evaluate_batch(
        manifest(),
        table(("A", "2026-12-05", "2500", ""), ("B", "2026-12-05", "2400", "3")),
        normalize,
        T0,
    )
    assert plan.status == "PUBLISHABLE" and len(plan.records) == 2
    a = plan.records[0]
    assert dict(a.values)["arrivals_t"] is None and a.missing == (("arrivals_t", "NOT_REPORTED"),)
    assert dict(a.values)["modal_inr_per_kg"] == "25"
    assert plan.missing_by_field == (("arrivals_t", 1),)


def test_schema_drift_quarantines_whole_partition() -> None:
    for cols in (("market", "date", "modal"), ("market", "date", "modal", "arrivals", "grade"),
                 ("market", "market", "modal", "arrivals")):  # fmt: skip
        plan = evaluate_batch(manifest(), table(cols=cols), normalize, T0)
        assert plan.status == "QUARANTINED" and plan.reason == "SCHEMA_DRIFT" and not plan.records


def test_row_rejections_and_threshold() -> None:
    rows = (
        ("A", "2026-12-05", "2500", ""),
        ("B", "2026-12-05", "", ""),  # required blank
        ("C", "2026-12-05", "abc", ""),  # invalid
        ("D", "2026-12-05", "-1", ""),  # typed RowError
        ("E", "2026-12-05"),  # malformed width
    )
    plan = evaluate_batch(manifest(max_rejected_fraction="0.8"), table(*rows), normalize, T0)
    reasons = [r.reason for r in plan.rejections]
    assert reasons == ["MISSING_REQUIRED", "INVALID_VALUE", "INVALID_VALUE", "MALFORMED"]
    assert plan.status == "PUBLISHABLE" and len(plan.records) == 1
    strict = evaluate_batch(manifest(max_rejected_fraction="0.5"), table(*rows), normalize, T0)
    assert (
        strict.status == "QUARANTINED"
        and strict.reason == "REJECT_THRESHOLD"
        and not strict.records
    )


def test_duplicates_and_conflicts() -> None:
    rows = (
        ("A", "2026-12-05", "2500", "1"),
        ("A", "2026-12-05", "2500", "1"),  # identical duplicate
        ("B", "2026-12-05", "2400", "1"),
        ("B", "2026-12-05", "2450", "1"),  # conflicting values for the same natural key
        ("C", "2026-12-05", "2400", "1"),
    )
    plan = evaluate_batch(manifest(), table(*rows), normalize, T0)
    assert plan.duplicates == 1 and plan.conflicts == 1
    assert [r.natural_key for r in plan.records] == [("A", "2026-12-05"), ("C", "2026-12-05")]
    assert {r.reason for r in plan.rejections} == {"CONFLICTING_DUPLICATE"}


def test_future_effective_and_availability_rejected() -> None:
    plan = evaluate_batch(
        manifest(max_rejected_fraction="1"), table(("A", "2026-12-07", "1", "")), normalize, T0
    )
    assert plan.status == "QUARANTINED" and plan.rejections[0].reason == "FUTURE_EFFECTIVE"

    def published_later(cells: Mapping[str, str | None], row: int) -> CanonicalRecord:
        return normalize(cells, row).model_copy(
            update={"source_published_at": T0 + timedelta(hours=1)}
        )

    plan = evaluate_batch(
        manifest(max_rejected_fraction="1"),
        table(("A", "2026-12-05", "1", "")),
        published_later,
        T0,
    )
    assert plan.rejections[0].reason == "FUTURE_AVAILABILITY"


def test_empty_batch_is_no_data_not_zero() -> None:
    plan = evaluate_batch(manifest(), table(), normalize, T0)
    assert plan.status == "NO_DATA" and plan.records == () and plan.latest_effective_at is None


def test_record_requires_reason_for_missing() -> None:
    with pytest.raises(ValueError):
        CanonicalRecord(natural_key=("A",), values=(("x", None),), effective_at=T0)
    with pytest.raises(ValueError):
        CanonicalRecord(natural_key=("A",), values=(("b", "1"), ("a", "1")), effective_at=T0)


def test_freshness() -> None:
    assert freshness(None, T0, 10) == "UNKNOWN"
    assert freshness(T0, T0, None) == "UNKNOWN"
    assert freshness(T0 - timedelta(days=3), T0, 172800) == "STALE"
    assert freshness(T0 - timedelta(days=1), T0, 172800) == "FRESH"


def test_alias_map_never_guesses() -> None:
    aliases = AliasMap(
        [
            AliasEntry(kind="market", alias="Guntur", canonical_id="mkt-1", reviewed_by="r"),
            AliasEntry(kind="market", alias="Tenali", canonical_id="mkt-2", reviewed_by="r"),
            AliasEntry(kind="market", alias="Tenali", canonical_id="mkt-3", reviewed_by="r"),
        ]
    )
    assert aliases.resolve("market", "  GUNTUR ") == "mkt-1"
    for raw, reason in (("Tenali", "AMBIGUOUS_ALIAS"), ("Ongole", "UNMAPPED_ALIAS")):
        with pytest.raises(RowError) as err:
            aliases.resolve("market", raw)
        assert err.value.reason == reason


# --- fetcher (MockTransport: no network) --------------------------------------------------------


def run_fetch(
    handler: Callable[[httpx.Request], httpx.Response],
    *,
    m: SourceManifest | None = None,
    url: str = f"https://{HOST}/prices.csv",
    previous: Validators | None = None,
    policy: FetchPolicy | None = None,
) -> tuple[RawPayload, list[float], list[httpx.Request]]:
    sleeps: list[float] = []
    seen: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    async def fake_sleep(delay: float) -> None:
        sleeps.append(delay)

    async def go() -> RawPayload:
        async with build_client(httpx.MockTransport(record)) as client:
            return await fetch(
                client, m or manifest(), FetchRequest(url=url), clock=FixedClock(T0),
                previous=previous, policy=policy, sleep=fake_sleep,
            )  # fmt: skip

    return asyncio.run(go()), sleeps, seen


def csv_response(
    body: bytes = b"market,date,modal,arrivals\nA,2026-12-05,2500,\n", **headers: str
) -> httpx.Response:
    return httpx.Response(
        200, content=body, headers={"Content-Type": "text/csv; charset=utf-8", **headers}
    )


def fetch_error(
    handler: Callable[[httpx.Request], httpx.Response], **kwargs: Any
) -> SourceFetchError:
    with pytest.raises(SourceFetchError) as err:
        run_fetch(handler, **kwargs)
    return err.value


def test_fetch_success_hash_and_validators() -> None:
    payload, _, seen = run_fetch(
        lambda r: csv_response(ETag='"v1"'), previous=Validators(last_modified="x")
    )
    assert payload.outcome == "CONTENT" and payload.etag == '"v1"'
    assert payload.sha256 == hashlib.sha256(payload.content).hexdigest()
    assert seen[0].headers["If-Modified-Since"] == "x"
    not_modified, _, _ = run_fetch(lambda r: httpx.Response(304), previous=Validators(etag='"v1"'))
    assert not_modified.outcome == "NOT_MODIFIED" and not_modified.etag == '"v1"'


@pytest.mark.parametrize(
    "url",
    [
        f"http://{HOST}/x",
        "https://evil.example.com/x",
        f"https://u:p@{HOST}/x",
        f"https://{HOST}:8443/x",
    ],
)
def test_egress_allowlist(url: str) -> None:
    err = fetch_error(lambda r: csv_response(), url=url)
    assert err.kind == "NOT_PERMITTED"


def test_auth_and_not_found_are_not_retried() -> None:
    for status, kind in ((401, "AUTH"), (403, "AUTH"), (404, "UNAVAILABLE"), (302, "UNAVAILABLE")):
        calls: list[int] = []

        def handler(r: httpx.Request, s: int = status, calls: list[int] = calls) -> httpx.Response:
            calls.append(1)
            return httpx.Response(s, headers={"Location": "https://elsewhere.example.com/"})

        assert fetch_error(handler).kind == kind and len(calls) == 1


def test_retry_after_honored_then_success() -> None:
    responses = iter(
        [httpx.Response(429, headers={"Retry-After": "7"}), httpx.Response(503), csv_response()]
    )
    payload, sleeps, _ = run_fetch(lambda r: next(responses))
    assert payload.outcome == "CONTENT" and sleeps[0] == 7.0 and 1.0 <= sleeps[1] <= 2.0


def test_retry_after_beyond_deadline_fails_fast() -> None:
    err = fetch_error(
        lambda r: httpx.Response(429, headers={"Retry-After": "3600"}),
        policy=FetchPolicy(total_deadline_seconds=30),
    )
    assert err.kind == "RATE_LIMITED"


def test_timeout_and_partial_body_exhaust_attempts() -> None:
    def timeout(r: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=r)

    def partial(r: httpx.Request) -> httpx.Response:
        raise httpx.RemoteProtocolError(
            "peer closed connection without sending complete message body"
        )

    assert fetch_error(timeout).kind == "TIMEOUT"
    assert fetch_error(partial).kind == "UNAVAILABLE"


@pytest.mark.parametrize(
    "response",
    [
        csv_response(body=b"x" * 5000),  # streamed body over bound
        httpx.Response(200, content=b"a,b\n", headers={"Content-Type": "application/json"}),
        httpx.Response(200, content=b"\xff\xfe\x00bin", headers={"Content-Type": "text/csv"}),
        httpx.Response(200, content=b"", headers={"Content-Type": "text/csv"}),
        httpx.Response(
            200, content=b"a", headers={"Content-Type": "text/csv", "Content-Length": "99999"}
        ),
    ],
)
def test_content_rejections(response: httpx.Response) -> None:
    assert fetch_error(lambda r: response).kind == "CONTENT_REJECTED"


def test_json_signature() -> None:
    m = manifest(media_types=("application/json",))
    ok, _, _ = run_fetch(
        lambda r: httpx.Response(
            200, content=b' {"a":1}', headers={"Content-Type": "application/json"}
        ),
        m=m,
    )
    assert ok.outcome == "CONTENT"
    bad = httpx.Response(200, content=b"<html>", headers={"Content-Type": "application/json"})
    assert fetch_error(lambda r: bad, m=m).kind == "CONTENT_REJECTED"


# --- raw store and CSV -----------------------------------------------------------------------


def content(body: bytes, media: str = "text/csv") -> RawPayload:
    return RawPayload(outcome="CONTENT", content=body, sha256=hashlib.sha256(body).hexdigest(),
                      media_type=media, fetched_at=T0)  # type: ignore[arg-type]  # fmt: skip


def test_raw_store_immutable_and_contained(tmp_path: Path) -> None:
    store = RawStore(tmp_path)
    payload = content(b"market,date\n")
    key = store.put("synthetic_market", payload)
    assert store.put("synthetic_market", payload) == key
    assert store.read(key, payload.sha256 or "") == payload.content
    assert not list(tmp_path.rglob(".partial-*"))
    for bad in ("../x/y", "a/b", "a/../b/c", "a/b/c/d"):
        with pytest.raises(ValueError):
            store.read(bad, payload.sha256 or "")
    with pytest.raises(ValueError):
        store.read(key, "0" * 64)
    with pytest.raises(ValueError):
        RawPayload(
            outcome="CONTENT", content=b"x", sha256="0" * 64, media_type="text/csv", fetched_at=T0
        )


def test_parse_csv_strict() -> None:
    parsed = parse_csv(content("﻿market, date\nA,2026-12-05\n\n".encode()))
    assert parsed.columns == ("market", "date") and parsed.rows == (("A", "2026-12-05"),)
    for body in (b"", b'a,b\n"unterminated,1\n'):
        with pytest.raises(SourceFetchError):
            parse_csv(content(body) if body else RawPayload(
                outcome="NO_CONTENT", content=b"", sha256=None, media_type=None, fetched_at=T0))  # fmt: skip


def test_fetch_policy_bounds() -> None:
    for bad in (
        dict(max_attempts=0),
        dict(total_deadline_seconds=0),
        dict(backoff_base_seconds=-1),
    ):
        with pytest.raises(ValueError):
            FetchPolicy(**bad)
