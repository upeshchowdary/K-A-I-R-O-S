---
name: geospatial-optimization
description: Validate CRS correctness, PostGIS spatial indexing, chunked raster processing, and satellite cloud/resolution caveats.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# geospatial-optimization

## Purpose & Activation
Activate when implementing field polygons, PostGIS queries, STAC/Sentinel-2 zonal stats, or `OSRM` logistics (`P02`/`P03`/`P06`). Do **not** activate for plant photo classification (`image-processing-validation`).

## Required Inputs
- `docs/MASTER_SPEC.md` §1.3, §6.1, §10.4, §11.2

## Procedure
1. Validate polygon CRS, coordinate ranges, ring closure, and non-self-intersection; never overwrite historic geometry versions silently.
2. Apply PostGIS GIST bounding-box filters before exact intersections; keep `1 acre = 0.40468564224 ha`.
3. Bound STAC/raster downloads by AOI and cloud-mask QA layers; chunk large rasters to avoid memory spikes.
4. Surface coverage, resolution, and cloud-mask staleness explicitly in responses.

## Permitted Development Tools
- PostGIS SQL checks, `pytest`, geospatial fixture tests

## Output & Evidence Contract
- Spatial validation tests and PostGIS `pg_extension` / index verification logs.

## Invariants
- Coarse gridded rainfall or NDVI alone never claims field-level rain or crop disease diagnosis (`MASTER_SPEC.md` §6.1).
- Straight-line distance is never labeled road travel time.

## Abort & Escalation
- Flag `STALE`/`UNKNOWN` when cloud cover or revisit lag invalidates zonal indices.

## Activation Examples
- **Positive:** Testing `ST_Area` canonical conversions (`F01-T02`) or cloud-masked Sentinel-2 QA flags (`F01-T05`).
- **Negative:** Checking receipt OCR bounding boxes (`image-processing-validation`).
