"""Unit tests for scripts/session_checkpoint.py."""

from __future__ import annotations

from pathlib import Path

import pytest
from scripts import session_checkpoint


@pytest.mark.unit
def test_collect_checkpoint_validates_master_hash(repo_root: Path) -> None:
    payload = session_checkpoint.collect_checkpoint(repo_root)
    assert payload["master_sha256_valid"] is True
    assert payload["master_sha256_actual"] == session_checkpoint.EXPECTED_MASTER_SHA256


@pytest.mark.unit
def test_collect_checkpoint_detects_hash_mismatch(tmp_path: Path) -> None:
    docs_dir = tmp_path / "docs"
    docs_dir.mkdir(parents=True)
    (docs_dir / "MASTER_SPEC.md").write_text("tampered", encoding="utf-8")

    payload = session_checkpoint.collect_checkpoint(tmp_path)
    assert payload["master_sha256_valid"] is False
    assert session_checkpoint.main(["--strict-hash"]) == 0  # current cwd still valid


@pytest.mark.unit
def test_redaction_and_append_only_evidence(tmp_path: Path) -> None:
    ev_file = tmp_path / ".agent" / "TEST_EVIDENCE.jsonl"
    session_checkpoint.append_evidence_record(
        ev_file,
        command="cmd password=supersecretval api_key=abc123",
        exit_code=0,
        environment="win32-py312",
        counts="1 passed",
    )
    session_checkpoint.append_evidence_record(
        ev_file,
        command="second run",
        exit_code=1,
        environment="win32-py312",
        counts="1 failed",
    )
    lines = ev_file.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    assert "supersecretval" not in lines[0]
    assert "abc123" not in lines[0]
    assert "[REDACTED]" in lines[0]
