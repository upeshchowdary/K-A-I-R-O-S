"""Knowledge version manifest and seal (SYNTHETIC text only)."""

from __future__ import annotations

import hashlib
from copy import deepcopy
from typing import Any

import pytest
from pydantic import ValidationError

from farmmargin.domain.knowledge.manifest import VersionIn

pytestmark = pytest.mark.unit

BASE: dict[str, Any] = {
    "doc_id": "d-1",
    "version": 1,
    "rights": "OFFICIAL_PUBLIC",
    "authority": "sample-authority",
    "source": "SYNTHETIC source",
    "source_date": "2026-01-01",
    "effective_from": "2026-01-01",
    "crops": ["paddy"],
    "stages": ["*"],
    "states": ["*"],
    "chunks": [
        {"chunk_id": "c-1", "language": "en", "text": "alpha", "applicability": "SYNTHETIC"},
        {"chunk_id": "c-2", "language": "en", "text": "beta", "applicability": "SYNTHETIC"},
    ],
}


def make(**patch: Any) -> VersionIn:
    data = deepcopy(BASE)
    data.update(patch)
    return VersionIn.model_validate(data)


def test_seal_is_the_hash_of_the_chunk_hashes_in_order() -> None:
    v = make()
    h = [hashlib.sha256(t.encode()).hexdigest() for t in ("alpha", "beta")]
    assert v.chunk_count == 2
    assert v.content_sha256 == hashlib.sha256("\n".join(h).encode()).hexdigest()
    swapped = make(chunks=list(reversed(BASE["chunks"])))
    assert swapped.content_sha256 != v.content_sha256  # order is part of the seal


def test_text_is_hashed_as_written_not_normalised() -> None:
    a = make(chunks=[{**BASE["chunks"][0], "text": "caf\u00e9"}])
    b = make(chunks=[{**BASE["chunks"][0], "text": "cafe\u0301"}])
    assert a.content_sha256 != b.content_sha256


@pytest.mark.parametrize(
    "patch",
    [
        {"crops": []},
        {"crops": ["Paddy"]},
        {"crops": ["paddy", "paddy"]},
        {"doc_id": "bad id"},
        {"version": 0},
        {"rights": "MAYBE"},
        {"expires_on": "2026-01-01"},  # not after effective_from
        {"extra_field": 1},
        {"chunks": []},
        {"chunks": [BASE["chunks"][0], BASE["chunks"][0]]},
        {"effective_from": "2026-02-30"},
    ],
)
def test_bad_manifests_are_refused(patch: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        make(**patch)


def test_nul_in_text_is_refused() -> None:
    with pytest.raises(ValidationError):
        make(chunks=[{**BASE["chunks"][0], "text": "a\x00b"}])


def test_numeric_facts_are_decimal_strings_only() -> None:
    ok = {**BASE["chunks"][0], "numeric_facts": [{"name": "n", "value": "32.5", "unit": "kg"}]}
    assert make(chunks=[ok]).chunks[0].numeric_facts[0].value == "32.5"
    for bad in (32.5, "NaN", "Infinity", "", " 1", "1 ", "abc"):
        chunk = {**BASE["chunks"][0], "numeric_facts": [{"name": "n", "value": bad}]}
        with pytest.raises(ValidationError):
            make(chunks=[chunk])


def test_condition_group_must_be_whole_and_sized() -> None:
    g = {"condition_group": "g1", "condition_group_size": 2}
    one, two = ({**c, **g} for c in BASE["chunks"])
    assert make(chunks=[one, two]).chunk_count == 2
    with pytest.raises(ValidationError):  # a restriction without its condition
        make(chunks=[one, BASE["chunks"][1]])
    with pytest.raises(ValidationError):  # size says 3, two present
        make(chunks=[{**one, "condition_group_size": 3}, {**two, "condition_group_size": 3}])
    with pytest.raises(ValidationError):  # group id without size
        make(chunks=[{**BASE["chunks"][0], "condition_group": "g1"}])


def test_unknown_rights_loads_but_stays_unknown() -> None:
    assert make(rights="UNKNOWN").rights == "UNKNOWN"
