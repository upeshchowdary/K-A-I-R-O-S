---
name: backend-architecture
description: Enforce FarmMargin modular monolith boundaries, layer dependencies, and single-service composition during design and code edits.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# backend-architecture

## Purpose & Activation
Activate when creating or refactoring modules across `api/`, `application/`, `domain/`, `infrastructure/`, `intelligence/`, or `workers/`. Do **not** activate for pure SQL query tuning (`database-optimization`) or Docker/Compose edits (`plan-task`).

## Required Inputs
- Target `TaskSpec` and affected layer paths
- `docs/MASTER_SPEC.md` §2.1, §4.1, §8.12

## Procedure
1. Verify module placement against the modular monolith layout (`src/farmmargin/`).
2. Confirm domain modules contain pure deterministic logic with zero imports from `fastapi`, `langgraph`, `sqlalchemy`, or external provider SDKs.
3. Keep transaction boundaries and outbox enqueues in `application/` + `infrastructure/` without holding DB transactions open across network calls.
4. Confirm shared capabilities (`C01`–`C10`) are composed once rather than duplicated per `F01`–`F11`.
5. Add or run layer-boundary and unit tests for modified modules.

## Permitted Development Tools
- File search/read, Python AST/import checks, Ruff, mypy, pytest

## Output & Evidence Contract
- Layer-compliant module diffs plus passing `lint` and narrow unit test output recorded in `.agent/TEST_EVIDENCE.jsonl`.

## Invariants
- No standalone microservices per feature (`F01`–`F11`).
- Domain layer remains framework-neutral (`MASTER_SPEC.md` §2.1).
- No import-time network calls or global external clients.

## Abort & Escalation
- Abort if an edit requires bypassing tenant scoping, breaking domain purity, or adding unapproved dependencies; record an ADR or blocker.

## Activation Examples
- **Positive:** Adding a new domain service module under `src/farmmargin/domain/` or wiring an API router dependency.
- **Negative:** Tuning an existing SQL index (`database-optimization`) or auditing `uv.lock` licenses (`dependency-auditing`).
