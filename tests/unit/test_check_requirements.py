"""Unit tests for scripts/check_requirements.py traceability validator."""

from __future__ import annotations

from pathlib import Path

import pytest
from scripts.check_requirements import validate_requirements


def _write_csv(path: Path, body: str) -> Path:
    header = "requirement_id,feature,source,code_path,test_id,evidence,status\n"
    path.write_text(header + body, encoding="utf-8")
    return path


@pytest.mark.unit
def test_valid_repository_requirements_passes_foundation_and_fails_release(repo_root: Path) -> None:
    csv_path = repo_root / "docs" / "requirements.csv"
    assert validate_requirements(csv_path, repo_root=repo_root, mode="foundation") == []
    release_errors = validate_requirements(csv_path, repo_root=repo_root, mode="release")
    assert len(release_errors) > 0


@pytest.mark.unit
def test_duplicate_requirement_id_rejected(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "req.csv",
        "F01,Feature 1,MASTER_SPEC.md#§8-F01,,,,NOT_STARTED\n"
        "F01,Feature 1 dup,MASTER_SPEC.md#§8-F01,,,,NOT_STARTED\n",
    )
    errors = validate_requirements(csv_path, repo_root=tmp_path, mode="foundation")
    assert any("duplicate requirement_id 'F01'" in err for err in errors)


@pytest.mark.unit
def test_invalid_status_rejected(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "req.csv",
        "F01,Feature 1,MASTER_SPEC.md#§8-F01,,,,DONE_FAKE\n",
    )
    errors = validate_requirements(csv_path, repo_root=tmp_path, mode="foundation")
    assert any("illegal status 'DONE_FAKE'" in err for err in errors)


@pytest.mark.unit
def test_falsely_verified_row_without_evidence_or_with_unverified_child_rejected(
    tmp_path: Path,
) -> None:
    csv_path = _write_csv(
        tmp_path / "req.csv",
        "F01,Feature 1,MASTER_SPEC.md#§8-F01,planned:x,T1,,VERIFIED_LOCAL\n"
        "F01-T01,Child 1,MASTER_SPEC.md#§8-F01,,,,NOT_STARTED\n",
    )
    errors = validate_requirements(csv_path, repo_root=tmp_path, mode="foundation")
    assert any("requires non-empty evidence" in err for err in errors)
    assert any("while child requirements are unverified" in err for err in errors)


@pytest.mark.unit
def test_missing_referenced_artifact_rejected(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "req.csv",
        "AG00,Task,STAGE01#§2,src/does_not_exist.py,T0,docs/missing.md,VERIFIED_LOCAL\n",
    )
    errors = validate_requirements(csv_path, repo_root=tmp_path, mode="foundation")
    assert any("missing referenced code_path artifact" in err for err in errors)
    assert any("missing referenced evidence artifact" in err for err in errors)
