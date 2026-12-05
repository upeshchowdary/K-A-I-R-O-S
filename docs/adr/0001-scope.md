# ADR-0001: Stage 01 Scope & Consolidated Feature Boundary

- **Status:** Accepted (Stage 01 Foundation Boundary); Product Pilot Scope Proposed (Pending AVIO Approval)
- **Date:** 2026-12-05
- **Source:** `docs/MASTER_SPEC.md` §1.2, §1.3, §14; `AVIO_FarmMargin_Antigravity_Stage_01_Prompt.md` §1

## Context

The master specification defines a modular Python monolith spanning 11 user-facing enhancements (`F01–F11`), 10 shared services (`C01–C10`), and 11 model components (`M01–M11`) across phases `P00–P14`. Stage 01 restricts initial execution to `P00`, `P01`, and a bounded non-security-sensitive `P02` bootstrap (gated on `P01` passing).

## Decision

1. Implement only `P00` inventory/traceability, `P01` tooling/infra/test/CI/skill harness, and (only if `P01` passes) bounded `P02` bootstrap (`config`, `clock`, `ids`, `errors`, `health/live`, `health/ready`, `capabilities`, minimal observability).
2. Defer all domain persistence, OIDC/RBAC/RLS, money/unit math, migrations, `F01–F11`, `C01–C10`, `M01–M11`, RAG, LangGraph, MCP, Rust, and partner integrations to Codex.
3. Enforce `F01–F11` as the locked feature list; do **not** introduce separate `Profit Guardian` or `Financial Survival Engine` features.
4. Keep Andhra Pradesh / paddy / Telugu-first as **provisional** development defaults, and run bootstrap strictly in `demo` mode (fail closed on `pilot`/`production`).

## Alternatives Considered

- Scaffolding empty `F01–F11` routers or mock endpoints now: rejected per §0.2 (no fake endpoints or `TODO` stubs).
- Installing full ML/geo/LangGraph stacks during P01: rejected to keep base environment fast, minimal, and reproducible.

## Consequences & Open Approvals

- `docs/requirements.csv` tracks all `F01–F11`, `C01–C10`, and `M01–M11` as `NOT_STARTED` until Codex implements them.
- **Pending AVIO Approval:** Confirmed pilot crop/geography/language, accounting rounding policy, agronomist/legal reviewers, and production/pilot release gates.
