"""Unit tests for resumable OGD 2014-2025 historical review partitions, quality gates & leakage."""

import json
import random
import time
from datetime import date, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest

from farmmargin.domain.sources.aliases import load_alias_table
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.ogd_history import (
    OgdPages,
    SourceUnavailable,
    build_historical_coverage_report,
    review_day,
)

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]


def _csv_bytes(*rows: str, header: str | None = None) -> bytes:
    head = (
        header
        or "State,District,Market,Commodity,Variety,Grade,Arrival_Date,Min_Price,Max_Price,Modal_Price,Commodity_Code"
    )
    return ("\n".join([head, *rows]) + "\n").encode("utf-8")


def test_ogd_pages_retry_jitter_and_no_key_echo(monkeypatch: pytest.MonkeyPatch) -> None:
    sleeps: list[float] = []
    monkeypatch.setattr(time, "sleep", lambda s: sleeps.append(s))
    monkeypatch.setattr(random, "uniform", lambda a, b: 0.25)
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        assert request.url.params["api-key"] == "secret-ogd-key"
        if calls == 1:
            return httpx.Response(429, headers={"Retry-After": "2"})
        if calls == 2:
            return httpx.Response(503)
        return httpx.Response(200, headers={"content-type": "text/csv"}, content=b"A,B\n1,2\n")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        pages = OgdPages(client, "secret-ogd-key", limit=10)
        body = pages(date(2019, 7, 1), 0)
    assert body == b"A,B\n1,2\n"
    assert calls == 3
    assert any(s >= 0.25 for s in sleeps)

    # Non-retriable HTTP error raises SourceUnavailable without leaking key
    def fail_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403)

    with httpx.Client(transport=httpx.MockTransport(fail_handler)) as client:
        pages = OgdPages(client, "secret-ogd-key", limit=10)
        with pytest.raises(SourceUnavailable) as exc:
            pages(date(2019, 7, 1), 0)
        assert "secret-ogd-key" not in str(exc.value)
        assert "HTTP_403" in str(exc.value)


def test_review_day_states_schema_evolution_and_idempotency(tmp_path: Path) -> None:
    manifest = load_manifest(ROOT / "data/manifests/ogd_market_prices.yaml")
    aliases = load_alias_table(ROOT / "data/reference/market_aliases/IN-AP.yaml")
    d_ok = date(2020, 1, 10)
    # 1. Legacy headers (missing Commodity_Code, spaced headers) + multi-page + duplicate suppression
    p0 = _csv_bytes(
        "Andhra Pradesh,Guntur,Tenali APMC,Lime,Other,Local,10/01/2020,1800,3500,2800",
        "Andhra Pradesh,Guntur,Tenali APMC,Lime,Other,Local,10/01/2020,1800,3500,2800",
        header="State Name,District Name,Market Name,Commodity Name,Variety,Grade,Arrival Date,Min_x0020_Price,Max_x0020_Price,Modal_x0020_Price",
    )
    p1 = _csv_bytes(
        header="State Name,District Name,Market Name,Commodity Name,Variety,Grade,Arrival Date,Min_x0020_Price,Max_x0020_Price,Modal_x0020_Price",
    )
    res_ok = review_day(
        tmp_path, d_ok, manifest, aliases, "abc", lambda _d, off: p0 if off == 0 else p1, limit=2
    )
    assert res_ok["state"] == "REPORTED"
    assert res_ok["duplicates"] == 1 and res_ok["conflicts"] == 0
    assert res_ok["available_at_evidence"] == "OBSERVED_INGESTION"
    assert res_ok["coverage_proof"] == "COMPLETE_FILTERED_CSV_PAGINATION"
    # Conservative non-backdated availability: observed ingestion timestamp >= 2026
    assert datetime.fromisoformat(res_ok["available_at"]).year >= 2026
    # Replay is idempotent using stored raw artifacts without calling fetch again
    res_replay = review_day(
        tmp_path,
        d_ok,
        manifest,
        aliases,
        "abc",
        lambda _d, _o: (_ for _ in ()).throw(AssertionError("should replay")),
        limit=2,
    )
    assert res_replay == res_ok

    # 2. Genuine NOT_REPORTED requires complete empty CSV pagination
    d_empty = date(2020, 1, 11)
    empty_res = review_day(tmp_path, d_empty, manifest, aliases, "abc", lambda _d, _o: p1, limit=50)
    assert empty_res["state"] == "NOT_REPORTED"
    assert empty_res["coverage_proof"] == "COMPLETE_FILTERED_CSV_PAGINATION"

    # 3. SOURCE_UNAVAILABLE leaves no completed review and does NOT mark NOT_REPORTED
    d_down = date(2020, 1, 12)

    def broken(_d: date, _o: int) -> bytes:
        raise SourceUnavailable("ReadTimeout")

    down_res = review_day(tmp_path, d_down, manifest, aliases, "abc", broken, limit=50)
    assert down_res["state"] == "SOURCE_UNAVAILABLE"

    # 4. UNMAPPED alias yields UNMAPPED state
    d_unmap = date(2020, 1, 13)
    unmap_res = review_day(
        tmp_path,
        d_unmap,
        manifest,
        aliases,
        "abc",
        lambda _d, _o: _csv_bytes(
            "Andhra Pradesh,Guntur,UnknownYard,Lime,Other,Local,13/01/2020,1800,3500,2800,180"
        ),
        limit=50,
    )
    assert unmap_res["state"] == "UNMAPPED"

    # 5. Conflicting duplicates or unexpected header drift yield QUARANTINED
    d_conf = date(2020, 1, 14)
    conf_res = review_day(
        tmp_path,
        d_conf,
        manifest,
        aliases,
        "abc",
        lambda _d, _o: _csv_bytes(
            "Andhra Pradesh,Guntur,Tenali APMC,Lime,Other,Local,14/01/2020,1800,3500,2800,180",
            "Andhra Pradesh,Guntur,Tenali APMC,Lime,Other,Local,14/01/2020,1800,3500,2850,180",
        ),
        limit=50,
    )
    assert conf_res["state"] == "QUARANTINED" and conf_res["conflicts"] == 1

    d_drift = date(2020, 1, 15)
    drift_res = review_day(
        tmp_path,
        d_drift,
        manifest,
        aliases,
        "abc",
        lambda _d, _o: b"UnexpectedCol,District\n1,2\n",
        limit=50,
    )
    assert drift_res["state"] == "QUARANTINED"

    # 6. Six-state coverage summary across 7-day slice (d_ok..d_not_fetched)
    cov: dict[str, Any] = build_historical_coverage_report(
        tmp_path, manifest, "abc", start=date(2020, 1, 10), end=date(2020, 1, 16)
    )
    assert cov["day_states"] == {
        "NOT_FETCHED": 1,
        "NOT_REPORTED": 1,
        "QUARANTINED": 2,
        "REPORTED": 1,
        "SOURCE_UNAVAILABLE": 1,
        "UNMAPPED": 1,
    }
    assert cov["by_district"] == {"Guntur": {"REPORTED": 1}}
    assert cov["by_market"] == {"IN-AP.mkt.tenali-apmc": {"REPORTED": 1}}
    assert cov["by_commodity"] == {"lime": {"REPORTED": 1}}
    assert cov["quality"]["duplicates"] == 1
    assert cov["quality"]["conflicts"] == 1

    # Tampered NOT_REPORTED without coverage_proof must downgrade to QUARANTINED
    empty_path = tmp_path / "reviews" / manifest.sha256 / "abc" / f"{d_empty}.json"
    tampered = json.loads(empty_path.read_bytes())
    tampered["coverage_proof"] = None
    empty_path.write_text(json.dumps(tampered), encoding="utf-8")
    cov_tampered = build_historical_coverage_report(
        tmp_path, manifest, "abc", start=d_empty, end=d_empty
    )
    assert cov_tampered["day_states"] == {"QUARANTINED": 1}
