"""Versioned districts: eras, point-in-time label resolution, lineage evidence and real registries."""

import json
from datetime import date
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError

from farmmargin.domain.admin import AdminHistory, load_admin_history

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]
HISTORY = load_admin_history(ROOT / "data/reference/admin/IN-AP-admin-history.yaml")


def test_eras_have_13_26_and_28_districts() -> None:
    assert [len(HISTORY.districts_on(d)) for d in
            (date(2020, 1, 1), date(2022, 4, 4), date(2025, 12, 30), date(2025, 12, 31))] == [
        13, 26, 26, 28]  # fmt: skip
    assert HISTORY.era_on(date(2014, 6, 1)) is None  # undivided state: out of scope until reviewed


def test_labels_resolve_to_the_version_in_force_on_the_date() -> None:
    old = HISTORY.resolve("VISAKHAPATANAM", date(2021, 5, 1))
    new = HISTORY.resolve("Visakhapatnam", date(2023, 5, 1))
    assert old and new and old.district_id == new.district_id and old.key != new.key
    assert old.lgd_code == new.lgd_code == 520  # same LGD code, different territory
    assert HISTORY.resolve("Markapuram", date(2025, 12, 30)) is None  # did not exist yet
    marka = HISTORY.resolve("Markapuram", date(2025, 12, 31))
    assert marka and marka.lgd_status == "NOT_IN_LGD" and marka.lgd_code is None
    assert HISTORY.resolve("Y.S.R.", date(2024, 1, 1)).name == "YSR Kadapa"  # type: ignore[union-attr]
    assert HISTORY.resolve("Atlantis", date(2024, 1, 1)) is None


def test_successors_carry_their_evidence_status() -> None:
    prakasam = {
        (v.district_id, link.status) for v, link in HISTORY.successors("IN-AP.prakasam@2022")
    }
    assert prakasam == {("IN-AP.prakasam", "DOCUMENTED"), ("IN-AP.markapuram", "DOCUMENTED")}
    asr = {(v.district_id, link.status)
           for v, link in HISTORY.successors("IN-AP.alluri-sitharama-raju@2022")}  # fmt: skip
    assert asr == {("IN-AP.alluri-sitharama-raju", "REPORTED"), ("IN-AP.polavaram", "REPORTED")}
    shrunk = HISTORY.resolve("Prakasam", date(2026, 1, 1))
    assert shrunk and shrunk.lgd_status == "LGD_TERRITORY_LAGS"


def test_every_dop_district_label_resolves_in_both_recent_eras() -> None:
    dop = ("ANANTAPUR", "Alluri Sitharama Raju", "Anakapalli", "Annamayya", "Bapatla", "CHITTOOR",
           "EAST GODAVARI", "Eluru", "GUNTUR", "KRISHNA", "KURNOOL", "Kakinada", "Konaseema", "NTR",
           "Nandyal", "PRAKASAM", "Palnadu", "Parvathipuram Manyam", "SPSR NELLORE", "SRIKAKULAM",
           "Sri Sathya Sai", "Tirupati", "VISAKHAPATANAM", "VIZIANAGARAM", "WEST GODAVARI", "Y.S.R.")  # fmt: skip
    for day in (date(2024, 6, 1), date(2026, 6, 1)):
        assert all(HISTORY.resolve(label, day) for label in dop), day


def test_market_district_histories_are_consistent_with_the_eras() -> None:
    registry = yaml.safe_load((ROOT / "data/reference/markets/IN-AP.yaml").read_text("utf-8"))
    problems = {
        m["market_id"]: HISTORY.check_reported(r["district"], [(
            date.fromisoformat(r["first_seen"]), date.fromisoformat(r["last_seen"]))])
        for m in registry["markets"] for r in m["reported_under"]
    }  # fmt: skip
    assert {k: v for k, v in problems.items() if v} == {}


def test_register_rejects_gaps_wrong_links_and_ambiguous_aliases() -> None:
    raw: dict[str, Any] = json.loads(HISTORY.model_dump_json())
    gap = json.loads(json.dumps(raw))
    gap["eras"][1]["valid_from"] = "2022-04-05"
    skipped = json.loads(json.dumps(raw))
    marka = next(v for v in skipped["versions"] if v["district_id"] == "IN-AP.markapuram")
    marka["predecessors"][0]["version"] = "IN-AP.prakasam@2014"  # must be the previous era
    clash = json.loads(json.dumps(raw))
    clash["aliases"].append(["Kadapa", "IN-AP.kurnool"])
    for bad in (gap, skipped, clash):
        with pytest.raises(ValidationError):
            AdminHistory.model_validate(bad, strict=False)
