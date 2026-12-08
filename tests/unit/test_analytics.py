"""Unit tests for Polars/Arrow/Parquet ETL, DuckDB leakage-safe as_of queries, and source APIs."""

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from tests.unit.test_api_contracts import StubDependencyProbe

from farmmargin.core.config import load_settings
from farmmargin.infrastructure.analytics import export_records_parquet, query_parquet_as_of
from farmmargin.infrastructure.probes import ReadinessReport
from farmmargin.main import create_app


@pytest.mark.unit
def test_parquet_export_and_duckdb_as_of_prevents_leakage(tmp_path: Path) -> None:
    pq = export_records_parquet(
        [
            {
                "market_id": "IN-AP.mkt.guntur-apmc",
                "crop": "paddy",
                "modal_inr_per_kg": 22.5,
                "available_at": "2026-12-01T10:00:00+00:00",
            },
            {
                "market_id": "IN-AP.mkt.guntur-apmc",
                "crop": "paddy",
                "modal_inr_per_kg": 24.0,
                "available_at": "2026-12-06T10:00:00+00:00",
            },
        ],
        tmp_path / "market_prices.parquet",
    )
    past = query_parquet_as_of(pq, as_of=datetime(2026, 12, 3, 0, tzinfo=UTC))
    present = query_parquet_as_of(pq, as_of=datetime(2026, 12, 7, 0, tzinfo=UTC), group_by="crop")
    assert past == [{"row_count": 1}]
    assert present == [{"grp": "paddy", "row_count": 2}]


@pytest.mark.unit
def test_late_historical_revision_and_missing_availability(tmp_path: Path) -> None:
    base = dict(source_id="mandi", natural_key="paddy", market_date="2019-07-01")
    path = export_records_parquet(
        [
            dict(base, revision=1, available_at="2026-12-05T00:00:00Z"),
            dict(base, revision=2, available_at="2026-12-07T00:00:00Z"),
        ],
        tmp_path / "history.parquet",
    )
    assert query_parquet_as_of(path, as_of=datetime(2020, 1, 1, tzinfo=UTC)) == [{"row_count": 0}]
    assert query_parquet_as_of(
        path, as_of=datetime(2026, 12, 7, tzinfo=UTC), group_by="revision"
    ) == [{"grp": 2, "row_count": 1}]
    path = export_records_parquet([base], path)
    with pytest.raises(ValueError, match="available_at"):
        query_parquet_as_of(path, as_of=datetime(2020, 1, 1, tzinfo=UTC))


@pytest.mark.unit
async def test_sources_endpoints_expose_manifests_and_coverage_without_secrets() -> None:
    settings = load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url="postgresql+psycopg://tester:secret_db_pw@127.0.0.1:15433/farmmargin_test",
        valkey_url="valkey://:secret_vk_pw@127.0.0.1:6380/0",
    )
    app = create_app(
        settings,
        dependency_probe=StubDependencyProbe(ReadinessReport(ready=True, checks=[])),
    )
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client,
    ):
        man = await client.get("/api/v1/sources/manifests")
        assert man.status_code == 200
        body = man.json()
        ids = {s["source_id"] for s in body["sources"]}
        assert "ecmwf_ifs_0p25" in ids
        assert "cdse_sentinel_2_l2a" in ids
        assert "usgs_landsat_c2_l2" in ids
        assert "imd" not in json.dumps(body).lower()
        assert "secret_db_pw" not in man.text

        cov = await client.get("/api/v1/sources/coverage")
        assert cov.status_code == 200
        assert "IN-AP" in cov.json()["states"]
