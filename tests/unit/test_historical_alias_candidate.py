"""Historical alias candidate v3 and the read-only mapping audit (SYNTHETIC rows for the audit)."""

from __future__ import annotations

from collections import Counter
from pathlib import Path

import pytest
import yaml
from scripts.audit_historical_mapping import audit_table, duplicates

from farmmargin.domain.sources.aliases import AliasTable
from farmmargin.domain.sources.batch import AliasEntry, AliasMap

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]
ALIASES = ROOT / "data/reference/market_aliases"
APPROVED_HASH = "55ab917a66ea42a8463556479a8801550b2f30b257166d02a4d5e58354bc93c1"


def _table(name: str) -> AliasTable:
    return AliasTable.model_validate(yaml.safe_load((ALIASES / name).read_bytes()), strict=False)


def _dump(rows: AliasTable) -> Counter[str]:
    return Counter(r.model_dump_json() for r in rows.entries)


def test_the_approved_production_table_is_untouched() -> None:
    approved = _table("IN-AP.yaml")
    assert approved.approval.status == "APPROVED"
    assert approved.entries_sha256 == APPROVED_HASH == approved.approval.entries_sha256


def test_v3_is_pending_keeps_every_approved_row_and_never_adds_a_review_row() -> None:
    approved, v3 = _table("IN-AP.yaml"), _table("IN-AP.candidate-v3-2014-2025.yaml")
    assert v3.approval.status == "PENDING" and v3.approval.entries_sha256 is None
    assert not (_dump(approved) - _dump(v3))  # nothing approved was removed or changed
    assert all(r.status == "MAPPED" for r in v3.entries)


def test_new_market_rows_are_scoped_to_a_2014_era_district_with_a_bounded_window() -> None:
    approved, v3 = _table("IN-AP.yaml"), _table("IN-AP.candidate-v3-2014-2025.yaml")
    added = _dump(v3) - _dump(approved)
    markets = [r for r in v3.entries if r.model_dump_json() in added and r.kind == "market"]
    assert markets
    era14 = {
        "IN-AP.srikakulam", "IN-AP.vizianagaram", "IN-AP.visakhapatnam", "IN-AP.east-godavari",
        "IN-AP.west-godavari", "IN-AP.krishna", "IN-AP.guntur", "IN-AP.prakasam",
        "IN-AP.sri-potti-sriramulu-nellore", "IN-AP.ysr-kadapa", "IN-AP.kurnool",
        "IN-AP.ananthapuramu", "IN-AP.chittoor",
    }  # fmt: skip
    assert all(r.scope in era14 for r in markets)
    for r in markets:
        if r.market_dates is not None:
            assert r.market_dates.start.isoformat() == "2014-06-02"
            assert r.market_dates.end.isoformat() in {"2022-04-03", "2025-12-30"}


def test_the_four_markapuram_rows_no_longer_start_in_2019() -> None:
    v3 = _table("IN-AP.candidate-v3-2014-2025.yaml")
    rows = [
        r for r in v3.entries
        if r.market_dates is not None and r.scope == "IN-AP.prakasam" and r.alias.endswith(" APMC")
    ]  # fmt: skip
    assert {r.alias for r in rows} == {
        "Cumbum APMC", "Giddalur APMC", "Kanigiri APMC", "Markapur APMC"
    }  # fmt: skip
    assert all(
        (r.market_dates.start.isoformat(), r.market_dates.end.isoformat())  # type: ignore[union-attr]
        == ("2014-06-02", "2025-12-30")
        for r in rows
    )


def test_the_report_quotes_the_hash_the_projects_own_implementation_computes() -> None:
    v3 = _table("IN-AP.candidate-v3-2014-2025.yaml")
    report = (ROOT / "docs/reviews/IN-AP-historical-v3.md").read_text("utf-8")
    assert v3.entries_sha256 in report


def _aliases() -> AliasMap:
    def e(kind: str, alias: str, cid: str, scope: str | None = None) -> AliasEntry:
        return AliasEntry(kind=kind, alias=alias, canonical_id=cid, scope=scope, reviewed_by="t")  # type: ignore[arg-type]

    return AliasMap([
        e("state", "S", "XX"), e("district", "D1", "XX.d1", "XX"), e("district", "D2", "XX.d2", "XX"),
        e("market", "M1", "mkt.1", "XX.d1"),
        e("market", "Twin", "mkt.a", "XX.d1"), e("market", "Twin", "mkt.b", "XX.d1"),
        e("crop", "C1", "c1"), e("variety", "V1", "c1.v1", "c1"), e("grade", "G1", "g1", "c1"),
    ])  # fmt: skip


def _row(**kw: str) -> dict[str, str]:
    base = {"State": "S", "District": "D1", "Market": "M1", "Commodity": "C1", "Variety": "V1",
            "Grade": "G1", "Arrival_Date": "01/07/2016", "Min_Price": "1", "Max_Price": "3",
            "Modal_Price": "2"}  # fmt: skip
    return base | kw


def test_audit_counts_each_failure_at_its_first_failing_component_and_never_guesses() -> None:
    rows = [
        _row(),  # mapped
        _row(District="Nowhere"),  # district unmapped
        _row(Market="Unknown"),  # market unmapped
        _row(Market="Twin"),  # two targets: ambiguous, never picked
        _row(Commodity="Mystery"),  # crop unmapped
        _row(Variety="V9"),  # variety unmapped
        _row(Grade="G9"),  # grade unmapped
        _row(Variety="", Grade=""),  # not reported stays mapped (missing is not unknown)
        _row(Arrival_Date="31/02/2016"),  # impossible date
    ]
    out = audit_table(rows, _aliases())
    assert (out["total"], out["mapped"], out["unmapped"], out["ambiguous"]) == (9, 2, 6, 1)
    assert out["failing_component"] == {
        "AMBIGUOUS:market": 1, "UNMAPPED:crop": 1, "UNMAPPED:date": 1, "UNMAPPED:district": 1,
        "UNMAPPED:grade": 1, "UNMAPPED:market": 1, "UNMAPPED:variety": 1,
    }  # fmt: skip
    assert out["by"]["year"]["2016"]["MAPPED"] == 2


def test_duplicates_separate_identical_repeats_from_conflicting_prices() -> None:
    same = [_row(), _row()]
    conflict = [_row(Market="M2", Modal_Price="2"), _row(Market="M2", Modal_Price="9")]
    out = duplicates([*same, *conflict, _row(Market="M3")])
    assert out["repeated_keys"] == 2 and out["excess_rows"] == 2
    assert (out["conflicting_keys"], out["conflicting_rows"]) == (1, 2)


def test_a_new_label_is_never_joined_to_an_existing_id_under_a_different_spelling() -> None:
    approved, v3 = _table("IN-AP.yaml"), _table("IN-AP.candidate-v3-2014-2025.yaml")
    old: dict[tuple[str, str | None], set[tuple[str, str]]] = {
        (r.kind, r.scope): set() for r in approved.entries if r.kind in {"variety", "grade"}
    }
    for r in approved.entries:
        if r.kind in {"variety", "grade"}:
            old[(r.kind, r.scope)].add((r.canonical_id, r.alias.casefold()))
    added = _dump(v3) - _dump(approved)
    for r in v3.entries:
        if r.kind in {"variety", "grade"} and r.model_dump_json() in added:
            ids = {cid for cid, _ in old.get((r.kind, r.scope), set())}
            assert r.canonical_id not in ids, r  # the id is already someone else's
    assert not any(r.alias == "(Red Nanital)" for r in v3.entries)


def test_rompicherla_is_chosen_by_the_approved_scope_not_by_the_name_alone() -> None:
    v3 = _table("IN-AP.candidate-v3-2014-2025.yaml")
    rows = [r for r in v3.entries if r.kind == "market" and r.alias == "Rompicherla"]
    assert [(r.scope, r.canonical_id) for r in rows] == [
        ("IN-AP.chittoor", "IN-AP.mkt.rompicherla-apmc-chittoor")
    ]
