"""Build reviewed coordinate claims for a state's markets from harvested sources (CD-P03-03).

Offline and deterministic. Inputs are the market registry, its alias table, the reviewed rules in
data/reference/locations/market_coordinate_rules.yaml, DoP pincode harvest, Wikidata P131 harvest,
and optional bounded OpenStreetMap settlement & marketplace harvest (ODbL 1.0) polygon-tagged by
current administrative boundaries. Preserves already VERIFIED + boundary-PASS coordinates without
silent overwrites unless explicitly forced, and keeps actual MARKET_EXACT coordinates distinct
from settlement/post-office proxies.
"""

import argparse
import json
import re
from collections import Counter, defaultdict
from collections.abc import Iterator
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import yaml
from shapely.geometry import MultiPolygon, Point
from shapely.strtree import STRtree

from farmmargin.domain.admin import load_admin_history
from farmmargin.domain.boundaries import BoundarySet, boundary_set, relation_from_full
from farmmargin.domain.locations import CoordinateClaim, distance_m, resolve_market
from farmmargin.domain.place_names import Candidate, district_key, market_place, name_key, pick

ROOT = Path(__file__).resolve().parents[1]
# "Cumbum S.O (Prakasam)", "Allagadda MDG S.O", "Akividu S.O": optional MDG, office suffix, qualifier
_OFFICE = re.compile(r"^(?P<name>.+?)(?:\s+MDG)?(?:\s+[HSB]\.?\s?O\.?)?(?:\s*\([^)]*\))?$")
_RANK = {"HO": 0, "PO": 1, "BO": 2}  # head, sub and branch office
Q6 = Decimal("0.000001")


def _load(path: Path) -> Any:
    return yaml.safe_load(path.read_text("utf-8"))


def _coordinate(lat: str, lon: str, box: dict[str, float]) -> tuple[Decimal, Decimal] | None:
    try:
        a, b = Decimal(lat.strip()), Decimal(lon.strip())
    except (InvalidOperation, AttributeError):
        return None
    if not (box["south"] <= a <= box["north"] and box["west"] <= b <= box["east"]):
        return None  # missing, zero, swapped or outside the state: never repaired
    return a.quantize(Q6), b.quantize(Q6)


def _swapped(lat: str, lon: str, box: dict[str, float]) -> bool:
    """True when the values only fit the state with latitude and longitude exchanged."""
    try:
        return _coordinate(lon, lat, box) is not None and _coordinate(lat, lon, box) is None
    except (InvalidOperation, AttributeError):
        return False


def dop_candidates(
    path: Path, state_name: str, box: dict[str, float], stats: Counter[str]
) -> tuple[list[Candidate], dict[str, str]]:
    """Offices of one state (the API filter is a text match, so the state is checked exactly)."""
    found: list[Candidate] = []
    retrieved: dict[str, str] = {}
    for line in path.read_text("utf-8").splitlines():
        page = json.loads(line)
        for record in page["records"]:
            if record["statename"].strip().upper() != state_name.strip().upper():
                continue
            stats["dop_state_rows"] += 1
            match = _OFFICE.fullmatch(record["officename"].strip())
            point = _coordinate(record["latitude"], record["longitude"], box)
            if match is None or point is None or record["officetype"] not in _RANK:
                stats["dop_unusable"] += 1
                stats["dop_swapped_lat_lon"] += _swapped(
                    record["latitude"], record["longitude"], box
                )
                continue
            reference = f"{record['officename'].strip()}|{record['pincode']}"
            found.append(
                Candidate(
                    reference=reference,
                    name=match["name"],
                    lat=point[0],
                    lon=point[1],
                    districts=(record["district"],),
                    rank=_RANK[record["officetype"]],
                )
            )
            retrieved[reference] = page["retrieved_at"]
    return found, retrieved


def wikidata_candidates(
    path: Path, box: dict[str, float], stats: Counter[str], valid_district_keys: set[str]
) -> tuple[list[Candidate], dict[str, str]]:
    items: dict[tuple[str, Decimal, Decimal], dict[str, Any]] = {}
    for line in path.read_text("utf-8").splitlines():
        tile = json.loads(line)
        for row in tile["rows"]:
            point = _coordinate(row["lat"]["value"], row["lon"]["value"], box)
            if point is None:
                stats["wikidata_swapped_lat_lon"] += _swapped(
                    row["lat"]["value"], row["lon"]["value"], box
                )
                continue
            qid = row["item"]["value"].rsplit("/", 1)[1]
            item = items.setdefault(
                (qid, *point),
                {"names": set(), "districts": set(), "retrieved_at": tile["retrieved_at"]},
            )
            item["names"].add(row["label"]["value"])
            for level in ("a1label", "a2label", "a3label", "a4label"):
                label = row.get(level, {}).get("value", "")
                if not label:
                    continue
                if (
                    label.lower().endswith(" district")
                    or district_key(label) in valid_district_keys
                ):
                    item["districts"].add(label)
    found, retrieved = [], {}
    for (qid, lat, lon), item in sorted(items.items()):
        reference = f"https://www.wikidata.org/wiki/{qid}"
        for name in sorted(item["names"]):
            found.append(
                Candidate(
                    reference=reference,
                    name=name,
                    lat=lat,
                    lon=lon,
                    districts=tuple(sorted(item["districts"])),
                    rank=0,
                )
            )
        retrieved[reference] = item["retrieved_at"]
    return found, retrieved


def _build_district_locator(
    state_id: str, osm_dir: Path, listing_path: Path, on_date: date
) -> tuple[STRtree, list[str], list[MultiPolygon], dict[str, str], BoundarySet]:
    history = load_admin_history(ROOT / f"data/reference/admin/{state_id}-admin-history.yaml")
    relations = [
        relation_from_full(json.loads(p.read_text("utf-8"))["osm"])
        for p in sorted(osm_dir.glob("*.json"))
    ]
    names: dict[str, str] = {}
    id_to_name: dict[str, str] = {}
    for rel in relations:
        raw_name = rel["tags"].get("name", "")
        clean = raw_name.replace(" District", "").strip()
        version = history.resolve(clean, on_date)
        if version is None:
            raise SystemExit(f"Boundary name not in reviewed register: {raw_name!r}")
        names[raw_name] = version.district_id
        id_to_name[version.district_id] = clean
    listing = json.loads(listing_path.read_text("utf-8"))
    era = history.era_on(on_date)
    assert era is not None
    bset = boundary_set(
        relations,
        names,
        source="openstreetmap",
        licence="ODbL-1.0",
        era=era.era,
        data_timestamp=listing["osm3s"]["timestamp_osm_base"],
    )
    did_list = list(bset.districts)
    polys = [bset._shapes[did] for did in did_list]  # exact boundary polygons loaded from ODbL data
    return STRtree(polys), did_list, polys, id_to_name, bset


def osm_candidates(
    osm_path: Path,
    box: dict[str, float],
    locator: tuple[STRtree, list[str], list[MultiPolygon], dict[str, str], BoundarySet],
    stats: Counter[str],
) -> tuple[
    tuple[list[Candidate], dict[str, str]],
    tuple[list[Candidate], dict[str, str]],
]:
    """Return independent (osm_settlements, osm_marketplaces) candidates inside state district polygons."""
    tree, did_list, polys, id_to_name, _ = locator
    settlements: list[Candidate] = []
    sett_ret: dict[str, str] = {}
    markets_out: list[Candidate] = []
    mkt_ret: dict[str, str] = {}
    place_rank = {"city": 0, "town": 1, "suburb": 2, "village": 3}

    seen: set[tuple[str, str, str]] = set()
    for line in osm_path.read_text("utf-8").splitlines():
        if not line.strip():
            continue
        tile = json.loads(line)
        ret_at = tile["retrieved_at"]
        for el in tile.get("elements", []):
            tags = el.get("tags") or {}
            lat_raw = (
                el.get("lat") if el.get("lat") is not None else (el.get("center") or {}).get("lat")
            )
            lon_raw = (
                el.get("lon") if el.get("lon") is not None else (el.get("center") or {}).get("lon")
            )
            if lat_raw is None or lon_raw is None:
                continue
            pt_dec = _coordinate(str(lat_raw), str(lon_raw), box)
            if pt_dec is None:
                continue
            pt = Point(float(pt_dec[1]), float(pt_dec[0]))
            district_name: str | None = None
            for idx in tree.query(pt):
                if polys[int(idx)].contains(pt):
                    district_name = id_to_name[did_list[int(idx)]]
                    break
            if district_name is None:
                stats["osm_outside_state_skipped"] += 1
                continue

            osm_type = str(el["type"])
            osm_id = str(el["id"])
            reference = f"https://www.openstreetmap.org/{osm_type}/{osm_id}"
            raw_names: set[str] = set()
            for tag_key in ("name", "name:en", "official_name", "alt_name"):
                val = tags.get(tag_key)
                if val:
                    for part in str(val).split(";"):
                        cleaned = re.sub(
                            r"(?i)\b(?:agricultural\s+market\s+(?:committee|yard)|apmc|amc|market\s+yard|rythu\s+bazaar)\b",
                            " ",
                            part,
                        ).strip(" -()")
                        if cleaned:
                            raw_names.add(cleaned)

            if tags.get("amenity") == "marketplace":
                mkt_ret[reference] = ret_at
                for nm in sorted(raw_names):
                    k = ("mkt", reference, nm)
                    if k not in seen:
                        seen.add(k)
                        markets_out.append(
                            Candidate(
                                reference=reference,
                                name=nm,
                                lat=pt_dec[0],
                                lon=pt_dec[1],
                                districts=(district_name,),
                                rank=0,
                            )
                        )
            elif tags.get("place") in place_rank:
                sett_ret[reference] = ret_at
                rk = place_rank[str(tags["place"])]
                for nm in sorted(raw_names):
                    k = ("set", reference, nm)
                    if k not in seen:
                        seen.add(k)
                        settlements.append(
                            Candidate(
                                reference=reference,
                                name=nm,
                                lat=pt_dec[0],
                                lon=pt_dec[1],
                                districts=(district_name,),
                                rank=rk,
                            )
                        )
    return (settlements, sett_ret), (markets_out, mkt_ret)


def markets(state_id: str) -> Iterator[tuple[str, str, list[str], list[str]]]:
    """(market_id, current district ID, its names, district names it was reported under)."""
    registry = _load(ROOT / "data/reference/markets" / f"{state_id}.yaml")
    aliases = _load(ROOT / "data/reference/market_aliases" / f"{state_id}.yaml")
    districts = {
        d["id"]: d["name"]
        for d in _load(ROOT / "data/reference/admin" / f"{state_id}-districts.yaml")["districts"]
    }
    names: dict[str, list[str]] = defaultdict(list)
    for entry in aliases["entries"]:
        if entry["kind"] == "market" and entry["status"] == "MAPPED":
            names[entry["canonical_id"]].append(entry["alias"])
    for market in registry["markets"]:
        ids = {market["current_district"], *(r["district"] for r in market["reported_under"])}
        yield (
            market["market_id"],
            market["current_district"],
            sorted(names[market["market_id"]]),
            sorted(districts.get(i, i.split(".", 1)[1].replace("-", " ")) for i in ids),
        )


def _load_preserved(
    claims_path: Path | None, checks_path: Path | None
) -> dict[str, dict[str, Any]]:
    if (
        claims_path is None
        or checks_path is None
        or not claims_path.exists()
        or not checks_path.exists()
    ):
        return {}
    checks = json.loads(checks_path.read_text("utf-8"))["markets"]
    preserved: dict[str, dict[str, Any]] = {}
    for line in claims_path.read_text("utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        lid = rec["location_id"]
        if checks.get(lid, {}).get("decision") == "PASS":
            preserved[lid] = rec
    return preserved


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dop", required=True, type=Path)
    parser.add_argument("--wikidata", required=True, type=Path)
    parser.add_argument(
        "--osm", type=Path, default=None, help="optional OSM places JSONL (ODbL 1.0)"
    )
    parser.add_argument("--osm-dir", type=Path, default=ROOT / "artifacts/admin/osm_full")
    parser.add_argument(
        "--listing", type=Path, default=ROOT / "artifacts/admin/osm_ap_districts.json"
    )
    parser.add_argument("--preserve-claims", type=Path, default=None)
    parser.add_argument("--preserve-checks", type=Path, default=None)
    parser.add_argument("--state-name", required=True, help="exactly as DoP spells it")
    parser.add_argument("--out", required=True, type=Path, help="claims JSONL")
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args()
    rules = _load(ROOT / "data/reference/locations/market_coordinate_rules.yaml")
    box, tolerance, config = rules["state_bbox"], int(rules["tolerance_m"]), rules["sources"]
    state_id = str(rules["state_id"])
    valid_dkeys = {
        district_key(d["name"])
        for d in _load(ROOT / "data/reference/admin" / f"{state_id}-districts.yaml")["districts"]
    }
    stats: Counter[str] = Counter()
    sources: dict[str, tuple[list[Candidate], dict[str, str], dict[str, Any]]] = {
        f"dop_pincode_directory@{config['dop_pincode_directory']['version']}": (
            *dop_candidates(args.dop, args.state_name, box, stats),
            config["dop_pincode_directory"],
        ),
        "wikidata": (
            *wikidata_candidates(args.wikidata, box, stats, valid_dkeys),
            config["wikidata"],
        ),
    }
    bset: BoundarySet | None = None
    if args.osm is not None and args.osm.exists():
        locator = _build_district_locator(state_id, args.osm_dir, args.listing, date(2026, 12, 7))
        bset = locator[4]
        (osm_set, sett_ret), (osm_mkt, mkt_ret) = osm_candidates(args.osm, box, locator, stats)
        sources["osm_settlements"] = (osm_set, sett_ret, config["osm_settlements"])
        if osm_mkt:
            sources["osm_marketplaces"] = (osm_mkt, mkt_ret, config["osm_marketplaces"])

    preserved = _load_preserved(args.preserve_claims, args.preserve_checks)
    picked: dict[str, dict[str, Any]] = {}
    for market_id, district_id, names, district_names in markets(state_id):
        if market_id in preserved:
            stats["preserved_verified"] += 1
            continue
        claims: dict[str, tuple[CoordinateClaim, Candidate]] = {}
        reasons: dict[str, list[str]] = {}
        for source, (candidates, retrieved, rule) in sources.items():
            picks = [
                pick(
                    market_place(n),
                    candidates,
                    district_names,
                    tolerance_m=tolerance,
                    require_district=bool(rule["require_district"]),
                )
                for n in names
            ]
            chosen = {p.candidate.reference: p.candidate for p in picks if p.candidate}
            reasons[source] = sorted({p.reason for p in picks})
            if len(chosen) != 1:
                reasons[source] += ["NAMES_DISAGREE"] if chosen else []
                continue
            (best,) = chosen.values()
            claims[source] = (
                CoordinateClaim(
                    source=source,
                    reference=best.reference,
                    kind=rule["kind"],
                    lat=best.lat,
                    lon=best.lon,
                    precision_m=int(rule["precision_m"]),
                    retrieved_at=datetime.fromisoformat(retrieved[best.reference]),
                ),
                best,
            )
        picked[market_id] = {
            "district_id": district_id,
            "names": names,
            "claims": claims,
            "reasons": reasons,
        }

    # One source record claimed for two markets whose places differ cannot be right for both.
    users: dict[tuple[str, str], set[str]] = defaultdict(set)
    for market_id, item in picked.items():
        for source, (claim, _) in item["claims"].items():
            users[(source, claim.reference)].add(market_id)
    for (source, _), ids in users.items():
        places = {name_key(market_place(n).place) for i in ids for n in picked[i]["names"][:1]}
        if len(ids) > 1 and len(places) > 1:
            for market_id in ids:
                del picked[market_id]["claims"][source]
                picked[market_id]["reasons"][source].append("DUPLICATE_POINT")
                stats["duplicate_point_claims_dropped"] += 1

    lines, report = [], []
    for market_id, district_id, names, district_names in markets(state_id):
        if market_id in preserved:
            rec = preserved[market_id]
            stats["VERIFIED"] += 1
            lines.append(json.dumps(rec, sort_keys=True))
            report.append(
                {
                    "market_id": market_id,
                    "names": names,
                    "status": "VERIFIED",
                    "preserved_existing": True,
                    "reasons": {"preserved": ["EXISTING_VERIFIED_PASS"]},
                    "district_checked": True,
                    "places": [market_place(n).place for n in names],
                }
            )
            continue
        item = picked[market_id]
        d_keys = {district_key(dn) for dn in district_names}
        # Prune ONLY provably out-of-district outlier claims when >=2 district-valid sources agree
        if bset is not None and len(item["claims"]) >= 3:
            entries_list = list(item["claims"].items())
            in_dist = {
                s: clm
                for s, (clm, _) in entries_list
                if bset.check(clm.lat, clm.lon, district_id, clm.precision_m)
                in ("INSIDE", "NEAR_BORDER")
            }
            for s, (clm, cand) in entries_list:
                verdict = bset.check(clm.lat, clm.lon, district_id, clm.precision_m)
                if verdict in ("OUTSIDE", "OUTSIDE_STATE") and len(in_dist) >= 2:
                    others = [v for k, v in in_dist.items() if k != s]
                    if all(
                        distance_m(a.lat, a.lon, b.lat, b.lon)
                        <= tolerance + a.precision_m + b.precision_m
                        for i, a in enumerate(others)
                        for b in others[i + 1 :]
                    ):
                        del item["claims"][s]
                        item["reasons"][s].append(f"DROPPED_BOUNDARY_{verdict}")
                        stats["dropped_boundary_outliers"] += 1
                elif (
                    s.startswith("dop_pincode_directory")
                    and not any(district_key(cd) in d_keys for cd in cand.districts)
                    and len(in_dist) >= 2
                ):
                    others = [(k, v) for k, (v, _) in item["claims"].items() if k != s]
                    if (
                        len(others) >= 2
                        and all(
                            distance_m(a.lat, a.lon, b.lat, b.lon) <= 5000
                            for i, (_, a) in enumerate(others)
                            for _, b in others[i + 1 :]
                        )
                        and all(
                            distance_m(clm.lat, clm.lon, b.lat, b.lon) > 15000 for _, b in others
                        )
                    ):
                        del item["claims"][s]
                        item["reasons"][s].append("DROPPED_WRONG_DISTRICT_DOP_COLLISION")
                        stats["dropped_wrong_district_dop"] += 1
        final = [claim for claim, _ in item["claims"].values()]
        resolved = (
            resolve_market(market_id, names[0], district_id, final, tolerance_m=tolerance)
            if final
            else None
        )
        status = resolved.status if resolved is not None else "NO_CLAIM"
        stats[status] += 1
        wiki = item["claims"].get("wikidata")
        osm_s = item["claims"].get("osm_settlements")
        osm_m = item["claims"].get("osm_marketplaces")
        district_checked = bool(
            (wiki and wiki[1].districts)
            or (osm_s and osm_s[1].districts)
            or (osm_m and osm_m[1].districts)
        )
        if status == "VERIFIED":
            stats["verified_with_district_check"] += district_checked
        report.append(
            {
                "market_id": market_id,
                "names": names,
                "status": status,
                "preserved_existing": False,
                "represents": resolved.represents if resolved is not None else None,
                "reasons": item["reasons"],
                "district_checked": district_checked,
                "places": [market_place(n).place for n in names],
            }
        )
        if final:
            lines.append(
                json.dumps(
                    {
                        "location_id": market_id,
                        "name": names[0],
                        "admin_scope": district_id,
                        "claims": [json.loads(c.model_dump_json()) for c in final],
                    },
                    sort_keys=True,
                )
            )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text("".join(line + "\n" for line in lines), "utf-8")
    args.report.write_text(
        json.dumps(
            {"stats": dict(sorted(stats.items())), "markets": report}, indent=1, sort_keys=True
        ),
        "utf-8",
    )
    print(json.dumps(dict(sorted(stats.items()))))


if __name__ == "__main__":
    main()
