"""GFS forecasts: decoding checks, units, accumulation windows, leakage-free as-of and expiry."""

import hashlib
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError
from tests.gfs_fixtures import index, message
from tests.source_fixtures import HOST, manifest

from farmmargin.domain.sources.batch import (
    PartitionKey,
    RawPayload,
    SourceFetchError,
    evaluate_batch,
)
from farmmargin.domain.sources.forecast import (
    COLUMNS,
    ForecastField,
    ModelRun,
    usable_as_of,
)
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.weather import GridPoint
from farmmargin.infrastructure.providers.gfs import Box, GfsAdapter, GfsConfig, load_gfs_config

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]
INIT = datetime(2026, 12, 7, tzinfo=UTC)
FETCHED = INIT + timedelta(hours=4)
A = GridPoint(lat=Decimal("16.50"), lon=Decimal("80.25"))
B = GridPoint(lat=Decimal("17.00"), lon=Decimal("81.00"))


def gfs_manifest() -> Any:
    return manifest(
        source_id="synthetic_gfs", media_types=("application/octet-stream",), max_bytes=65536,
        fields=tuple(dict(name=c, kind="decimal" if c in ("value", "resolution", "latitude",
                     "longitude") else "text", required=c != "value") for c in COLUMNS),
        natural_key=("latitude", "longitude", "short_name", "start_step", "end_step", "init_time"),
        max_rejected_fraction="0",
    )  # fmt: skip


def config(**overrides: Any) -> GfsConfig:
    reviewed = load_gfs_config(ROOT / "data/reference/weather/noaa_gfs_0p25.yaml")
    box = Box(south=Decimal(16), west=Decimal(80), north=Decimal(17), east=Decimal(81))
    return reviewed.model_copy(update={"source_id": "synthetic_gfs", "box": box,
                                       "base_url": f"https://{HOST}/cgi-bin/filter",
                                       **overrides})  # fmt: skip


def adapter(points: tuple[GridPoint, ...] = (A, B), **overrides: Any) -> GfsAdapter:
    return GfsAdapter(gfs_manifest(), config(**overrides), points)


def key(a: GfsAdapter, partition: str = "2026120700.f012") -> PartitionKey:
    return PartitionKey(source_id="synthetic_gfs", partition=partition,
                        requested_version=a.requested_version)  # fmt: skip


def payload(content: bytes) -> RawPayload:
    return RawPayload(outcome="CONTENT", content=content, sha256=hashlib.sha256(content).hexdigest(),
                      media_type="application/octet-stream", fetched_at=FETCHED)  # fmt: skip


def lead12(**kw: Any) -> bytes:
    rain = [0.0] * 25
    rain[index(16.5, 80.25)] = 3.5
    tmax = [300.0] * 25
    tmax[index(16.5, 80.25)] = 303.27
    return (message("tp", 6, 12, rain, **kw) + message("tp", 0, 12, [r + 1 for r in rain], **kw)
            + message("tmax", 6, 12, tmax, **kw) + message("tmin", 6, 12, [295.15] * 25, **kw))  # fmt: skip


def records(
    content: bytes, a: GfsAdapter | None = None, partition: str = "2026120700.f012",
    fetched: datetime = FETCHED,
) -> Any:  # fmt: skip
    a = a or adapter()
    return evaluate_batch(gfs_manifest(), a.parse(payload(content)), a.normalizer(key(a, partition)),
                          fetched)  # fmt: skip


def test_request_cuts_the_reviewed_box_and_fields() -> None:
    a = adapter()
    url = a.request(key(a)).url
    assert "dir=%2Fgfs.20261207%2F00%2Fatmos" in url and "file=gfs.t00z.pgrb2.0p25.f012" in url
    assert "var_APCP=on" in url and "lev_2_m_above_ground=on" in url and "toplat=17" in url
    for bad in ("2026120700.f000", "2026120700.f241", "20261207.f012", "2026120703.f012"):
        with pytest.raises((ValueError, ValidationError)):
            a.normalizer(key(a, bad))
    with pytest.raises(ValueError, match="another point set"):
        adapter((A,)).request(key(a))


def test_values_are_exact_nodes_with_units_windows_and_packing() -> None:
    plan = records(lead12())
    assert plan.status == "PUBLISHABLE" and len(plan.records) == 8
    got = {(r.natural_key[0], r.natural_key[1], dict(r.values)["accumulation"]): dict(r.values)
           for r in plan.records}  # fmt: skip
    rain = got[("16.50_80.25", "precipitation", "BUCKET")]
    assert (rain["value"], rain["unit"], rain["valid_start"], rain["valid_end"]) == (
        "3.50", "mm", "2026-12-07T06:00:00+00:00", "2026-12-07T12:00:00+00:00",
    )  # fmt: skip
    assert got[("16.50_80.25", "precipitation", "RUN_TOTAL")]["value"] == "4.50"
    tmax = got[("16.50_80.25", "air_temperature_max", "NOT_ACCUMULATED")]
    assert tmax["value"] == "30.12" and tmax["packing_resolution"] == "0.01"  # 303.27 K exactly
    assert tmax["model_version"] == "v16.3.16" and tmax["product_class"] == "FORECAST"
    assert got[("17.00_81.00", "air_temperature_min", "NOT_ACCUMULATED")]["value"] == "22.00"
    assert all(r.effective_at == INIT for r in plan.records)  # issued at init, not at valid time


def test_identical_bucket_and_run_total_at_six_hours_merge_but_differences_quarantine() -> None:
    same = message("tp", 0, 6, [1.25] * 25) + message("tp", 0, 6, [1.25] * 25)
    plan = records(same, partition="2026120700.f006")
    assert plan.status == "PUBLISHABLE" and len(plan.records) == 2  # one per point
    differ = message("tp", 0, 6, [1.25] * 25) + message("tp", 0, 6, [1.5] * 25)
    assert records(differ, partition="2026120700.f006").status == "QUARANTINED"


@pytest.mark.parametrize(
    "content",
    [message("tp", 6, 12, [0.0] * 25, process=97),  # another model version: review first
     message("tp", 6, 12, [0.0] * 25)[:-4],  # truncated
     b"<html>file not present</html>"],
)  # fmt: skip
def test_unreviewed_or_broken_payloads_are_refused_whole(content: bytes) -> None:
    with pytest.raises(SourceFetchError):
        adapter().parse(payload(content))


def test_wrong_run_or_lead_and_bitmap_gaps() -> None:
    other_run = records(message("tp", 6, 12, [0.0] * 25, time=600))
    assert other_run.status == "QUARANTINED" and {r.reason for r in other_run.rejections} == {
        "OUT_OF_PARTITION"
    }
    gap = records(message("tp", 6, 12, [2.0] * 25, missing_at=index(16.5, 80.25)))
    by_point = {r.natural_key[0]: r for r in gap.records}
    assert dict(by_point["16.50_80.25"].values)["value"] is None
    assert by_point["16.50_80.25"].missing == (("value", "NOT_REPORTED"),)  # a gap, never zero
    assert dict(by_point["17.00_81.00"].values)["value"] == "2.00"


def test_points_must_be_grid_nodes_inside_the_box() -> None:
    for bad in (GridPoint(lat=Decimal("16.50"), lon=Decimal("80.62")),
                GridPoint(lat=Decimal("18.00"), lon=Decimal("80.00"))):  # fmt: skip
        with pytest.raises(ValueError):
            adapter((bad,))
    assert adapter((A,)).requested_version != adapter((A, B)).requested_version


def test_as_of_sees_only_runs_we_had_and_marks_expired_windows() -> None:
    first = [dict(r.values) for r in records(lead12()).records]
    later_run = records(lead12(time=1200), partition="2026120712.f012",
                        fetched=FETCHED + timedelta(hours=12))  # fmt: skip
    assert later_run.status == "PUBLISHABLE"
    early = records(lead12(time=1200), partition="2026120712.f012")  # "fetched" before its init
    assert early.status == "QUARANTINED"  # the future-effective gate refuses it
    second = [dict(r.values) for r in later_run.records]
    rows = [(v, FETCHED) for v in first] + [(v, FETCHED + timedelta(hours=12)) for v in second]
    before = usable_as_of(rows, FETCHED + timedelta(hours=1))
    assert {v.init_time for v in before} == {INIT}  # the 12z run is invisible before we had it
    after = usable_as_of(rows, FETCHED + timedelta(hours=13))
    assert {v.init_time for v in after} == {INIT, INIT + timedelta(hours=12)}
    assert {v.status for v in after if v.init_time == INIT} == {"EXPIRED"}  # windows ended 12z
    with pytest.raises(ValueError, match="timezone"):
        usable_as_of(rows, datetime(2026, 12, 7))


def test_reviewed_files_agree() -> None:
    reviewed = load_manifest(ROOT / "data/manifests/noaa_gfs_0p25.yaml")
    cfg = load_gfs_config(ROOT / "data/reference/weather/noaa_gfs_0p25.yaml")
    assert (
        reviewed.status == "BLOCKED_EXTERNAL" and tuple(f.name for f in reviewed.fields) == COLUMNS
    )
    assert reviewed.source_id == cfg.source_id and cfg.generating_process == 96
    with pytest.raises(ValidationError):
        ForecastField(short_name="tp", level="surface", step_type="max", source_unit="kg m**-2",
                      variable_id="precipitation", unit="mm")  # fmt: skip
    with pytest.raises(ValidationError, match="cycles"):
        ModelRun(
            model="GFS", version="v", resolution="0.25deg", init_time=INIT + timedelta(hours=3)
        )
