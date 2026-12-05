# Agent State

- **Last Updated (UTC):** 2026-12-05T17:38:00Z
- **Canonical Specification:** `docs/MASTER_SPEC.md`
- **Current Verified Master SHA-256:** `1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932` (222,130 bytes; byte-for-byte identical to `AVIO_FarmMargin_Backend_Master_Prompt.md`; initial session-start hash was `CD358FEBFE27E4CC575066C680C46B672F2FCB4B5C88AC41F11F773E48B33A19` / 222,108 bytes before an external +22 byte update at `17:27:05Z` affected both files identically)
- **Stage 01 Prompt SHA-256:** `4F23780B05019DBA5833BC385132F6B2A4C08C75BCCA4B43369470FFDBC0155A`
- **Repository Root:** `C:\Users\UPESH CHOWDARY\Desktop\001` (Project name: `K A I R O S`)
- **Git Baseline Revision:** `NONE at initial session start; user authorized git init -b main`
- **Worktree Summary:** Stage 01 foundation harness initialized on branch `main` (`AGENTS.md`, `README.md`, `pyproject.toml`, `uv.lock`, `Makefile`, `compose*.yaml`, `infra/`, `.github/workflows/`, `docs/`, `.agent/`, `.agents/skills/`, `scripts/`, `src/farmmargin/`, `tests/`). Pre-existing prompts preserved.
- **Phase Status:**
  - `P00` (`AG00`–`AG02`): `VERIFIED_LOCAL`
  - `P01` (`AG03`–`AG06`): `BLOCKED_EXTERNAL` (`AG03`, `AG05`, `AG06` `VERIFIED_LOCAL`; `AG04` static/guard `VERIFIED_LOCAL`, live DB/Valkey container execution blocked by `BLK-001` Docker daemon unavailable)
  - `P02` (`AG07`–`AG09` bounded bootstrap + full `P02`): `NOT_STARTED` (halted at unmet `P01` exit gate per Stage 01 §1.1 & §8)
- **Last Completed Task:** `AG10` (Verification & Codex handoff)
- **Active Blockers:** `BLK-001` (Docker Desktop engine stopped), `BLK-003` (`trivy` missing locally), `BLK-005`/`BLK-006` (external AVIO/provider approvals)
- **Next Task for Codex:** Resolve `BLK-001` (start Docker Desktop, build/start `compose.test.yaml`, run `uv run python scripts/task.py test-integration`) to close `AG04` and the `P01` exit gate, then start `AG07` / `P02` (`src/farmmargin/core/config/`, UTC clock, correlation IDs, safe errors, followed by full `P02` identity/RLS/money/migrations).
