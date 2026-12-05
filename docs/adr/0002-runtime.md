# ADR-0002: Python Runtime, Tooling & Local Infrastructure Choices

- **Status:** Accepted (Foundation Tooling); Production Deployment Proposed (Pending Review)
- **Date:** 2026-12-05
- **Source:** `docs/MASTER_SPEC.md` §2.1, §3.1, §3.4, §4.2; `AVIO_FarmMargin_Antigravity_Stage_01_Prompt.md` §3, §5, §6

## Context

The master specifies Python 3.11 or 3.12, `uv`, Ruff, one type checker (`mypy` or `Pyright`), PostgreSQL with PostGIS + pgvector, and Valkey. Host inspection found Windows 11 x64, `uv 0.12.5`, both Python `3.11.16` and `3.12.14` installed via `uv`, and no GNU `make` on PATH.

## Decision

1. **Python 3.12 (`>=3.12,<3.13`):** Selected `3.12.14` over `3.11.16` for longer upstream support window while retaining compatibility across FastAPI, Pydantic 2, SQLAlchemy 2, psycopg 3, and future scientific/ML packages (avoiding 3.13 wheel lag).
2. **Type Checker:** Selected `mypy` (over Pyright) for single-type-checker clarity and pure-Python `uv` lockfile reproducibility.
3. **Task Runner:** Provide `scripts/task.py` (cross-platform Python runner via `uv run`) alongside a standard `Makefile` with identical targets (`doctor`, `setup`, `infra-up`, `lint`, `test`, `test-integration`, `audit`, `verify`, `api`) and an explicit pending matrix for deferred commands (`migrate`, `seed-demo`, `worker`, `scheduler`, `eval`, `bench`).
4. **Local DB & Cache:** Use a reviewed `Dockerfile` extending pinned `postgres:16.16-bookworm@sha256:cd0e9518...` with `postgresql-16-postgis-3` and `postgresql-16-pgvector` (no `latest` tag, no SQLite substitute) plus pinned `valkey/valkey:9.2.1-alpine3.24@sha256:89a978da...`.
5. **Rust / Heavy AI Stacks:** Deferred (`rustc 1.99.1` noted as optional host capability; PyO3/Maturin gated on P11 profiling).

## Alternatives Considered

- Using SQLite/SpatiaLite for local DB tests: rejected per master §3.4 and Stage 01 §6.
- Guessing an unverified third-party combined PostGIS+pgvector Docker tag: rejected in favor of pinned Debian Bookworm PostgreSQL + official PGDG apt packages.

## Consequences & Open Approvals

- Local `infra-up` and live DB/Valkey tests depend on a running Docker daemon (`BLK-001`).
- **Pending Review:** Production container base OS/hardening, worker image split for GPU/GDAL/OCR, and Alembic migration role permissions (Codex `P02`).
