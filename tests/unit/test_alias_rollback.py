"""The review rollback must reproduce the approved bytes and refuse a tampered snapshot."""

from pathlib import Path

import pytest
from scripts import validate_candidate_aliases as review

from farmmargin.domain.sources.aliases import load_alias_table

pytestmark = pytest.mark.unit


def test_restores_exact_snapshot_to_temporary_destination(tmp_path: Path) -> None:
    target = tmp_path / "IN-AP.yaml"
    target.write_bytes(b"previous test version")
    review.restore(target)
    assert target.read_bytes() == review.SNAPSHOT.read_bytes()
    assert review.table(target).entries_sha256 == review.APPROVED
    assert load_alias_table(target).resolve("state", "Andhra Pradesh") == "IN-AP"


def test_tampered_snapshot_cannot_replace_destination(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    archive = tmp_path / "archive.yaml"
    archive.write_bytes(review.SNAPSHOT.read_bytes() + b"# modified approval\n")
    target = tmp_path / "IN-AP.yaml"
    target.write_bytes(b"original")
    monkeypatch.setattr(review, "SNAPSHOT", archive)
    with pytest.raises(ValueError, match="snapshot changed"):
        review.restore(target)
    assert target.read_bytes() == b"original"
