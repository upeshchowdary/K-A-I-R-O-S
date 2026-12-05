"""Unit tests verifying task runner failure propagation and pending command boundaries."""

from __future__ import annotations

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
