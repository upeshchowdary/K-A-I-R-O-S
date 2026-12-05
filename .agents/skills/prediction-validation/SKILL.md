---
name: prediction-validation
description: Prevent temporal/geographic leakage, verify baseline comparisons, and enforce uncertainty calibration on forecasting/ML models.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# prediction-validation

## Purpose & Activation
Activate when designing or testing `M01`–`M08` feature pipelines, training splits, calibration, or model registry promotion. Do **not** activate for LLM prompt/citation evaluation (`agent-evaluation`).

## Required Inputs
- `docs/MASTER_SPEC.md` §9, §13.3 (`E2E-15`)
- Dataset manifest (`data/manifests/`) and model card

## Procedure
1. Enforce strict point-in-time cutoffs (`available_at <= issue_time`); ban centered windows and future weather reanalysis.
2. Split by time and geographic/farm groups so no farm/season leaks across train/calibration/test.
3. Compare candidate models against a naive/statistical baseline on the identical information set.
4. Report MAE/pinball/coverage (nominal 80% P10–P90) and reject promotion on leakage or unsupported horizons.

## Permitted Development Tools
- `pytest`, `hypothesis`, Polars/NumPy evaluation scripts (no paid remote training)

## Output & Evidence Contract
- Leakage tests, baseline comparison metrics, and updated model card in `docs/model_cards/`.

## Invariants
- Unsupported crop/region/horizon must return `UNSUPPORTED` or `UNKNOWN`, never hardcoded accuracy (`MASTER_SPEC.md` §9.1).
- Biological yield and marketable yield remain distinct targets.

## Abort & Escalation
- Abort promotion and keep previous champion if leakage test fails or out-of-time calibration degrades.

## Activation Examples
- **Positive:** Writing `M01` mandi price point-in-time feature tests in `P05`.
- **Negative:** Evaluating RAG citation precision (`agent-evaluation`) or TensorRT/ONNX latency (`model-inference-optimization`).
