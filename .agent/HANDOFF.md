# Codex handoff — Antigravity Stage 01

- **Canonical specification path and SHA-256:** `docs/MASTER_SPEC.md`, `1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932` (222,130 bytes; byte-for-byte identical to `AVIO_FarmMargin_Backend_Master_Prompt.md`; initial session-start baseline at 17:17Z was `CD358FEBFE27E4CC575066C680C46B672F2FCB4B5C88AC41F11F773E48B33A19` / 222,108 bytes before an external +22 byte update at `17:27:05Z` touched both files identically).
- **Repo/backend root and baseline/current revision:** `C:\Users\UPESH CHOWDARY\Desktop\001`; GitHub remote `https://github.com/upeshchowdary/K-A-I-R-O-S.git` on branch `main` (baseline was non-git; root commit `ad2a012a1f53ebf9582aa39358901c2c07f99622`, followed by Stage 01 `AG04`+`AG07`–`AG10` completion commit).
- **Worktree/commit status:** Clean working tree committed and pushed on `main` (`.venv/`, `artifacts/`, `.env`, caches excluded via `.gitignore`). Pre-existing prompts preserved.
- **P00 status and evidence:** `VERIFIED_LOCAL` (`AG00`, `AG01`, `AG02`). Evidence: `docs/architecture/foundation-inventory.md`, `docs/architecture/source-access-inventory.md`, `.agent/TOOL_REGISTRY.yaml`, `docs/requirements.csv`, `docs/adr/0001`–`0004`, `scripts/doctor.py`, `scripts/check_requirements.py`.
- **P01 status and evidence:** `VERIFIED_LOCAL` (`AG03`, `AG04`, `AG05`, `AG06`). Isolated Docker test containers (`PostgreSQL 16.16` + `PostGIS 3.7.0` + `pgvector 0.8.7` and `Valkey 9.2.1`) built, started, and probed cleanly; `59` unit/property/contract tests and `5` real DB/Valkey integration tests pass; all `25` dev skills + simulated recovery drill verified.
- **P02 limited bootstrap status (NOT COMPLETE):** `IN_PROGRESS` (`AG07`–`AG09` bounded non-security bootstrap `VERIFIED_LOCAL`; **P02 as a phase remains INCOMPLETE**). Real OIDC, RBAC, PostgreSQL RLS, consent, canonical money/units, Alembic domain migrations, outbox, Celery jobs, and uploads are NOT implemented.
- **Last completed AG task:** `AG10` (Full verification, live API smoke/failure/recovery check, OpenAPI snapshot, and Codex handoff).
- **Exact next task and its master section / requirement IDs:**
  - **Earliest remaining `P02` task (`docs/MASTER_SPEC.md` §1.3, §5.1–§5.2, §8.12, §14-P02 / `XC-FINANCE`, `XC-AUTHZ`, `C01`, `C02`):** Implement canonical integer-paise/`Decimal` money & unit conversion core (`src/farmmargin/core/money/`, `src/farmmargin/core/units/`) with Hypothesis property tests, then design/implement Alembic migrations (`PostgreSQL 16` + `PostGIS` + `pgvector`), OIDC/RBAC/tenant RLS, consent revocation, durable outbox, and bounded artifact uploads.
- **Dependencies and actual locked versions:** Locked in `uv.lock` on CPython `3.12.14` (67 packages); see `.agent/TOOL_REGISTRY.yaml`. Key locked packages: `fastapi==0.165.2`, `uvicorn==0.55.0`, `pydantic==2.14.4`, `pydantic-settings==2.16.4`, `httpx==0.29.0`, `sqlalchemy==2.1.10`, `psycopg==3.3.9`, `psycopg-binary==3.3.9`, `valkey==6.2.0`, `opentelemetry-api==1.46.1`, `opentelemetry-sdk==1.46.1`, `ruff==0.17.6`, `mypy==2.4.1`, `pytest==9.2.0`, `pytest-asyncio==1.5.0`, `hypothesis==6.170.29`, `pip-audit==2.10.1`, `pyyaml==6.0.4`.
- **File paths and purpose; key symbols and import paths:**
  - `src/farmmargin/core/config/settings.py`: `Settings`, `load_settings`, `redact_url` (fail-closed on `pilot`/`production`)
  - `src/farmmargin/core/clock.py`: `Clock`, `SystemClock`, `FixedClock`, `to_utc`, `local_india_date`
  - `src/farmmargin/core/ids.py`: `new_correlation_id`, `is_valid_correlation_id`, `resolve_correlation_id`
  - `src/farmmargin/core/errors.py`: `ErrorEnvelope`, `ErrorBody`, `FieldErrorDetail`, `AppError`, `build_error_envelope`
  - `src/farmmargin/core/telemetry/logging.py`: `TelemetryContext`, `configure_telemetry`, `emit_structured_event`
  - `src/farmmargin/infrastructure/db_guard.py`: `UnsafeTestTargetError`, `assert_safe_test_database_url`, `assert_safe_test_valkey_url`
  - `src/farmmargin/infrastructure/probes.py`: `DependencyProbe`, `RealDependencyProbe`, `ReadinessReport`, `DependencyCheckResult`
  - `src/farmmargin/api/`: `deps.py`, `errors.py` (`register_exception_handlers`), `middleware.py` (`register_middleware`), `v1/system.py`, `v1/router.py`
  - `src/farmmargin/main.py`: `create_app()`
  - `docs/contracts/openapi.json` & `docs/contracts/README.md`
  - `scripts/{doctor.py,check_requirements.py,task.py,session_checkpoint.py}` and `Makefile`
- **Actual runnable commands and environment setup:**
  - Windows runner (`uv run python scripts/task.py <target>`) / POSIX `Makefile`:
    - `doctor`, `setup`, `infra-up`, `lint`, `test`, `test-integration` (with `FARMMARGIN_TEST_DATABASE_URL` / `FARMMARGIN_TEST_VALKEY_URL` targeting isolated `compose.test.yaml` on `127.0.0.1:15433` & `127.0.0.1:6380`), `audit`, `verify`, `api`.
    - Deferred targets (`migrate`, `seed-demo`, `worker`, `scheduler`, `eval`, `bench`) exit `2` (`NOT_IMPLEMENTED`) until Codex implements them.
- **Actual endpoint paths/status schema:**
  - `GET /api/v1/health/live` → `200` `LivenessResponse` (`status="alive"`, `mode="demo"`, `timestamp`, `trace_id`)
  - `GET /api/v1/health/ready` → `200` (`status="ready"`, `foundation_ready=True`, `product_ready=False`) or `503` (`status="not_ready"`, `foundation_ready=False`, `product_ready=False`)
  - `GET /api/v1/capabilities` → `200` `CapabilitiesResponse` (`foundation_phase="P02_BOOTSTRAP_INCOMPLETE"`, `product_ready=False`, `provisional_scope`, `F01–F11` all `UNAVAILABLE`)
  - Error responses → `ErrorEnvelope` (`{"error": {"code", "message", "retryable", "field_errors", "trace_id"}}`)
- **Database/Valkey setup, extension versions and actual probe results:**
  - Verified against `compose.test.yaml` (`127.0.0.1:15433` / `127.0.0.1:6380`, isolated from host Postgres on `5432`/`5433`):
    - `PostgreSQL 16.16` (Debian `16.16-1.pgdg12+1`), `postgis 3.7.0`, `vector 0.8.7` (`ST_Area` and `<->` verified)
    - `Valkey 9.2.1` (`PING` + `SET`/`GET`/`DEL` verified)
    - Live Uvicorn smoke verified `200` -> `503` (cache stopped, `TIMEOUT` in ~2.0s) -> `200` recovery (cache restarted).
- **Test commands, exits, counts, evidence artifacts:** Recorded in `.agent/TEST_EVIDENCE.jsonl` with SHA-256 hashes pointing to ignored `artifacts/*.log` (`59 passed` unit/property/contract; `5 passed` real DB/Valkey/API integration).
- **CI/audit status:** Local `gitleaks` (`0` leaks) and `pip-audit` (`0` CVEs) passed; local `trivy` missing (`BLK-003`, `audit` exits `2`). Hosted `.github/workflows/ci.yml` & `security.yml` configured (hosted CI run status independent of local verification).
- **Blockers, owner, impact, safe independent work:** See `.agent/BLOCKERS.md` (`BLK-003`, `BLK-005`, `BLK-006` open; `BLK-001` and `BLK-004` resolved).
- **Pending ADRs and decisions requiring AVIO approval:** `docs/adr/0001`–`0004`; pilot crop/region/language (AP/paddy/Telugu-first provisional), accounting rounding rule, OIDC/privacy/retention policy, AVIO partner contracts, external provider keys (`MASTER_SPEC.md` §15.2).
- **Features and core services not implemented:** All `F01–F11`, all `C01–C10`, all `M01–M11`, full `P02` (OIDC/RBAC/RLS/consent/money/units/migrations/outbox/uploads), and `P03–P14`.
- **Minimal reading order for next session:**
  1. `AGENTS.md`
  2. `.agent/STATE.md`
  3. `.agent/HANDOFF.md`
  4. `.agent/BLOCKERS.md`
  5. `docs/adr/0001-scope.md`–`0004-data-rights.md` & `docs/architecture/foundation-report.md`
  6. Verify hash & smoke (`uv run python scripts/session_checkpoint.py --strict-hash --json`) -> proceed to `docs/MASTER_SPEC.md` §1.3, §5.1–§5.2, §8.12, §14-P02.
