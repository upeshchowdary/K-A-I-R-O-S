"""Opt-in live OGD smoke (CD-P03-02). Never part of verify; reads one day, persists nothing.

Run: FARMMARGIN_LIVE_OGD=1 with OGD_API_KEY and OGD_RESOURCE_ID in the environment or .env.
Checks the real fetch path (allowlist, headers, size/type/signature bounds) and that the
provider's live CSV still matches the reviewed manifest exactly (no schema drift).
"""

import asyncio
import os
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from pydantic import SecretStr

from farmmargin.core.clock import SystemClock
from farmmargin.core.numeric import exact_decimal
from farmmargin.domain.sources.batch import AliasMap, PartitionKey, RawPayload, schema_drift
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.market import IST
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client, fetch
from farmmargin.infrastructure.providers.ogd import OgdMarketAdapter, OgdRequestConfig

pytestmark = pytest.mark.live
MANIFEST = Path(__file__).resolve().parents[2] / "data" / "manifests" / "ogd_market_prices.yaml"


def _env(name: str) -> str | None:
    if os.getenv(name):
        return os.environ[name]
    env = Path(__file__).resolve().parents[2] / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.startswith(f"{name}="):
                return line.split("=", 1)[1].strip() or None
    return None


def test_live_ogd_day_matches_reviewed_manifest() -> None:
    if os.getenv("FARMMARGIN_LIVE_OGD") != "1":
        pytest.skip("Live provider smoke is opt-in (FARMMARGIN_LIVE_OGD=1)")
    key, resource = _env("OGD_API_KEY"), _env("OGD_RESOURCE_ID")
    if not key or not resource:
        pytest.skip("OGD_API_KEY and OGD_RESOURCE_ID required")
    manifest = load_manifest(MANIFEST)
    adapter = OgdMarketAdapter(
        manifest,
        OgdRequestConfig(base_url="https://api.data.gov.in/resource", resource_id=resource,
                         date_filter_field="Arrival_Date", page_limit=50_000),
        SecretStr(key), AliasMap(()), (),
    )  # fmt: skip
    day = (datetime.now(IST) - timedelta(days=1)).date()
    partition = PartitionKey(
        source_id=manifest.source_id, partition=day.isoformat(), requested_version="live-smoke"
    )

    async def read() -> RawPayload:
        async with build_client() as client:
            return await fetch(
                client, manifest, adapter.request(partition), clock=SystemClock(),
                policy=FetchPolicy(total_deadline_seconds=120, max_attempts=2),
            )  # fmt: skip

    payload = asyncio.run(read())
    table = adapter.parse(payload)
    assert schema_drift(manifest, table.columns) == ()
    assert table.rows, "provider returned no rows for yesterday"
    col = {name: i for i, name in enumerate(table.columns)}
    assert {row[col["Arrival_Date"]] for row in table.rows} == {day.strftime("%d/%m/%Y")}
    bad = 0
    for row in table.rows:
        try:
            prices = [exact_decimal(row[col[c]]) for c in ("Min_Price", "Modal_Price", "Max_Price")]
        except ValueError:
            bad += 1
            continue
        bad += int(min(prices) <= 0 or prices != sorted(prices))
    groups: dict[tuple[str, ...], set[tuple[str, ...]]] = {}
    for row in table.rows:
        ident = tuple(row[col[c]].strip().casefold() for c in
                      ("State", "District", "Market", "Commodity", "Variety", "Grade"))  # fmt: skip
        groups.setdefault(ident, set()).add(tuple(row[col[c]] for c in ("Min_Price", "Max_Price",
                                                                          "Modal_Price")))  # fmt: skip
    conflicting = sum(len(v) for v in groups.values() if len(v) > 1)
    print(f"live OGD {day}: rows={len(table.rows)} invalid_price_rows={bad} "
          f"conflicting_key_rows={conflicting}")  # fmt: skip
    # Conflicts are rejected row-by-row; they must stay well under the quarantine threshold.
    assert (bad + conflicting) / len(table.rows) < manifest.max_rejected_fraction
