"""Evidence for DoP pincode records rejected as reversed coordinates (owner 2026-12-07).

Offline. Writes every rejected record unchanged (original latitude/longitude text, office, pincode,
district, page retrieval time and page SHA-256) with the reason SWAPPED_LAT_LON, plus the markets
whose yard place shares a name key with a rejected office. Those are listed only as leads: a swapped
value is never corrected or promoted here, and any corrected candidate needs independent geographic
verification first. Output stays in artifacts/ (DoP redistribution terms are UNKNOWN).
"""

import argparse
import hashlib
import json
import re
from decimal import Decimal, InvalidOperation
from pathlib import Path

import yaml

from farmmargin.domain.place_names import market_place, name_key

ROOT = Path(__file__).resolve().parents[1]
_SUFFIX = re.compile(r"(?:\s+[HSB]\.?\s?O\.?)?(?:\s*\([^)]*\))?$")


def _inside(lat: str, lon: str, box: dict[str, float]) -> bool:
    try:
        a, b = Decimal(lat.strip()), Decimal(lon.strip())
    except (InvalidOperation, AttributeError):
        return False
    return box["south"] <= a <= box["north"] and box["west"] <= b <= box["east"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dop", required=True, type=Path)
    parser.add_argument("--state-name", required=True)
    parser.add_argument("--coordinate-report", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    rules = yaml.safe_load(
        (ROOT / "data/reference/locations/market_coordinate_rules.yaml").read_text("utf-8")
    )
    box = rules["state_bbox"]
    rejected = []
    for line in args.dop.read_text("utf-8").splitlines():
        page = json.loads(line)
        for r in page["records"]:
            if r["statename"] != args.state_name:
                continue
            if not _inside(r["latitude"], r["longitude"], box) and _inside(
                r["longitude"], r["latitude"], box
            ):
                rejected.append({"reason": "SWAPPED_LAT_LON", "officename": r["officename"],
                                 "pincode": r["pincode"], "district": r["district"],
                                 "latitude_raw": r["latitude"], "longitude_raw": r["longitude"],
                                 "page_retrieved_at": page["retrieved_at"],
                                 "page_sha256": page["sha256"]})  # fmt: skip
    keys = {name_key(_SUFFIX.sub("", r["officename"]).strip()): r for r in rejected}
    report = json.loads(args.coordinate_report.read_text("utf-8"))
    leads = [
        {"market_id": m["market_id"], "status": m["status"], "office": keys[k]["officename"],
         "note": "lead only: needs independent geographic verification; not promoted"}
        for m in report["markets"] if m["status"] != "VERIFIED"
        for k in [name_key(market_place(m["names"][0]).place)] if k in keys
    ]  # fmt: skip
    body = json.dumps({"rejected": rejected, "market_leads": leads}, indent=1, sort_keys=True)
    args.out.write_text(body, "utf-8")
    print(json.dumps({"swapped_records": len(rejected), "market_leads": len(leads),
                      "evidence_sha256": hashlib.sha256(body.encode()).hexdigest()}))  # fmt: skip


if __name__ == "__main__":
    main()
