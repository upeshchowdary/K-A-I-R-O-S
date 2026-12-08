from datetime import date

import pytest
from scripts.validate_candidate_aliases import BASE, CANDIDATE, table

from farmmargin.domain.sources.aliases import load_alias_table
from farmmargin.domain.sources.batch import RowError

pytestmark = pytest.mark.unit
V2 = BASE.with_name("IN-AP.candidate-v2-2014-2025.yaml")


def test_preserves_previous_versions_and_requires_approval() -> None:
    baseline = table(CANDIDATE)
    candidate = table(V2)
    assert candidate.entries[: len(baseline.entries)] == baseline.entries
    assert len(candidate.entries) == len(baseline.entries) + 4
    assert (
        baseline.entries_sha256
        == "09a91b308fbf1d842dd073e1e67689fbb64ccbcddd451d8945a3bb1e21fd9469"
    )
    with pytest.raises(ValueError, match="not approved"):
        load_alias_table(V2)


def test_reviewed_historical_windows_and_current_ids() -> None:
    aliases = load_alias_table(V2, require_approved=False)
    for name in ("Cumbum", "Giddalur", "Kanigiri", "Markapur"):
        raw = f"{name} APMC"
        target = aliases.resolve("market", raw, "IN-AP.markapuram")
        for day in (date(2019, 4, 1), date(2022, 4, 4), date(2025, 12, 30)):
            assert aliases.resolve("market", raw, "IN-AP.prakasam", on=day) == target
        for missing in (None, date(2019, 3, 31), date(2025, 12, 31)):
            with pytest.raises(RowError, match="UNMAPPED_ALIAS"):
                aliases.resolve("market", raw, "IN-AP.prakasam", on=missing)
