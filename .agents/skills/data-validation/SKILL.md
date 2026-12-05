---
name: data-validation
description: Enforce strict Pydantic input contracts, source provenance, missing-not-zero semantics, and canonical units on ingestion/API data.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# data-validation

## Purpose & Activation
Activate when writing ingestion pipelines, Pydantic schemas, or unit/date normalization. For INR ledger arithmetic and rounding, pair with `financial-correctness`; for pesticide/agronomy rules, use `agricultural-safety`.

## Required Inputs
- `docs/MASTER_SPEC.md` §1.3, §5.2, §6.2

## Procedure
1. Define strict Pydantic models rejecting unknown fields on safety-critical inputs.
2. Preserve original units and values alongside canonical conversions (`ha`, `kg`, `m`, `L`/`m3`, UTC instants, `Asia/Kolkata` local dates).
3. Record `EvidenceRef` (`source_uri`, `source_version`, `observed_at`, `available_at`, `quality`).
4. Flag stale or missing values explicitly; never coerce missing observations to `0`.

## Permitted Development Tools
- `pydantic`, `pytest`, `hypothesis`, `mypy`

## Output & Evidence Contract
- Schema tests and Hypothesis boundary tests covering missingness, units, and invalid payloads.

## Invariants
- Missing is never zero (`MASTER_SPEC.md` §1.3).
- Verified observations are never silently overwritten by unverified estimates.

## Abort & Escalation
- Quarantine malformed or schema-drifted external feeds rather than imputing unverified defaults.

## Activation Examples
- **Positive:** Validating `OGD` market price schemas or `GeoJSON` field polygon CRS/ring closure.
- **Negative:** Computing integer paise invoice reconciliation (`financial-correctness`).
