"""Cadence policy, offline weather planning and the ingestion CLI's fail-closed behaviour."""

import json
from datetime import date
from pathlib import Path

import pytest
from pydantic import ValidationError

from farmmargin import ingest_cli
from farmmargin.core.config.settings import Settings
from farmmargin.domain.sources.cadence import MonthlyCadence

pytestmark = pytest.mark.unit


def test_recent_months_refresh_daily_and_older_months_settle_once() -> None:
    cadence = MonthlyCadence(history_start=date(2026, 9, 1), settle_after_days=45)
    assert cadence.due(date(2026, 12, 7)) == (
        (date(2026, 9, 1), "s45d"),  # ended 30 Sep: 68 days ago
        (date(2026, 10, 1), "d20261207"),  # ended 31 Oct: 37 days ago, may still change
        (date(2026, 11, 1), "d20261207"),
        (date(2026, 12, 1), "d20261207"),  # current month (POWER caps the end at today)
    )
    assert cadence.due(date(2026, 8, 31)) == ()
    assert cadence.due(date(2026, 11, 14))[0] == (date(2026, 9, 1), "d20261114")  # 45: not more
    assert cadence.due(date(2026, 11, 15))[0] == (date(2026, 9, 1), "s45d")  # 46 days after
    with pytest.raises(ValidationError, match="first day"):
        MonthlyCadence(history_start=date(2026, 9, 2), settle_after_days=45)


def test_plan_requests_only_verified_markets_once_per_cell(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert ingest_cli.main(["plan", "--today", "2026-12-07"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["locations"] == {"CONFLICT": 17, "UNVERIFIED": 49, "VERIFIED": 146}
    months = len(MonthlyCadence(history_start=date(2025, 1, 1), settle_after_days=45)
                 .due(date(2026, 12, 7)))  # fmt: skip
    assert out["partitions"] == out["requests_cells"] * months
    assert len(set(out["run_keys"])) == len(out["run_keys"])
    assert out["run_keys"][0].startswith("nasa_power_daily/2026-12.")  # newest month first
    assert out["run_keys"][-1].endswith("/s45d")


def test_run_and_report_fail_closed_without_the_ingest_login(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://app@localhost/farmmargin")
    monkeypatch.setenv("VALKEY_URL", "valkey://localhost:6379/0")
    monkeypatch.delenv("FARMMARGIN_INGEST_DATABASE_URL", raising=False)
    monkeypatch.setattr(Settings, "model_config", {**Settings.model_config, "env_file": None})
    for command in ("run", "report"):
        assert ingest_cli.main([command, "--today", "2026-12-07"]) == 1
    err = capsys.readouterr().err
    assert "ValueError" in err and "postgresql" not in err  # no URL or secret is printed
    with pytest.raises(SystemExit):
        ingest_cli.main(["run", "--limit", "0"])


def test_ingest_login_url_is_validated_and_local_only() -> None:
    base = dict(DATABASE_URL="postgresql://app@localhost/fm", VALKEY_URL="valkey://localhost/0",
                APP_ENV="local", FARMMARGIN_MODE="demo")  # fmt: skip
    ok = Settings.model_validate(
        {**base, "FARMMARGIN_INGEST_DATABASE_URL": "postgresql://ingest@127.0.0.1:15433/fm"}
    )
    assert ok.optional_provider_summary()["ingest_db"] == "CONFIGURED"
    assert "ingest@" not in repr(ok)
    for bad in ("mysql://ingest@localhost/fm", "postgresql://ingest@db.example.com/fm"):
        with pytest.raises(ValidationError):
            Settings.model_validate({**base, "FARMMARGIN_INGEST_DATABASE_URL": bad})


def test_a_missing_or_failed_boundary_check_keeps_a_market_out(tmp_path: Path) -> None:
    schedule = ingest_cli.load_schedule(ingest_cli.DEFAULT_SCHEDULE)
    registry = schedule.registries[0]
    checks = json.loads(registry.boundary_checks.read_text("utf-8"))
    first = next(k for k, v in checks["markets"].items() if v["decision"] == "PASS")
    del checks["markets"][first]
    edited = tmp_path / "checks.json"
    edited.write_text(json.dumps(checks), "utf-8")
    narrowed = schedule.model_copy(update={"registries": (
        registry.model_copy(update={"boundary_checks": edited}),)})  # fmt: skip
    statuses = {loc.location_id: loc.status for loc in ingest_cli.locations(narrowed)}
    assert statuses[first] == "CONFLICT"
    assert sum(s == "VERIFIED" for s in statuses.values()) == 145
