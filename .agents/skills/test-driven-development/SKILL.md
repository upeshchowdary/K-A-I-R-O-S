---
name: test-driven-development
description: Drive deterministic backend changes from failing unit or property tests to minimal passing implementation.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# test-driven-development

## Purpose & Activation
Activate when implementing or fixing pure domain rules, config validators, guards, or API contracts. Do **not** activate for pure documentation updates (`documentation`).

## Required Inputs
- Task contract and edge cases (`MASTER_SPEC.md` §13.1)
- Test layer target (`tests/unit/`, `tests/property/`, `tests/db/`, `tests/integration/`)

## Procedure
1. Write a deterministic failing test (plus Hypothesis properties for arithmetic/invariants where applicable).
2. Run the narrow test and verify it fails for the expected reason.
3. Write the minimal clean implementation without `pass` or `TODO` stubs.
4. Re-run the narrow test, then run `lint` and affected regression tests.
5. Ensure no `xfail` or blanket skips hide real failures.

## Permitted Development Tools
- Editor, `pytest`, `hypothesis`, `ruff`, `mypy`

## Output & Evidence Contract
- Reproducible test file and observed command output (`passed`/`failed`/`skipped` counts).

## Invariants
- No SQLite substitute for PostgreSQL/PostGIS/pgvector tests.
- Tests must exercise real logic, not tautologies or mocked expected outputs.

## Abort & Escalation
- Escalate if test requires external credentials/services not available locally; mark integration test `BLOCKED_EXTERNAL` separately.

## Activation Examples
- **Positive:** Writing `test_db_guard.py` before implementing `db_guard.py`.
- **Negative:** Investigating an unexpected CI failure (`systematic-debugging`) or writing an ADR (`documentation`).
