"""One-shot DES/data.gov.in district crop statistics pull + quality profile (F08 input).

Reads only `OGD_API_KEY` from `.env` (never printed). Writes the raw payload, the rows as JSON-lines
(input for `build_des_mappings.py`) and every batch rejection under `artifacts/des/<UTC date>/`
(git-ignored: redistribution rights are UNKNOWN). Nothing is published or approved here.
"""

import argparse
import asyncio
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path

from dotenv import dotenv_values
from pydantic import SecretStr

from farmmargin.core.clock import SystemClock
from farmmargin.domain.sources.batch import BatchPlan, PartitionKey, evaluate_batch
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.crop_stats import (
    DesCropStatsAdapter,
    load_des_crop_stats_config,
)
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client

# 5000-row pages keep a full AP pull to ~2 requests (manifest: 10 requests/minute).
PAGE_LIMIT = 5000


async def pull(out_dir: Path) -> None:
    key = (dotenv_values(".env").get("OGD_API_KEY") or "").strip()
    if not key:
        raise SystemExit("OGD_API_KEY is not set in .env")
    manifest = load_manifest(Path("data/manifests/des_crop_statistics.yaml"))
    config = load_des_crop_stats_config(Path("data/reference/weather/des_crop_statistics.yaml"))
    config = config.model_copy(update={"page_limit": PAGE_LIMIT})
    adapter = DesCropStatsAdapter(manifest, config, SecretStr(key))
    part = PartitionKey(source_id=manifest.source_id, partition="IN-AP", requested_version="v1")
    clock = SystemClock()
    async with build_client() as client:
        payload = await adapter.fetch_payload(
            client, part, clock=clock, policy=FetchPolicy(total_deadline_seconds=120)
        )
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "raw.json").write_bytes(payload.content)
    table = adapter.parse(payload)
    with (out_dir / "rows.jsonl").open("w", encoding="utf-8") as fh:
        for row in table.rows:
            fh.write(json.dumps(dict(zip(table.columns, row, strict=True)), ensure_ascii=False))
            fh.write("\n")
    plan = evaluate_batch(manifest, table, adapter.normalizer(part), payload.fetched_at)
    with (out_dir / "rejections.jsonl").open("w", encoding="utf-8") as fh:
        for rej in plan.rejections:
            fh.write(rej.model_dump_json() + "\n")
    report(table.columns, table.rows, plan, payload.sha256, out_dir)


def report(
    columns: tuple[str, ...],
    rows: tuple[tuple[str, ...], ...],
    plan: BatchPlan,
    sha256: str | None,
    out_dir: Path,
) -> None:
    recs = [dict(zip(columns, r, strict=True)) for r in rows]

    def c(field: str) -> Counter[str]:
        return Counter(r[field] for r in recs)

    years = sorted(c("crop_year"))
    zero_area = sum(1 for r in recs if r["area_ha"] and Decimal(r["area_ha"]) == 0)
    zero_prod = sum(
        1 for r in recs if r["production_tonnes"] and Decimal(r["production_tonnes"]) == 0
    )
    out = {
        "sha256": sha256,
        "rows": len(recs),
        "batch_status": plan.status,
        "batch_reason": plan.reason,
        "rejections": dict(Counter(r.reason for r in plan.rejections)),
        "exact_duplicates": plan.duplicates,
        "conflicting_keys": plan.conflicts,
        "missing_by_field": dict(plan.missing_by_field),
        "crop_years": f"{years[0]}..{years[-1]} ({len(years)} distinct)" if years else None,
        "rows_per_year": dict(sorted(c("crop_year").items())),
        "districts": dict(sorted(c("district_name").items())),
        "seasons": {repr(k): v for k, v in sorted(c("season").items())},
        "crops": len(c("crop")),
        "zero_area_rows": zero_area,
        "zero_production_rows": zero_prod,
    }
    (out_dir / "quality.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), "utf-8")
    print(json.dumps(out, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out_dir", type=Path)
    asyncio.run(pull(parser.parse_args().out_dir))
