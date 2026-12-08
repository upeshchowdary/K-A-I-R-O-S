"""One-time, single-threaded cached yard-name lookups, OSM contributors (ODbL)."""

import json
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
URL = "https://nominatim.openstreetmap.org/search"


def main() -> None:
    source = ROOT / "data/reference/locations/IN-AP.held-market-candidates.jsonl"
    cache = ROOT / "artifacts/loc/nominatim"
    cache.mkdir(exist_ok=True)
    with httpx.Client(
        timeout=15, headers={"User-Agent": "AVIO-FarmMargin/0.1 (one-time AP mandi review)"}
    ) as client:
        for line in source.read_text("utf8").splitlines():
            row = json.loads(line)
            mid = row["market_id"]
            path = cache / f"{mid}.json"
            if path.exists():
                continue
            place = (row["search_variants"] or row["names"])[0].removesuffix(" APMC")
            query = f"Agricultural Market Yard, {place}, Andhra Pradesh, India"
            time.sleep(1.1)
            response = client.get(
                URL, params={"format": "jsonv2", "q": query, "limit": 3, "countrycodes": "in"}
            )
            response.raise_for_status()
            path.write_text(
                json.dumps(
                    {
                        "query": query,
                        "url": str(response.url),
                        "retrieved_at": datetime.now(UTC).isoformat(),
                        "results": response.json(),
                        "notice": "OpenStreetMap contributors, ODbL 1.0",
                    }
                ),
                encoding="utf8",
            )


if __name__ == "__main__":
    main()
