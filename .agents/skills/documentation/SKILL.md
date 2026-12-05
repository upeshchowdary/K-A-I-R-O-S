---
name: documentation
description: Maintain concise, truthful ADRs, feature contracts, runbooks, and traceability links synchronized with actual code.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# documentation

## Purpose & Activation
Activate when creating or updating ADRs, feature specs (`docs/features/`), `README.md`, `AGENTS.md`, or architecture reports. Do **not** activate for session checkpoint state snapshots (`session-handoff`).

## Required Inputs
- `docs/MASTER_SPEC.md`, `docs/requirements.csv`, actual code/test results

## Procedure
1. Preserve `docs/MASTER_SPEC.md` byte-for-byte; never silently alter upstream requirements.
2. Keep `AGENTS.md` and `docs/features/Fxx.md` concise and aligned with actual implementation status (`NOT_STARTED` vs `VERIFIED_LOCAL`).
3. Record pending AVIO/human approvals explicitly in ADRs without fabricating approvals.
4. Validate `docs/requirements.csv` links via `scripts/check_requirements.py`.

## Permitted Development Tools
- Markdown/CSV editors, `scripts/check_requirements.py`

## Output & Evidence Contract
- Traceable, non-contradictory documentation passing `check_requirements.py --mode foundation`.

## Invariants
- Never document unimplemented endpoints or future capabilities as live features (`STAGE01` §0.2).

## Abort & Escalation
- If Stage 01 instructions conflict with `docs/MASTER_SPEC.md`, document the conflict explicitly rather than rewriting the master.

## Activation Examples
- **Positive:** Writing `docs/adr/0001-scope.md`–`0004-data-rights.md` or `docs/architecture/foundation-report.md`.
- **Negative:** Capturing live test counts and git status before a reset (`session-handoff`).
