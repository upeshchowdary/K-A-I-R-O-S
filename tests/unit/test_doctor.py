"""Unit tests for scripts/doctor.py prerequisite checking and redaction."""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest
from scripts import doctor


@pytest.mark.unit
def test_doctor_local_profile_passes_with_supported_python_and_uv(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(shutil, "which", lambda cmd: f"/usr/bin/{cmd}")
    monkeypatch.setattr(doctor, "_run_cmd", lambda args, timeout_s=5.0: (0, "1.0.0"))
    monkeypatch.setattr(sys, "version_info", (3, 12, 14, "final", 0))

    report = doctor.run_doctor(profile="local", repo_root=tmp_path)
    assert report["status"] == "PASS"
    assert report["failed_required"] == []


@pytest.mark.unit
def test_doctor_fails_nonzero_when_required_prereq_missing(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    def fake_which(cmd: str) -> str | None:
        return None if cmd == "uv" else f"/usr/bin/{cmd}"

    monkeypatch.setattr(shutil, "which", fake_which)
    monkeypatch.setattr(doctor, "_run_cmd", lambda args, timeout_s=5.0: (0, "ok"))
    monkeypatch.setattr(sys, "version_info", (3, 12, 14, "final", 0))

    exit_code = doctor.main(["--profile", "local", "--json"])
    assert exit_code == 1
    payload = json.loads(capsys.readouterr().out)
    assert payload["status"] == "FAIL"
    assert "uv" in payload["failed_required"]


@pytest.mark.unit
def test_doctor_redacts_home_directory() -> None:
    home = str(Path.home())
    redacted = doctor._redact_path(f"{home}/secret_user_dir/bin/uv")
    assert redacted is not None
    assert home not in redacted
    assert redacted.startswith("~")
