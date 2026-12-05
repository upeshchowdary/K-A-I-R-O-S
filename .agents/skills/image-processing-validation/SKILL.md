---
name: image-processing-validation
description: Validate safe media decoding, OCR critical-field confirmation, and vision quality/OOD abstention gates.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# image-processing-validation

## Purpose & Activation
Activate when working on upload quarantine, `M04` crop vision, or `M09` OCR/Docling extraction (`P06`/`P09`). Do **not** activate for satellite raster tiles (`geospatial-optimization`).

## Required Inputs
- `docs/MASTER_SPEC.md` §5.3, §10.1–§10.3, §13.3

## Procedure
1. Verify content signature, decoded dimensions/page bounds, and EXIF stripping before processing.
2. Enforce image quality checks (blur/exposure/resolution) and OOD abstention (`UNKNOWN`) for unsupported crops/classes.
3. Keep OCR outputs as `DRAFT` requiring explicit user/reviewer confirmation on quantities, units, totals, and product IDs.
4. Test adversarial images containing embedded prompt-injection text.

## Permitted Development Tools
- `pytest`, Pillow/OpenCV/OCR fixture tests (synthetic/redacted fixtures only)

## Output & Evidence Contract
- Media security, OOD false-accept, and exact-field OCR confirmation test results.

## Invariants
- Never auto-commit unconfirmed OCR monetary/chemical fields (`MASTER_SPEC.md` §13.1).
- Label OCR alone never overrides reviewed PPQS/CIBRC registration rules.

## Abort & Escalation
- Reject oversized/corrupt payloads and abstain (`UNKNOWN`) when image quality or class support fails.

## Activation Examples
- **Positive:** Testing blurred crop photo abstention (`F09-T03`) or receipt decimal check (`F03-T02`).
- **Negative:** Chunking Sentinel-2 GeoTIFFs (`geospatial-optimization`).
