"""Generator smoke test on SYNTHETIC rows; proves PENDING output and quarantine counts."""

import json
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).parents[2]
sys.path.insert(0, str(ROOT))

from scripts.build_des_mappings import build  # noqa: E402

pytestmark = pytest.mark.unit


def test_generator_writes_pending_table_and_counts_quarantine(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.chdir(ROOT)
    rows = [
        {"state_name": "Andhra Pradesh", "district_name": "Guntur", "crop_year": "2016-17",
         "season": "Kharif", "crop": "Maize"},
        {"state_name": "Andhra Pradesh", "district_name": "Guntur", "crop_year": "2013-14",
         "season": "Zaid", "crop": "Rice"},
    ]  # fmt: skip
    src, out = tmp_path / "rows.jsonl", tmp_path / "t.yaml"
    src.write_text("\n".join(json.dumps(r) for r in rows), "utf-8")
    report = build(src, out)
    assert report["RESOLVED"] == 1 and report["BEFORE_FIRST_ERA"] == 1
    assert report["UNKNOWN_SEASON"] == 1
    table = yaml.safe_load(out.read_text("utf-8"))
    assert table["approval"]["status"] == "PENDING"
    status = {e["alias"]: e["status"] for e in table["entries"]}
    assert status == {"Maize": "MAPPED", "Rice": "REVIEW"}


def test_bare_years_use_config_convention_and_mixed_granularity_is_quarantined(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.chdir(ROOT)
    base = {"state_name": "Andhra Pradesh", "district_name": "KRISHNA", "crop_year": 2014}
    rows = [
        {**base, "season": "Kharif", "crop": "Maize"},
        {**base, "season": "Whole Year", "crop": "Maize"},
        {**base, "season": "Rabi", "crop": "Jowar"},
        {**base, "crop_year": 2013, "season": "Rabi", "crop": "Jowar"},
    ]
    src, out, q = tmp_path / "rows.jsonl", tmp_path / "t.yaml", tmp_path / "q.jsonl"
    src.write_text("\n".join(json.dumps(r) for r in rows), "utf-8")
    report = build(src, out, q)
    assert report["USABLE"] == 1 and report["MIXED_GRANULARITY"] == 2
    assert report["BEFORE_FIRST_ERA"] == 1 and report["QUARANTINED"] == 3
    lines = [json.loads(x) for x in q.read_text("utf-8").splitlines()]
    assert {x["crop_year"] for x in lines} == {"2014-15", "2013-14"}
