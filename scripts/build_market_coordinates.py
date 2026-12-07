"""Build reviewed coordinate claims for a state's markets from harvested sources (CD-P03-03).

Offline and deterministic. Inputs are the market registry, its alias table, the reviewed rules in
data/reference/locations/market_coordinate_rules.yaml, and the harvests made by
scripts/harvest_pincode_directory.py and scripts/harvest_wikidata_places.py (kept in artifacts/).
Each source picks its own place for each market, or abstains. The output is one JSON line per
market that has at least one claim, in the input format of scripts/plan_market_weather.py, plus a
review report that lists every abstention with its reason.
"""

import argparse
import json
import re
from collections import Counter, defaultdict
from collections.abc import Iterator
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import yaml

from farmmargin.domain.locations import CoordinateClaim, resolve_market
from farmmargin.domain.place_names import Candidate, market_place, name_key, pick

ROOT = Path(__file__).resolve().parents[1]
# "Cumbum S.O (Prakasam)", "Akividu S.O", "Damacherla": office suffix and qualifier are optional
_OFFICE = re.compile(r"^(?P<name>.+?)(?:\s+[HSB]\.?\s?O\.?)?(?:\s*\([^)]*\))?$")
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
            if record["statename"] != state_name:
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
            found.append(Candidate(reference=reference, name=match["name"], lat=point[0],
                                   lon=point[1], districts=(record["district"],),
                                   rank=_RANK[record["officetype"]]))  # fmt: skip
            retrieved[reference] = page["retrieved_at"]
    return found, retrieved


def wikidata_candidates(
    path: Path, box: dict[str, float], stats: Counter[str]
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
            item = items.setdefault((qid, *point), {"names": set(), "districts": set(),
                                                    "retrieved_at": tile["retrieved_at"]})  # fmt: skip
            item["names"].add(row["label"]["value"])
            for level in ("a1label", "a2label"):
                label = row.get(level, {}).get("value", "")
                if label.lower().endswith(" district"):
                    item["districts"].add(label)
    found, retrieved = [], {}
    for (qid, lat, lon), item in sorted(items.items()):
        reference = f"https://www.wikidata.org/wiki/{qid}"
        for name in sorted(item["names"]):
            found.append(Candidate(reference=reference, name=name, lat=lat, lon=lon,
                                   districts=tuple(sorted(item["districts"])), rank=0))  # fmt: skip
        retrieved[reference] = item["retrieved_at"]
    return found, retrieved


def markets(state_id: str) -> Iterator[tuple[str, str, list[str], list[str]]]:
    """(market_id, current district ID, its names, district names it was reported under)."""
    registry = _load(ROOT / "data/reference/markets" / f"{state_id}.yaml")
    aliases = _load(ROOT / "data/reference/market_aliases" / f"{state_id}.yaml")
    districts = {d["id"]: d["name"] for d in
                 _load(ROOT / "data/reference/admin" / f"{state_id}-districts.yaml")["districts"]}  # fmt: skip
    names: dict[str, list[str]] = defaultdict(list)
    for entry in aliases["entries"]:
        if entry["kind"] == "market" and entry["status"] == "MAPPED":
            names[entry["canonical_id"]].append(entry["alias"])
    for market in registry["markets"]:
        ids = {market["current_district"], *(r["district"] for r in market["reported_under"])}
        yield (market["market_id"], market["current_district"], sorted(names[market["market_id"]]),
               sorted(districts.get(i, i.split(".", 1)[1].replace("-", " ")) for i in ids))  # fmt: skip


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dop", required=True, type=Path)
    parser.add_argument("--wikidata", required=True, type=Path)
    parser.add_argument("--state-name", required=True, help="exactly as DoP spells it")
    parser.add_argument("--out", required=True, type=Path, help="claims JSONL")
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args()
    rules = _load(ROOT / "data/reference/locations/market_coordinate_rules.yaml")
    box, tolerance, config = rules["state_bbox"], int(rules["tolerance_m"]), rules["sources"]
    stats: Counter[str] = Counter()
    sources = {
        f"dop_pincode_directory@{config['dop_pincode_directory']['version']}":
            (*dop_candidates(args.dop, args.state_name, box, stats), config["dop_pincode_directory"]),
        "wikidata": (*wikidata_candidates(args.wikidata, box, stats), config["wikidata"]),
    }  # fmt: skip
    picked: dict[str, dict[str, Any]] = {}
    for market_id, district_id, names, district_names in markets(rules["state_id"]):
        claims: dict[str, tuple[CoordinateClaim, Candidate]] = {}
        reasons: dict[str, list[str]] = {}
        for source, (candidates, retrieved, rule) in sources.items():
            picks = [pick(market_place(n), candidates, district_names, tolerance_m=tolerance,
                          require_district=bool(rule["require_district"])) for n in names]  # fmt: skip
            chosen = {p.candidate.reference: p.candidate for p in picks if p.candidate}
            reasons[source] = sorted({p.reason for p in picks})
            if len(chosen) != 1:  # several names of one market picking different places: abstain
                reasons[source] += ["NAMES_DISAGREE"] if chosen else []
                continue
            (best,) = chosen.values()
            claims[source] = (CoordinateClaim(
                source=source, reference=best.reference, kind=rule["kind"], lat=best.lat, lon=best.lon,
                precision_m=int(rule["precision_m"]),
                retrieved_at=datetime.fromisoformat(retrieved[best.reference]),
            ), best)  # fmt: skip
        picked[market_id] = {"district_id": district_id, "names": names, "claims": claims,
                             "reasons": reasons}  # fmt: skip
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
    for market_id, item in picked.items():
        final = [claim for claim, _ in item["claims"].values()]
        names, district_id = item["names"], item["district_id"]
        status = (resolve_market(market_id, names[0], district_id, final, tolerance_m=tolerance).status
                  if final else "NO_CLAIM")  # fmt: skip
        stats[status] += 1
        wiki = item["claims"].get("wikidata")
        district_checked = bool(wiki and wiki[1].districts)
        if status == "VERIFIED":
            stats["verified_with_district_check"] += district_checked
        report.append({"market_id": market_id, "names": names, "status": status,
                       "reasons": item["reasons"], "district_checked": district_checked,
                       "places": [market_place(n).place for n in names]})  # fmt: skip
        if final:
            lines.append(json.dumps({"location_id": market_id, "name": names[0],
                                     "admin_scope": district_id,
                                     "claims": [json.loads(c.model_dump_json()) for c in final]},
                                    sort_keys=True))  # fmt: skip
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text("".join(line + "\n" for line in lines), "utf-8")
    args.report.write_text(json.dumps({"stats": dict(sorted(stats.items())), "markets": report},
                                      indent=1, sort_keys=True), "utf-8")  # fmt: skip
    print(json.dumps(dict(sorted(stats.items()))))


if __name__ == "__main__":
    main()
