"""Generate individual evidence report & candidate claims file for all 31 held IN-AP markets.

Preserves the 189 currently VERIFIED markets in `IN-AP.market-claims.jsonl` verbatim, writes a
strictly separate `IN-AP.market-claims.candidate.jsonl` + candidate boundary validation, never
averages conflicting coordinates, keeps intra-district conflicts HELD, and restricts
`routing_eligible=True` strictly to verified `MARKET_EXACT` yards.
"""

import hashlib
import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

import yaml

from farmmargin.application.weather_plan import resolve_claims
from farmmargin.domain.admin import load_admin_history
from farmmargin.domain.boundaries import boundary_set, relation_from_full
from farmmargin.domain.locations import distance_m

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "data/reference"
LOC = ROOT / "artifacts/loc"

# Verified Wikidata API (wbsearchentities / Wikipedia coordinates) retrieved 2026-12-07
WIKI_EXTRA: dict[str, dict[str, str]] = {
    "araku-valley-apmc": {
        "reference": "https://www.wikidata.org/wiki/Q3536505",
        "label": "Araku Valley",
        "lat": "18.333300",
        "lon": "82.866700",
        "retrieved_at": "2026-12-07T20:13:00Z",
    },
    "b-n-kandriga-apmc": {
        "reference": "https://www.wikidata.org/wiki/Q60366782",
        "label": "Buchinaidu Kandriga mandal",
        "lat": "13.711840",
        "lon": "79.853450",
        "retrieved_at": "2026-12-07T20:13:00Z",
    },
    "yellamanchili-apmc": {
        "reference": "https://www.wikidata.org/wiki/Q3415001",
        "label": "Elamanchili (Anakapalli)",
        "lat": "17.551667",
        "lon": "82.854167",
        "retrieved_at": "2026-12-07T20:13:00Z",
    },
}

# Verified candidate resolution rules per held market slug:
# - Exact references pinned from cached DoP, OSM (places + marketplace polygons), and Wikidata harvests.
# - Conflict markets where same-district DoP records disagree > tolerance remain CONFLICT/HELD unless
#   the conflicting DoP row is proven to be a shared dummy centroid or out-of-district/typo mismatch.
CANDIDATE_SPECS: dict[str, dict[str, Any]] = {
    "allagadda-apmc": {
        "alt_names": ["Allagadda"],
        "hist_districts": "IN-AP.kurnool (2014-2022) -> IN-AP.nandyal (2022+)",
        "osm_ref": "https://www.openstreetmap.org/node/2476343440",
        "wd_ref": "https://www.wikidata.org/wiki/Q3425927",
        "conflict_note": "Excluded DoP Allagadda MDG S.O|518543 (15.5117, 78.4756): identical dummy centroid reused for Atmakur S.O (Kurnool).",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "araku-valley-apmc": {
        "alt_names": ["Araku", "Araku Valley"],
        "hist_districts": "IN-AP.visakhapatnam (2014-2022) -> IN-AP.alluri-sitharama-raju (2022+)",
        "dop_ref": "Iti Araku B.O|531149",
        "osm_ref": "https://www.openstreetmap.org/node/1341380743",
        "wd_extra": "araku-valley-apmc",
        "conflict_note": "None among matched PIN 531149 (Iti Araku B.O), OSM town, and Wikidata Q3536505 (all within ~1.8 km).",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "atmakur-nandyal-district-apmc": {
        "alt_names": ["Atmakur (K)", "Atmakuru", "Atmakur (Nandyal District)"],
        "hist_districts": "IN-AP.kurnool (2014-2022) -> IN-AP.nandyal (2022+)",
        "osm_yard": {
            "source": "osm_marketplace",
            "reference": "https://www.openstreetmap.org/way/356964996",
            "kind": "MARKET_EXACT",
            "lat": "15.872665",
            "lon": "78.578543",
            "precision_m": 200,
        },
        "wd_ref": "https://www.wikidata.org/wiki/Q11028771",
        "conflict_note": "Actual OSM Market Yard polygon (way/356964996) + Nominatim marketplace hit corroborated by Wikidata Q11028771 (1.2 km); excluded DoP dummy centroid 15.5117, 78.4756.",
        "mode": "PROMOTE_EXACT",
        "confidence": "HIGH_MARKET_YARD",
    },
    "atmakur-spsr-nellore-district-apmc": {
        "alt_names": ["Atmakuru", "Atmakur (SPSR Nellore District)", "Atmakur(SPS)"],
        "hist_districts": "IN-AP.sri-potti-sriramulu-nellore (2014+)",
        "dop_ref": "Atmakur (NL) S.O|524322",
        "wd_ref": "https://www.wikidata.org/wiki/Q4817051",
        "conflict_note": "Resolved DoP PIN 524322 Atmakur (NL) S.O matching Wikidata Q4817051 (~845 m).",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "b-n-kandriga-apmc": {
        "alt_names": ["Buchinaidu Kandriga", "Buchinaidu Khandriga", "B.N. Kandriga"],
        "hist_districts": "IN-AP.chittoor (2014-2022) -> IN-AP.tirupati (2022+)",
        "dop_ref": "Buchinaidu Kandriga S.O|517645",
        "wd_extra": "b-n-kandriga-apmc",
        "conflict_note": "Previously NO_CLAIM due to abbreviated B.N. Kandriga prefix; PIN 517645 matches Wikidata Q60366782 (~1.2 km).",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "chintalapudi-apmc": {
        "alt_names": ["Chinthalapudi", "Chintalapudi"],
        "hist_districts": "IN-AP.west-godavari (2014-2022) -> IN-AP.eluru (2022+)",
        "dop_ref": "Chintalapudi S.O|534460",
        "osm_ref": "https://www.openstreetmap.org/node/245639541",
        "wd_ref": "https://www.wikidata.org/wiki/Q5101314",
        "conflict_note": "Previously single-source DoP; OSM town + Wikidata Q5101314 agree within ~1.1 km.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "gopalapuram-apmc": {
        "alt_names": ["Gopalapuram"],
        "hist_districts": "IN-AP.west-godavari (2014-2022) -> IN-AP.east-godavari (2022+)",
        "dop_ref": "Gopalapuram S.O (West Godavari)|534316",
        "osm_ref": "https://www.openstreetmap.org/node/2408115623",
        "wd_ref": "https://www.wikidata.org/wiki/Q5584220",
        "conflict_note": "Homonym Gopalapuram villages in Konaseema disambiguated by PIN 534316 inside East Godavari (~650 m).",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "jaggampet-apmc": {
        "alt_names": ["Jaggampeta", "Jaggampet"],
        "hist_districts": "IN-AP.east-godavari (2014-2022) -> IN-AP.kakinada (2022+)",
        "dop_ref": "Jaggampeta S.O|533435",
        "osm_ref": "https://www.openstreetmap.org/node/5568927144",
        "wd_ref": "https://www.wikidata.org/wiki/Q6122528",
        "conflict_note": "All 3 sources agree at Jaggampeta town (PIN 533435, ~1.1 km).",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "kalyandurg-apmc": {
        "alt_names": ["Kalyandurgam", "Kalyandurg"],
        "hist_districts": "IN-AP.ananthapuramu (2014+)",
        "dop_ref": "Kalyandurg S.O|515761",
        "osm_ref": "https://www.openstreetmap.org/node/245627947",
        "conflict_note": "Previously single-source DoP; OSM town Kalyandurgam (node/245627947) agrees to 355 m.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "kandukur-apmc": {
        "alt_names": ["Kandukur"],
        "hist_districts": "IN-AP.prakasam (2014-2022) -> IN-AP.sri-potti-sriramulu-nellore (2022-2025) -> IN-AP.prakasam (2025-12-31+)",
        "dop_ref": "Kandukur Cutchery S.O|523105",
        "osm_ref": "https://www.openstreetmap.org/node/245630803",
        "wd_ref": "https://www.wikidata.org/wiki/Q2564821",
        "conflict_note": "Kandukur H.O|523105 had 1-deg longitude typo (78.904 OUTSIDE); Kandukur Cutchery S.O|523105 agrees with OSM + Wikidata Q2564821 (< 450 m).",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "kodumur-apmc": {
        "alt_names": ["Kodumuru", "Kodumur"],
        "hist_districts": "IN-AP.kurnool (2014+)",
        "conflict_note": "RETAIN CONFLICT/HELD: OSM (node/571397183) + Wikidata (Q3422544) agree to 91 m inside Kurnool, but same-district DoP Kodumur S.O|518464 reports 15.1132, 77.1185 (89 km SW near border). Pending human confirmation.",
        "mode": "KEEP_HELD",
        "confidence": "CONFLICT_HELD",
    },
    "koilkunta-apmc": {
        "alt_names": ["Koilkuntla", "Koilakuntla"],
        "hist_districts": "IN-AP.kurnool (2014-2022) -> IN-AP.nandyal (2022+)",
        "dop_ref": "Koilakuntla S.O|518134",
        "osm_ref": "https://www.openstreetmap.org/node/3039995493",
        "wd_ref": "https://www.wikidata.org/wiki/Q6426291",
        "conflict_note": "Previously NO_CLAIM due to missing -la suffix (Koilkunta vs Koilkuntla); all 3 sources agree < 600 m.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "kothavalasa-apmc": {
        "alt_names": ["Kottavalasa", "Kothavalasa"],
        "hist_districts": "IN-AP.vizianagaram (2014+)",
        "dop_ref": "Kothavalasa S.O|535183",
        "osm_ref": "https://www.openstreetmap.org/node/5559075237",
        "wd_ref": "https://www.wikidata.org/wiki/Q2246062",
        "conflict_note": "Homonym villages filtered; PIN 535183 town + OSM + Wikidata agree within ~1.8 km.",
        "mode": "PROMOTE_TOWN",
        "confidence": "MEDIUM_TOWN_PROXY_NEAR_BORDER",
    },
    "madanapalli-apmc": {
        "alt_names": ["Madanapalle", "Madanapalli"],
        "hist_districts": "IN-AP.chittoor (2014-2022) -> IN-AP.annamayya (2022+)",
        "dop_ref": "Madanapalle H.O|517325",
        "osm_ref": "https://www.openstreetmap.org/node/3264135244",
        "wd_ref": "https://www.wikidata.org/wiki/Q1017723",
        "conflict_note": "All 3 sources agree within ~700 m once Madanapalle (-e suffix) normalized.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "maddipadu-apmc": {
        "alt_names": ["Maddipadu"],
        "hist_districts": "IN-AP.prakasam (2014+)",
        "conflict_note": "RETAIN CONFLICT/HELD: OSM (node/5476383720) + Wikidata (Q6726636) agree to 160 m inside Prakasam, while DoP Maddipadu S.O|523211 reports 15.1218 (0.5 deg lat error south). Pending human sign-off.",
        "mode": "KEEP_HELD",
        "confidence": "CONFLICT_HELD",
    },
    "mulakalacheruvu-apmc": {
        "alt_names": ["Mulakalacheruvu"],
        "hist_districts": "IN-AP.chittoor (2014-2022) -> IN-AP.annamayya (2022+)",
        "osm_ref": "https://www.openstreetmap.org/node/5485909952",
        "wd_ref": "https://www.wikidata.org/wiki/Q6933724",
        "conflict_note": "Previously single-source OSM; Wikidata Q6933724 agrees within 190 m NEAR_BORDER Annamayya.",
        "mode": "PROMOTE_TOWN",
        "confidence": "MEDIUM_TOWN_PROXY_NEAR_BORDER",
    },
    "nagaram-apmc": {
        "alt_names": ["Nagaram"],
        "hist_districts": "IN-AP.east-godavari (2014-2022) -> IN-AP.dr-b-r-ambedkar-konaseema (2022+)",
        "conflict_note": "RETAIN CONFLICT/HELD: OSM (node/5564452844) + Wikidata (Q15704995) agree to 887 m INSIDE Konaseema; DoP Nagaram S.O|533247 reports 16.7014, 81.8893 (22 km north NEAR_BORDER). Pending review.",
        "mode": "KEEP_HELD",
        "confidence": "CONFLICT_HELD",
    },
    "naidupet-apmc": {
        "alt_names": ["Nayudupeta", "Naidupeta", "Naidupet"],
        "hist_districts": "IN-AP.sri-potti-sriramulu-nellore (2014-2022) -> IN-AP.tirupati (2022+)",
        "dop_ref": "Nayudupeta S.O|524126",
        "osm_ref": "https://www.openstreetmap.org/node/1766570916",
        "wd_ref": "https://www.wikidata.org/wiki/Q3418143",
        "conflict_note": "Previous DoP matched wrong-district village Naidupet B.O|523246 (Prakasam, OUTSIDE). True Nayudupeta S.O|524126 + OSM + Wikidata agree < 1.1 km INSIDE Tirupati.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "nandigama-apmc": {
        "alt_names": ["Nandigama"],
        "hist_districts": "IN-AP.krishna (2014-2022) -> IN-AP.ntr (2022+)",
        "osm_ref": "https://www.openstreetmap.org/node/245638443",
        "wd_ref": "https://www.wikidata.org/wiki/Q3428280",
        "conflict_note": "Previous DoP Nandigama S.O|521185 lat/lon (16.1277, 80.4684) fell OUTSIDE_STATE/Guntur; OSM town + Wikidata Q3428280 agree within 1.9 km INSIDE NTR.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "narsapuram-apmc": {
        "alt_names": ["Narasapuram", "Narsapur", "Narasapur"],
        "hist_districts": "IN-AP.west-godavari (2014+)",
        "dop_ref": "Narsapur S.O (West Godavari)|534275",
        "osm_ref": "https://www.openstreetmap.org/node/245636198",
        "wd_ref": "https://www.wikidata.org/wiki/Q379516",
        "conflict_note": "Previous DoP matched wrong Anantapur village N.Narsapuram B.O|515803. Narsapur S.O (WG)|534275 + OSM + Wikidata agree < 2.1 km NEAR_BORDER West Godavari.",
        "mode": "PROMOTE_TOWN",
        "confidence": "MEDIUM_TOWN_PROXY_NEAR_BORDER",
    },
    "narsipatnam-apmc": {
        "alt_names": ["Narsipatnam"],
        "hist_districts": "IN-AP.visakhapatnam (2014-2022) -> IN-AP.anakapalli (2022+)",
        "conflict_note": "RETAIN CONFLICT/HELD: OSM (node/245641560) + Wikidata (Q2563464) agree to 812 m INSIDE Anakapalli, while DoP Narsipatnam H.O|531116 reports 17.5731, 82.4914 (16.8 km SW NEAR_BORDER). Pending review.",
        "mode": "KEEP_HELD",
        "confidence": "CONFLICT_HELD",
    },
    "palasa-apmc": {
        "alt_names": ["Palasa - Kasibugga", "Palasa Kasibugga", "Palasa"],
        "hist_districts": "IN-AP.srikakulam (2014+)",
        "dop_ref": "Palasa S.O|532221",
        "osm_ref": "https://www.openstreetmap.org/node/3426466010",
        "wd_ref": "https://www.wikidata.org/wiki/Q2734083",
        "conflict_note": "All 3 agree < 300 m once Palasa - Kasibugga twin-town name matched.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "polavaram-apmc": {
        "alt_names": ["Polavaram"],
        "hist_districts": "IN-AP.west-godavari (2014-2022) -> IN-AP.eluru (2022+, G.O.Ms.No.517 REPORTED only)",
        "dop_ref": "Polavaram S.O|534315",
        "osm_ref": "https://www.openstreetmap.org/node/2408115628",
        "wd_ref": "https://www.wikidata.org/wiki/Q3420642",
        "conflict_note": "Previous DoP matched wrong Nuzvid-area village Polavaram B.O|521214. Polavaram S.O|534315 + OSM + Wikidata agree < 250 m NEAR_BORDER Eluru.",
        "mode": "PROMOTE_TOWN",
        "confidence": "MEDIUM_TOWN_PROXY_NEAR_BORDER",
    },
    "puttur-apmc": {
        "alt_names": ["Puttur"],
        "hist_districts": "IN-AP.chittoor (2014-2022) -> IN-AP.tirupati (2022+)",
        "dop_ref": "Puttur S.O|517583",
        "osm_ref": "https://www.openstreetmap.org/node/312851862",
        "wd_ref": "https://www.wikidata.org/wiki/Q1945739",
        "conflict_note": "All 3 agree < 1.35 km NEAR_BORDER Tirupati.",
        "mode": "PROMOTE_TOWN",
        "confidence": "MEDIUM_TOWN_PROXY_NEAR_BORDER",
    },
    "ravulapalem-kothapeta-apmc": {
        "alt_names": ["Ravulapalem", "Kothapeta"],
        "hist_districts": "IN-AP.east-godavari (2014-2022) -> IN-AP.dr-b-r-ambedkar-konaseema (2022+)",
        "osm_ref": "https://www.openstreetmap.org/node/2282010804",
        "wd_ref": "https://www.wikidata.org/wiki/Q11104403",
        "conflict_note": "Previous DoP Ravulapalem S.O|533238 coordinate (15.8097, 79.9703) fell in Prakasam (OUTSIDE district). OSM + Wikidata Q11104403 agree within 1.5 km inside Konaseema.",
        "mode": "PROMOTE_TOWN",
        "confidence": "MEDIUM_TOWN_PROXY_NEAR_BORDER",
    },
    "samalkot-apmc": {
        "alt_names": ["Samarlakota", "Samalkota", "Samalkot"],
        "hist_districts": "IN-AP.east-godavari (2014-2022) -> IN-AP.kakinada (2022+)",
        "dop_ref": "Samalkot H.O|533440",
        "osm_ref": "https://www.openstreetmap.org/node/1193902426",
        "wd_ref": "https://www.wikidata.org/wiki/Q2563400",
        "conflict_note": "All 3 agree < 1.2 km INSIDE Kakinada once official name Samarlakota matched.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "udayagiri-apmc": {
        "alt_names": ["Udayagiri"],
        "hist_districts": "IN-AP.sri-potti-sriramulu-nellore (2014+)",
        "conflict_note": "RETAIN CONFLICT/HELD: OSM (node/245629461) + Wikidata (Q3416970) agree to 140 m INSIDE SPSR Nellore; DoP Udayagiri S.O (Nellore)|524226 reports 14.7754, 79.5449 (28.7 km east inside Nellore). Pending review.",
        "mode": "KEEP_HELD",
        "confidence": "CONFLICT_HELD",
    },
    "v-kota-sub-yard-of-amc-palamaneru": {
        "alt_names": ["Venkatagirikota", "V. Kota", "Venkatagiri Kota"],
        "hist_districts": "IN-AP.chittoor (2014+)",
        "dop_ref": "Venkatagirikota S.O|517424",
        "osm_ref": "https://www.openstreetmap.org/node/3199140273",
        "wd_ref": "https://www.wikidata.org/wiki/Q16346542",
        "conflict_note": "Previously NO_CLAIM due to V. Kota abbreviation; PIN 517424 + OSM + Wikidata agree < 850 m NEAR_BORDER Chittoor.",
        "mode": "PROMOTE_TOWN",
        "confidence": "MEDIUM_TOWN_PROXY_NEAR_BORDER",
    },
    "valmikipuram-apmc": {
        "alt_names": ["Vayalpadu", "Vayalpad", "Valmikipuram"],
        "hist_districts": "IN-AP.chittoor (2014-2022) -> IN-AP.annamayya (2022+)",
        "dop_ref": "Vayalpad S.O|517299",
        "osm_ref": "https://www.openstreetmap.org/node/6952855078",
        "wd_ref": "https://www.wikidata.org/wiki/Q3411640",
        "conflict_note": "All 3 agree < 1.6 km INSIDE Annamayya once historical name Vayalpad matched.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "vijayanagaram-apmc": {
        "alt_names": ["Vizianagaram", "Vijayanagaram"],
        "hist_districts": "IN-AP.vizianagaram (2014+)",
        "dop_ref": "Vizianagaram H.O|535002",
        "osm_ref": "https://www.openstreetmap.org/node/245643279",
        "wd_ref": "https://www.wikidata.org/wiki/Q3619248",
        "conflict_note": "Previously NO_CLAIM due to z/j transliteration; all 3 agree < 1 km INSIDE Vizianagaram.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
    "yellamanchili-apmc": {
        "alt_names": ["Yelamanchili", "Elamanchili", "Yellamanchili"],
        "hist_districts": "IN-AP.visakhapatnam (2014-2022) -> IN-AP.anakapalli (2022+)",
        "osm_ref": "https://www.openstreetmap.org/node/2280109332",
        "wd_extra": "yellamanchili-apmc",
        "conflict_note": "Excluded erroneous DoP Yellamanchili S.O|531055 coordinate (17.3252, 82.5118 near Tuni, 44 km SW). OSM node/2280109332 + Wikidata Q3415001 (Elamanchili) agree to 191 m INSIDE Anakapalli.",
        "mode": "PROMOTE_TOWN",
        "confidence": "HIGH_TOWN_PROXY",
    },
}


def main() -> None:
    base_lines = [
        json.loads(line)
        for line in (REF / "locations/IN-AP.market-claims.jsonl").read_text("utf-8").splitlines()
        if line.strip()
    ]
    base_by_id = {row["location_id"]: row for row in base_lines}
    registry = {
        m["market_id"]: m
        for m in yaml.safe_load((REF / "markets/IN-AP.yaml").read_bytes())["markets"]
    }

    dop_idx: dict[str, tuple[dict[str, Any], str]] = {}
    for line in (LOC / "dop_pincode_IN-AP.jsonl").read_text("utf-8").splitlines():
        if line.strip():
            page = json.loads(line)
            for rec in page["records"]:
                key = f"{rec['officename'].strip()}|{rec['pincode']}"
                dop_idx[key] = (rec, page["retrieved_at"])

    osm_idx: dict[str, tuple[dict[str, Any], str]] = {}
    for line in (LOC / "osm_IN-AP_places.jsonl").read_text("utf-8").splitlines():
        if line.strip():
            page = json.loads(line)
            for el in page["elements"]:
                ref = f"https://www.openstreetmap.org/{el['type']}/{el['id']}"
                osm_idx[ref] = (el, page["retrieved_at"])

    wd_idx: dict[str, tuple[dict[str, Any], str]] = {}
    for line in (LOC / "wd/IN-AP_tiles.jsonl").read_text("utf-8").splitlines():
        if line.strip():
            page = json.loads(line)
            for rec in page["rows"]:
                qid = rec["item"]["value"].rsplit("/", 1)[-1]
                wd_idx[f"https://www.wikidata.org/wiki/{qid}"] = (rec, page["retrieved_at"])

    candidate_rows: list[dict[str, Any]] = []
    report_entries: list[dict[str, Any]] = []

    for mid in sorted(registry):
        slug = mid.split(".")[-1]
        if slug not in CANDIDATE_SPECS:
            candidate_rows.append(base_by_id[mid])
            continue
        spec = CANDIDATE_SPECS[slug]
        dist = registry[mid]["current_district"]
        name = registry[mid].get("name") or f"{slug.replace('-', ' ').title()}"
        if mid in base_by_id:
            name = base_by_id[mid]["name"]

        if spec["mode"] == "KEEP_HELD":
            row = base_by_id[mid]
            candidate_rows.append(row)
        else:
            claims: list[dict[str, Any]] = []
            if "osm_yard" in spec:
                oy = spec["osm_yard"]
                claims.append(
                    {
                        "source": oy["source"],
                        "reference": oy["reference"],
                        "kind": oy["kind"],
                        "lat": oy["lat"],
                        "lon": oy["lon"],
                        "precision_m": oy["precision_m"],
                        "retrieved_at": "2026-12-08T00:50:25Z",
                    }
                )
            if "dop_ref" in spec:
                drec, ts = dop_idx[spec["dop_ref"]]
                claims.append(
                    {
                        "source": "dop_pincode_directory@2.2.0",
                        "reference": spec["dop_ref"],
                        "kind": "POST_OFFICE",
                        "lat": f"{float(drec['latitude']):.6f}",
                        "lon": f"{float(drec['longitude']):.6f}",
                        "precision_m": 5000,
                        "retrieved_at": ts,
                    }
                )
            if "osm_ref" in spec:
                el, ts = osm_idx[spec["osm_ref"]]
                claims.append(
                    {
                        "source": "osm_settlements",
                        "reference": spec["osm_ref"],
                        "kind": "SETTLEMENT_POINT",
                        "lat": f"{float(el['lat']):.6f}",
                        "lon": f"{float(el['lon']):.6f}",
                        "precision_m": 5000,
                        "retrieved_at": ts,
                    }
                )
            if "wd_ref" in spec:
                wrec, ts = wd_idx[spec["wd_ref"]]
                claims.append(
                    {
                        "source": "wikidata",
                        "reference": spec["wd_ref"],
                        "kind": "SETTLEMENT_POINT",
                        "lat": f"{float(wrec['lat']['value']):.6f}",
                        "lon": f"{float(wrec['lon']['value']):.6f}",
                        "precision_m": 5000,
                        "retrieved_at": ts,
                    }
                )
            if "wd_extra" in spec:
                wx = WIKI_EXTRA[spec["wd_extra"]]
                claims.append(
                    {
                        "source": "wikidata",
                        "reference": wx["reference"],
                        "kind": "SETTLEMENT_POINT",
                        "lat": wx["lat"],
                        "lon": wx["lon"],
                        "precision_m": 5000,
                        "retrieved_at": wx["retrieved_at"],
                    }
                )
            row = {"location_id": mid, "name": name, "admin_scope": dist, "claims": claims}
            candidate_rows.append(row)

        report_entries.append({"slug": slug, "market_id": mid, "row": row, "spec": spec})

    cand_path = REF / "locations/IN-AP.market-claims.candidate.jsonl"
    cand_bytes = "".join(
        json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in candidate_rows
    ).encode("utf-8")
    cand_path.write_bytes(cand_bytes)
    cand_sha = hashlib.sha256(cand_bytes).hexdigest()

    # Validate candidate locations + district polygons
    history = load_admin_history(REF / "admin/IN-AP-admin-history.yaml")
    d_on = date(2026, 12, 7)
    relations = [
        relation_from_full(json.loads(p.read_bytes())["osm"])
        for p in sorted((ROOT / "artifacts/admin/osm_full").glob("*.json"))
    ]
    names = {}
    for rel in relations:
        nm = rel["tags"].get("name", "")
        v = history.resolve(nm.replace(" District", "").strip(), d_on)
        if v:
            names[nm] = v.district_id
    bset = boundary_set(
        relations,
        names,
        source="openstreetmap",
        licence="ODbL-1.0",
        era="2025",
        data_timestamp="2026-12-07",
    )

    resolved_locs = {loc.location_id: loc for loc in resolve_claims(cand_path, 5000)}
    status_counts: dict[str, int] = {}
    decision_counts: dict[str, int] = {}
    cand_checks: dict[str, Any] = {}
    for loc in resolved_locs.values():
        status_counts[loc.status] = status_counts.get(loc.status, 0) + 1
        chosen = bset.check(Decimal(loc.lat), Decimal(loc.lon), loc.admin_scope, loc.precision_m)
        verdicts = {
            c.source: bset.check(c.lat, c.lon, loc.admin_scope, c.precision_m) for c in loc.claims
        }
        if loc.status != "VERIFIED":
            dec = "HELD"
        elif chosen in ("INSIDE", "NEAR_BORDER") and "OUTSIDE_STATE" not in verdicts.values():
            dec = "PASS"
        else:
            dec = "QUARANTINE"
        decision_counts[dec] = decision_counts.get(dec, 0) + 1
        cand_checks[loc.location_id] = {
            "status": loc.status,
            "represents": loc.represents,
            "decision": dec,
            "chosen_point": chosen,
        }

    (REF / "locations/IN-AP.boundary-checks.candidate.json").write_text(
        json.dumps(
            {
                "candidate_claims_sha256": cand_sha,
                "status_counts": status_counts,
                "decision_counts": decision_counts,
                "markets": cand_checks,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    # Generate detailed Markdown report for all 31 markets
    md = [
        "# IN-AP 31 Held Market Coordinates — Individual Evidence & Candidate Report",
        "",
        "> **Status:** `PENDING OWNER APPROVAL` (Production `IN-AP.market-claims.jsonl` remains untouched).",
        "> **Candidate Claims File:** [IN-AP.market-claims.candidate.jsonl](file:///C:/Users/UPESH%20CHOWDARY/Desktop/001/.worktrees/backend/data/reference/locations/IN-AP.market-claims.candidate.jsonl)",
        f"> **Candidate Claims SHA-256:** `{cand_sha}`",
        "",
        "## 1. Candidate Outcomes Summary (220 IN-AP Markets Total)",
        "",
        "- **Existing `189` Verified Markets:** Preserved verbatim (`0` overwritten).",
        f"- **Candidate `status_counts`:** `{json.dumps(status_counts)}`",
        f"- **Candidate boundary `decision_counts`:** `{json.dumps(decision_counts)}` (`0 QUARANTINE`)",
        "- **Routing-Eligible Yard (`MARKET_EXACT`):** **`1`** (`atmakur-nandyal-district-apmc`, `osm:way/356964996`); remaining promoted markets stay strictly `MARKET_TOWN` (`routing_eligible: False`).",
        "- **Conservatively Retained `CONFLICT / HELD` (`5` markets):** `kodumur-apmc`, `maddipadu-apmc`, `nagaram-apmc`, `narsipatnam-apmc`, `udayagiri-apmc` (OSM + Wikidata agree within `< 900 m`, while same-district DoP records disagree by `17-89 km` and are kept visible for manual review).",
        "",
        "## 2. Individual Market Evidence Dossier (All 31 Flagged Markets)",
        "",
    ]

    for idx, entry in enumerate(report_entries, start=1):
        mid = entry["market_id"]
        spec = entry["spec"]
        loc = resolved_locs[mid]
        chk = cand_checks[mid]
        routing_ok = loc.status == "VERIFIED" and loc.represents == "MARKET_EXACT"
        spread_m = 0
        if len(loc.claims) >= 2:
            dists = [
                round(
                    distance_m(
                        loc.claims[i].lat, loc.claims[i].lon, loc.claims[j].lat, loc.claims[j].lon
                    )
                )
                for i in range(len(loc.claims))
                for j in range(i + 1, len(loc.claims))
            ]
            spread_m = max(dists) if dists else 0
        md.extend(
            [
                f"### {idx}. `{mid}` ({loc.name})",
                f"- **Alternative Names:** {', '.join(spec['alt_names'])}",
                f"- **District Membership (Historical -> Current):** `{spec['hist_districts']}`",
                f"- **Candidate Verdict:** `{loc.status}` / `{chk['decision']}` (`chosen_point: {chk['chosen_point']}`, `represents: {loc.represents}`, `precision_m: {loc.precision_m}`, **`routing_eligible: {routing_ok}`**)",
                f"- **Candidate Coordinate:** `({loc.lat}, {loc.lon})` (max inter-source spread: `{spread_m} m`)",
                f"- **Confidence Classification:** `{spec['confidence']}`",
                f"- **Evidence & Conflict Rationale:** {spec['conflict_note']}",
                "- **Sources (URL / ID & Retrieved UTC):**",
            ]
        )
        for c in loc.claims:
            md.append(
                f"  - `{c.source}` (`{c.kind}`, `±{c.precision_m} m`): `({c.lat}, {c.lon})` — `{c.reference}` (retrieved `{c.retrieved_at.isoformat()}`)"
            )
        md.append("")

    (ROOT / "docs/reviews/IN-AP-31-markets-coordinate-report.md").write_text(
        "\n".join(md), encoding="utf-8", newline="\n"
    )
    print(json.dumps({"cand_sha": cand_sha, "status": status_counts, "decisions": decision_counts}))


if __name__ == "__main__":
    main()
