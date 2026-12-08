"""Cadences (mutable vs settled vs immutable), schedule planning and the CLI's fail-closed behaviour."""

import json
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import SecretStr, ValidationError

from farmmargin import ingest_cli
from farmmargin.application.schedules import plan_source, weather_locations
from farmmargin.core.config.settings import Settings
from farmmargin.domain.coverage import load_coverage
from farmmargin.domain.locations import CoordinateClaim
from farmmargin.domain.sources.cadence import CycleCadence, DailyCadence, MonthlyCadence

pytestmark = pytest.mark.unit
SCHEDULES = ingest_cli.ROOT / "data/reference/schedules"
NOW = datetime(2026, 12, 7, 8, tzinfo=UTC)


def test_months_refresh_while_mutable_then_settle_under_the_reviewed_tag() -> None:
    cadence = MonthlyCadence(history_start=date(2026, 9, 1), settle_after_days=45,
                             settled_version="s45d")  # fmt: skip
    assert cadence.due(date(2026, 12, 7)) == (
        (date(2026, 9, 1), "s45d"), (date(2026, 10, 1), "d20261207"),
        (date(2026, 11, 1), "d20261207"), (date(2026, 12, 1), "d20261207"),
    )  # fmt: skip
    assert cadence.due(date(2026, 11, 14))[0] == (date(2026, 9, 1), "d20261114")  # 45: not more
    assert cadence.due(date(2026, 11, 15))[0] == (date(2026, 9, 1), "s45d")
    bumped = cadence.model_copy(update={"settled_version": "s45d-r2"})
    assert bumped.due(date(2026, 12, 7))[0] == (date(2026, 9, 1), "s45d-r2")  # reviewed refetch
    with pytest.raises(ValidationError, match="first day"):
        MonthlyCadence(history_start=date(2026, 9, 2), settle_after_days=45, settled_version="s1")


def test_days_settle_and_runs_wait_for_publication() -> None:
    daily = DailyCadence(history_start=date(2026, 11, 1), settle_after_days=14,
                         settled_version="s14d")  # fmt: skip
    due = dict(daily.due(date(2026, 12, 7)))
    assert due[date(2026, 11, 23)] == "d20261207" and due[date(2026, 11, 22)] == "s14d"
    runs = CycleCadence(cycle_hours=(0,), lookback_hours=48, publish_lag_hours=6,
                        lead_step_hours=6, max_lead_hours=240)  # fmt: skip
    early = {t for t, _ in runs.due(datetime(2026, 12, 7, 5, tzinfo=UTC))}
    assert early == {datetime(2026, 12, 6, tzinfo=UTC)}  # 7 Dec 00z waits; 5 Dec is past lookback
    later = {t for t, _ in runs.due(datetime(2026, 12, 7, 6, tzinfo=UTC))}
    assert datetime(2026, 12, 7, tzinfo=UTC) in later  # due once the 6 h lag has passed
    with pytest.raises(ValidationError):
        CycleCadence(cycle_hours=(3,), lookback_hours=48, publish_lag_hours=6, lead_step_hours=6,
                     max_lead_hours=240)  # fmt: skip


@pytest.mark.parametrize(
    ("schedule", "first", "count"),
    [
        ("nasa_power_daily", "nasa_power_daily/2026-12.", None),
        ("noaa_gfs_0p25", "noaa_gfs_0p25/2026120700.f006/pts-", 280),
        ("ecmwf_ifs_0p25", "ecmwf_ifs_0p25/2026120700.f006/pts-", 160),
        ("ecmwf_aifs_0p25", "ecmwf_aifs_0p25/2026120700.f006/pts-", 160),
        ("chirps_v3", "chirps_v3/2026-11-30/prelim-v3", 30),
        ("open_meteo_daily", "open_meteo_daily/2026-12-07/pts-", 1),
    ],
)  # fmt: skip
def test_weather_plans_use_only_boundary_checked_verified_markets(
    schedule: str, first: str, count: int | None, capsys: pytest.CaptureFixture[str]
) -> None:
    assert ingest_cli.main(["plan", "--schedule", str(SCHEDULES / f"{schedule}.yaml"),
                            "--now", NOW.isoformat()]) == 0  # fmt: skip
    out = json.loads(capsys.readouterr().out)
    assert out["locations"] == {"CONFLICT": 12, "UNVERIFIED": 15, "VERIFIED": 189}
    assert out["run_keys"][0].startswith(first) and len(set(out["run_keys"])) == out["partitions"]
    if count is not None:
        assert out["partitions"] == count


def test_gdacs_plan_smoke(capsys: pytest.CaptureFixture[str]) -> None:
    assert (
        ingest_cli.main(
            ["plan", "--schedule", str(SCHEDULES / "gdacs_alerts.yaml"), "--now", NOW.isoformat()]
        )
        == 0
    )
    out = json.loads(capsys.readouterr().out)
    assert out["country"] == "India"
    assert out["run_keys"] == ["gdacs_alerts/2026-12-07.IN/d20261207"]


def test_ogd_plan_covers_configured_states_from_history_start(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("OGD_API_KEY", "FixtureKey0001")
    monkeypatch.setenv("OGD_RESOURCE_ID", "00000000-0000-4000-8000-000000000000")
    assert ingest_cli.main(["plan", "--schedule", str(SCHEDULES / "ogd_market_prices.yaml"),
                            "--now", NOW.isoformat()]) == 0  # fmt: skip
    out = json.loads(capsys.readouterr().out)
    days = (date(2026, 12, 7) - date(2014, 6, 2)).days + 1
    assert out["states"] == {"IN-AP": f"PLANNED {days} days"} and out["not_configured"] == 35
    assert out["run_keys"][0] == "ogd_market_prices/2026-12-07.IN-AP/d20261207"  # IST day
    assert out["run_keys"][-1] == "ogd_market_prices/2014-06-02.IN-AP/s14d"


def test_a_missing_or_failed_boundary_check_keeps_a_market_out(tmp_path: Path) -> None:
    coverage = load_coverage(ingest_cli.ROOT)
    cfg = coverage.sources["IN-AP"].locations
    assert cfg is not None
    checks = json.loads(cfg.boundary_checks.read_text("utf-8"))
    first = next(k for k, v in checks["markets"].items() if v["decision"] == "PASS")
    del checks["markets"][first]
    edited = tmp_path / "checks.json"
    edited.write_text(json.dumps(checks), "utf-8")
    state = coverage.sources["IN-AP"].model_copy(
        update={"locations": cfg.model_copy(update={"boundary_checks": edited})}
    )
    narrowed = coverage.model_copy(update={"sources": {"IN-AP": state}})
    statuses = {loc.location_id: loc.status for loc in weather_locations(narrowed)}
    assert statuses[first] == "CONFLICT" and sum(s == "VERIFIED" for s in statuses.values()) == 188


def test_run_and_report_fail_closed_without_the_ingest_login(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://app@localhost/farmmargin")
    monkeypatch.setenv("VALKEY_URL", "valkey://localhost:6379/0")
    monkeypatch.delenv("FARMMARGIN_INGEST_DATABASE_URL", raising=False)
    monkeypatch.setattr(Settings, "model_config", {**Settings.model_config, "env_file": None})
    for command in ("run", "report"):
        assert ingest_cli.main([command, "--now", NOW.isoformat()]) == 1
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


def test_coverage_registry_lists_every_state_and_rejects_unknown_ones() -> None:
    coverage = load_coverage(ingest_cli.ROOT)
    assert len(coverage.states) == 36 and coverage.configured("market_prices") == ("IN-AP",)
    assert coverage.status()["IN-KA"]["market_prices"] == "NOT_CONFIGURED"
    with pytest.raises(ValidationError, match="unknown states"):
        coverage.model_validate({**coverage.model_dump(), "sources": {"IN-ZZ": {}}})


def test_gfs_plan_surfaces_cell_edge_locations_and_ogd_loads_closures(tmp_path: Path) -> None:
    coverage = load_coverage(ingest_cli.ROOT)
    cfg = coverage.sources["IN-AP"].locations
    assert cfg is not None
    # Replace claims with one location sitting on an exact 0.25-deg midpoint (16.125, 80.125).
    edge_claims = tmp_path / "edge.jsonl"
    c1 = CoordinateClaim(
        source="dop",
        reference="ref1",
        kind="POST_OFFICE",
        lat=Decimal("16.125"),
        lon=Decimal("80.125"),
        precision_m=5000,
        retrieved_at=NOW,
    )
    c2 = CoordinateClaim(
        source="osm",
        reference="ref2",
        kind="SETTLEMENT_POINT",
        lat=Decimal("16.125"),
        lon=Decimal("80.125"),
        precision_m=5000,
        retrieved_at=NOW,
    )
    edge_claims.write_text(
        json.dumps(
            {
                "location_id": "IN-AP.mkt.edge-test",
                "name": "Edge Test APMC",
                "admin_scope": "IN-AP.guntur",
                "claims": [json.loads(c1.model_dump_json()), json.loads(c2.model_dump_json())],
            }
        )
        + "\n",
        "utf-8",
    )
    checks = tmp_path / "checks.json"
    checks.write_text(
        json.dumps({"markets": {"IN-AP.mkt.edge-test": {"decision": "PASS"}}}), "utf-8"
    )
    # Also add one aligned point so GfsAdapter has >= 1 node.
    aligned = json.loads(cfg.claims.read_text("utf-8").splitlines()[0])
    edge_claims.write_text(edge_claims.read_text("utf-8") + json.dumps(aligned) + "\n", "utf-8")
    checks_data = json.loads(checks.read_text("utf-8"))
    checks_data["markets"][aligned["location_id"]] = {"decision": "PASS"}
    checks.write_text(json.dumps(checks_data), "utf-8")

    # Ensure both claims on aligned resolve VERIFIED if needed, or test via existing + edge.
    orig_checks = json.loads(cfg.boundary_checks.read_text("utf-8"))
    first_pass = next(k for k, v in orig_checks["markets"].items() if v["decision"] == "PASS")
    first_line = next(
        row_line
        for row_line in cfg.claims.read_text("utf-8").splitlines()
        if json.loads(row_line)["location_id"] == first_pass
    )
    edge_claims.write_text(
        json.dumps(
            {
                "location_id": "IN-AP.mkt.edge-test",
                "name": "Edge Test APMC",
                "admin_scope": "IN-AP.guntur",
                "claims": [json.loads(c1.model_dump_json()), json.loads(c2.model_dump_json())],
            }
        )
        + "\n"
        + first_line
        + "\n",
        "utf-8",
    )
    checks.write_text(
        json.dumps(
            {
                "markets": {
                    "IN-AP.mkt.edge-test": {"decision": "PASS"},
                    first_pass: {"decision": "PASS"},
                }
            }
        ),
        "utf-8",
    )
    state = coverage.sources["IN-AP"].model_copy(
        update={
            "locations": cfg.model_copy(update={"claims": edge_claims, "boundary_checks": checks})
        }
    )
    gfs_sched = ingest_cli.load_schedule(SCHEDULES / "noaa_gfs_0p25.yaml")
    plan = plan_source(gfs_sched, coverage.model_copy(update={"sources": {"IN-AP": state}}), NOW)
    assert plan.summary["edge_skipped"] == ["IN-AP.mkt.edge-test"]

    closures_file = tmp_path / "closures.yaml"
    closures_file.write_text(
        "closures:\n  - {market_id: IN-AP.mkt.tenali-apmc, local_date: '2026-12-06', "
        "reason: 'Sunday holiday', reviewed_by: 'test'}\n",
        "utf-8",
    )
    mp = coverage.sources["IN-AP"].market_prices
    assert mp is not None
    ogd_state = coverage.sources["IN-AP"].model_copy(
        update={"market_prices": mp.model_copy(update={"closures": closures_file})}
    )
    ogd_sched = ingest_cli.load_schedule(SCHEDULES / "ogd_market_prices.yaml")

    ogd_plan = plan_source(
        ogd_sched,
        coverage.model_copy(update={"sources": {"IN-AP": ogd_state}}),
        NOW,
        ogd_key=SecretStr("FixtureKey0001"),
        ogd_resource="00000000-0000-4000-8000-000000000000",
    )
    adapter = ogd_plan.jobs[0][0]
    assert date(2026, 12, 6) in adapter.closed_days("IN-AP.mkt.tenali-apmc")
