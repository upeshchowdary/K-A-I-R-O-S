"""The research replay never writes into the production review tree (SYNTHETIC paths only)."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from scripts import replay_historical_review

pytestmark = pytest.mark.unit


def test_the_research_root_must_differ_from_the_production_root(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    table = tmp_path / "t.yaml"
    table.write_text("x")
    argv = ["x", "--table", str(table), "--source-root", str(tmp_path), "--out-root", str(tmp_path)]
    monkeypatch.setattr(sys, "argv", argv)
    with pytest.raises(SystemExit, match="must differ"):
        replay_historical_review.main()
