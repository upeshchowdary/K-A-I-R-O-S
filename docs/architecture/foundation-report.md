# Stage 01 Foundation Report (`AG10`)

**Generated:** 2026-12-05T17:58:00Z  
**Scope:** Stage 01 (`P00` access/inventory, `P01` engineering harness, and bounded non-security-sensitive `P02` bootstrap `AG07`–`AG09`)  
**Outcome:** `P00` (`AG00`–`AG02`) `VERIFIED_LOCAL`; `P01` (`AG03`–`AG06`) `VERIFIED_LOCAL`; bounded `P02` bootstrap (`AG07`–`AG09`) `VERIFIED_LOCAL`; **full `P02` remains `IN_PROGRESS` (Codex owns OIDC, RLS, consent, money/units, Alembic domain migrations, outbox, uploads).**

## 1. Scope & Honesty Summary

- **Verified Locally (`P00` + `P01`):**
  - Canonical specification copy ([docs/MASTER_SPEC.md](../MASTER_SPEC.md), SHA-256 `1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932`)
  - Environment & access inventory (`scripts/doctor.py`, `.agent/TOOL_REGISTRY.yaml`, `docs/architecture/source-access-inventory.md`, `docs/architecture/foundation-inventory.md`)
  - Governance & traceability (`AGENTS.md`, `README.md`, `docs/adr/0001`–`0004`, `docs/features/F01.md`–`F11.md`, `docs/requirements.csv`, `scripts/check_requirements.py`)
  - Python 3.12 reproducible harness (`pyproject.toml`, `uv.lock`, `Makefile`, `scripts/task.py`, `.gitignore`, `.pre-commit-config.yaml`, `.gitleaks.toml`)
  - Isolated PostgreSQL `16.16` + `PostGIS 3.7.0` + `pgvector 0.8.7` and `Valkey 9.2.1` (`compose.yaml`, `compose.test.yaml`, `infra/docker/postgres/Dockerfile`, `src/farmmargin/infrastructure/db_guard.py`, `tests/db/test_infra.py`)
  - Test & CI foundation (`.github/workflows/ci.yml`, `.github/workflows/security.yml`, `tests/conftest.py`, `tests/unit/`, `tests/integration/`)
  - 25 master development skills + collision index + context recovery harness (`.agents/skills/INDEX.md`, `.agents/skills/<name>/SKILL.md`, `scripts/session_checkpoint.py`, `docs/architecture/context-recovery-drill.md`)
- **Verified Locally (`P02` Bounded Bootstrap `AG07`–`AG09` ONLY):**
  - Strict typed `Settings` (`FARMMARGIN_MODE=demo` only; fail-closed on `pilot`/`production`), UTC-aware clock + `Asia/Kolkata` calendar helper, safe correlation IDs, §5.2 `ErrorEnvelope` (`src/farmmargin/core/`)
  - Minimal FastAPI `create_app()` with lifespan probes (`GET /api/v1/health/live`, `GET /api/v1/health/ready`, `GET /api/v1/capabilities`) and OpenAPI snapshot (`docs/contracts/openapi.json`)
  - Sanitized JSON logging and local OpenTelemetry tracer plumbing (`src/farmmargin/core/telemetry/logging.py`), verified live with `uvicorn` against real PostgreSQL/Valkey including `200 -> 503 -> 200` failure/recovery.
- **Explicitly NOT Implemented (Reserved for Codex):**
  - Full `P02` (OIDC, RBAC, PostgreSQL RLS, consent, canonical money/units, Alembic domain migrations, repositories, outbox, Celery jobs, uploads, audit), `P03`–`P14`, `F01–F11`, `C01–C10`, `M01–M11`, RAG/LangGraph/MCP/Rust, and live external provider calls.

## 2. Environment & Dependency Choices

- **Host:** Windows 11 AMD64, 32 logical CPUs, 15.7 GB RAM, ~126.6 GB free disk, NVIDIA RTX 4070 Laptop GPU (`8188 MiB`).
- **Python & Tooling:** CPython `3.12.14`, `uv 0.12.5`, `Ruff 0.17.6`, `mypy 2.4.1` (`strict = true`), `pytest 9.2.0`, `Hypothesis 6.170.29`. Host lacks GNU `make`; `scripts/task.py` mirrors `Makefile`.
- **Containers:** Pinned `postgres` tag `16.16-bookworm` + PGDG `postgresql-16-postgis-3` (`3.7.0`) + `postgresql-16-pgvector` (`0.8.7`) and `valkey/valkey` tag `9.2.1-alpine3.24` (`9.2.1`). Test stack uses `127.0.0.1:15433` and `127.0.0.1:6380` to avoid existing host Postgres on `5432`/`5433`.

## 3. Remaining Gates & Caveats

1. **`BLK-003` (`trivy`):** `gitleaks` (`0` leaks) and `pip-audit` (`0` CVEs) pass locally; `trivy` binary is absent on Windows (`task.py audit` exits `2`), and hosted GitHub Actions `security.yml` runs independently in CI.
2. **`BLK-005` / `BLK-006` (AVIO / External):** Andhra Pradesh / paddy / Telugu-first remains provisional; AVIO pilot approvals, accounting rounding sign-off, OIDC/privacy policies, and external provider credentials remain unverified.
