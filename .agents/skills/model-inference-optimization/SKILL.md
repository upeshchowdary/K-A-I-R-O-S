---
name: model-inference-optimization
description: Benchmark quantized, ONNX, or batched local inference while preserving numerical and subgroup accuracy parity.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# model-inference-optimization

## Purpose & Activation
Activate during `P11` or when exporting/quantizing vision/embedding/ASR/LLM models (`ONNX Runtime`, `CTranslate2`, `Ollama`/`vLLM`). For Python CPU profiling or SQL/cache bottlenecks, use `performance-profiling` or `database-optimization`.

## Required Inputs
- `docs/MASTER_SPEC.md` §3.2–§3.3, §11.1–§11.2, §13.3 (`E2E-15`)

## Procedure
1. Record baseline FP32/unquantized latency (cold/warm p50/p95/p99), RAM/VRAM, and held-out accuracy/OOD metrics.
2. Load model weights once in warm worker processes with checksum verification; never download at request time.
3. Apply ONNX/CTranslate2/quantization only with bounded queue batching and CPU thread caps (`BLAS`, `torch`, `Rayon`).
4. Run parity tests across numerical outputs and critical subgroups before promotion.

## Permitted Development Tools
- Inference benchmark scripts, parity pytest suite, hardware telemetry

## Output & Evidence Contract
- Comparative benchmark report with hardware spec, parity pass/fail, and rollback reference.

## Invariants
- Reject any quantization/export that shifts critical safety classes or violates parity (`E2E-15`).
- Never call unapproved paid providers to hit latency targets.

## Abort & Escalation
- Roll back to baseline unquantized champion if critical class recall or calibration drops.

## Activation Examples
- **Positive:** Benchmarking `M04` ONNX export vs PyTorch baseline in `P11`.
- **Negative:** Investigating a slow PostgreSQL join (`database-optimization`) or measuring Python CPU flamegraphs (`performance-profiling`).
