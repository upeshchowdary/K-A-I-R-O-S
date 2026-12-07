"""Check every market coordinate claim against current district polygons (owner decision 2026-12-07).

Offline. Polygons: OpenStreetMap relations harvested by scripts/harvest_osm_boundaries.py
(ODbL 1.0, (c) OpenStreetMap contributors); their names resolve to district IDs only through the
reviewed register (data/reference/admin/<state>-admin-history.yaml). The output is a derived file
listing each claim's verdict against the market's current district and a decision per market:
- PASS: a VERIFIED market whose chosen point is INSIDE or NEAR_BORDER and has no claim outside the
  state;
- QUARANTINE: a VERIFIED market whose chosen point is clearly OUTSIDE its district, or outside the
  state;
- HELD: anything not VERIFIED. A boundary check never verifies a coordinate (a district spans
  several weather cells); for conflicts it only records which claim is inconsistent.
"""

import argparse
import hashlib
import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

from farmmargin.application.weather_plan import resolve_claims
from farmmargin.domain.admin import load_admin_history
from farmmargin.domain.boundaries import boundary_set, relation_from_full

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", default="IN-AP")
    parser.add_argument("--osm-dir", required=True, type=Path)
    parser.add_argument("--listing", required=True, type=Path, help="Overpass out-tags listing")
    parser.add_argument("--on", type=date.fromisoformat, required=True, help="validation date")
    parser.add_argument("--tolerance-m", type=int, default=5000)
    args = parser.parse_args()
    history = load_admin_history(ROOT / f"data/reference/admin/{args.state}-admin-history.yaml")
    era = history.era_on(args.on)
    if era is None:
        raise SystemExit("No administrative era on that date")
    relations, sources = [], []
    for path in sorted(args.osm_dir.glob("*.json")):
        raw = path.read_bytes()
        doc = json.loads(raw)
        relations.append(relation_from_full(doc["osm"]))
        sources.append({"file": path.name, "sha256": hashlib.sha256(raw).hexdigest(),
                        "retrieved_at": doc["retrieved_at"]})  # fmt: skip
    names = {}
    for rel in relations:
        name = rel["tags"].get("name", "")
        version = history.resolve(name.replace(" District", "").strip(), args.on)
        if version is None:
            raise SystemExit(f"Boundary name not in the reviewed register: {name!r}")
        names[name] = version.district_id
    expected = {v.district_id for v in history.districts_on(args.on)}
    if set(names.values()) != expected or len(names) != len(expected):
        raise SystemExit("Boundary set does not cover exactly the districts of that era")
    listing = json.loads(args.listing.read_text("utf-8"))
    boundaries = boundary_set(relations, names, source="openstreetmap", licence="ODbL-1.0",
                              era=era.era, data_timestamp=listing["osm3s"]["timestamp_osm_base"])  # fmt: skip
    overlaps = boundaries.overlaps()
    claims_path = ROOT / f"data/reference/locations/{args.state}.market-claims.jsonl"
    markets: dict[str, Any] = {}
    counts: dict[str, int] = {}
    for loc in resolve_claims(claims_path, args.tolerance_m):
        verdicts = {c.source: boundaries.check(c.lat, c.lon, loc.admin_scope, c.precision_m)
                    for c in loc.claims}  # fmt: skip
        chosen = boundaries.check(Decimal(loc.lat), Decimal(loc.lon), loc.admin_scope,
                                  loc.precision_m)  # fmt: skip
        if loc.status != "VERIFIED":
            decision = "HELD"
        elif chosen in ("INSIDE", "NEAR_BORDER") and "OUTSIDE_STATE" not in verdicts.values():
            decision = "PASS"
        else:
            decision = "QUARANTINE"
        counts[decision] = counts.get(decision, 0) + 1
        markets[loc.location_id] = {"status": loc.status, "district": loc.admin_scope,
                                    "decision": decision, "chosen_point": chosen,
                                    "claims": verdicts}  # fmt: skip
    out = ROOT / f"data/reference/locations/{args.state}.boundary-checks.json"
    out.write_text(json.dumps({
        "notice": "Derived from OpenStreetMap boundary data (c) OpenStreetMap contributors, ODbL 1.0",
        "boundary_source": {"source": "openstreetmap", "licence": "ODbL-1.0", "era": era.era,
                            "osm_data_timestamp": boundaries.data_timestamp, "relations": sources},
        "validated_on": args.on.isoformat(), "overlaps_km2": [list(o) for o in overlaps],
        "counts": dict(sorted(counts.items())), "markets": dict(sorted(markets.items())),
    }, indent=1, sort_keys=False), "utf-8")  # fmt: skip
    print(json.dumps({"counts": counts, "overlaps": len(overlaps)}))


if __name__ == "__main__":
    main()
