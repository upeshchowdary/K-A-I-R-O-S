"""Unit tests for SoilGrids, DES crop statistics, CDSE/Landsat satellites, and reviewed documents."""

import hashlib
import json
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import SecretStr

from farmmargin.domain.sources.batch import PartitionKey, RawPayload, evaluate_batch
from farmmargin.domain.sources.documents import COLUMNS as DOC_COLUMNS
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.satellite import AoiPoint, assert_not_requester_pays
from farmmargin.infrastructure.providers.cdse import CdseAdapter, load_cdse_config
from farmmargin.infrastructure.providers.crop_stats import (
    DesCropStatsAdapter,
    load_des_crop_stats_config,
)
from farmmargin.infrastructure.providers.documents import (
    DocumentSourceConfig,
    ReviewedDocumentAdapter,
)
from farmmargin.infrastructure.providers.landsat import LandsatAdapter, load_landsat_config
from farmmargin.infrastructure.providers.soilgrids import SoilGridsAdapter, load_soilgrids_config

ROOT = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.unit


def test_soilgrids_chunked_request_and_d_factor_conversion() -> None:
    manifest = load_manifest(ROOT / "data/manifests/soilgrids.yaml")
    cfg = load_soilgrids_config(ROOT / "data/reference/soil/soilgrids.yaml")
    adapter = SoilGridsAdapter(manifest, cfg)
    key = PartitionKey(source_id="soilgrids", partition="16.310_80.440", requested_version="v2.0")
    raw_doc = {
        "geometry": {"type": "Point", "coordinates": [80.44, 16.31]},
        "properties": {
            "layers": [
                {
                    "name": "clay",
                    "unit_measure": {"d_factor": 10, "mapped_units": "g/kg", "target_units": "%"},
                    "depths": [
                        {
                            "range": {"top_depth": 0, "bottom_depth": 5, "unit_depth": "cm"},
                            "values": {
                                "Q0.05": 280,
                                "Q0.5": 350,
                                "Q0.95": 420,
                                "mean": 350,
                                "uncertainty": 40,
                            },
                        }
                    ],
                },
                {
                    "name": "phh2o",
                    "unit_measure": {"d_factor": 10, "mapped_units": "pH*10", "target_units": "-"},
                    "depths": [
                        {
                            "range": {"top_depth": 0, "bottom_depth": 5, "unit_depth": "cm"},
                            "values": {
                                "Q0.05": 68,
                                "Q0.5": 74,
                                "Q0.95": 80,
                                "mean": 74,
                                "uncertainty": None,
                            },
                        }
                    ],
                },
            ]
        },
    }
    raw = json.dumps(raw_doc).encode()
    payload = RawPayload(
        outcome="CONTENT",
        content=raw,
        sha256=hashlib.sha256(raw).hexdigest(),
        media_type="application/json",
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    table = adapter.parse(payload)
    batch = evaluate_batch(
        manifest, table, adapter.normalizer(key), fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC)
    )
    assert len(batch.rejections) == 0
    assert len(batch.records) == 2
    clay = next(r for r in batch.records if dict(r.values)["variable_id"] == "clay_fraction")
    assert dict(clay.values)["mean"] == "35"
    assert dict(clay.values)["unit"] == "%"


def test_des_crop_stats_handles_na_and_yield_calculation() -> None:
    manifest = load_manifest(ROOT / "data/manifests/des_crop_statistics.yaml")
    cfg = load_des_crop_stats_config(ROOT / "data/reference/weather/des_crop_statistics.yaml")
    adapter = DesCropStatsAdapter(manifest, cfg, SecretStr("FixtureKey0001"))
    doc = {
        "records": [
            {
                "State_Name": "Andhra Pradesh",
                "District_Name": "Guntur",
                "Crop_Year": "2020-21",
                "Season": "Kharif",
                "Crop": "Rice",
                "Area": "250000",
                "Production": "875000",
            },
            {
                "State_Name": "Andhra Pradesh",
                "District_Name": "Guntur",
                "Crop_Year": "2020-21",
                "Season": "Rabi",
                "Crop": "Cotton",
                "Area": "1000",
                "Production": "NA",
            },
        ]
    }
    raw = json.dumps(doc).encode()
    payload = RawPayload(
        outcome="CONTENT",
        content=raw,
        sha256=hashlib.sha256(raw).hexdigest(),
        media_type="application/json",
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    key = PartitionKey(source_id="des_crop_statistics", partition="IN-AP", requested_version="v1")
    batch = evaluate_batch(
        manifest,
        adapter.parse(payload),
        adapter.normalizer(key),
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    assert len(batch.rejections) == 0
    rice = next(r for r in batch.records if dict(r.values)["crop"] == "Rice")
    cotton = next(r for r in batch.records if dict(r.values)["crop"] == "Cotton")
    assert dict(rice.values)["yield_t_ha"] == "3.5000"
    assert dict(cotton.missing) == {
        "production_tonnes": "NOT_REPORTED",
        "yield_t_ha": "NOT_REPORTED",
    }


def test_satellite_blocks_requester_pays_and_masks_cloudy_ndvi() -> None:
    with pytest.raises(ValueError, match="Requester Pays"):
        assert_not_requester_pays("s3://usgs-landsat/collection02/level-2/foo.TIF")
    assert AoiPoint.parse("16.310_80.440").lat == Decimal("16.310")

    s2_manifest = load_manifest(ROOT / "data/manifests/cdse_sentinel_2_l2a.yaml")
    s2_cfg = load_cdse_config(ROOT / "data/reference/satellite/cdse_sentinel_2_l2a.yaml")
    s2 = CdseAdapter(s2_manifest, s2_cfg, SecretStr("cid"), SecretStr("csec"))
    assert "csec" not in repr(s2)

    ls_manifest = load_manifest(ROOT / "data/manifests/usgs_landsat_c2_l2.yaml")
    ls_cfg = load_landsat_config(ROOT / "data/reference/satellite/usgs_landsat_c2_l2.yaml")
    landsat = LandsatAdapter(ls_manifest, ls_cfg)
    raw = json.dumps(
        {
            "scenes": [
                {
                    "scene_id": "LC09_L2SP_142049_20261125",
                    "collection": "landsat-c2-l2",
                    "acquisition_time": "2026-11-25T04:55:12+00:00",
                    "cloud_cover_pct": "100.0",
                    "clear_pixel_fraction": "0",
                    "ndvi_mean": "0.50",  # must be blanked by domain rule when clear_pixel_fraction == 0
                    "ndwi_mean": "0.10",
                    "evi_mean": None,
                    "vh_vv_ratio_db": None,
                    "crs": "EPSG:32644",
                    "resolution_m": "30",
                    "asset_uri": "https://landsateuwest.blob.core.windows.net/landsat-c2/test.TIF",
                    "provider": "MPC_COG+USGS_STAC",
                    "bbox": "80.42,16.29,80.45,16.32",
                    "aoi_id": "16.310_80.440",
                }
            ]
        }
    ).encode()
    payload = RawPayload(
        outcome="CONTENT",
        content=raw,
        sha256=hashlib.sha256(raw).hexdigest(),
        media_type="application/json",
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    key = PartitionKey(
        source_id="usgs_landsat_c2_l2", partition="2026-12-01.16.310_80.440", requested_version="v1"
    )
    batch = evaluate_batch(
        ls_manifest,
        landsat.parse(payload),
        landsat.normalizer(key),
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    assert len(batch.rejections) == 0
    rec = batch.records[0]
    assert dict(rec.values)["ndvi_mean"] is None
    assert dict(rec.missing)["ndvi_mean"] == "NOT_REPORTED"


def test_reviewed_document_intake_enforces_pending_review_gate() -> None:
    manifest = load_manifest(ROOT / "data/manifests/ppqs_cibrc_labels.yaml")
    cfg = DocumentSourceConfig(
        source_id="ppqs_cibrc_labels",
        category="PESTICIDE_LABEL",
        issuer="PPQS / CIBRC",
        document_id="cibrc-major-uses-2026",
        title="Approved Insecticide Label List",
        crop_or_scheme="Paddy",
        published_date="2026-06-01",
        document_url="https://ppqs.gov.in/test.pdf",
        dosage_claim_present=True,
    )
    adapter = ReviewedDocumentAdapter(manifest, cfg)
    pdf_bytes = b"%PDF-1.7 sample"
    payload = RawPayload(
        outcome="CONTENT",
        content=pdf_bytes,
        sha256=hashlib.sha256(pdf_bytes).hexdigest(),
        media_type="application/pdf",
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    table = adapter.parse(payload)
    assert table.columns == DOC_COLUMNS
    key = PartitionKey(
        source_id="ppqs_cibrc_labels", partition="cibrc-major-uses-2026", requested_version="v1"
    )
    batch = evaluate_batch(
        manifest, table, adapter.normalizer(key), fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC)
    )
    assert len(batch.rejections) == 0
    assert dict(batch.records[0].values)["review_status"] == "PENDING_REVIEW"

    # Attempt to auto-promote without review must reject!
    bad_rows = ((*table.rows[0][:9], "APPROVED", *table.rows[0][10:]),)
    bad_batch = evaluate_batch(
        manifest,
        table.model_copy(update={"rows": bad_rows}),
        adapter.normalizer(key),
        fetched_at=datetime(2026, 12, 7, 6, tzinfo=UTC),
    )
    assert len(bad_batch.rejections) == 1
