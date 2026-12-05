---
name: performance-profiling
description: Measure end-to-end latency, CPU/memory hotspots, and concurrency behavior before proposing optimizations.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# performance-profiling

## Purpose & Activation
Activate when diagnosing latency/throughput bottlenecks or evaluating `P11` optimization candidates. For SQL query plans, use `database-optimization`; only trigger `rust-python-integration` if profiling confirms a pure-Python CPU hotspot (`>=10-20%`).

## Required Inputs
- `docs/MASTER_SPEC.md` §11.1–§11.3
- Reproducible workload, hardware spec, and cold/warm state

## Procedure
1. Measure baseline p50/p95/p99, error rate, and resource usage (`py-spy`/`Scalene`/Locust) under documented concurrency.
2. Apply simpler SQL, indexing, vectorization (`NumPy`/`Polars`), or caching fixes before considering native extensions.
3. Re-measure after each single change on the identical workload and hardware.
4. Confirm zero validation, authorization, or safety checks were removed.

## Permitted Development Tools
- `py-spy`, `Scalene`, `Locust`, timing benchmarks (no invented SLO claims)

## Output & Evidence Contract
- Reproducible before/after latency/resource table with hardware and workload scope in `artifacts/`.

## Invariants
- Profile before optimizing; never claim speedups without comparative measurements (`MASTER_SPEC.md` §0.1.9).
- Never drop evidence, uncertainty, or auth checks to gain speed.

## Abort & Escalation
- Reject any optimization that breaks deterministic correctness or increases tail errors.

## Activation Examples
- **Positive:** Profiling `F02` Monte Carlo postprocessing in `P11` before deciding on vectorization or Rust.
- **Negative:** Writing an `EXPLAIN ANALYZE` migration for a ledger table (`database-optimization`).
