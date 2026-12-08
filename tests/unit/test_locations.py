"""Location registry rules and grid-cell request deduplication."""

import json
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path

import pytest
import yaml
from pydantic import ValidationError

from farmmargin.application.weather_plan import plan, resolve_claims
from farmmargin.domain.locations import (
    CoordinateClaim,
    GridSpec,
    Location,
    plan_requests,
    resolve_market,
)
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.weather import WeatherVariable
from farmmargin.infrastructure.providers.nasa_power import NasaPowerAdapter, PowerRequestConfig

pytestmark = pytest.mark.unit
ROOT = Path(__file__).resolve().parents[2]
GRID = GridSpec.model_validate(
    yaml.safe_load((ROOT / "data/reference/grids/nasa_power_meteorology.yaml").read_text("utf-8")),
    strict=False,
)
T = datetime(2026, 12, 6, tzinfo=UTC)
D = Decimal


def claim(
    source: str, lat: str, lon: str, precision: int = 500, kind: str = "POST_OFFICE"
) -> CoordinateClaim:
    return CoordinateClaim.model_validate(dict(
        source=source, reference=f"{source}:ref", kind=kind, lat=D(lat), lon=D(lon),
        precision_m=precision, retrieved_at=T))  # fmt: skip


def test_grid_cells_match_the_probe() -> None:
    same = {GRID.cell(D(a), D(b)) for a, b in (("16.31", "80.44"), ("16.40", "80.60"),
                                                ("16.60", "80.44"))}  # fmt: skip
    assert same == {(213, 417)}  # centre 16.5 N, 80.625 E (one value in the probe)
    assert GRID.cell(D("16.10"), D("80.30")) == (212, 416)  # the probe's differing point
    assert GRID.request_point((213, 417)) == (D("16.50"), D("80.62"))  # inside the cell
    assert GRID.cell(D("16.25"), D("80.44")) is None  # exactly on an edge: ambiguous


def test_route_cost_requires_verified_yard() -> None:
    yard = claim("yard-directory", "16.31", "80.44", 50, "MARKET_EXACT")
    post = claim("postal", "16.31", "80.44")
    for claims in ((post,), (yard,), (post, claim("settlement", "16.31", "80.44"))):
        location = resolve_market("market:1", "Market", "district", claims, tolerance_m=100)
        with pytest.raises(ValueError, match="verified market-yard"):
            location.market_routing_point()
    exact = resolve_market("market:1", "Market", "district", (yard, post), tolerance_m=100)
    assert exact.market_routing_point() == (D("16.31"), D("80.44"))


def test_market_verification_needs_agreeing_independent_sources() -> None:
    ok = resolve_market("IN-AP.mkt.tenali-apmc", "Tenali APMC", "IN-AP.guntur",
                        [claim("osm", "16.2400", "80.6400", 200), claim("dop", "16.2390", "80.6420")],
                        tolerance_m=2000)  # fmt: skip
    assert ok.status == "VERIFIED" and (ok.lat, ok.lon) == (D("16.2400"), D("80.6400"))
    far = resolve_market("IN-AP.mkt.x", "X", "IN-AP.guntur",
                         [claim("osm", "16.24", "80.64"), claim("dop", "16.50", "80.64")],
                         tolerance_m=2000)  # fmt: skip
    assert far.status == "CONFLICT"  # ~29 km apart: review, never average
    one = resolve_market("IN-AP.mkt.y", "Y", "IN-AP.guntur", [claim("dop", "16.24", "80.64")],
                         tolerance_m=2000)  # fmt: skip
    assert one.status == "UNVERIFIED"
    with pytest.raises(ValidationError, match="One claim per source"):
        Location.model_validate({**ok.model_dump(), "claims": (ok.claims[0], ok.claims[0])})


def test_farm_and_proxy_rules() -> None:
    farm = dict(location_id="farm:7f3a", kind="FARM_POINT", name="Field 1",
                admin_scope="IN-AP.guntur",
                claims=(claim("farmer", "16.31", "80.44", 10, "FARM_POINT"),),
                status="OWNER_PROVIDED", represents="FARM", lat=D("16.31"), lon=D("80.44"),
                precision_m=10)  # fmt: skip
    Location.model_validate(farm)
    with pytest.raises(ValidationError, match="represents"):
        Location.model_validate({**farm, "represents": "MARKET_TOWN"})
    with pytest.raises(ValidationError, match="owner-provided"):
        Location.model_validate({**farm, "status": "VERIFIED"})
    proxy = Location.model_validate({**farm, "location_id": "IN-AP.guntur.proxy",
                                     "kind": "REGIONAL_PROXY", "status": "UNVERIFIED",
                                     "represents": "REGION"})  # fmt: skip
    assert proxy.is_proxy


def test_post_office_and_settlement_points_only_ever_mean_the_market_town() -> None:
    town = resolve_market("IN-AP.mkt.t", "T", "IN-AP.guntur",
                          [claim("dop", "16.31", "80.44"),
                           claim("wd", "16.31", "80.44", kind="SETTLEMENT_POINT")],
                          tolerance_m=1000)  # fmt: skip
    assert (town.status, town.represents) == ("VERIFIED", "MARKET_TOWN")
    yard = resolve_market("IN-AP.mkt.y", "Y", "IN-AP.guntur",
                          [claim("survey", "16.3101", "80.4401", 20, "MARKET_EXACT"),
                           claim("dop", "16.31", "80.44")], tolerance_m=1000)  # fmt: skip
    assert yard.represents == "MARKET_EXACT"  # the most precise claim is a yard-level point


def test_requests_are_deduplicated_per_cell_and_skip_unusable_locations() -> None:
    a = resolve_market("IN-AP.mkt.a", "A", "IN-AP.guntur",
                       [claim("osm", "16.31", "80.44"), claim("dop", "16.31", "80.44")],
                       tolerance_m=1000)  # fmt: skip
    b = resolve_market("IN-AP.mkt.b", "B", "IN-AP.krishna",
                       [claim("osm", "16.60", "80.44"), claim("dop", "16.60", "80.44")],
                       tolerance_m=1000)  # fmt: skip
    edge = resolve_market("IN-AP.mkt.e", "E", "IN-AP.guntur",
                          [claim("osm", "16.25", "80.44"), claim("dop", "16.25", "80.44")],
                          tolerance_m=1000)  # fmt: skip
    lone = resolve_market("IN-AP.mkt.u", "U", "IN-AP.guntur", [claim("dop", "16.31", "80.44")],
                          tolerance_m=1000)  # fmt: skip
    plans = plan_requests([a, b, edge, lone], GRID)
    assert [(p.cell, p.location_ids) for p in plans] == [
        (None, ("IN-AP.mkt.e",)), ((213, 417), ("IN-AP.mkt.a", "IN-AP.mkt.b")),
    ]  # fmt: skip


def test_monthly_market_plan_feeds_power_adapter(tmp_path: Path) -> None:
    path = tmp_path / "claims.jsonl"
    pair = [
        claim(src, "16.31", "80.44").model_dump(mode="json") for src in ("primary", "independent")
    ]
    rows = [
        dict(location_id="market:" + name, name=name, admin_scope="synthetic", claims=claims)
        for name, claims in (("b", pair), ("a", pair), ("pending", pair[:1]))
    ]
    path.write_text("\n".join(map(json.dumps, rows)), encoding="utf-8")
    result = plan(resolve_claims(path, 500), GRID, [(date(2024, 2, 1), "r1")])
    assert [loc.status for loc in result.locations] == ["VERIFIED", "VERIFIED", "UNVERIFIED"]
    [planned] = result.partitions
    assert planned.location_ids == ("market:a", "market:b")
    key = planned.key
    assert key.source_id == GRID.provider
    manifest = load_manifest(ROOT / "data/manifests/nasa_power_daily.yaml")
    config = PowerRequestConfig(
        base_url="https://power.larc.nasa.gov/api/temporal/daily/point",
        community="AG",
        time_standard="LST",
        fill_value=D("-999"),
        product_class="REANALYSIS",
    )
    rain = WeatherVariable(
        source_name="PRECTOTCORR",
        source_unit="mm/day",
        variable_id="precipitation",
        unit="mm/day",
        aggregation="DAILY_TOTAL",
    )
    provider = NasaPowerAdapter(manifest, config, (rain,))
    url = provider.request(key).url
    assert "end=20240229" in url and "latitude=16.50&longitude=80.62" in url
    path.write_text("\n".join(map(json.dumps, rows + rows[:1])), encoding="utf-8")
    with pytest.raises(ValueError, match="Duplicate market"):
        resolve_claims(path, 500)


def test_candidate_31_markets_distinguish_yard_from_town_proxies() -> None:
    cand = ROOT / "data/reference/locations/IN-AP.market-claims.candidate.jsonl"
    locs = {loc.location_id: loc for loc in resolve_claims(cand, 5000)}
    assert len(locs) == 220
    assert sum(1 for loc in locs.values() if loc.status == "VERIFIED") == 215
    assert sum(1 for loc in locs.values() if loc.status == "CONFLICT") == 5
    exact = locs["IN-AP.mkt.atmakur-nandyal-district-apmc"]
    assert exact.represents == "MARKET_EXACT"
    assert exact.market_routing_point() == (D("15.872665"), D("78.578543"))
    for mid, loc in locs.items():
        if mid != "IN-AP.mkt.atmakur-nandyal-district-apmc":
            with pytest.raises(ValueError, match="Routing requires verified market-yard"):
                loc.market_routing_point()
