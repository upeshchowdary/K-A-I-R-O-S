# Codex handoff — Antigravity Stage 01

- **Canonical specification path and SHA-256:** `docs/MASTER_SPEC.md`, `1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932` (222,130 bytes; byte-for-byte identical to `AVIO_FarmMargin_Backend_Master_Prompt.md`; initial session-start baseline at 17:17Z was `CD358FEBFE27E4CC575066C680C46B672F2FCB4B5C88AC41F11F773E48B33A19` / 222,108 bytes before an external +22 byte update at `17:27:05Z` touched both files identically).
- **Repo/backend root and baseline/current revision:** `C:\Users\UPESH CHOWDARY\Desktop\001` (Git project: `K A I R O S`); baseline was non-git (`.git` absent); user subsequently authorized `git init -b main`, initial Stage 01 commit, and GitHub public repo push.
- **Worktree/commit status:** Initialized on branch `main`; Stage 01 files staged/committed (`.venv/`, `artifacts/`, `.env`, caches excluded via `.gitignore`). Both pre-existing prompt files (`AVIO_FarmMargin_Backend_Master_Prompt.md`, `AVIO_FarmMargin_Antigravity_Stage_01_Prompt.md`) preserved.
- **P00 status and evidence:** `VERIFIED_LOCAL` (`AG00`, `AG01`, `AG02`). Evidence: `docs/architecture/foundation-inventory.md`, `docs/architecture/source-access-inventory.md`, `.agent/TOOL_REGISTRY.yaml`, `docs/requirements.csv`, `docs/adr/0001`–`0004`, `scripts/doctor.py`, `scripts/check_requirements.py`.
- **P01 status and evidence:** `BLOCKED_EXTERNAL` (gate **NOT** met; static/unit portions complete). `AG03`, `AG05` (unit/property/CI configs), and `AG06` (25 dev skills, `INDEX.md`, `session_checkpoint.py`, simulated recovery drill) are `VERIFIED_LOCAL`. `AG04` static Compose/Dockerfile/DB-guard are verified, while live `db` and `cache` container probes are blocked by `BLK-001` (Docker Desktop engine stopped).
- **P02 limited bootstrap status (NOT COMPLETE):** `NOT_STARTED`. Per Stage 01 §1.1 and §8, `AG07`–`AG09` were **not** started because the mandatory `P01` local infrastructure integration gate (`AG04`) did not pass.
- **Last completed AG task:** `AG10` (final verification, evidence persistence, foundation report, and handoff). Earlier completed tasks: `AG00`, `AG01`, `AG02`, `AG03`, `AG05` (unit/static), `AG06`. `AG04` is `BLOCKED_EXTERNAL`.
- **Exact next task and its master section / requirement IDs:**
  1. **Earliest unmet gate (`P01` / `AG04`):** On a host with Docker Engine running, start isolated test DB/Valkey via `compose.test.yaml`, run `uv run python scripts/doctor.py --profile infra` and `uv run python scripts/task.py test-integration`, verify `postgis` and `vector` extensions + Valkey `PING`, and update `AG04`/`P01` in `docs/requirements.csv` once passing.
  2. **Then earliest `P02` task (`MASTER_SPEC.md` §4.2, §5.2, §14-P02 / `AG07`–`AG09` -> `XC-FINANCE`, `XC-AUTHZ`):** Strict typed config (`FARMMARGIN_MODE=demo|pilot|production` fail-closed), UTC clock, correlation IDs, §5.2 error envelope, minimal FastAPI `create_app()` (`/api/v1/health/live`, `/health/ready`, `/capabilities`), followed by full `P02` (money/units, Alembic + PostGIS/pgvector migrations, OIDC/RBAC/RLS, consent, outbox, uploads).
- **Dependencies and actual locked versions:** Locked in `uv.lock` on Python `3.12.14` (67 packages synced in `.venv`); see `.agent/TOOL_REGISTRY.yaml`. Key locked packages: `fastapi==0.165.2`, `uvicorn==0.55.0`, `pydantic==2.14.4`, `pydantic-settings==2.16.4`, `httpx==0.29.0`, `sqlalchemy==2.1.10`, `psycopg==3.3.9`, `psycopg-binary==3.3.9`, `valkey==6.2.0`, `opentelemetry-api==1.46.1`, `opentelemetry-sdk==1.46.1`, `ruff==0.17.6`, `mypy==2.4.1`, `pytest==9.2.0`, `pytest-asyncio==1.5.0`, `hypothesis==6.170.29`, `pip-audit==2.10.1`, `pyyaml==6.0.4`. Pinned containers (unstarted locally due to `BLK-001`): `postgres:16.16-bookworm@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37` (+ `postgresql-16-postgis-3`, `postgresql-16-pgvector`) and `valkey/valkey:9.2.1-alpine3.24@sha256:89a978dab433c98ba6dfcd06cb94a8adb57ccc465306d35e4e03bd3ce5083b66`.
- **File paths and purpose; key symbols and import paths:**
  - `scripts/doctor.py`: `run_doctor`, `main`, `PROFILES` (`local`, `infra`, `audit`, `ci`)
  - `scripts/check_requirements.py`: `validate_requirements`, `main` (`--mode foundation|release`)
  - `scripts/task.py` & `Makefile`: `cmd_doctor`, `cmd_setup`, `cmd_infra_up`, `cmd_lint`, `cmd_test`, `cmd_test_integration`, `cmd_audit`, `cmd_verify`, `cmd_api`, `PENDING_COMMANDS`
  - `scripts/session_checkpoint.py`: `collect_checkpoint`, `append_evidence_record`, `sha256_file`, `EXPECTED_MASTER_SHA256`
  - `src/farmmargin/__init__.py`: `__version__`
  - `src/farmmargin/infrastructure/db_guard.py`: `UnsafeTestTargetError`, `assert_safe_test_database_url`, `assert_safe_test_valkey_url`
  - `infra/docker/postgres/{Dockerfile,init/01_extensions.sql}`, `compose.yaml`, `compose.test.yaml`, `.env.example`
  - `.agents/skills/INDEX.md` + 25 `.agents/skills/<name>/SKILL.md`
  - `tests/conftest.py`, `tests/unit/test_*.py`, `tests/db/test_infra.py`
- **Actual runnable commands and environment setup:**
  - Windows host lacks GNU `make`; use `uv run python scripts/task.py <target>` (mirrors `Makefile`):
    - `uv run python scripts/task.py doctor` (`exit 0`)
    - `uv run python scripts/task.py setup` (`uv sync --locked`, `exit 0`)
    - `uv run python scripts/task.py lint` (`ruff format --check`, `ruff check`, `mypy src scripts tests`, `exit 0`)
    - `uv run python scripts/task.py test` (`pytest -m "unit or property" --strict-markers`, `exit 0`)
    - `uv run python scripts/check_requirements.py --mode foundation` (`exit 0`)
    - `uv run python scripts/session_checkpoint.py --strict-hash --json` (`exit 0`)
    - `uv run python scripts/task.py test-integration` (`exit 2`, `BLOCKED_EXTERNAL` until Docker daemon runs)
    - `uv run python scripts/task.py audit` (`gitleaks` 0 leaks + `pip-audit` 0 CVEs, `exit 2` because `trivy` binary missing on host)
    - `uv run python scripts/task.py verify` (`exit 1` due to `test-integration` + `audit` blockers; no false green)
- **Actual endpoint paths/status schema:** None implemented (`AG08` skipped because `P01` gate is open).
- **Database/Valkey setup, extension versions and actual probe results:** Compose definitions (`compose.yaml`, `compose.test.yaml`) and Postgres Dockerfile validated statically via `docker compose config --quiet` (`exit 0`). Live container startup, `postgis`/`vector` extension queries, and Valkey `PING` did **not** run (`BLK-001`).
- **Test commands, exits, counts, evidence artifacts:** See `.agent/TEST_EVIDENCE.jsonl` and `artifacts/` (git-ignored) populated by final `AG10` run.
- **CI/audit status:** Local `gitleaks dir` (`0` leaks) and `pip-audit` (`0` vulnerabilities) passed; local `trivy` missing (`exit 2`). `.github/workflows/ci.yml` and `.github/workflows/security.yml` are written but **hosted CI has not executed** (non-git local workspace).
- **Blockers, owner, impact, safe independent work:** See `.agent/BLOCKERS.md` (`BLK-001`..`BLK-006`).
- **Pending ADRs and decisions requiring AVIO approval:** `docs/adr/0001-scope.md`–`0004-data-rights.md`; pilot crop/region/language (AP/paddy/Telugu-first is provisional only), accounting rounding rule, OIDC/privacy/retention policy, AVIO partner API contracts, and external provider credentials (`MASTER_SPEC.md` §15.2).
- **Features and core services not implemented:** All `F01–F11`, all `C01–C10`, all `M01–M11`, `AG07–AG09`, `P02–P14`, Alembic migrations, and all runtime AI/MCP/Rust modules.
- **Minimal reading order for next session:**
  1. `AGENTS.md`
  2. `.agent/STATE.md`
  3. `.agent/HANDOFF.md` (this file)
  4. `.agent/BLOCKERS.md`
  5. `docs/adr/0001-scope.md` and `docs/adr/0002-runtime.md`
  6. `docs/architecture/foundation-report.md`
  7. Verify hash & smoke test: `uv run python scripts/session_checkpoint.py --strict-hash --json` -> resolve `BLK-001` -> run `AG04` probes -> proceed to `docs/MASTER_SPEC.md` §4.2, §5.2, §14-P02.
