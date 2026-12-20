"""CDSE public STAC search: optional credentials and no invented field-level statistics."""

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr

from farmmargin.core.clock import FixedClock
from farmmargin.domain.sources.batch import PartitionKey, evaluate_batch
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.cdse import CdseAdapter, load_cdse_config

ROOT = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 7, 6, tzinfo=UTC)
KEY = PartitionKey(
    source_id="cdse_sentinel_2_l2a", partition="2026-12-06.16.310_80.440", requested_version="v1"
)


def _adapter(*credentials: SecretStr) -> CdseAdapter:
    return CdseAdapter(
        load_manifest(ROOT / "data/manifests/cdse_sentinel_2_l2a.yaml"),
        load_cdse_config(ROOT / "data/reference/satellite/cdse_sentinel_2_l2a.yaml"),
        *credentials,
    )


def _scene(scene_id: str, cloud: float) -> dict[str, object]:
    return {
        "id": scene_id,
        "properties": {"datetime": "2026-12-05T05:02:11Z", "eo:cloud_cover": cloud},
        "assets": {},
    }


async def test_public_search_sends_no_token_and_claims_no_pixel_statistics() -> None:
    seen: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"features": [_scene("a", 20.0), _scene("b", 99.0)]})

    adapter = _adapter()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        payload = await adapter.fetch_payload(client, KEY, clock=FixedClock(NOW))

    assert [str(r.url) for r in seen] == ["https://stac.dataspace.copernicus.eu/v1/search"]
    assert "authorization" not in seen[0].headers
    assert json.loads(seen[0].content)["sortby"] == [
        {"field": "properties.datetime", "direction": "desc"}
    ]
    document = json.loads(payload.content)
    assert document["auth_verified"] is False
    assert [s["scene_id"] for s in document["scenes"]] == ["a"]  # 99% cloud is dropped

    batch = evaluate_batch(
        adapter.manifest, adapter.parse(payload), adapter.normalizer(KEY), fetched_at=NOW
    )
    assert len(batch.rejections) == 0
    values = dict(batch.records[0].values)
    assert values["cloud_cover_pct"] == "20.0"
    # Scene-wide cloud says nothing about how much of one field is clear.
    assert values["clear_pixel_fraction"] is None


@pytest.mark.parametrize("only", ["client_id", "client_secret"])
def test_half_a_credential_pair_is_refused(only: str) -> None:
    manifest = load_manifest(ROOT / "data/manifests/cdse_sentinel_2_l2a.yaml")
    config = load_cdse_config(ROOT / "data/reference/satellite/cdse_sentinel_2_l2a.yaml")
    with pytest.raises(ValueError, match="together"):
        CdseAdapter(manifest, config, **{only: SecretStr("x")})
