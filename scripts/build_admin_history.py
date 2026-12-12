"""Generate the versioned district register for a state (owner request 2026-12-07).

Offline and deterministic. Inputs:
- data/reference/admin/<state>-districts.yaml (current era) and <state>-district-eras.yaml (eras,
  notifications);
- the LGD Districts table harvested from data.gov.in (resource 37231365-..., kept in artifacts/,
  pinned below by SHA-256).
Output: data/reference/admin/<state>-admin-history.yaml, loaded by farmmargin.domain.admin.
Nothing here is inferred from names alone: identities are joined on LGD codes and reviewed aliases,
and every predecessor link states whether a notification documents it.
"""

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import yaml

from farmmargin.domain.admin import AdminHistory, label_key

ROOT = Path(__file__).resolve().parents[1]
# Reviewed spellings used by sources (LGD, DoP, OGD, the 2014-era names) -> district identity.
ALIASES = {
    "Anantapur": "ananthapuramu", "Ananthapuramu": "ananthapuramu", "Anantapuramu": "ananthapuramu",
    "Kadapa": "ysr-kadapa", "Cuddapah": "ysr-kadapa", "Y.S.R.": "ysr-kadapa",
    "YSR Kadapa": "ysr-kadapa", "Y.S.R. Kadapa": "ysr-kadapa",
    "Nellore": "sri-potti-sriramulu-nellore", "SPSR Nellore": "sri-potti-sriramulu-nellore",
    "Visakhapatanam": "visakhapatnam", "Konaseema": "dr-b-r-ambedkar-konaseema",
    "Dr. B.R. Ambedkar Konaseema": "dr-b-r-ambedkar-konaseema", "Ntr": "ntr",
    # AGMARKNET/OGD spellings of the 2014-era names, seen in every stored 2015-22 price row.
    "Chittor": "chittoor", "Vijayanagaram": "vizianagaram",
}  # fmt: skip


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", default="IN-AP")
    parser.add_argument("--lgd-districts", required=True, type=Path)
    args = parser.parse_args()
    admin = ROOT / "data/reference/admin"
    current = yaml.safe_load((admin / f"{args.state}-districts.yaml").read_text("utf-8"))
    eras_doc = yaml.safe_load((admin / f"{args.state}-district-eras.yaml").read_text("utf-8"))
    raw = args.lgd_districts.read_bytes()
    pages: list[dict[str, Any]] = json.loads(raw)
    lgd = [r for p in pages for r in p["records"]]
    ids = {d["id"].split(".", 1)[1] for d in current["districts"]}
    names = {label_key(d["name"]): d["id"].split(".", 1)[1] for d in current["districts"]}

    def identity(label: str) -> str:
        found = (
            ALIASES.get(label)
            or names.get(label_key(label))
            or (ALIASES.get(next((a for a in ALIASES if label_key(a) == label_key(label)), "")))
        )
        if found not in ids:
            raise SystemExit(f"Unreviewed district label: {label!r}")
        return f"{args.state}.{found}"

    lgd_codes = {identity(r["district_name_english"]): int(r["district_code"]) for r in lgd}
    old13 = {
        identity(r["district_name_english"]) for r in lgd if r["district_census2011_code"] != "000"
    }
    notes = {n["district"]: n for n in eras_doc["notifications"]}
    versions: list[dict[str, Any]] = []
    names14 = next(e for e in eras_doc["eras"] if e["id"].endswith("2014"))["districts"]
    era14 = {identity(n): n for n in names14}  # 2014 versions keep their 2014 names
    if set(era14) != old13:
        raise SystemExit("2014 names and LGD's districts with 2011 census codes disagree")
    for district in sorted(era14):
        versions.append({"district_id": district, "era": "2014", "name": era14[district],
                         "lgd_code": lgd_codes[district], "lgd_status": "LISTED"})  # fmt: skip
    for district in sorted(lgd_codes):
        links = []
        if district in old13:
            links.append({"version": f"{district}@2014", "status": "PENDING",
                          "evidence": f"LGD keeps code {lgd_codes[district]} (2011 census district "
                                      "code on file); 2022 mandal transfers need the 2022 G.O.s"})  # fmt: skip
        versions.append({"district_id": district, "era": "2022", "name": _name(current, district),
                         "lgd_code": lgd_codes[district], "lgd_status": "LISTED",
                         "predecessors": links})  # fmt: skip
    for d in current["districts"]:
        district = d["id"]
        split_from = {n["from_district"] for n in notes.values() if n["district"] != district}
        if district in notes:
            note = notes[district]
            link = {"version": f"{note['from_district']}@2022", "status": note["status"],
                    "evidence": note["id"]}  # fmt: skip
            versions.append({"district_id": district, "era": "2025", "name": d["name"],
                             "lgd_status": "NOT_IN_LGD", "predecessors": [link]})  # fmt: skip
            continue
        shrank = district in split_from
        note = next((n for n in notes.values() if n["from_district"] == district), None)
        link = {"version": f"{district}@2022",
                "status": note["status"] if note else "PENDING",
                "evidence": (f"{note['id']} (lost mandals to {note['district']})" if note
                             else "no transfer notification on file")}  # fmt: skip
        versions.append({"district_id": district, "era": "2025", "name": d["name"],
                         "lgd_code": lgd_codes[district],
                         "lgd_status": "LGD_TERRITORY_LAGS" if shrank else "LISTED",
                         "predecessors": [link]})  # fmt: skip
    eras = [{"era": e["id"].rsplit("-", 1)[1], "valid_from": e["effective_from"],
             "valid_to": e["effective_to"]} for e in eras_doc["eras"]]  # fmt: skip
    aliases = sorted({(a, f"{args.state}.{t}") for a, t in ALIASES.items()})
    history = AdminHistory.model_validate(
        {"state_id": args.state, "eras": eras, "versions": versions,
         "aliases": [list(a) for a in aliases]}, strict=False,
    )  # fmt: skip
    header = (
        f"# GENERATED by scripts/build_admin_history.py. Do not edit by hand.\n"
        f"# LGD Districts (data.gov.in resource 37231365-78ba-44d5-ac22-3deec40b9197), updated "
        f"{pages[0]['updated_date']}, retrieved {pages[0]['retrieved_at']}, harvest sha256 "
        f"{hashlib.sha256(raw).hexdigest()}: {len(lgd)} districts (LGD has not added the 2025 districts).\n"
    )
    out = admin / f"{args.state}-admin-history.yaml"
    out.write_text(header + yaml.safe_dump(json.loads(history.model_dump_json()), sort_keys=False,
                                           allow_unicode=True, width=110), "utf-8")  # fmt: skip
    print(f"{out.name}: {len(history.versions)} versions, {len(history.aliases)} aliases")


def _name(current: dict[str, Any], district: str) -> str:
    return str(next(d["name"] for d in current["districts"] if d["id"] == district))


if __name__ == "__main__":
    main()
