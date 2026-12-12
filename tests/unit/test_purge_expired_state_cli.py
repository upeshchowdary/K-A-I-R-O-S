"""The retention CLI refuses cleanly when either login is missing or not PostgreSQL."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from scripts import purge_expired_state

pytestmark = pytest.mark.unit


def test_both_logins_are_required(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.chdir(tmp_path)  # no .env here
    monkeypatch.delenv("FARMMARGIN_MIGRATION_DATABASE_URL", raising=False)
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/x")
    assert purge_expired_state.main() == 2
    assert "error" in json.loads(capsys.readouterr().out)
    monkeypatch.setenv("FARMMARGIN_MIGRATION_DATABASE_URL", "sqlite:///x.db")
    assert purge_expired_state.main() == 2
