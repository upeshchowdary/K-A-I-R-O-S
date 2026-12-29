"""Reviewed mapping tables, approval gate, crop catalog and state-scoped OGD partitions."""

import json
from datetime import date
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import SecretStr, ValidationError
from tests.source_fixtures import CLOSURES, HOST, mandi_row, market_aliases, market_manifest

from farmmargin.domain.sources.aliases import (
    AliasTable,
    CropCatalog,
    load_alias_table,
    load_crop_catalog,
    slug,
)
from farmmargin.domain.sources.batch import PartitionKey, RowError
from farmmargin.infrastructure.providers.ogd import OgdMarketAdapter, OgdRequestConfig

pytestmark = pytest.mark.unit


def test_market_page_directory_matches_the_reviewed_ap_registry() -> None:
    root = Path(__file__).resolve().parents[2]
    directory = json.loads((root / "frontend/lib/market-districts.json").read_text())
    reference = root / "data/reference"
    districts = yaml.safe_load((reference / "admin/IN-AP-districts.yaml").read_bytes())["districts"]
    markets = yaml.safe_load((reference / "markets/IN-AP.yaml").read_bytes())["markets"]
    aliases = yaml.safe_load((reference / "market_aliases/IN-AP.yaml").read_bytes())["entries"]
    assert len(districts) == 28
    assert directory["districts"] == {d["id"]: d["name"] for d in districts}
    assert directory["marketDistricts"] == {m["market_id"]: m["current_district"] for m in markets}
    assert directory["aliases"] == {
        a["alias"]: a["canonical_id"]
        for a in aliases
        if a["kind"] == "district" and a["status"] == "MAPPED"
    }


REF = Path(__file__).resolve().parents[2] / "data" / "reference"
PENDING = dict(status="PENDING", ai_review="AI reviewed")


def table(*entries: dict[str, Any], approval: dict[str, Any] = PENDING) -> dict[str, Any]:
    base = [
        dict(kind="state", alias="Andhra Pradesh", canonical_id="IN-AP", status="MAPPED"),
        dict(kind="district", alias="NTR", canonical_id="IN-AP.ntr", scope="IN-AP",
             status="MAPPED"),
    ]  # fmt: skip
    return dict(schema_version="1", table_id="IN-AP", source_id="ogd_market_prices",
                approval=approval, entries=[*base, *entries])  # fmt: skip


def write(tmp_path: Path, data: dict[str, Any]) -> Path:
    path = tmp_path / "IN-AP.yaml"
    path.write_text(yaml.safe_dump(data), encoding="utf-8")
    return path


def test_approval_gate_and_review_entries(tmp_path: Path) -> None:
    flagged = dict(kind="market", alias="Rythu Bazar", canonical_id="IN-AP.mkt.rythu-bazar",
                   scope="IN-AP.ntr", status="REVIEW")  # fmt: skip
    path = write(tmp_path, table(flagged))
    with pytest.raises(ValueError, match="not approved"):
        load_alias_table(path)
    dry = load_alias_table(path, require_approved=False)
    assert dry.resolve("district", "ntr", "IN-AP") == "IN-AP.ntr"
    with pytest.raises(RowError) as caught:  # flagged entries never resolve
        dry.resolve("market", "Rythu Bazar", "IN-AP.ntr")
    assert caught.value.reason == "UNMAPPED_ALIAS"
    pending = AliasTable.model_validate(table(), strict=False)
    approved = dict(status="APPROVED", ai_review="AI reviewed", approved_by="project-owner",
                    approved_at="2026-12-06T16:00:00Z", entries_sha256=pending.entries_sha256)  # fmt: skip
    live = load_alias_table(write(tmp_path, table(approval=approved)))
    assert live.resolve("state", " andhra  PRADESH ") == "IN-AP"
    # Approval pins the reviewed version: any later edit voids it until reviewed again.
    edited = table(dict(kind="district", alias="Guntur", canonical_id="IN-AP.guntur",
                        scope="IN-AP", status="MAPPED"), approval=approved)  # fmt: skip
    with pytest.raises(ValueError, match="changed after approval"):
        load_alias_table(write(tmp_path, edited))


@pytest.mark.parametrize(
    "approval",
    [dict(status="APPROVED", ai_review="x"),
     dict(status="APPROVED", ai_review="x", approved_by="o", approved_at="2026-12-06T16:00:00Z"),
     dict(status="PENDING", ai_review="x", approved_by="someone"),
     dict(status="PENDING", ai_review="x", entries_sha256="0" * 64)],
)  # fmt: skip
def test_approval_needs_approver_and_time(approval: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        AliasTable.model_validate(table(approval=approval), strict=False)


@pytest.mark.parametrize(
    ("extra", "message"),
    [
        ((dict(kind="market", alias="X", canonical_id="m", scope="IN-AP.nope", status="MAPPED"),),
         "not a mapped district"),
        ((dict(kind="market", alias="X", canonical_id="m", status="MAPPED"),), "Scope rule"),
        ((dict(kind="state", alias="AP", canonical_id="IN-AP", scope="IN", status="MAPPED"),),
         "Scope rule"),
        ((dict(kind="district", alias="ntr", canonical_id="IN-AP.x", scope="IN-AP",
               status="REVIEW"),), "several entries"),
    ],
)  # fmt: skip
def test_table_integrity(extra: tuple[dict[str, Any], ...], message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        AliasTable.model_validate(table(*extra), strict=False)


def test_competing_targets_can_wait_for_review() -> None:
    rows = [dict(kind="crop", alias="Gram", canonical_id=c, status="REVIEW") for c in ("a", "b")]
    assert len(AliasTable.model_validate(table(*rows), strict=False).entries) == 4


def test_slug_and_catalog_rules() -> None:
    assert slug("Sri Potti Sriramulu Nellore") == "sri-potti-sriramulu-nellore"
    assert slug("Red gram split/Arhar dal/Tur dal") == "red-gram-split-arhar-dal-tur-dal"
    assert slug(" Ridgeguard(Tori) ") == "ridgeguard-tori" and slug("—") == "x"
    crop = dict(crop_id="maize", name="Maize", category="cereal", agmarknet_codes=["4"],
                support="MARKET_PRICES")  # fmt: skip
    with pytest.raises(ValidationError, match="unique"):
        CropCatalog.model_validate(
            dict(schema_version="1", crops=[crop, {**crop, "crop_id": "corn"}]), strict=False
        )


def test_pilot_table_is_approved_for_exactly_the_reviewed_version(tmp_path: Path) -> None:
    path = REF / "market_aliases" / "IN-AP.yaml"
    data = AliasTable.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")), strict=False)
    assert data.source_id == "ogd_market_prices" and data.approval.status == "APPROVED"
    assert (
        data.approval.entries_sha256
        == data.entries_sha256
        == ("55ab917a66ea42a8463556479a8801550b2f30b257166d02a4d5e58354bc93c1")
    )  # owner, 2026-12-07
    load_alias_table(path)  # loads for live use
    edited = tmp_path / "IN-AP.yaml"  # any edit after approval voids it
    edited.write_text(path.read_text(encoding="utf-8").replace("Achanta APMC", "Achanta  APMC", 1),
                      encoding="utf-8")  # fmt: skip
    with pytest.raises(ValueError, match="changed after approval"):
        load_alias_table(edited)
    catalog = load_crop_catalog(REF / "crops.yaml")
    assert all(c.profile_status == "MISSING" for c in catalog.crops)  # no invented agronomy
    assert {c.crop_id for c in catalog.crops} >= {"maize", "tomato"}  # multi-crop, not paddy-only


def _adapter(state: dict[str, str] | None) -> OgdMarketAdapter:
    config = dict(base_url=f"https://{HOST}/resource",
                  resource_id="00000000-0000-4000-8000-000000000000",
                  date_filter_field="Arrival_Date", page_limit=10, state=state)  # fmt: skip
    return OgdMarketAdapter(
        market_manifest(), OgdRequestConfig.model_validate(config), SecretStr("FixtureKey0001"),
        market_aliases(), CLOSURES,
    )  # fmt: skip


def test_state_scoped_partitions() -> None:
    adapter = _adapter(dict(provider_name="Andhra Pradesh", state_id="IN-AP"))
    key = PartitionKey(source_id="synthetic_mandi", partition="2026-12-05.IN-AP",
                       requested_version="r1")  # fmt: skip
    assert "filters%5BState%5D=Andhra+Pradesh" in adapter.request(key).url
    assert adapter.normalizer(key)(mandi_row(), 1).natural_key[-1] == str(date(2026, 12, 5))
    for bad in ("2026-12-05", "2026-12-05.IN-TG", "2026-12-05.IN-AP.x"):
        with pytest.raises(ValueError):
            adapter.request(key.model_copy(update={"partition": bad}))
    other = _adapter(dict(provider_name="Telangana", state_id="IN-TG"))
    tg = key.model_copy(update={"partition": "2026-12-05.IN-TG"})
    with pytest.raises(RowError) as caught:  # a row from another state never joins the partition
        other.normalizer(tg)(mandi_row(), 1)
    assert caught.value.reason == "OUT_OF_PARTITION"
    with pytest.raises(ValidationError):
        _adapter(dict(provider_name="Andhra Pradesh", state_id="AP"))


def test_pilot_table_matches_official_districts_and_registry() -> None:
    official = yaml.safe_load((REF / "admin" / "IN-AP-districts.yaml").read_text(encoding="utf-8"))
    official_ids = {d["id"] for d in official["districts"]}
    assert len(official_ids) == 28  # AP districts in force from 31 Dec 2025
    table = AliasTable.model_validate(
        yaml.safe_load((REF / "market_aliases" / "IN-AP.yaml").read_text(encoding="utf-8")),
        strict=False,
    )
    districts = {e.canonical_id for e in table.entries if e.kind == "district"}
    assert districts == official_ids  # every alias lands on an official district, all covered
    assert all(e.status == "MAPPED" for e in table.entries)  # nothing left for review
    registry = yaml.safe_load((REF / "markets" / "IN-AP.yaml").read_text(encoding="utf-8"))
    assert {m["current_district"] for m in registry["markets"]} <= official_ids
    markets = {m["market_id"] for m in registry["markets"]}
    assert {"IN-AP.mkt.rompicherla-apmc-chittoor", "IN-AP.mkt.rompicherla-apmc-palnadu"} <= markets


def test_registry_agrees_with_official_notifications_and_eras() -> None:
    eras = yaml.safe_load((REF / "admin" / "IN-AP-district-eras.yaml").read_text(encoding="utf-8"))
    starts = [e["effective_from"] for e in eras["eras"]]
    assert starts == sorted(starts) and eras["eras"][-1]["effective_to"] is None
    registry = yaml.safe_load((REF / "markets" / "IN-AP.yaml").read_text(encoding="utf-8"))
    current = {m["market_id"]: m["current_district"] for m in registry["markets"]}
    (go524,) = eras["notifications"]  # Markapuram, in force 31 Dec 2025
    assert go524["effective_from"] == "2025-12-31" and len(go524["mandals"]) == 21
    for name in ("cumbum", "giddalur", "kanigiri", "markapur", "podili", "yerragondapalem"):
        assert current[f"IN-AP.mkt.{name}-apmc"] == go524["district"]
    # Relabelled markets keep one stable identity; the old label survives as record lineage.
    assert "IN-AP.mkt.cuddapah-apmc" not in current and "IN-AP.mkt.kadapa" in current
    for m in registry["markets"]:
        ranges = m["reported_under"]
        assert all(r["first_seen"] <= r["last_seen"] for r in ranges)
