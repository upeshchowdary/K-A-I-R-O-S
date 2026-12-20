"""Refresh the public Vijayawada reference layers consumed by the two frontend pages.

Run with --output pointing at frontend/public/regional in the frontend checkout.
Only public coordinates are used. Each source replaces its snapshot atomically after validation.
"""

import argparse
import asyncio
import json
import tempfile
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from farmmargin.core.clock import SystemClock
from farmmargin.domain.sources.batch import PartitionKey, evaluate_batch
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.weather import GridPoint
from farmmargin.infrastructure.providers.cdse import CdseAdapter, load_cdse_config
from farmmargin.infrastructure.providers.gfs import GfsAdapter, load_gfs_config
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client, fetch

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ("noaa_gfs_0p25", "cdse_sentinel_2_l2a", "cdse_sentinel_1_grd")


async def roads() -> dict[str, object]:
    """Keep public road geometry only, within one small Vijayawada reference area."""
    bbox = (80.605, 16.505, 80.615, 16.515)
    async with (
        build_client() as client,
        client.stream(
            "GET",
            "https://api.openstreetmap.org/api/0.6/map.json",
            params={"bbox": ",".join(map(str, bbox))},
            headers={"User-Agent": "FarmMargin/1.0 (regional map reference)"},
        ) as response,
    ):
        response.raise_for_status()
        body = bytearray()
        async for chunk in response.aiter_bytes():
            body.extend(chunk)
            if len(body) > 8_000_000:
                raise ValueError("Road extract exceeds size limit")
    elements = json.loads(body)["elements"]
    nodes = {e["id"]: [e["lon"], e["lat"]] for e in elements if e["type"] == "node"}
    ways = [e for e in elements if e["type"] == "way" and e.get("tags", {}).get("highway")]
    lines = [[nodes[i] for i in w["nodes"]] for w in ways if len(w["nodes"]) >= 2]
    if not lines:
        raise ValueError("No road geometry returned")
    return {
        "source": "OpenStreetMap",
        "bbox": bbox,
        "lines": lines,
        "fetched_at": datetime.now(UTC).isoformat(),
    }


async def refresh(source: str, output: Path) -> None:
    clock = SystemClock()
    now = clock.now_utc()
    manifest = load_manifest(ROOT / f"data/manifests/{source}.yaml")
    async with build_client() as client:
        if source == "noaa_gfs_0p25":
            config = load_gfs_config(ROOT / f"data/reference/weather/{source}.yaml")
            node = GridPoint(lat=Decimal("16.50"), lon=Decimal("80.50"))
            weather = GfsAdapter(manifest, config, (node,))
            # Allow publication time; +18h remains in the future across the cycle.
            available = now - timedelta(hours=6)
            cycle = available.replace(hour=available.hour // 6 * 6)
            key = PartitionKey(
                source_id=source,
                partition=f"{cycle:%Y%m%d%H}.f018",
                requested_version=weather.requested_version,
            )
            payload = await fetch(
                client,
                manifest,
                weather.request(key),
                clock=clock,
                previous=None,
                policy=FetchPolicy(max_attempts=2),
            )
            batch = evaluate_batch(manifest, weather.parse(payload), weather.normalizer(key), now)
        else:
            satellite = CdseAdapter(
                manifest, load_cdse_config(ROOT / f"data/reference/satellite/{source}.yaml")
            )
            key = PartitionKey(
                source_id=source, partition=f"{now:%Y-%m-%d}.16.510_80.610", requested_version="v1"
            )
            payload = await satellite.fetch_payload(client, key, clock=clock)
            batch = evaluate_batch(
                manifest, satellite.parse(payload), satellite.normalizer(key), now
            )
    if batch.rejections or not batch.records:
        raise ValueError(f"No validated records for {source}")
    rows = [dict(record.values) for record in batch.records]
    document: dict[str, object] = {
        "source": source,
        "fetched_at": payload.fetched_at.isoformat(),
        "rows": rows,
    }
    publish(output, source, document)
    print(f"{source}: {len(rows)} validated records")


def publish(output: Path, source: str, document: dict[str, object]) -> None:
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=output, encoding="utf-8", delete=False) as tmp:
        json.dump(document, tmp, allow_nan=False)
    Path(tmp.name).replace(output / f"{source}.json")


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument(
        "--watch", action="store_true", help="Refresh forecasts and catalogues every six hours"
    )
    args = parser.parse_args()
    while True:
        result = await refresh_all(args.output)
        if not args.watch:
            return result
        await asyncio.sleep(6 * 3600)


async def refresh_all(output: Path) -> int:
    failed = False
    try:
        road_file = output / "roads.json"
        if (
            not road_file.exists()
            or datetime.now(UTC).timestamp() - road_file.stat().st_mtime > 7 * 86400
        ):
            publish(output, "roads", await roads())
    except Exception as exc:
        print(f"roads: {type(exc).__name__}: {exc}")
        failed = True
    for source in SOURCES:
        try:
            await refresh(source, output)
        except Exception as exc:
            print(f"{source}: {type(exc).__name__}: {exc}")
            failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
