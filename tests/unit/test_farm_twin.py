"""Unit & acceptance tests for F01 Living Farm Digital Twin (F01-T01 through F01-T06)."""

import os
import subprocess
import sys
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st

from farmmargin.domain.agronomy import CropApproval, CropProfileRegistry, load_crop_profiles
from farmmargin.domain.farm import (
    ConsentRevokedError,
    EventRejected,
    FarmDigitalTwin,
    FarmEventInput,
    IdempotencyConflict,
    RevisionConflict,
    TenantIsolationError,
    build_geometry_version,
    derive_personal_schedule,
    geodesic_area_ha,
)

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]
T0 = datetime(2025, 7, 1, 6, 0, tzinfo=UTC)


def _ev(
    event_id: str,
    kind: str,
    *,
    tenant_id: str = "t-1",
    farm_id: str = "farm-1",
    key: str | None = None,
    day_offset: int = 0,
    avail_offset: int | None = None,
    quality: str = "REPORTED",
    expected_revision: int | None = None,
    payload: dict[str, Any] | None = None,
) -> FarmEventInput:
    eff = T0 + timedelta(days=day_offset)
    avail = T0 + timedelta(days=day_offset if avail_offset is None else avail_offset)
    return FarmEventInput(
        event_id=event_id,
        tenant_id=tenant_id,
        farm_id=farm_id,
        actor_id="farmer-1",
        kind=kind,  # type: ignore[arg-type]
        effective_at=eff,
        recorded_at=eff,
        available_at=avail,
        source="farmer_app",
        quality=quality,  # type: ignore[arg-type]
        idempotency_key=key or f"ik-{event_id}",
        expected_revision=expected_revision,
        payload=payload or {},
    )


def _edit(twin: FarmDigitalTwin, cmd: FarmEventInput) -> None:
    """Structural edit carrying the client's last-seen revision (optimistic concurrency)."""
    twin.append(cmd.model_copy(update={"expected_revision": twin.current_revision}))


def _geom(
    eid: str, field_id: str = "f1", *, tenant_id: str = "t-1", farm_id: str = "farm-1", **kw: Any
) -> FarmEventInput:
    return _ev(
        eid,
        "FIELD_GEOMETRY_VERSIONED",
        tenant_id=tenant_id,
        farm_id=farm_id,
        payload={"field_id": field_id, "manual_area": "2", "manual_unit": "acre"},
        **kw,
    )


def _start_season_event(
    eid: str = "ev-s1",
    *,
    season_id: str = "s1",
    field_id: str = "f1",
    crop_id: str = "paddy-common",
    sowing_date: str = "2025-07-01",
    geom_ver: int = 1,
) -> FarmEventInput:
    return _ev(
        eid,
        "SEASON_STARTED",
        payload={
            "season_id": season_id,
            "field_id": field_id,
            "crop_id": crop_id,
            "region_id": "IN-AP",
            "season": "KHARIF",
            "sowing_date": sowing_date,
            "geometry_version": geom_ver,
        },
    )


def test_f01_t01_idempotency_conflict_concurrency_and_reversal() -> None:
    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="Sri Lakshmi Farm")
    _edit(twin, _geom("ev-g1"))
    _edit(twin, _start_season_event())

    exp_cmd = _ev(
        "ev-exp-1",
        "EXPENSE_POSTED",
        key="exp-1500",
        payload={
            "season_id": "s1",
            "amount_paise": 150_000,
            "currency": "INR",
            "category": "INPUTS",
            "occurred_on": "2025-07-02",
        },
    )
    first, created1 = twin.append(exp_cmd)
    second, created2 = twin.append(exp_cmd)
    assert created1 and not created2 and first == second

    with pytest.raises(IdempotencyConflict):
        twin.append(
            _ev(
                "ev-exp-diff",
                "EXPENSE_POSTED",
                key="exp-1500",
                payload={
                    "season_id": "s1",
                    "amount_paise": 180_000,
                    "currency": "INR",
                    "category": "INPUTS",
                    "occurred_on": "2025-07-02",
                },
            )
        )

    # Concurrent independent expense does not lose earlier event
    twin.append(
        _ev(
            "ev-exp-2",
            "EXPENSE_POSTED",
            key="exp-400",
            payload={
                "season_id": "s1",
                "amount_paise": 40_000,
                "currency": "INR",
                "category": "INPUTS",
                "occurred_on": "2025-07-02",
            },
        )
    )
    snap = twin.snapshot(tenant_id="t-1")
    assert snap.totals.cash_outflows_settled == 190_000

    # Correction via append-only EVENT_CORRECTED leaves history immutable and adjusts total
    twin.append(_ev("ev-corr", "EVENT_CORRECTED", payload={"target_event_id": "ev-exp-1"}))
    snap_after = twin.snapshot(tenant_id="t-1")
    assert snap_after.totals.cash_outflows_settled == 40_000


def test_f01_t02_acre_conversion_invalid_polygon_and_pinned_season_geometry() -> None:
    gv = build_geometry_version("f1", 1, T0, manual_value=Decimal("2"), manual_unit="acre")
    assert gv.canonical_area_ha == Decimal("0.80937128448")

    # Self-intersecting bowtie polygon is rejected
    bowtie = {
        "type": "Polygon",
        "coordinates": [[[80.0, 16.0], [80.01, 16.01], [80.01, 16.0], [80.0, 16.01], [80.0, 16.0]]],
    }
    with pytest.raises(ValueError, match="Invalid field polygon geometry"):
        geodesic_area_ha(bowtie)

    # Valid ~1 ha polygon vs 20 acre manual area flags discrepancy for human review
    valid_square = {
        "type": "Polygon",
        "coordinates": [
            [[80.0, 16.0], [80.001, 16.0], [80.001, 16.001], [80.0, 16.001], [80.0, 16.0]]
        ],
    }
    gv_mismatch = build_geometry_version(
        "f1",
        2,
        T0 + timedelta(days=30),
        polygon_geojson=valid_square,
        manual_value=Decimal("20"),
        manual_unit="acre",
    )
    assert gv_mismatch.needs_review and gv_mismatch.review_reason is not None

    # Revising geometry after Season 1 starts does not mutate Season 1 pinned version
    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
    _edit(twin, _geom("g1"))
    _edit(twin, _start_season_event(geom_ver=1))
    _edit(
        twin,
        _ev(
            "g2",
            "FIELD_GEOMETRY_VERSIONED",
            day_offset=40,
            payload={"field_id": "f1", "polygon_geojson": valid_square},
        ),
    )
    snap = twin.snapshot(tenant_id="t-1")
    assert snap.fields["f1"].version == 2
    assert snap.seasons["s1"].geometry_version == 1


def test_f01_t03_soil_precedence_as_of_exclusion_and_replay_hash_parity() -> None:
    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
    _edit(twin, _geom("g1"))
    # Verified soil lab arrives / becomes available on day 5
    twin.append(
        _ev(
            "soil-lab",
            "SOIL_SAMPLE_VERIFIED",
            day_offset=5,
            avail_offset=5,
            quality="VERIFIED",
            payload={"field_id": "f1", "metric": "soil_ph", "value": "6.8", "unit": "pH"},
        )
    )
    # Lower-quality estimate arrives on day 8 for the same field/metric
    twin.append(
        _ev(
            "soil-est",
            "OBSERVATION_RECORDED",
            day_offset=8,
            avail_offset=8,
            quality="ESTIMATED",
            payload={"field_id": "f1", "metric": "soil_ph", "value": "5.4", "unit": "pH"},
        )
    )

    # Day 4 as-of excludes day 5 verified data
    snap_d4 = twin.snapshot(tenant_id="t-1", as_of=T0 + timedelta(days=4))
    assert "f1:soil_ph" not in snap_d4.observations

    # Day 10 retains verified state and stores estimate separately
    snap_d10 = twin.snapshot(tenant_id="t-1", as_of=T0 + timedelta(days=10))
    assert snap_d10.observations["f1:soil_ph"].value == "6.8"
    assert snap_d10.observations["f1:soil_ph"].quality == "VERIFIED"
    assert len(snap_d10.secondary_observations["f1:soil_ph"]) == 1

    # Incremental projection matches from-scratch rebuild hash identically
    assert (
        twin.snapshot_incremental(tenant_id="t-1").state_sha256
        == twin.rebuild(tenant_id="t-1").state_sha256
    )


def test_f01_t04_derived_schedule_sowing_dates_and_unsupported_crop() -> None:
    raw_reg, catalog = load_crop_profiles(
        ROOT / "data/reference/agronomy/crop_profiles.yaml",
        ROOT / "data/reference/crops.yaml",
    )
    paddy_kharif = next(p for p in raw_reg.profiles if p.profile_id == "IN-AP.paddy-common.KHARIF")
    approved_paddy = paddy_kharif.model_copy(
        update={
            "approval": CropApproval(
                status="APPROVED",
                ai_review="Approved test fixture",
                approved_by="owner",
                approved_at=datetime(2026, 12, 8, 2, 0, tzinfo=UTC),
                profile_sha256=paddy_kharif.profile_sha256,
            )
        }
    )
    reg = CropProfileRegistry(schema_version="1", profiles=(approved_paddy,))

    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
    for fid in ("f1", "f2", "f3"):
        _edit(twin, _geom(f"g-{fid}", fid))
    _edit(
        twin,
        _start_season_event("s-a", season_id="s-early", field_id="f1", sowing_date="2025-07-01"),
    )
    _edit(
        twin,
        _start_season_event("s-b", season_id="s-late", field_id="f2", sowing_date="2025-07-25"),
    )
    _edit(
        twin,
        _start_season_event(
            "s-c", season_id="s-unsup", field_id="f3", crop_id="cotton", sowing_date="2025-07-10"
        ),
    )
    snap = twin.snapshot(tenant_id="t-1")

    sch_early = derive_personal_schedule(
        snap.seasons["s-early"], reg, catalog, as_of_date=date(2025, 8, 10)
    )
    sch_late = derive_personal_schedule(
        snap.seasons["s-late"], reg, catalog, as_of_date=date(2025, 8, 10)
    )
    assert sch_early.stage_status == sch_late.stage_status == "ESTIMATED_FROM_CALENDAR"
    assert sch_early.current_stage != sch_late.current_stage
    assert sch_early.expected_harvest_start != sch_late.expected_harvest_start

    sch_unsup = derive_personal_schedule(
        snap.seasons["s-unsup"], reg, catalog, as_of_date=date(2025, 8, 10)
    )
    assert sch_unsup.stage_status == "UNKNOWN" and sch_unsup.items == ()
    assert sch_unsup.unsupported_reason is not None

    # A specific variety gets UNKNOWN, never the generic crop maturity labelled as actual.
    varietal = snap.seasons["s-early"].model_copy(update={"variety_id": "BPT-5204"})
    sch_var = derive_personal_schedule(varietal, reg, catalog, as_of_date=date(2025, 8, 10))
    assert sch_var.stage_status == "UNKNOWN" and sch_var.expected_harvest_start is None

    # A reported stage observation overrides the calendar estimate.
    observed = approved_paddy.stages[-1]
    sch_obs = derive_personal_schedule(
        snap.seasons["s-early"],
        reg,
        catalog,
        as_of_date=date(2025, 8, 10),
        observed_stage=observed.stage_id,
    )
    assert sch_obs.stage_status == "OBSERVED" and sch_obs.current_stage == observed.name


def test_f01_t05_t06_staleness_tenant_isolation_sync_conflict_and_consent_revocation() -> None:
    twin_a = FarmDigitalTwin(tenant_id="tenant-a", farm_id="f-a", farm_name="Sri Lakshmi Farm")
    twin_b = FarmDigitalTwin(tenant_id="tenant-b", farm_id="f-b", farm_name="Sri Lakshmi Farm")

    # Tenant isolation with identical local farm names
    _edit(twin_a, _geom("g-a", tenant_id="tenant-a", farm_id="f-a"))
    with pytest.raises(TenantIsolationError):
        twin_a.snapshot(tenant_id="tenant-b")
    with pytest.raises(TenantIsolationError):
        twin_b.append(
            _ev(
                "x-b",
                "OBSERVATION_RECORDED",
                tenant_id="tenant-a",
                farm_id="f-a",
                payload={"field_id": "f1", "metric": "note", "value": "intrusion"},
            )
        )

    # Coarse weather caveat & cloud-masked satellite index marked invalid/stale
    twin_a.append(
        _ev(
            "w-1",
            "WEATHER_UPDATED",
            tenant_id="tenant-a",
            farm_id="f-a",
            payload={
                "source_id": "noaa_gfs_0p25",
                "spatial_support": "COARSE_GRID",
                "freshness": "STALE",
            },
        )
    )
    twin_a.append(
        _ev(
            "idx-1",
            "FIELD_INDEX_UPDATED",
            tenant_id="tenant-a",
            farm_id="f-a",
            payload={
                "field_id": "f1",
                "index_name": "ndvi",
                "value": "0.62",
                "clear_pixel_fraction": "0.18",
                "freshness": "FRESH",
            },
        )
    )
    snap_a = twin_a.snapshot(tenant_id="tenant-a")
    assert not snap_a.weather["noaa_gfs_0p25"].is_field_measurement
    assert "not a direct field-level" in snap_a.weather["noaa_gfs_0p25"].caveat.lower()
    assert not snap_a.field_indices["f1:ndvi"].is_valid
    assert snap_a.field_indices["f1:ndvi"].value is None

    # Offline sync: stale revision on FIELD_GEOMETRY_VERSIONED -> RevisionConflict;
    # independent observation merges cleanly.
    with pytest.raises(RevisionConflict):
        twin_a.append(
            _ev(
                "g-stale",
                "FIELD_GEOMETRY_VERSIONED",
                tenant_id="tenant-a",
                farm_id="f-a",
                expected_revision=0,  # current is 3
                payload={"field_id": "f1", "manual_area": "3", "manual_unit": "acre"},
            )
        )
    _, merged = twin_a.append(
        _ev(
            "obs-offline",
            "OBSERVATION_RECORDED",
            tenant_id="tenant-a",
            farm_id="f-a",
            key="obs-independent-1",
            payload={"field_id": "f1", "metric": "pest_notes", "value": "stem borer < threshold"},
        )
    )
    assert merged

    # Consent revocation blocks future processing for revoked purpose
    twin_a.revoke_purpose("soil_diagnostics")
    with pytest.raises(ConsentRevokedError):
        twin_a.append(
            _ev(
                "soil-revoked",
                "SOIL_SAMPLE_VERIFIED",
                tenant_id="tenant-a",
                farm_id="f-a",
                quality="VERIFIED",
                payload={"field_id": "f1", "metric": "soil_ph", "value": "7.0"},
            )
        )


@given(acres=st.decimals(min_value=Decimal("0.01"), max_value=Decimal("500"), places=2))
def test_property_acre_to_ha_monotonic_and_positive(acres: Decimal) -> None:
    gv = build_geometry_version("f-prop", 1, T0, manual_value=acres, manual_unit="acre")
    assert gv.canonical_area_ha > 0
    assert gv.canonical_area_ha == acres * Decimal("0.40468564224")


def _seeded_twin() -> FarmDigitalTwin:
    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
    _edit(twin, _geom("g1"))
    _edit(twin, _start_season_event())
    return twin


def _expense(eid: str, amount: int, *, season_id: str = "s1", **kw: Any) -> FarmEventInput:
    return _ev(
        eid,
        "EXPENSE_POSTED",
        payload={
            "season_id": season_id,
            "amount_paise": amount,
            "currency": "INR",
            "category": "INPUTS",
            "occurred_on": "2025-07-02",
        },
        **kw,
    )


def test_f01_rejected_events_commit_nothing() -> None:
    twin = _seeded_twin()
    before = (twin.current_revision, twin.snapshot(tenant_id="t-1").state_sha256)
    bad = [
        _expense("e0", 0),  # zero amount
        _expense("e-neg", -500),  # negative amount; reversals use EVENT_CORRECTED
        _expense("e-ghost", 100, season_id="ghost"),  # unknown season
        _ev("c-ghost", "EVENT_CORRECTED", payload={"target_event_id": "nope"}),
        _ev("o-ghost", "OBSERVATION_RECORDED", payload={"field_id": "f9", "value": "x"}),
        _ev("o-float", "OBSERVATION_RECORDED", payload={"field_id": "f1", "value": 6.8}),
    ]
    for cmd in bad:
        with pytest.raises(EventRejected):
            twin.append(cmd)
    with pytest.raises(EventRejected):  # duplicate season_id would wipe its actuals
        _edit(twin, _start_season_event("ev-s1-dup"))
    with pytest.raises(EventRejected):  # season pinned to a geometry version that does not exist
        _edit(twin, _start_season_event("ev-s2", season_id="s2", geom_ver=5))
    with pytest.raises(EventRejected):  # missing region_id must not poison later snapshots
        bad_season = _start_season_event("ev-s3", season_id="s3")
        payload = {k: v for k, v in bad_season.payload.items() if k != "region_id"}
        _edit(twin, bad_season.model_copy(update={"payload": payload}))
    assert (twin.current_revision, twin.snapshot(tenant_id="t-1").state_sha256) == before


def test_f01_duplicate_event_id_and_idempotency_covers_all_content() -> None:
    twin = _seeded_twin()
    twin.append(_expense("e1", 150_000, key="k1"))
    with pytest.raises(EventRejected):
        twin.append(_expense("e1", 150_000, key="k2"))
    with pytest.raises(IdempotencyConflict):  # same key + payload, different effective time
        twin.append(_expense("e1", 150_000, key="k1", day_offset=3))


def test_f01_structural_edit_requires_expected_revision() -> None:
    twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
    with pytest.raises(RevisionConflict, match="requires expected_revision"):
        twin.append(_geom("g1"))


def test_f01_backdated_correction_still_reverses_and_cannot_repeat() -> None:
    twin = _seeded_twin()
    twin.append(_expense("e1", 150_000, day_offset=10))
    twin.append(_expense("e2", 40_000, day_offset=11))
    # Correction effective *before* its target must still reverse it (sequence order fold).
    twin.append(_ev("c1", "EVENT_CORRECTED", day_offset=1, payload={"target_event_id": "e1"}))
    snap = twin.snapshot(tenant_id="t-1")
    assert snap.totals.cash_outflows_settled == 40_000
    with pytest.raises(EventRejected, match="already corrected"):
        twin.append(_ev("c2", "EVENT_CORRECTED", payload={"target_event_id": "e1"}))
    assert snap.state_sha256 == twin.rebuild(tenant_id="t-1").state_sha256


def test_f01_observation_winner_is_order_independent_and_correctable() -> None:
    def obs(eid: str, day: int, quality: str, value: str) -> FarmEventInput:
        return _ev(
            eid,
            "OBSERVATION_RECORDED",
            day_offset=day,
            quality=quality,
            payload={"field_id": "f1", "metric": "stage", "value": value},
        )

    a = [obs("o1", 2, "REPORTED", "tillering"), obs("o2", 6, "REPORTED", "booting")]
    hashes = set()
    for order in (a, list(reversed(a))):
        twin = FarmDigitalTwin(tenant_id="t-1", farm_id="farm-1", farm_name="F1")
        _edit(twin, _geom("g1"))
        for cmd in order:
            twin.append(cmd)
        snap = twin.snapshot(tenant_id="t-1")
        assert snap.observations["f1:stage"].value == "booting"  # latest effective wins
        hashes.add(snap.observations["f1:stage"].event_id)
    assert hashes == {"o2"}
    # Correcting the winner promotes the next-best candidate.
    twin.append(_ev("c-o2", "EVENT_CORRECTED", payload={"target_event_id": "o2"}))
    snap = twin.snapshot(tenant_id="t-1")
    assert snap.observations["f1:stage"].value == "tillering"
    assert "f1:stage" not in snap.secondary_observations


def test_f01_station_weather_is_not_a_field_measurement() -> None:
    twin = _seeded_twin()
    for eid, support in (("w-st", "STATION"), ("w-fs", "FIELD_SENSOR")):
        twin.append(
            _ev(eid, "WEATHER_UPDATED", payload={"source_id": eid, "spatial_support": support})
        )
    snap = twin.snapshot(tenant_id="t-1")
    assert not snap.weather["w-st"].is_field_measurement
    assert snap.weather["w-fs"].is_field_measurement


def test_f01_polygon_area_is_wgs84_ellipsoidal_and_hash_is_process_independent() -> None:
    # 0.001 deg square at 16N. Analytic ellipsoid M*N*cos(phi)*dphi*dlam = 1.18443 ha;
    # the authalic-sphere formula gives ~1.1885 ha (+0.35%), which is what we must not return.
    square = {
        "type": "Polygon",
        "coordinates": [
            [[80.0, 16.0], [80.001, 16.0], [80.001, 16.001], [80.0, 16.001], [80.0, 16.0]]
        ],
    }
    area = geodesic_area_ha(square)
    assert Decimal("1.1843") < area < Decimal("1.1846")
    script = (
        "from tests.unit.test_farm_twin import _seeded_twin, _ev;"
        "t=_seeded_twin();"
        "[t.append(_ev(f'e{i}','EXPENSE_POSTED',payload={'season_id':'s1','amount_paise':100+i,'category':'INPUTS','occurred_on':'2025-07-02'}))"
        " for i in range(5)];"
        "[t.append(_ev(f'c{i}','EVENT_CORRECTED',payload={'target_event_id':f'e{i}'}))"
        " for i in range(4)];"
        "print(t.snapshot(tenant_id='t-1').state_sha256)"
    )
    outs = {
        subprocess.run(
            [sys.executable, "-c", script],
            cwd=ROOT,
            env={**os.environ, "PYTHONHASHSEED": seed},
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
        for seed in ("1", "2", "3")
    }
    assert len(outs) == 1 and len(next(iter(outs))) == 64
