"""Harvest one state's Department of Posts pincode directory from data.gov.in (CD-P03-03).

Read-only and paced. Pages are stored unchanged, with their SHA-256 and retrieval time, under
the git-ignored artifacts/ folder; they are public OGD data (GODL-India, attribution: Department
of Posts via data.gov.in). The key comes from the OGD_API_KEY environment variable or .env and is
never printed. The run stops when a page is short, or when the totals change between pages.
The gateway's state filter is a text match ("ANDHRA PRADESH" also returns every other
"... PRADESH" state), so consumers must check `statename` exactly; the harvest keeps all rows.
"""

import argparse
import hashlib
import json
import os
import time
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RESOURCE = "5c2f62fe-5afa-4119-a499-fec9d604d5bd"
AGENT = "farmmargin-ingest/0.1"  # the gateway rejects python-httpx/urllib default agents


def api_key() -> str:
    if key := os.environ.get("OGD_API_KEY"):
        return key
    for line in (ROOT / ".env").read_text("utf-8").splitlines():
        if line.startswith("OGD_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit("OGD_API_KEY is not configured")


def fetch(state: str, offset: int, limit: int, key: str) -> bytes:
    query = urllib.parse.urlencode({"api-key": key, "format": "json", "limit": limit,
                                    "offset": offset, "filters[statename]": state})  # fmt: skip
    url = f"https://api.data.gov.in/resource/{RESOURCE}?{query}"
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": AGENT})
            with urllib.request.urlopen(request, timeout=90) as response:
                return bytes(response.read())
        except OSError as exc:  # 5xx gateway errors and timeouts: back off, then give up
            if attempt == 3:
                raise SystemExit(f"Page at offset {offset} failed: {type(exc).__name__}") from None
            time.sleep(15 * (attempt + 1))
    raise AssertionError("unreachable")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", required=True, help="exactly as the source spells it")
    parser.add_argument("--out", required=True, type=Path, help="JSONL, one page per line")
    parser.add_argument("--limit", type=int, default=1000)
    parser.add_argument("--pause-s", type=float, default=3.0)
    args = parser.parse_args()
    key, offset, total = api_key(), 0, None
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as sink:
        while True:
            retrieved_at = datetime.now(UTC).isoformat()
            content = fetch(args.state, offset, args.limit, key)
            doc = json.loads(content)
            if doc.get("status") != "ok" or doc.get("version") != "2.2.0":
                raise SystemExit("Unexpected status or resource version; stopping")
            if total is not None and int(doc["total"]) != total:
                raise SystemExit("Total changed during the harvest; stopping")
            total = int(doc["total"])
            records = doc["records"]
            sink.write(json.dumps({"offset": offset, "retrieved_at": retrieved_at,
                                   "sha256": hashlib.sha256(content).hexdigest(),
                                   "version": doc["version"], "updated_date": doc["updated_date"],
                                   "total": total, "records": records}) + "\n")  # fmt: skip
            offset += len(records)
            print(f"{offset}/{total}", flush=True)
            if len(records) < args.limit or offset >= total:
                break
            time.sleep(args.pause_s)
    if offset != total:
        raise SystemExit(f"Harvest incomplete: {offset} of {total} rows")


if __name__ == "__main__":
    main()
