---
name: regression-testing
description: Run layered unit, property, contract, DB, and E2E suites after edits to prevent cross-feature or invariant drift.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# regression-testing

## Purpose & Activation
Activate after completing a feature fix or cross-cutting refactor to confirm no existing invariants broke. For writing the initial test-first spec of a single task, use `test-driven-development`.

## Required Inputs
- Modified module diff, `docs/requirements.csv`, `pyproject.toml` pytest markers

## Procedure
1. Run narrow tests covering the edited module first.
2. Run full deterministic `unit` + `property` suite (`scripts/task.py test`) and `lint`.
3. Run `scripts/check_requirements.py --mode foundation` and `test-integration` where infra is available.
4. Compare OpenAPI / contract snapshots for unintended schema drift (`AG09+`).
5. Record exact `passed`/`failed`/`skipped` counts and exit codes in `.agent/TEST_EVIDENCE.jsonl`.

## Permitted Development Tools
- `scripts/task.py`, `pytest`, `hypothesis`, `scripts/check_requirements.py`

## Output & Evidence Contract
- Full post-edit regression test summary without skipped/relaxed assertions hiding failures.

## Invariants
- Never mark failing tests `xfail` or relax assertions to turn a regression green (`STAGE01` §7).
- Report skipped integration suites distinctly from passes.

## Abort & Escalation
- Stop downstream work and switch to `systematic-debugging` if any existing invariant regresses.

## Activation Examples
- **Positive:** Re-running `lint`, `test`, and `check_requirements.py` after updating `doctor.py` or `pyproject.toml`.
- **Negative:** Writing a brand-new `TaskSpec` (`plan-task`).
