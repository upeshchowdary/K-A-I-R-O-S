"""Harvest OpenStreetMap settlement nodes & marketplaces in Andhra Pradesh from Geofabrik extract.

Uses HTTP `Range` requests on Geofabrik's official regional shapefile archive
(`southern-zone-latest-free.shp.zip`, ODbL 1.0, (c) OpenStreetMap contributors) to fetch ONLY
`gis_osm_places_free_1` (cities/towns/suburbs/villages) and `gis_osm_pois_free_1` (filtered to
marketplaces), saving `artifacts/loc/osm_IN-AP_places.jsonl` with SHA-256 and ODbL 1.0 notice.
"""

import argparse
import hashlib
import json
import struct
import zlib
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

GF_URL = "https://download.geofabrik.de/asia/india/southern-zone/southern-zone-latest-free.shp.zip"
TARGET_FILES = (
    "gis_osm_places_free_1.shp",
    "gis_osm_places_free_1.dbf",
    "gis_osm_pois_free_1.shp",
    "gis_osm_pois_free_1.dbf",
)


def _zip_extract_selected(
    client: httpx.Client, url: str, names: tuple[str, ...]
) -> dict[str, bytes]:
    head = client.head(url)
    head.raise_for_status()
    total_size = int(head.headers["content-length"])
    tail = client.get(
        url, headers={"Range": f"bytes={total_size - 65536}-{total_size - 1}"}
    ).content
    eocd = tail.rfind(b"PK\x05\x06")
    if eocd == -1:
        raise RuntimeError("ZIP EOCD signature not found")
    _, _, _, _, _, cd_size, cd_offset, _ = struct.unpack("<4s4H2IH", tail[eocd : eocd + 22])
    cd = client.get(url, headers={"Range": f"bytes={cd_offset}-{cd_offset + cd_size - 1}"}).content

    members: dict[str, tuple[int, int, int]] = {}
    p = 0
    while p < len(cd) and cd[p : p + 4] == b"PK\x01\x02":
        comp_method = struct.unpack("<H", cd[p + 10 : p + 12])[0]
        comp_sz, _ = struct.unpack("<II", cd[p + 20 : p + 28])
        nlen, elen, clen = struct.unpack("<HHH", cd[p + 28 : p + 34])
        lhoff = struct.unpack("<I", cd[p + 42 : p + 46])[0]
        fname = cd[p + 46 : p + 46 + nlen].decode("utf-8", errors="replace")
        if fname in names:
            members[fname] = (lhoff, comp_sz, comp_method)
        p += 46 + nlen + elen + clen

    out: dict[str, bytes] = {}
    for fname, (lhoff, comp_sz, method) in members.items():
        # Fetch local header + compressed payload cleanly
        end = min(total_size - 1, lhoff + 256 + comp_sz + 64)
        chunk = client.get(url, headers={"Range": f"bytes={lhoff}-{end}"}).content
        if chunk[:4] != b"PK\x03\x04":
            raise RuntimeError(f"Bad local header for {fname}")
        lnlen, lelen = struct.unpack("<HH", chunk[26:30])
        data_start = 30 + lnlen + lelen
        comp_bytes = chunk[data_start : data_start + comp_sz]
        if method == 0:
            out[fname] = comp_bytes
        elif method == 8:
            out[fname] = zlib.decompress(comp_bytes, -zlib.MAX_WBITS)
        else:
            raise RuntimeError(f"Unsupported ZIP compression method {method} on {fname}")
        print(f"extracted {fname}: {len(out[fname]):,} bytes", flush=True)
    return out


def _read_dbf_and_points(shp: bytes, dbf: bytes) -> list[tuple[float, float, dict[str, str]]]:
    num_rec, hdr_len, rec_len = struct.unpack("<IHH", dbf[4:12])
    fields: list[tuple[str, int]] = []
    pos = 32
    while pos < hdr_len - 1 and dbf[pos] != 0x0D:
        fname = dbf[pos : pos + 11].split(b"\x00", 1)[0].decode("ascii", errors="ignore")
        flen = dbf[pos + 16]
        fields.append((fname, flen))
        pos += 32

    rows: list[tuple[float, float, dict[str, str]]] = []
    shp_pos = 100
    for i in range(num_rec):
        if shp_pos + 8 > len(shp):
            break
        _, words = struct.unpack(">II", shp[shp_pos : shp_pos + 8])
        rec_bytes = shp[shp_pos + 8 : shp_pos + 8 + words * 2]
        shp_pos += 8 + words * 2
        if len(rec_bytes) < 20 or struct.unpack("<I", rec_bytes[:4])[0] != 1:
            continue
        lon, lat = struct.unpack("<dd", rec_bytes[4:20])

        d_start = hdr_len + i * rec_len + 1
        attrs: dict[str, str] = {}
        fpos = d_start
        for fname, flen in fields:
            attrs[fname] = dbf[fpos : fpos + flen].decode("utf-8", errors="replace").strip()
            fpos += flen
        rows.append((lat, lon, attrs))
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "artifacts/loc/osm_IN-AP_places.jsonl",
    )
    args = parser.parse_args()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with httpx.Client(timeout=120.0, follow_redirects=True) as client:
        raw_files = _zip_extract_selected(client, GF_URL, TARGET_FILES)

    places = _read_dbf_and_points(
        raw_files["gis_osm_places_free_1.shp"], raw_files["gis_osm_places_free_1.dbf"]
    )
    pois = _read_dbf_and_points(
        raw_files["gis_osm_pois_free_1.shp"], raw_files["gis_osm_pois_free_1.dbf"]
    )

    elements: list[dict[str, Any]] = []
    for lat, lon, attrs in places:
        if not (12.5 <= lat <= 20.0 and 76.5 <= lon <= 85.0):
            continue
        fclass = attrs.get("fclass", "")
        name = attrs.get("name", "")
        if fclass in ("city", "town", "suburb", "village") and name:
            elements.append(
                {
                    "type": "node",
                    "id": int(attrs.get("osm_id") or 0),
                    "lat": round(lat, 6),
                    "lon": round(lon, 6),
                    "tags": {"place": fclass, "name": name},
                }
            )
    for lat, lon, attrs in pois:
        if not (12.5 <= lat <= 20.0 and 76.5 <= lon <= 85.0):
            continue
        fclass = attrs.get("fclass", "")
        name = attrs.get("name", "")
        if fclass == "marketplace" and name:
            elements.append(
                {
                    "type": "node",
                    "id": int(attrs.get("osm_id") or 0),
                    "lat": round(lat, 6),
                    "lon": round(lon, 6),
                    "tags": {"amenity": "marketplace", "name": name},
                }
            )

    digest = hashlib.sha256(raw_files["gis_osm_places_free_1.shp"]).hexdigest()
    args.out.write_text(
        json.dumps(
            {
                "source_url": GF_URL,
                "notice": "(c) OpenStreetMap contributors, ODbL 1.0 (Geofabrik southern-zone extract)",
                "retrieved_at": datetime.now(UTC).isoformat(),
                "sha256_places_shp": digest,
                "elements": elements,
            }
        )
        + "\n",
        encoding="utf-8",
    )
    print(json.dumps({"total_elements": len(elements), "out": str(args.out)}))


if __name__ == "__main__":
    main()
