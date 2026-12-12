"""The backtest attributes each historical price to the district version of ITS date (SYNTHETIC)."""

from __future__ import annotations

import json
import tempfile
from collections.abc import Iterator
from datetime import date
from pathlib import Path

import pytest
import yaml
from scripts.evaluate_f08_backtest import load_prices

from farmmargin.domain.admin import load_admin_history
from farmmargin.domain.sources.aliases import AliasTable
from farmmargin.domain.sources.manifest import load_manifest

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def tmp_path() -> Iterator[Path]:
    """A SHORT temporary root: the review scope nests two 64-character hashes (Windows path limit)."""
    with tempfile.TemporaryDirectory(prefix="f8") as name:
        yield Path(name)


HISTORY = load_admin_history(ROOT / "data/reference/admin/IN-AP-admin-history.yaml")


def _scope(root: Path) -> Path:
    manifest = load_manifest(ROOT / "data/manifests/ogd_market_prices.yaml")
    table = AliasTable.model_validate(
        yaml.safe_load((ROOT / "data/reference/market_aliases/IN-AP.yaml").read_bytes()),
        strict=False,
    )
    scope = root / "reviews" / manifest.sha256 / table.entries_sha256
    scope.mkdir(parents=True)
    return scope


def _day(scope: Path, day: str, label: str, *, state: str = "REPORTED") -> None:
    fact = {
        "values": [["crop_id", "synthetic-crop"], ["market_date", day],
                   ["market_id", "IN-AP.mkt.narasaraopet-apmc"], ["modal_inr_per_kg", "20"],
                   ["price_status", "REPORTED"]],
        "reported": [["district", label], ["market", "Narasaraopet"]],
    }  # fmt: skip
    (scope / f"{day}.json").write_text(json.dumps({"date": day, "state": state, "facts": [fact]}))


def test_a_2016_price_belongs_to_the_2014_district_never_to_a_later_one(tmp_path: Path) -> None:
    scope = _scope(tmp_path)
    _day(scope, "2016-05-01", "Guntur")
    _day(scope, "2022-05-01", "Guntur")
    obs, summary = load_prices(tmp_path, "IN-AP", HISTORY)
    regions = {o.day: o.region_id for o in obs}
    # Narasaraopet is in Palnadu today; the 2016 price still belongs to Guntur as it was then
    assert regions[date(2016, 5, 1)] == "IN-AP.guntur@2014"
    assert regions[date(2022, 5, 1)] == "IN-AP.guntur@2022"
    assert not any("palnadu" in o.region_id for o in obs)
    assert summary["facts"]["ATTRIBUTED"] == 2


def test_the_feeds_old_spellings_resolve_instead_of_dropping_a_tenth_of_the_prices(
    tmp_path: Path,
) -> None:
    scope = _scope(tmp_path)
    _day(scope, "2016-05-01", "Chittor")
    _day(scope, "2016-05-02", "Vijayanagaram")
    obs, summary = load_prices(tmp_path, "IN-AP", HISTORY)
    assert {o.region_id for o in obs} == {"IN-AP.chittoor@2014", "IN-AP.vizianagaram@2014"}
    assert "MARKET_DISTRICT_UNRESOLVED" not in summary["facts"]


def test_unknown_labels_and_unreported_days_are_left_out_and_counted(tmp_path: Path) -> None:
    scope = _scope(tmp_path)
    _day(scope, "2016-05-01", "Nowhere")
    _day(scope, "2016-05-02", "Guntur", state="UNMAPPED")
    obs, summary = load_prices(tmp_path, "IN-AP", HISTORY)
    assert obs == []
    assert summary["facts"] == {"MARKET_DISTRICT_UNRESOLVED": 1}
    assert summary["day_files_by_state"] == {"REPORTED": 1, "UNMAPPED": 1}
