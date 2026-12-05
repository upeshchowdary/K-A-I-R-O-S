---
name: systematic-debugging
description: Diagnose failing commands, tests, or infrastructure probes from full error artifacts before modifying code.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# systematic-debugging

## Purpose & Activation
Activate when a test, linter, type check, container healthcheck, or runtime command fails unexpectedly. Do **not** activate for planned feature scoping (`plan-task`).

## Required Inputs
- Full failing command, exit code, and sanitized error log (under `artifacts/` or stderr)
- Recent diff or modified module paths

## Procedure
1. Reproduce the failure with the narrowest deterministic command.
2. Read the complete traceback or stderr rather than guessing from a truncated summary.
3. Isolate environment/version causes vs logic bugs (`doctor.py`, `uv.lock`, container logs).
4. Write or refine a regression test capturing the root cause.
5. Apply the minimal fix, verify the failing test passes, and run regression checks.

## Permitted Development Tools
- `pytest -k`, `ruff`, `mypy`, `docker compose logs`, `scripts/doctor.py`

## Output & Evidence Contract
- Root-cause summary, regression test, and before/after command exit codes in `.agent/TEST_EVIDENCE.jsonl`.

## Invariants
- Never suppress errors with `try/except`, weakened lint rules, or `xfail` to manufacture green output.
- Redact secrets/tokens from captured failure logs.

## Abort & Escalation
- Escalate to `.agent/BLOCKERS.md` if failure stems from unavailable host daemon, missing credentials, or upstream package incompatibility.

## Activation Examples
- **Positive:** Fixing a `mypy` module-mapping error or a `pytest` `AttributeError` in `doctor.py`.
- **Negative:** Profiling a slow but passing endpoint (`performance-profiling`).
