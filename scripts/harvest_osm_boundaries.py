"""Harvest OSM administrative boundary relations through the OSM API (owner decision 2026-12-07).

Read-only and paced (one request at a time). Relation IDs come from a reviewed tags-only listing
(an Overpass `out tags` result). Each relation is fetched with /api/0.6/relation/<id>/full.json and
stored unchanged with its retrieval time and SHA-256 under the git-ignored artifacts/ folder.
Data (c) OpenStreetMap contributors, ODbL 1.0.
"""

import argparse
import hashlib
import json
import time
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

API = "https://api.openstreetmap.org/api/0.6/relation/{id}/full.json"
AGENT = "farmmargin-ingest/0.1 (district boundary validation; paced)"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--listing", required=True, type=Path, help="Overpass out-tags JSON")
    parser.add_argument("--out-dir", required=True, type=Path)
    parser.add_argument("--pause-s", type=float, default=3.0)
    args = parser.parse_args()
    listing = json.loads(args.listing.read_text("utf-8"))
    args.out_dir.mkdir(parents=True, exist_ok=True)
    for element in listing["elements"]:
        target = args.out_dir / f"{element['id']}.json"
        if target.exists():
            continue  # resumable
        request = urllib.request.Request(
            API.format(id=element["id"]), headers={"User-Agent": AGENT}
        )
        with urllib.request.urlopen(request, timeout=180) as response:
            body = bytes(response.read())
        record = {"retrieved_at": datetime.now(UTC).isoformat(),
                  "sha256": hashlib.sha256(body).hexdigest(), "osm": json.loads(body)}  # fmt: skip
        target.write_text(json.dumps(record), "utf-8")
        print(element["id"], element["tags"].get("name"), len(body), flush=True)
        time.sleep(args.pause_s)


if __name__ == "__main__":
    main()
