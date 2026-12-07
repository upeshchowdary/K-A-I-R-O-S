"""Opt-in live NASA POWER smoke (CD-P03-03). Never part of verify; one request, persists nothing.

Run: FARMMARGIN_LIVE_POWER=1 uv run python -m pytest tests/live -m live -k power -s
Uses the reviewed manifest and request config through the real fetch path (egress allowlist, size,
type and timeouts), then checks that the live response still matches what was reviewed: time
standard, fill value and units unchanged, every row accepted, no row out of the partition.
"""

import asyncio
import os
from pathlib import Path

import pytest

from farmmargin.core.clock import SystemClock
from farmmargin.domain.sources.batch import PartitionKey, RawPayload, evaluate_batch
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client, fetch
from farmmargin.infrastructure.providers.nasa_power import NasaPowerAdapter, load_power_config

pytestmark = pytest.mark.live
ROOT = Path(__file__).resolve().parents[2]


def test_live_power_month_matches_reviewed_config() -> None:
    if os.getenv("FARMMARGIN_LIVE_POWER") != "1":
        pytest.skip("Set FARMMARGIN_LIVE_POWER=1 to make one live NASA POWER request")
    manifest = load_manifest(ROOT / "data/manifests/nasa_power_daily.yaml")
    config = load_power_config(ROOT / "data/reference/weather/nasa_power_daily.yaml")
    adapter = NasaPowerAdapter(manifest, config.request, config.variables)
    # The cell of the probe on 2026-12-06 (centre 16.5, 80.625), last complete month.
    key = PartitionKey(source_id=manifest.source_id, partition="2026-11.16.50_80.62",
                       requested_version="live-smoke")  # fmt: skip
    clock = SystemClock()

    async def once() -> RawPayload:
        async with build_client() as client:
            return await fetch(client, manifest, adapter.request(key), clock=clock,
                               previous=None, policy=FetchPolicy(max_attempts=1))  # fmt: skip

    payload = asyncio.run(once())
    table = adapter.parse(payload)  # raises if the provider's conventions changed
    plan = evaluate_batch(manifest, table, adapter.normalizer(key), clock.now_utc())
    assert plan.status == "PUBLISHABLE" and not plan.rejections
    assert len(plan.records) == 30 * len(config.variables)
    filled = sum(1 for r in plan.records if r.missing)
    print(f"live POWER: {len(plan.records)} records, {filled} filled (missing) values")
