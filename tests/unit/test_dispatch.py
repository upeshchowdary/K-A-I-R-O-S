"""Paced plan dispatch, and the reviewed NASA POWER configuration it runs with."""

import asyncio
from collections.abc import Awaitable, Callable
from decimal import Decimal
from pathlib import Path

import pytest
import yaml
from tests.source_fixtures import manifest

from farmmargin.application.dispatch import dispatch
from farmmargin.application.ingestion import RunSummary
from farmmargin.domain.locations import GridSpec
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.nasa_power import NasaPowerAdapter, load_power_config

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]


def keys(*points: str) -> list[PartitionKey]:
    return [PartitionKey(source_id="synthetic_market", partition=f"2026-11.{p}",
                         requested_version="r1") for p in points]  # fmt: skip


class FakeTime:
    def __init__(self) -> None:
        self.now: float = 0.0
        self.slept: list[float] = []

    def monotonic(self) -> float:
        return self.now

    async def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.now += seconds


def run_with(
    statuses: dict[str, RunSummary], clock: FakeTime, cost_s: float = 1.0
) -> Callable[[PartitionKey], Awaitable[RunSummary]]:
    async def run(key: PartitionKey) -> RunSummary:
        clock.now += cost_s
        return statuses.get(key.run_key, RunSummary(run_key=key.run_key, status="PUBLISHED"))

    return run


def test_runs_are_paced_to_the_reviewed_rate() -> None:
    clock, plan = FakeTime(), keys("16.50_80.62", "17.00_81.25", "15.50_78.75")
    reviewed = manifest(requests_per_minute=10)
    report = asyncio.run(dispatch(reviewed, plan, run_with({}, clock),
                                  sleep=clock.sleep, monotonic=clock.monotonic))  # fmt: skip
    assert [r.status for r in report.runs] == ["PUBLISHED"] * 3 and report.stopped_by is None
    assert clock.slept == [5.0, 5.0]  # 6 s between starts; each run itself took 1 s


def test_replays_from_the_ledger_do_not_use_the_rate() -> None:
    clock, plan = FakeTime(), keys("16.50_80.62", "17.00_81.25", "15.50_78.75", "14.50_78.12")
    replayed = {k.run_key: RunSummary(run_key=k.run_key, status="PUBLISHED", replayed=True)
                for k in plan[1:3]}  # fmt: skip
    report = asyncio.run(dispatch(manifest(requests_per_minute=10), plan,
                                  run_with(replayed, clock, cost_s=0.0),
                                  sleep=clock.sleep, monotonic=clock.monotonic))  # fmt: skip
    assert len(report.runs) == 4 and clock.slept == [6.0]  # one 6 s wait in total, not three


@pytest.mark.parametrize(
    ("summary", "reason"),
    [({"status": "FAILED", "error_code": "RATE_LIMITED"}, "RATE_LIMITED"),
     ({"status": "FAILED", "error_code": "AUTH"}, "AUTH"),
     ({"status": "DISABLED"}, "DISABLED")],
)  # fmt: skip
def test_blocking_failures_stop_and_report_the_rest(summary: dict[str, str], reason: str) -> None:
    clock, plan = FakeTime(), keys("16.50_80.62", "17.00_81.25", "15.50_78.75")
    failing = {plan[1].run_key: RunSummary.model_validate({"run_key": plan[1].run_key, **summary})}
    report = asyncio.run(dispatch(manifest(requests_per_minute=60), plan, run_with(failing, clock),
                                  sleep=clock.sleep, monotonic=clock.monotonic))  # fmt: skip
    assert report.stopped_by == reason and len(report.runs) == 2
    assert report.not_started == (plan[2].run_key,)


def test_ordinary_failures_do_not_stop_the_plan() -> None:
    clock, plan = FakeTime(), keys("16.50_80.62", "17.00_81.25")
    failing = {plan[0].run_key: RunSummary(run_key=plan[0].run_key, status="FAILED",
                                           error_code="TIMEOUT")}  # fmt: skip
    report = asyncio.run(dispatch(manifest(requests_per_minute=60), plan, run_with(failing, clock),
                                  sleep=clock.sleep, monotonic=clock.monotonic))  # fmt: skip
    assert [r.status for r in report.runs] == ["FAILED", "PUBLISHED"] and report.stopped_by is None


def test_plans_need_a_rate_unique_partitions_and_one_source() -> None:
    clock = FakeTime()
    run = run_with({}, clock)
    with pytest.raises(ValueError, match="requests_per_minute"):
        asyncio.run(dispatch(manifest(), keys("16.50_80.62"), run))
    with pytest.raises(ValueError, match="Duplicate"):
        asyncio.run(dispatch(manifest(requests_per_minute=10), keys("16.50_80.62") * 2, run))
    other = keys("16.50_80.62")[0].model_copy(update={"source_id": "other_source"})
    with pytest.raises(ValueError, match="belong"):
        asyncio.run(dispatch(manifest(requests_per_minute=10), [other], run))


def test_reviewed_power_config_builds_requests_for_planned_cells(tmp_path: Path) -> None:
    config = load_power_config(ROOT / "data/reference/weather/nasa_power_daily.yaml")
    reviewed = load_manifest(ROOT / "data/manifests/nasa_power_daily.yaml")
    assert config.source_id == reviewed.source_id and config.request.fill_value == Decimal("-999.0")
    assert {v.source_name for v in config.variables} == {
        "T2M",
        "T2M_MAX",
        "T2M_MIN",
        "PRECTOTCORR",
        "RH2M",
        "WS2M",
        "PS",
        "ALLSKY_SFC_SW_DWN",
    }
    adapter = NasaPowerAdapter(reviewed, config.request, config.variables)
    grid = GridSpec.model_validate({**_grid(), "provider": reviewed.source_id}, strict=False)
    lat, lon = grid.request_point((213, 417))
    key = PartitionKey(source_id=reviewed.source_id, partition=f"2026-11.{lat}_{lon}",
                       requested_version="r1")  # fmt: skip
    url = adapter.request(key).url
    assert (
        url.startswith("https://power.larc.nasa.gov/") and "latitude=16.50&longitude=80.62" in url
    )
    unquoted = tmp_path / "power.yaml"
    unquoted.write_text((ROOT / "data/reference/weather/nasa_power_daily.yaml").read_text("utf-8")
                        .replace('"-999.0"', "-999.0"), "utf-8")  # fmt: skip
    with pytest.raises(ValueError, match="Quote the fill value"):
        load_power_config(unquoted)


def _grid() -> dict[str, str]:
    return dict(yaml.safe_load((ROOT / "data/reference/grids/nasa_power_meteorology.yaml")
                               .read_text("utf-8")))  # fmt: skip
