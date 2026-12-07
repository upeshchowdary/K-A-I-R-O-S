"""Opt-in live NOAA GFS smoke (CD-P03-03). Never part of verify; one request, persists nothing.

Run: FARMMARGIN_LIVE_GFS=1 uv run python -m pytest tests/live -m live -k gfs -s
One NOMADS GRIB filter request for yesterday's 00z run at +12 h through the real fetch path, then
the reviewed checks: grid, producer and version pin, fields, units, and every row accepted.
"""

import asyncio
import os
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

import pytest

from farmmargin.core.clock import SystemClock
from farmmargin.domain.sources.batch import PartitionKey, RawPayload, evaluate_batch
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.weather import GridPoint
from farmmargin.infrastructure.providers.gfs import GfsAdapter, load_gfs_config
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client, fetch

pytestmark = pytest.mark.live
ROOT = Path(__file__).resolve().parents[2]


def test_live_gfs_lead_matches_reviewed_config() -> None:
    if os.getenv("FARMMARGIN_LIVE_GFS") != "1":
        pytest.skip("Set FARMMARGIN_LIVE_GFS=1 to make one live NOMADS request")
    manifest = load_manifest(ROOT / "data/manifests/noaa_gfs_0p25.yaml")
    config = load_gfs_config(ROOT / "data/reference/weather/noaa_gfs_0p25.yaml")
    nodes = (GridPoint(lat=Decimal("16.50"), lon=Decimal("80.50")),
             GridPoint(lat=Decimal("14.75"), lon=Decimal("78.00")))  # fmt: skip
    adapter = GfsAdapter(manifest, config, nodes)
    clock = SystemClock()
    cycle = (clock.now_utc() - timedelta(days=1)).strftime("%Y%m%d00")
    key = PartitionKey(source_id=manifest.source_id, partition=f"{cycle}.f012",
                       requested_version=adapter.requested_version)  # fmt: skip

    async def once() -> RawPayload:
        async with build_client() as client:
            return await fetch(client, manifest, adapter.request(key), clock=clock,
                               previous=None, policy=FetchPolicy(max_attempts=1))  # fmt: skip

    payload = asyncio.run(once())
    plan = evaluate_batch(
        manifest, adapter.parse(payload), adapter.normalizer(key), clock.now_utc()
    )
    assert plan.status == "PUBLISHABLE" and not plan.rejections
    assert len(plan.records) == len(nodes) * 4  # tp bucket, tp run total, tmax, tmin per node
    for record in plan.records:
        print(record.natural_key, dict(record.values)["value"], dict(record.values)["unit"])
