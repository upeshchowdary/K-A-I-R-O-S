"""Reproduce the held-market evidence dossier from the retained AP provider harvests."""

import hashlib
import json
from collections import defaultdict
from decimal import Decimal
from itertools import combinations
from pathlib import Path
from typing import Any

import yaml

from farmmargin.domain.locations import distance_m
from farmmargin.domain.place_names import name_key
from scripts.build_market_coordinates import _OFFICE

ROOT = Path(__file__).resolve().parents[1]
LOC = ROOT / "artifacts/loc"
REF = ROOT / "data/reference"
ALT = {
    "b-n-kandriga-apmc": ["Buchinaidu Kandriga", "Buchinaidu Khandriga"],
    "koilkunta-apmc": ["Koilkuntla", "Koilakuntla"],
    "v-kota-sub-yard-of-amc-palamaneru": ["Venkatagirikota", "Venkatagiri Kota"],
    "vijayanagaram-apmc": ["Vizianagaram"],
    "madanapalli-apmc": ["Madanapalle"],
    "jaggampet-apmc": ["Jaggampeta"],
    "narsapuram-apmc": ["Narasapuram"],
    "samalkot-apmc": ["Samalkota"],
}
HOLD = {
    "nandigama-apmc": "Postal match 521185 is outside the intended NTR locality.",
    "narsapuram-apmc": "N.Narsapuram B.O 515803 refers to a different locality.",
    "allagadda-apmc": "Same postal coordinates as Atmakur in Nandyal; no yard identification.",
    "atmakur-nandyal-district-apmc": "Same postal coordinates as Allagadda; no yard identification.",
    "kandukur-apmc": "Postal point outside the district. A longitude correction requires source evidence.",
    "naidupet-apmc": "Naidupet B.O 523246 is a different locality.",
    "polavaram-apmc": "Polavaram B.O 521214 is a different locality near Nuzvid.",
    "ravulapalem-kothapeta-apmc": "Ravulapalem S.O 533238 point fails the boundary check.",
    "udayagiri-apmc": "Postal point conflicts with the two settlement claims.",
}


def pages(name: str) -> list[dict[str, Any]]:
    return [json.loads(s) for s in (LOC / name).read_text("utf8").splitlines() if s]


def main() -> None:
    review = json.loads((LOC / "IN-AP_market_coordinates_report.json").read_bytes())["markets"]
    boundary = json.loads((REF / "locations/IN-AP.boundary-checks.json").read_bytes())["markets"]
    claims = {
        r["location_id"]: r["claims"]
        for r in map(
            json.loads, (REF / "locations/IN-AP.market-claims.jsonl").read_text("utf8").splitlines()
        )
    }
    registry = {
        r["market_id"]: r
        for r in yaml.safe_load((REF / "markets/IN-AP.yaml").read_bytes())["markets"]
    }
    held = [r for r in review if r["status"] != "VERIFIED"]
    index: dict[str, set[str]] = defaultdict(set)
    evidence: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
    for row in held:
        mid = row["market_id"]
        for label in [*row["places"], *ALT.get(mid.split(".")[-1], [])]:
            index[name_key(label)].add(mid)

    def add(
        label: str,
        ref: str,
        kind: str,
        lat: object,
        lon: object,
        page: dict[str, Any],
        district: str = "",
    ) -> None:
        for mid in index.get(name_key(label), set()):
            evidence[mid][ref] = dict(
                name=label,
                reference=ref,
                kind=kind,
                lat=lat,
                lon=lon,
                source_district=district,
                retrieved_at=page["retrieved_at"],
                confidence="NAME_MATCH_ONLY",
            )

    for page in pages("dop_pincode_IN-AP.jsonl"):
        for r in page["records"]:
            match = _OFFICE.fullmatch(r["officename"].strip())
            label = match["name"] if match else r["officename"]
            add(
                label,
                f"DoP:{r['officename']}|{r['pincode']}",
                "POST_OFFICE",
                r["latitude"],
                r["longitude"],
                page,
                r["district"],
            )
    for page in pages("osm_IN-AP_places.jsonl"):
        for r in page["elements"]:
            tags = r["tags"]
            add(
                tags.get("name", ""),
                f"https://www.openstreetmap.org/{r['type']}/{r['id']}",
                "MARKETPLACE_POI" if "amenity" in tags else "SETTLEMENT_POINT",
                r["lat"],
                r["lon"],
                page,
            )
    for page in pages("wd/IN-AP_tiles.jsonl"):
        for r in page["rows"]:
            add(
                r["label"]["value"],
                r["item"]["value"],
                "SETTLEMENT_CANDIDATE",
                r["lat"]["value"],
                r["lon"]["value"],
                page,
            )

    footprints = json.loads((LOC / "market_footprints.json").read_bytes())
    output = []
    for row in sorted(held, key=lambda r: r["market_id"]):
        mid = row["market_id"]
        slug = mid.split(".")[-1]
        retained = claims.get(mid, [])
        separations = [
            {
                "sources": [a["source"], b["source"]],
                "metres": round(
                    distance_m(
                        Decimal(a["lat"]), Decimal(a["lon"]), Decimal(b["lat"]), Decimal(b["lon"])
                    )
                ),
            }
            for a, b in combinations(retained, 2)
        ]
        named_areas = [
            f
            for f in footprints["features"]
            if any(
                len(key) >= 5 and key in name_key(f["name"])
                for key in (name_key(place) for place in [*row["places"], *ALT.get(slug, [])])
            )
        ]
        look = LOC / "nominatim" / f"{mid}.json"
        output.append(
            dict(
                market_id=mid,
                names=row["names"],
                search_variants=ALT.get(slug, []),
                current_district=registry[mid]["current_district"],
                observed_membership=registry[mid]["reported_under"],
                historical_legal_membership="UNCONFIRMED",
                status=row["status"],
                disposition="HELD",
                boundary=boundary.get(mid),
                retained_claims=retained,
                routing_eligible=False,
                claim_separation=separations,
                footprint_name_matches=named_areas,
                footprint_source=footprints["source"],
                footprint_retrieved_at=footprints["retrieved_at"],
                nominatim=json.loads(look.read_bytes()) if look.exists() else None,
                rationale=HOLD.get(
                    slug,
                    {
                        "CONFLICT": "Retained sources disagree; no adjudicated yard point.",
                        "NO_CLAIM": "No accepted point; possible place names require corroboration.",
                        "UNVERIFIED": "One retained source; no independent yard confirmation.",
                    }[row["status"]],
                ),
                candidates=sorted(evidence[mid].values(), key=lambda r: r["reference"]),
            )
        )
    path = REF / "locations/IN-AP.held-market-candidates.jsonl"
    body = "".join(
        json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in output
    ).encode()
    path.write_bytes(body)
    print(len(output), hashlib.sha256(body).hexdigest())


if __name__ == "__main__":
    main()
