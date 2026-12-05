---
name: verification-before-completion
description: Verify all gate checks, actual command outputs, traceability statuses, and non-claims before concluding any task or phase.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# verification-before-completion

## Purpose & Activation
Activate before reporting any task, phase gate, or handoff as complete. Do **not** activate mid-draft while code is still unedited (`plan-task`).

## Required Inputs
- Task acceptance checklist and `docs/requirements.csv`
- Current `.agent/BLOCKERS.md` and `.agent/TEST_EVIDENCE.jsonl`

## Procedure
1. Re-run `lint`, `test`, `check_requirements.py`, and applicable `test-integration`/`audit` after the **final** edit.
2. Inspect exact exit codes and `passed`/`failed`/`skipped` counts.
3. Verify no parent requirement (`Fxx`, `Cxx`, `Pxx`) is marked verified while children remain unimplemented.
4. Distinguish `VERIFIED_LOCAL` from `BLOCKED_EXTERNAL`, `PILOT_VALIDATED`, and `RELEASE_APPROVED`.
5. Persist sanitized evidence to `.agent/TEST_EVIDENCE.jsonl` and update `.agent/STATE.md`.

## Permitted Development Tools
- `scripts/task.py verify`, `scripts/check_requirements.py`, `scripts/session_checkpoint.py`

## Output & Evidence Contract
- Exact commands run, exit codes, counts, artifact paths, and explicit unverified/blocked items.

## Invariants
- Never claim a command or test passed without observed output after the final edit (`MASTER_SPEC.md` §0.1.10).
- Never convert a blocked integration/audit gate into a false green.

## Abort & Escalation
- If any mandatory phase gate fails or is blocked, keep the phase open and stop downstream phase work.

## Activation Examples
- **Positive:** Running `verify` and checklist validation at `AG10` before producing `.agent/HANDOFF.md`.
- **Negative:** Tuning cache TTL keys (`cache-management`) or formatting docstrings (`documentation`).
