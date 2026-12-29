"""Fetch a reviewed AP market-day for the local Market page. Stdout contains only public data."""

import asyncio
import json
import os
import sys
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from dotenv import dotenv_values
from pydantic import SecretStr

from farmmargin.core.clock import SystemClock
from farmmargin.domain.sources.aliases import load_alias_table
from farmmargin.domain.sources.batch import ParsedTable, PartitionKey, evaluate_batch, schema_drift
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.http import FetchPolicy, FetchRequest, build_client, fetch
from farmmargin.infrastructure.providers.ogd import (
    OgdMarketAdapter,
    OgdRequestConfig,
    OgdStateScope,
)

ROOT = Path(__file__).resolve().parents[1]


def latest_ap_partition(table: ParsedTable, today: date) -> tuple[date, ParsedTable]:
    state = table.columns.index("State")
    arrival = table.columns.index("Arrival_Date")
    if any(len(row) != len(table.columns) for row in table.rows):
        raise ValueError("Malformed current export")
    partitions: dict[date, list[tuple[str, ...]]] = {}
    for row in table.rows:
        if row[state].strip().casefold() == "andhra pradesh":
            day = datetime.strptime(row[arrival].strip(), "%d/%m/%Y").date()
            if day <= today:
                partitions.setdefault(day, []).append(row)
    if not partitions:
        raise ValueError("No dated AP observations in current export")
    day = max(partitions)
    return day, ParsedTable(columns=table.columns, rows=tuple(partitions[day]))


async def report(day: date, *, current: bool = False) -> dict[str, object]:
    source = "ogd_market_current" if current else "ogd_market_prices"
    manifest = load_manifest(ROOT / f"data/manifests/{source}.yaml")
    if not manifest.runnable(allow_synthetic=False):
        raise ValueError("Source disabled")
    aliases = load_alias_table(ROOT / "data/reference/market_aliases/IN-AP.yaml")
    env = dotenv_values(ROOT / ".env", interpolate=False)
    key = os.environ.get("OGD_API_KEY") or env.get("OGD_API_KEY")
    if not key:
        raise ValueError("OGD key missing")
    resource = (
        "9ef84268-d588-465a-a308-a864a43d0070"
        if current
        else "35985678-0d79-46b4-9ed6-6f13308a1d24"
    )
    adapter = OgdMarketAdapter(
        manifest,
        OgdRequestConfig(
            base_url="https://api.data.gov.in/resource",
            resource_id=resource,
            date_filter_field="Arrival_Date",
            page_limit=10000 if current else 50000,
            state=OgdStateScope(provider_name="Andhra Pradesh", state_id="IN-AP"),
        ),
        SecretStr(key),
        aliases,
        (),
    )
    partition = PartitionKey(
        source_id=manifest.source_id, partition=f"{day}.IN-AP", requested_version="market-page"
    )
    request = adapter.request(partition)
    if current:
        query = urlencode(
            {
                "api-key": key,
                "format": "csv",
                "limit": 10000,
                "offset": 0,
                "filters[state]": "Andhra Pradesh",
                "filters[arrival_date]": day.strftime("%d/%m/%Y"),
            }
        )
        request = FetchRequest(url=f"https://api.data.gov.in/resource/{resource}?{query}")
    async with build_client() as client:
        payload = await fetch(
            client,
            manifest,
            request,
            clock=SystemClock(),
            policy=FetchPolicy(total_deadline_seconds=30, max_attempts=2),
        )
    table = adapter.parse(payload)
    if current:
        if schema_drift(manifest, table.columns):
            raise ValueError("Current export schema changed")
        day, table = latest_ap_partition(table, day)
        partition = PartitionKey(
            source_id=source, partition=f"{day}.IN-AP", requested_version="market-page"
        )
    plan = evaluate_batch(manifest, table, adapter.normalizer(partition), payload.fetched_at)
    if plan.status == "QUARANTINED":
        raise ValueError("Day failed source validation")
    rows = []
    for record in plan.records:
        values = dict(record.values)
        if values["price_status"] != "REPORTED":
            continue
        row = {
            **dict(record.reported),
            "id": values["market_id"],
            "crop": values["crop_id"],
            "variety": values["variety_id"],
            "grade": values["grade_id"],
        }
        for role in ("min", "modal", "max"):
            price = values[f"{role}_inr_per_kg"]
            row[role] = str(Decimal(price) * 100) if price is not None else None
        rows.append(row)
    return {
        "day": str(day),
        "checked": payload.fetched_at.isoformat(),
        "rows": rows,
        "rejected": len(plan.rejections),
    }


if __name__ == "__main__":
    try:
        current = sys.argv[1] == "current"
        day = (
            datetime.now(ZoneInfo("Asia/Kolkata")).date()
            if current
            else date.fromisoformat(sys.argv[1])
        )
        print(json.dumps(asyncio.run(report(day, current=current))))
    except Exception as exc:
        # Provider exceptions can carry the request URL. Never emit exception messages or tracebacks.
        print(type(exc).__name__, file=sys.stderr)
        sys.exit(1)
