# AGENTS.md — AVIO FarmMargin AI

> Short actionable entry point. Do not duplicate `docs/MASTER_SPEC.md`.

## 1. Authority & Scope Precedence

1. **Product Specification:** `docs/MASTER_SPEC.md` (v1.0, SHA-256: `1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932`) is the authoritative source for architecture, domain invariants, `F01–F11`, `C01–C10`, `M01–M11`, and safety gates. Never silently edit or delete it.
2. **Current Stage Boundary:** Stage 01 (`AVIO_FarmMargin_Antigravity_Stage_01_Prompt.md`) restricts initial foundation work to **P00**, **P01**, and a **bounded non-security-sensitive P02 bootstrap** (strict config, UTC clock, correlation IDs, safe errors, `/api/v1/health/live`, `/health/ready`, `/capabilities`, minimal observability). Codex owns full P02 security/RLS/OIDC/money/migrations and P03–P14.
3. **Provisional Pilot Scope:** Andhra Pradesh / paddy / Telugu-first (with Hindi/English) is provisional only; `FARMMARGIN_MODE=demo` is the only runnable bootstrap mode until real security/pilot gates pass.

## 2. Immutable Operating Rules

- Work one dependency-ordered task at a time; never bypass unmet phase gates.
- No destructive git commands, secret exposure, external writes, paid API calls, or unreviewed third-party scripts/skills.
- Never fake test passes, SQLite spatial substitutes, placeholder feature endpoints, `pass`/`TODO` stubs, or fabricated JSON responses.
- Business rules, accounting (integer paise / `Decimal`), unit conversions (`1 acre = 0.40468564224 ha`, `1 quintal = 100 kg`), consent, and eligibility must be deterministic and typed.
- Never commit `.env` files, farmer PII, receipts, or raw credentials. Keep full logs in `artifacts/` (git-ignored) and append sanitized summaries to `.agent/TEST_EVIDENCE.jsonl`.

## 3. Commands

Use `uv run` consistently. Cross-platform task runner mirrors `Makefile` targets (`uv run python scripts/task.py <target>` on Windows without `make`, or `make <target>` where GNU Make is installed):

- `doctor` — environment/profile check (`uv run python scripts/doctor.py --profile local`)
- `setup` — sync locked dependencies (`uv sync --locked`)
- `infra-up` — start local PostgreSQL/PostGIS/pgvector & Valkey (`docker compose up -d db cache`)
- `lint` — Ruff format check, Ruff lint, and `mypy`
- `test` — deterministic unit/property test suite (`pytest -m "unit or property"`)
- `test-integration` — isolated real DB/cache/app integration checks
- `audit` — `gitleaks` + `pip-audit` + available scanners
- `verify` — lint + unit/property tests + `scripts/check_requirements.py` + applicable integration/audit
- `api` — local FastAPI bootstrap (only after AG08)

## 4. Docs & Context Recovery Sequence

At session start or context reset, load **narrowly in this order**:
1. `AGENTS.md` (this file) and `.agent/STATE.md`
2. `.agent/HANDOFF.md` and `.agent/BLOCKERS.md`
3. Relevant ADR (`docs/adr/`) and feature/architecture doc (`docs/features/`, `docs/architecture/`)
4. Target section of `docs/MASTER_SPEC.md`, `docs/requirements.csv`, and narrow tests

Verify `docs/MASTER_SPEC.md` SHA-256 and git/worktree status before editing. Run `uv run python scripts/session_checkpoint.py` at checkpoints.

## 5. Current Phase Pointer

- **Active Phase:** `P00` / `P01` Foundation (see `.agent/STATE.md` for live task and gate status).
