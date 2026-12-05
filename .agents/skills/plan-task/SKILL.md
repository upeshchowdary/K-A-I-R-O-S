---
name: plan-task
description: Decompose master phases into dependency-ordered TaskSpecs with explicit contracts, gates, and narrow tests before coding.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# plan-task

## Purpose & Activation
Activate at the start of any phase or task before writing code. Do **not** activate when debugging an already failing test (`systematic-debugging`).

## Required Inputs
- `.agent/STATE.md`, `.agent/HANDOFF.md`, `.agent/BLOCKERS.md`
- Relevant `docs/MASTER_SPEC.md` section and `docs/requirements.csv` IDs

## Procedure
1. Verify current phase gate status and confirm upstream dependencies are satisfied.
2. Write a compact `TaskSpec`: ID, requirement IDs, inputs/outputs, files, invariants, tests, risks, and gate.
3. Identify if any required credential or infra dependency is `BLOCKED_EXTERNAL`; isolate safe independent work.
4. Define the failing or narrow test to write before implementation.
5. Proceed strictly one task at a time.

## Permitted Development Tools
- Read-only file inspection, `scripts/check_requirements.py`, `scripts/doctor.py`

## Output & Evidence Contract
- Recorded `TaskSpec` and updated task status (`IN_PROGRESS`) in `.agent/STATE.md` / `docs/requirements.csv`.

## Invariants
- Never skip unmet phase gates (`MASTER_SPEC.md` §0.1.2, §14).
- Never expand scope beyond the authorized stage boundary.

## Abort & Escalation
- Abort and log `.agent/BLOCKERS.md` if a mandatory upstream dependency or policy decision is unresolved.

## Activation Examples
- **Positive:** Starting a new `P02` or `AGxx` task and defining its contract and test list.
- **Negative:** Running final release verification (`verification-before-completion`).
