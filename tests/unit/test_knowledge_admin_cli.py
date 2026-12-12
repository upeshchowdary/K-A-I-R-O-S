"""Knowledge admin CLI refuses cleanly without configuration or with a bad manifest."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from scripts import knowledge_admin

pytestmark = pytest.mark.unit


def _isolate(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.chdir(tmp_path)  # no .env here
    for name in ("FARMMARGIN_INGEST_DATABASE_URL", "FARMMARGIN_MIGRATION_DATABASE_URL"):
        monkeypatch.delenv(name, raising=False)


def test_each_command_needs_its_own_login(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _isolate(monkeypatch, tmp_path)
    # the owner URL does not satisfy `load`, and the ingest URL does not satisfy review/publish
    monkeypatch.setenv("FARMMARGIN_MIGRATION_DATABASE_URL", "postgresql://u:p@localhost/x")
    assert knowledge_admin.main(["load", "m.yaml"]) == 2
    assert "FARMMARGIN_INGEST_DATABASE_URL" in json.loads(capsys.readouterr().out)["error"]
    monkeypatch.delenv("FARMMARGIN_MIGRATION_DATABASE_URL")
    monkeypatch.setenv("FARMMARGIN_INGEST_DATABASE_URL", "postgresql://u:p@localhost/x")
    assert knowledge_admin.main(["publish", "d", "1"]) == 2
    assert "FARMMARGIN_MIGRATION_DATABASE_URL" in json.loads(capsys.readouterr().out)["error"]


def test_non_postgres_url_is_not_accepted(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _isolate(monkeypatch, tmp_path)
    monkeypatch.setenv("FARMMARGIN_INGEST_DATABASE_URL", "sqlite:///x.db")
    assert knowledge_admin.main(["load", "m.yaml"]) == 2
    assert "error" in json.loads(capsys.readouterr().out)


def test_bad_manifest_is_refused_before_any_connection(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _isolate(monkeypatch, tmp_path)
    monkeypatch.setenv("FARMMARGIN_INGEST_DATABASE_URL", "postgresql://u:p@127.0.0.1:1/x")
    bad = tmp_path / "m.yaml"
    bad.write_text("doc_id: d-1\nrights: MAYBE\n", encoding="utf-8")
    assert knowledge_admin.main(["load", str(bad)]) == 2
    assert json.loads(capsys.readouterr().out) == {"error": "INVALID_MANIFEST"}
