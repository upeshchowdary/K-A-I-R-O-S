"""Unit tests verifying task runner failure propagation and pending command boundaries."""

from __future__ import annotations

import shutil

import pytest
from scripts import task


@pytest.mark.unit
@pytest.mark.parametrize("pending_target", sorted(task.PENDING_COMMANDS))
def test_pending_commands_exit_nonzero(pending_target: str) -> None:
    rc = task.main([pending_target])
    assert rc != 0


@pytest.mark.unit
def test_lint_propagates_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(task, "_run", lambda cmd, env=None: 1)
    assert task.cmd_lint() == 1


@pytest.mark.unit
def test_api_fails_nonzero_when_main_absent(
    monkeypatch: pytest.MonkeyPatch, tmp_path: object
) -> None:
    # Ensure api refuses to fake success when main.py does not exist
    from pathlib import Path

    assert isinstance(tmp_path, Path)
    monkeypatch.setattr(task, "REPO_ROOT", tmp_path)
    assert task.cmd_api() != 0


@pytest.mark.unit
@pytest.mark.parametrize("missing", ["both", "database", "valkey"])
def test_integration_requires_explicit_isolated_targets(
    monkeypatch: pytest.MonkeyPatch, missing: str
) -> None:
    monkeypatch.setenv("FARMMARGIN_TEST_DATABASE_URL", "postgresql://local/test")
    monkeypatch.setenv("FARMMARGIN_TEST_VALKEY_URL", "valkey://localhost/0")
    if missing in {"both", "database"}:
        monkeypatch.delenv("FARMMARGIN_TEST_DATABASE_URL")
    if missing in {"both", "valkey"}:
        monkeypatch.delenv("FARMMARGIN_TEST_VALKEY_URL")
    # A running Docker daemon does not configure pytest's connection fixtures.
    monkeypatch.setattr(shutil, "which", lambda name: "docker")
    calls: list[list[str]] = []

    def record(cmd: list[str], *, env: dict[str, str] | None = None) -> int:
        calls.append(cmd)
        return 0

    monkeypatch.setattr(task, "_run", record)
    assert task.cmd_test_integration() == 2
    assert calls == []


@pytest.mark.unit
def test_audit_blocks_on_high_or_critical_findings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(shutil, "which", lambda name: name)

    def simulate(cmd: list[str], *, env: dict[str, str] | None = None) -> int:
        if cmd[0] == "trivy":
            assert cmd[cmd.index("--severity") + 1] == "HIGH,CRITICAL"
            assert cmd[cmd.index("--exit-code") + 1] == "1"
            return 1
        return 0

    monkeypatch.setattr(task, "_run", simulate)
    assert task.cmd_audit() == 1
