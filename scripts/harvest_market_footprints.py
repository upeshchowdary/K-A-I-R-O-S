"""Collect named OSM polygon candidates from Geofabrik. Preserve bounds, not yard coordinates."""

import hashlib
import json
import struct
from datetime import UTC, datetime
from pathlib import Path

import httpx

from scripts.harvest_osm_places import GF_URL, _zip_extract_selected

ROOT = Path(__file__).resolve().parents[1]
LAYERS = ("gis_osm_pois_a_free_1", "gis_osm_landuse_a_free_1")


def footprints(shp: bytes, dbf: bytes, layer: str) -> list[dict[str, object]]:
    count, header, size = struct.unpack_from("<IHH", dbf, 4)
    fields = []
    pos = 32
    while pos < header - 1 and dbf[pos] != 13:
        fields.append((dbf[pos : pos + 11].split(b"\0")[0].decode(), dbf[pos + 16]))
        pos += 32
    matches: list[dict[str, object]] = []
    pos = 100
    for i in range(count):
        _, words = struct.unpack_from(">II", shp, pos)
        start = pos + 8
        pos = start + words * 2
        if pos > len(shp):
            raise ValueError("Truncated SHP record")
        row = header + i * size
        if dbf[row] == 42 or struct.unpack_from("<I", shp, start)[0] != 5:
            continue
        west, south, east, north = struct.unpack_from("<4d", shp, start + 4)
        if east < 76.5 or west > 85 or north < 12.5 or south > 20:
            continue
        row += 1
        attrs = {}
        for key, width in fields:
            attrs[key] = dbf[row : row + width].decode("utf8", "replace").strip()
            row += width
        if attrs["fclass"] not in ("marketplace", "commercial"):
            continue
        if attrs["fclass"] == "commercial" and not attrs["name"]:
            continue
        matches.append(
            {
                "layer": layer,
                "osm_id": attrs["osm_id"],
                "name": attrs["name"],
                "class": attrs["fclass"],
                "bounds": [west, south, east, north],
            }
        )
    return matches


def main() -> None:
    files = tuple(f"{layer}.{ext}" for layer in LAYERS for ext in ("dbf", "shp"))
    with httpx.Client(timeout=35, follow_redirects=True) as client:
        bundle = _zip_extract_selected(client, GF_URL, files)
    data = [
        item
        for layer in LAYERS
        for item in footprints(bundle[f"{layer}.shp"], bundle[f"{layer}.dbf"], layer)
    ]
    out = ROOT / "artifacts/loc/market_footprints.json"
    out.write_text(
        json.dumps(
            {
                "source": GF_URL,
                "notice": "OpenStreetMap contributors, ODbL 1.0",
                "retrieved_at": datetime.now(UTC).isoformat(),
                "member_sha256": {k: hashlib.sha256(v).hexdigest() for k, v in bundle.items()},
                "features": data,
            }
        ),
        encoding="utf8",
    )
    print(f"Saved {len(data)} footprints")


if __name__ == "__main__":
    main()
