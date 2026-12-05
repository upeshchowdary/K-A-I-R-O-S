---
name: rust-python-integration
description: Build optional benchmark-gated PyO3/Maturin native kernels with identical Python fallback and Hypothesis parity tests.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# rust-python-integration

## Purpose & Activation
Activate **only** in `P11` after `performance-profiling` proves a pure-Python CPU hot path exceeds ~10–20% of workload time and SQL/NumPy/Polars fixes are insufficient. Do **not** activate in Stage 01 or for API rewrites.

## Required Inputs
- Profiling baseline ADR (`performance-profiling`)
- Pure typed Python reference function (`docs/MASTER_SPEC.md` §11.3)

## Procedure
1. Freeze pure Python reference semantics, edge cases (empty/NaN/overflow), and rounding rules.
2. Implement `native/farmmargin_fast` using pinned `PyO3` + `Maturin` + `Cargo.lock` with checked integer paise arithmetic and zero `unwrap()`/`unsafe`.
3. Run `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`, `cargo audit`, and Criterion benchmarks.
4. Run Hypothesis parity tests comparing Rust wheel vs Python reference across randomized edge inputs.
5. Keep the pure Python fallback functional so development never requires compiling Rust.

## Permitted Development Tools
- `cargo`, `rustc`, `maturin`, `pytest`, `hypothesis`, `criterion`

## Output & Evidence Contract
- Parity test pass, end-to-end benchmark comparison (including conversion overhead), or rejected-experiment record.

## Invariants
- No Rust rewrite of the backend (`MASTER_SPEC.md` §3.4, §11.3).
- No floating-point money or tenant/RLS bypass in native code.

## Abort & Escalation
- Keep pure Python and record rejected experiment if end-to-end gain fails to justify build/maintenance cost.

## Activation Examples
- **Positive:** Accelerating `summarize_scenarios` CVaR postprocessing in `P11` after profiling.
- **Negative:** Optimizing a slow SQL query (`database-optimization`) or running `P01` setup (`plan-task`).
