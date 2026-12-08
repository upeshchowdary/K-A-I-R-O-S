"""Source schedules: from reviewed configuration to (adapter, partition) jobs (CD-P03-05).

A schedule file names its `kind`, its reviewed manifest and request config, and its cadence.
States and locations come from the national coverage registry, so a new state or location is a data
change. Planning is offline and deterministic for a given `now`. Running the jobs is the
dispatcher's work.

Kinds:
- `power_monthly`: NASA POWER month x grid cell, mutable months daily, then settled once;
- `gfs_cycles`: NOAA GFS run x lead, only after publication lag, immutable once published;
- `ogd_daily`: OGD mandi prices, IST market day x state, mutable days daily, then settled once.
  This kind is also the historical backfill: `history_start` per state reaches back, and finished
  days replay from the ledger.
"""

import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Any, Literal

import yaml
from pydantic import Field, SecretStr

from farmmargin.application.weather_plan import load_grid, plan_cells, resolve_claims
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.coverage import Coverage
from farmmargin.domain.locations import Location
from farmmargin.domain.sources.aliases import load_alias_table
from farmmargin.domain.sources.batch import PartitionKey
from farmmargin.domain.sources.cadence import ChirpsCadence, CycleCadence, MonthlyCadence
from farmmargin.domain.sources.manifest import SourceManifest, load_manifest
from farmmargin.domain.sources.market import MarketClosure
from farmmargin.infrastructure.providers.chirps import ChirpsAdapter, load_chirps_config
from farmmargin.infrastructure.providers.ecmwf import EcmwfAdapter, load_ecmwf_config
from farmmargin.infrastructure.providers.gdacs import GdacsAdapter, load_gdacs_config
from farmmargin.infrastructure.providers.gfs import GfsAdapter, load_gfs_config
from farmmargin.infrastructure.providers.nasa_power import NasaPowerAdapter, load_power_config
from farmmargin.infrastructure.providers.ogd import (
    OgdMarketAdapter,
    OgdRequestConfig,
    OgdStateScope,
)
from farmmargin.infrastructure.providers.open_meteo import OpenMeteoAdapter, load_open_meteo_config

IST = timezone(timedelta(hours=5, minutes=30))


class _Base(StrictModel):
    source_id: str
    manifest: Path


class PowerSchedule(_Base):
    kind: Literal["power_monthly"]
    cadence: MonthlyCadence
    grid: Path
    request_config: Path


class GfsSchedule(_Base):
    kind: Literal["gfs_cycles"]
    cadence: CycleCadence
    grid: Path
    request_config: Path


class EcmwfSchedule(_Base):
    kind: Literal["ecmwf_cycles"]
    cadence: CycleCadence
    grid: Path
    request_config: Path


class ChirpsSchedule(_Base):
    kind: Literal["chirps_daily"]
    cadence: ChirpsCadence
    grid: Path
    request_config: Path


class DailySettling(StrictModel):
    settle_after_days: int = Field(ge=1, le=3660)
    settled_version: str = Field(pattern=r"^s[0-9A-Za-z._=-]{1,62}$")


class OpenMeteoSchedule(_Base):
    kind: Literal["open_meteo_daily"]
    cadence: DailySettling
    grid: Path
    request_config: Path


class GdacsSchedule(_Base):
    kind: Literal["gdacs_daily"]
    cadence: DailySettling
    request_config: Path


class OgdRequest(StrictModel):
    base_url: str
    date_filter_field: str
    page_limit: int


class OgdSchedule(_Base):
    kind: Literal["ogd_daily"]
    cadence: DailySettling
    request: OgdRequest


Schedule = Annotated[
    PowerSchedule
    | GfsSchedule
    | EcmwfSchedule
    | ChirpsSchedule
    | OpenMeteoSchedule
    | GdacsSchedule
    | OgdSchedule,
    Field(discriminator="kind"),
]


class _File(StrictModel):
    schedule: Schedule


def load_schedule(path: Path, root: Path) -> Schedule:
    """Paths inside a schedule are relative to the repository root."""
    raw = yaml.safe_load(path.read_text("utf-8"))
    schedule = _File.model_validate({"schedule": raw}, strict=False).schedule
    updates = {k: root / getattr(schedule, k) for k in ("manifest", "grid", "request_config")
               if hasattr(schedule, k)}  # fmt: skip
    return schedule.model_copy(update=updates)


@dataclass
class Plan:
    manifest: SourceManifest
    jobs: list[tuple[Any, PartitionKey]]  # (adapter, key), dispatch order
    summary: dict[str, Any] = field(default_factory=dict)


def weather_locations(coverage: Coverage) -> tuple[Location, ...]:
    """All configured states' locations. A VERIFIED market without a boundary PASS fails closed."""
    found: dict[str, Location] = {}
    for state_id in coverage.configured("locations"):
        cfg = coverage.sources[state_id].locations
        assert cfg is not None
        rules = yaml.safe_load(cfg.rules.read_text("utf-8"))
        checks = json.loads(cfg.boundary_checks.read_text("utf-8"))["markets"]
        for location in resolve_claims(cfg.claims, int(rules["tolerance_m"])):
            if location.location_id in found:
                raise ValueError("A location ID appears in two states' registries")
            if (
                location.status == "VERIFIED"
                and checks.get(location.location_id, {}).get("decision") != "PASS"
            ):
                location = location.model_copy(update={"status": "CONFLICT"})
            found[location.location_id] = location
    return tuple(found[k] for k in sorted(found))


def _statuses(locations: Sequence[Location]) -> dict[str, int]:
    out: dict[str, int] = {}
    for loc in locations:
        out[loc.status] = out.get(loc.status, 0) + 1
    return dict(sorted(out.items()))


def plan_source(
    schedule: Schedule, coverage: Coverage, now: datetime,
    *, ogd_key: SecretStr | None = None, ogd_resource: str | None = None,
    constrained: bool = False,
) -> Plan:  # fmt: skip
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    manifest = load_manifest(schedule.manifest)
    if manifest.source_id != schedule.source_id:
        raise ValueError("Schedule and manifest name different sources")
    if isinstance(schedule, PowerSchedule):
        return _power(schedule, manifest, coverage, now)
    if isinstance(schedule, GfsSchedule):
        return _gfs(schedule, manifest, coverage, now, constrained=constrained)
    if isinstance(schedule, EcmwfSchedule):
        return _ecmwf(schedule, manifest, coverage, now, constrained=constrained)
    if isinstance(schedule, ChirpsSchedule):
        return _chirps(schedule, manifest, coverage, now)
    if isinstance(schedule, OpenMeteoSchedule):
        return _open_meteo(schedule, manifest, coverage, now)
    if isinstance(schedule, GdacsSchedule):
        return _gdacs(schedule, manifest, now)
    return _ogd(schedule, manifest, coverage, now, ogd_key, ogd_resource)


def _power(s: PowerSchedule, manifest: SourceManifest, coverage: Coverage, now: datetime) -> Plan:
    config = load_power_config(s.request_config)
    adapter = NasaPowerAdapter(manifest, config.request, config.variables)
    grid = load_grid(s.grid)
    located = weather_locations(coverage)
    cells = plan_cells(located, grid)
    jobs = [
        (adapter, PartitionKey(source_id=s.source_id, partition=f"{month:%Y-%m}.{c.point.point_id}",
                               requested_version=version))
        for month, version in reversed(s.cadence.due(now.astimezone(UTC).date()))  # newest first
        for c in cells
    ]  # fmt: skip
    return Plan(manifest, jobs, {"locations": _statuses(located), "cells": len(cells)})


def _gfs(
    s: GfsSchedule, manifest: SourceManifest, coverage: Coverage, now: datetime,
    *, constrained: bool = False,
) -> Plan:  # fmt: skip
    config = load_gfs_config(s.request_config)
    if s.cadence.max_lead_hours > config.max_lead_hours:
        raise ValueError("Schedule asks for leads beyond the reviewed configuration")
    located = weather_locations(coverage)
    planned = plan_cells(located, load_grid(s.grid))
    cells = [c for c in planned if c.cell is not None]
    edge_skipped = sorted(lid for c in planned if c.cell is None for lid in c.location_ids)
    adapter = GfsAdapter(manifest, config, [c.point for c in cells])
    jobs = [(adapter, PartitionKey(source_id=s.source_id, partition=f"{t:%Y%m%d%H}.f{lead:03d}",
                                   requested_version=adapter.requested_version))
            for t, lead in s.cadence.due(now, constrained=constrained)]  # fmt: skip
    return Plan(
        manifest,
        jobs,
        {"locations": _statuses(located), "nodes": len(cells), "edge_skipped": edge_skipped},
    )


def _ecmwf(
    s: EcmwfSchedule, manifest: SourceManifest, coverage: Coverage, now: datetime,
    *, constrained: bool = False,
) -> Plan:  # fmt: skip
    config = load_ecmwf_config(s.request_config)
    if s.cadence.max_lead_hours > config.max_lead_hours:
        raise ValueError("Schedule asks for leads beyond the reviewed configuration")
    located = weather_locations(coverage)
    planned = plan_cells(located, load_grid(s.grid))
    cells = [c for c in planned if c.cell is not None]
    edge_skipped = sorted(lid for c in planned if c.cell is None for lid in c.location_ids)
    adapter = EcmwfAdapter(manifest, config, [c.point for c in cells])
    jobs = [(adapter, PartitionKey(source_id=s.source_id, partition=f"{t:%Y%m%d%H}.f{lead:03d}",
                                   requested_version=adapter.requested_version))
            for t, lead in s.cadence.due(now, constrained=constrained)]  # fmt: skip
    return Plan(
        manifest,
        jobs,
        {"locations": _statuses(located), "nodes": len(cells), "edge_skipped": edge_skipped},
    )


def _chirps(s: ChirpsSchedule, manifest: SourceManifest, coverage: Coverage, now: datetime) -> Plan:
    config = load_chirps_config(s.request_config)
    located = weather_locations(coverage)
    cells = plan_cells(located, load_grid(s.grid))
    adapter = ChirpsAdapter(manifest, config, [c.point for c in cells])
    jobs = [
        (adapter, PartitionKey(source_id=s.source_id, partition=day.isoformat(),
                               requested_version=version))
        for day, version in s.cadence.due(now.astimezone(UTC).date())
    ]  # fmt: skip
    return Plan(manifest, jobs, {"locations": _statuses(located), "cells": len(cells)})


def _open_meteo(
    s: OpenMeteoSchedule, manifest: SourceManifest, coverage: Coverage, now: datetime
) -> Plan:
    config = load_open_meteo_config(s.request_config)
    located = weather_locations(coverage)
    cells = plan_cells(located, load_grid(s.grid))
    adapter = OpenMeteoAdapter(manifest, config, [c.point for c in cells])
    today = now.astimezone(IST).date()
    jobs = [(adapter, PartitionKey(source_id=s.source_id, partition=today.isoformat(),
                                   requested_version=adapter.requested_version))]  # fmt: skip
    return Plan(manifest, jobs, {"locations": _statuses(located), "cells": len(cells)})


def _gdacs(s: GdacsSchedule, manifest: SourceManifest, now: datetime) -> Plan:
    config = load_gdacs_config(s.request_config)
    adapter = GdacsAdapter(manifest, config)
    today = now.astimezone(UTC).date()
    jobs = [(adapter, PartitionKey(source_id=s.source_id, partition=f"{today.isoformat()}.IN",
                                   requested_version=f"d{today:%Y%m%d}"))]  # fmt: skip
    return Plan(
        manifest, jobs, {"country": config.country, "event_types": list(config.event_types)}
    )


def _ogd(
    s: OgdSchedule, manifest: SourceManifest, coverage: Coverage, now: datetime,
    key: SecretStr | None, resource: str | None,
) -> Plan:  # fmt: skip
    today = now.astimezone(IST).date()  # OGD market days are IST days
    jobs: list[tuple[Any, PartitionKey]] = []
    states: dict[str, str] = {}
    for state_id in coverage.configured("market_prices"):
        cfg = coverage.sources[state_id].market_prices
        assert cfg is not None
        try:
            aliases = load_alias_table(cfg.alias_table)  # APPROVED tables only, hash-bound
        except ValueError as exc:
            states[state_id] = f"SKIPPED: {exc}"
            continue
        if key is None or resource is None:
            raise ValueError("OGD_API_KEY and OGD_RESOURCE_ID are required to plan OGD runs")
        request = OgdRequestConfig(
            base_url=s.request.base_url, resource_id=resource,
            date_filter_field=s.request.date_filter_field, page_limit=s.request.page_limit,
            state=OgdStateScope(provider_name=cfg.provider_state_name, state_id=state_id),
        )  # fmt: skip
        closures: tuple[MarketClosure, ...] = ()
        if cfg.closures is not None:
            raw_closures = yaml.safe_load(cfg.closures.read_text("utf-8")) or {}
            closures = tuple(
                MarketClosure.model_validate(item, strict=False)
                for item in raw_closures.get("closures", ())
            )
        adapter = OgdMarketAdapter(manifest, request, key, aliases, closures)
        days = (today - cfg.history_start).days
        for i in range(days + 1):
            day = today - timedelta(days=i)
            settled = i > s.cadence.settle_after_days
            version = s.cadence.settled_version if settled else f"d{today:%Y%m%d}"
            jobs.append((adapter, PartitionKey(source_id=s.source_id,
                                               partition=f"{day.isoformat()}.{state_id}",
                                               requested_version=version)))  # fmt: skip
        states[state_id] = f"PLANNED {days + 1} days"
    not_configured = [k for k, v in coverage.status().items() if v["market_prices"] != "CONFIGURED"]
    return Plan(manifest, jobs, {"states": states, "not_configured": len(not_configured)})
