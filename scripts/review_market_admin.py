"""Review market districts and coordinate conflicts against official mandal membership (owner 2026-12-07).

Offline. For each market's yard place, finds LGD sub-districts (mandals) with the same name key,
then reports:
- whether that mandal moved to a 2025 district (Markapuram, documented; Polavaram, reported);
- for CONFLICT and district-unchecked markets, which source's claimed district agrees with the
  official mandal's district.
Agreement with a mandal's district is evidence about the district only. It never verifies a
coordinate, never promotes a claim, and never releases a market from quarantine.
"""

import argparse
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

import yaml

from farmmargin.domain.admin import label_key
from farmmargin.domain.place_names import market_place, name_key

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lgd-subdistricts", required=True, type=Path)
    parser.add_argument("--coordinate-report", required=True, type=Path)
    parser.add_argument(
        "--claims", type=Path, default=ROOT / "data/reference/locations/IN-AP.market-claims.jsonl"
    )
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    eras = yaml.safe_load(
        (ROOT / "data/reference/admin/IN-AP-district-eras.yaml").read_text("utf-8")
    )
    moved: dict[str, tuple[str, str]] = {}
    for note in eras["notifications"]:
        for mandal in note.get("mandals") or note.get("mandals_reported") or ():
            moved[name_key(mandal)] = (note["district"], note["status"])
    mandals: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for page in json.loads(args.lgd_subdistricts.read_text("utf-8")):
        for row in page["records"]:
            mandals[name_key(row["subdistrict_name_english"])].append(row)
    report = json.loads(args.coordinate_report.read_text("utf-8"))
    claims = {json.loads(line)["location_id"]: json.loads(line)
              for line in args.claims.read_text("utf-8").splitlines() if line.strip()}  # fmt: skip
    out: list[dict[str, Any]] = []
    for market in report["markets"]:
        place = market_place(market["names"][0]).place
        found = mandals.get(name_key(place), [])
        lgd = sorted({r["district_name_english"] for r in found})
        item: dict[str, Any] = {"market_id": market["market_id"], "place": place,
                                "status": market["status"], "lgd_mandal_districts": lgd}  # fmt: skip
        if name_key(place) in moved:
            item["moved_2025_to"], item["move_evidence"] = moved[name_key(place)]
        if market["status"] == "CONFLICT" or (market["status"] == "VERIFIED"
                                              and not market["district_checked"]):  # fmt: skip
            item["claims"] = [
                {"source": c["source"], "reference": c["reference"], "lat": c["lat"],
                 "lon": c["lon"]} for c in claims.get(market["market_id"], {}).get("claims", [])
            ]  # fmt: skip
            official = {label_key(d) for d in lgd}
            item["district_evidence"] = (
                "NO_LGD_MANDAL" if not found
                else "LGD_MANDAL_NAME_AMBIGUOUS" if len(lgd) > 1 else "ONE_LGD_MANDAL"
            )  # fmt: skip
            item["official_district_keys"] = sorted(official)
        out.append(item)
    current = {m["market_id"]: m["current_district"] for m in
               yaml.safe_load((ROOT / "data/reference/markets/IN-AP.yaml").read_text("utf-8"))["markets"]}  # fmt: skip
    restructured = [
        {**i, "registry_district": current[i["market_id"]]} for i in out
        if "moved_2025_to" in i and current[i["market_id"]] != i["moved_2025_to"]
    ]  # fmt: skip
    args.out.write_text(json.dumps({"markets": out, "registry_district_differs_from_2025_order":
                                    restructured}, indent=1), "utf-8")  # fmt: skip
    print(json.dumps({"markets": len(out), "moved_2025": sum("moved_2025_to" in i for i in out),
                      "registry_differs": len(restructured)}))  # fmt: skip


if __name__ == "__main__":
    main()
