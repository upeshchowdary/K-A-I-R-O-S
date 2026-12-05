---
name: session-handoff
description: Checkpoint non-secret repo state, spec hash, evidence pointers, and next dependency-ordered task for safe context resets.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# session-handoff

## Purpose & Activation
Activate before ending a session, approaching context budget limits, or recovering state at session start. Do **not** activate for routine code linting (`verification-before-completion`).

## Required Inputs
- `AGENTS.md`, `.agent/STATE.md`, `.agent/HANDOFF.md`, `.agent/BLOCKERS.md`, `.agent/TEST_EVIDENCE.jsonl`

## Procedure
1. Run `uv run python scripts/session_checkpoint.py` to capture non-secret git/worktree status, `docs/MASTER_SPEC.md` SHA-256, and latest evidence pointers.
2. Update `.agent/STATE.md` and `.agent/HANDOFF.md` with exact next task, files, runnable commands, and blockers.
3. Ensure no unrecorded failures, secret values, or raw chain-of-thought exist in handoff files.
4. On recovery: read `AGENTS.md`, `STATE.md`, `HANDOFF.md`, verify `MASTER_SPEC.md` SHA-256, and run a narrow smoke test before editing.

## Permitted Development Tools
- `scripts/session_checkpoint.py`, `git status` (read-only), file SHA-256 check

## Output & Evidence Contract
- Updated `.agent/STATE.md`, `.agent/HANDOFF.md`, and verified recovery smoke run.

## Invariants
- Never auto-commit, auto-reset, or claim a real context reset occurred if only simulated (`STAGE01` §8).

## Abort & Escalation
- If `docs/MASTER_SPEC.md` hash mismatches or dirty unexpected user changes appear, stop and reconcile before further edits.

## Activation Examples
- **Positive:** Running `session_checkpoint.py` and writing `.agent/HANDOFF.md` at `AG06` / `AG10`.
- **Negative:** Designing a new FastAPI route (`backend-architecture`).
