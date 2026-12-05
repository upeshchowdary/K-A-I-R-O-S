# Context Recovery Protocol & Simulated Recovery Drill (AG06)

> **Honesty Note:** An agent cannot clear or reset its own active chat context window directly. This file documents the canonical recovery sequence and records a **simulated recovery drill** executed from persisted repository state (`.agent/STATE.md`, `.agent/HANDOFF.md`, `AGENTS.md`, `.agent/TEST_EVIDENCE.jsonl`).

## 1. Canonical Recovery Sequence (`AGENTS.md` §4 & `docs/MASTER_SPEC.md` §0.3)

1. Read `AGENTS.md` and `.agent/STATE.md`.
2. Read `.agent/HANDOFF.md` and `.agent/BLOCKERS.md`.
3. Verify `docs/MASTER_SPEC.md` SHA-256 and git/worktree status via `uv run python scripts/session_checkpoint.py --strict-hash --json`.
4. Read only the relevant ADR(s) (`docs/adr/`), target feature contract (`docs/features/Fxx.md`), and matched skill(s) via `.agents/skills/INDEX.md`.
5. Run narrow smoke checks (`scripts/task.py lint`, `scripts/task.py test`, `scripts/check_requirements.py --mode foundation`) before making new edits.
6. Reconcile any dirty worktree changes before proceeding to the next dependency-ordered task.

## 2. Simulated Recovery Drill Record

- **Drill Type:** Simulated recovery in a fresh subprocess (`uv run python scripts/session_checkpoint.py --strict-hash --json` + `scripts/check_requirements.py --mode foundation` + `pytest -m "unit or property"`).
- **Reconstructed State From Disk:**
  - `docs/MASTER_SPEC.md` SHA-256 verified against `EXPECTED_MASTER_SHA256` (`1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932`).
  - Baseline git state: `initialized: false` (non-git workspace).
  - Active phase/task reconstructed from `.agent/STATE.md` and `docs/requirements.csv`.
- **Outcome:** Recorded in `.agent/TEST_EVIDENCE.jsonl` (not a claim of an actual chat-window reset).

## 3. Instruction for Human Operator (Real Session Reset)

To perform a real context reset between Antigravity Stage 01 and Codex Stage 02:
1. Start a fresh Codex session in `C:\Users\UPESH CHOWDARY\Desktop\001`.
2. Direct Codex to follow the **Minimal reading order** in `.agent/HANDOFF.md` (`AGENTS.md` -> `.agent/STATE.md` -> `.agent/HANDOFF.md` -> `.agent/BLOCKERS.md` -> `docs/adr/` -> target `docs/MASTER_SPEC.md` section).
