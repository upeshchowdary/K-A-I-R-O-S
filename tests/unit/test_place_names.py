"""Market place lookup: name parsing, spelling keys, ambiguity and district guards."""

from decimal import Decimal

import pytest

from farmmargin.domain.place_names import (
    Candidate,
    PlaceQuery,
    district_key,
    market_place,
    name_key,
    pick,
    skeleton_key,
)

pytestmark = pytest.mark.unit


@pytest.mark.parametrize(
    ("name", "place", "district"),
    [
        ("Achanta APMC", "Achanta", None),
        ("Kadapa", "Kadapa", None),
        ("Araku Valley APMC", "Araku Valley", None),
        ("Divi (HQ-Avanigadda) APMC", "Avanigadda", None),
        ("B.Kothakota H/Q Angallu", "Angallu", None),
        ("Guramkonda Sub-yard of AMC Valmikipuram", "Guramkonda", None),
        ("V. Kota Sub-yard of AMC Palamaneru", "V. Kota", None),
        ("Atmakur (SPSR Nellore District) APMC", "Atmakur", "SPSR Nellore"),
        ("Kakinada (Urban) APMC", "Kakinada", None),
        ("Sampara (Kakinada Rural) APMC", "Sampara", None),
        ("Ravulapalem (Kothapeta APMC)", "Ravulapalem", None),
    ],
)
def test_market_names_give_the_yard_place(name: str, place: str, district: str | None) -> None:
    assert market_place(name) == PlaceQuery(place=place, district_hint=district)


def test_spelling_keys_fold_variants_but_keep_names_apart() -> None:
    assert name_key("Kothapeta") == name_key("Kotapet")
    assert name_key("Palamaneru") == name_key("Palamaner")
    assert name_key("Vuyyuru") == name_key("Wuyyuru")
    assert name_key("Tenali") != name_key("Tanuku")
    assert district_key("Guntur district") == district_key("GUNTUR")
    assert district_key("SPSR NELLORE") == district_key("Sri Potti Sriramulu Nellore")


def place(ref: str, name: str, lat: str, lon: str, *districts: str, rank: int = 0) -> Candidate:
    return Candidate(reference=ref, name=name, lat=Decimal(lat), lon=Decimal(lon),
                     districts=districts, rank=rank)  # fmt: skip


def test_close_candidates_agree_and_the_preferred_one_is_used() -> None:
    found = [place("b", "Tenali", "16.2400", "80.6400", rank=2), place("h", "Tenali", "16.2430",
             "80.6450", rank=0), place("x", "Tanuku", "16.75", "81.68")]  # fmt: skip
    chosen = pick(market_place("Tenali APMC"), found, ["Guntur"], tolerance_m=5000,
                  require_district=False)  # fmt: skip
    assert chosen.reason == "AGREEING" and chosen.candidate and chosen.candidate.reference == "h"


def test_far_namesakes_need_the_district_or_the_source_abstains() -> None:
    nandyal = place("n", "Atmakur", "15.88", "78.59", "Nandyal district")
    nellore = place("s", "Atmakur", "14.62", "79.62", "Sri Potti Sriramulu Nellore district")
    query = market_place("Atmakur (SPSR Nellore District) APMC")
    chosen = pick(query, [nandyal, nellore], [], tolerance_m=5000, require_district=True)
    assert chosen.reason == "DISTRICT_NARROWED" and chosen.candidate == nellore
    unknown = pick(market_place("Atmakur APMC"), [nandyal, nellore], ["Kurnool"],
                   tolerance_m=5000, require_district=False)  # fmt: skip
    assert unknown == unknown.model_copy(update={"candidate": None, "reason": "AMBIGUOUS"})
    missing = pick(market_place("Kadiri APMC"), [nandyal], [], tolerance_m=5000,
                   require_district=False)  # fmt: skip
    assert missing.reason == "NOT_FOUND" and missing.candidate is None


def test_looser_key_is_only_a_labelled_second_pass() -> None:
    assert skeleton_key("Pulivendla") == skeleton_key("Pulivendala") == "plvndl"
    exact = place("e", "Pulivendala", "14.42", "78.22")
    loose = place("l", "Pulivendla", "14.43", "78.23")
    query = market_place("Pulivendala APMC")
    assert (
        pick(query, [exact, loose], [], tolerance_m=5000, require_district=False).reason == "UNIQUE"
    )
    second = pick(query, [loose], [], tolerance_m=5000, require_district=False)
    assert second.reason == "SKELETON_UNIQUE" and second.candidate == loose


def test_a_unique_namesake_in_another_district_is_refused_when_required() -> None:
    elsewhere = place("q", "Kalla", "16.5", "81.4", "Krishna district")
    query = market_place("Kalla APMC")
    refused = pick(query, [elsewhere], ["West Godavari"], tolerance_m=5000, require_district=True)
    assert refused.reason == "DISTRICT_MISMATCH" and refused.candidate is None
    kept = pick(query, [elsewhere], ["West Godavari"], tolerance_m=5000, require_district=False)
    assert kept.candidate == elsewhere  # DoP district names can be outdated: ties only
    with pytest.raises(ValueError, match="nonnegative"):
        pick(query, [elsewhere], [], tolerance_m=-1, require_district=False)
    with pytest.raises(ValueError, match="no reviewed pattern"):
        market_place("   ")


def test_district_key_handles_spsr_nellore_and_ysr_kadapa_variants() -> None:
    from farmmargin.domain.place_names import district_key

    assert district_key("Sri Potti Sri Ramulu Nellore district") == district_key(
        "Sri Potti Sriramulu Nellore"
    )
    assert district_key("SPSR Nellore") == district_key("Sri Potti Sri Ramulu Nellore district")
    assert district_key("YSR  Kadapa district") == district_key("YSR Kadapa")
    assert district_key("Dr. B.R. Ambedkar Konaseema district") == district_key("Konaseema")
