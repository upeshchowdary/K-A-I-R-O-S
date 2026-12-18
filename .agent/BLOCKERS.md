# Blockers Register

## Current checkpoint

CD-00 audit recovery complete. Trivy 0.77.0 installed via hash-verified WinGet package. DS-0002 resolved by running the PostgreSQL image as postgres. Fresh isolated startup, UID 999, write, PostGIS and pgvector probes passed. Full verify exit 0: 113 unit/property and 5 integration tests, lint, traceability, and audit passed. Evidence: artifacts/codex_verify_nonroot.log. Next: CD-P02-02 database migrations and tenant isolation. BLK-003 is resolved.

## Earlier checkpoint

| Blocker ID | Category | Description | Owner | Impact | Safe Independent Work | Resolution / Next Step | Status |
|---|---|---|---|---|---|---|---|
| `BLK-001` | Local Infra (`P01` Gate) | Docker Desktop was initially stopped; user started Docker Desktop (`29.9.3`) and host ports `5432`/`5433` were used by existing local Postgres, so isolated test stack uses `127.0.0.1:15433` / `127.0.0.1:6380`. | User / Host Operator | Unblocked `AG04`, `P01` exit gate, and bounded `P02` (`AG07`–`AG09`). | Built `farmmargin/postgres16-postgis-pgvector:16.16-bookworm` (`postgis 3.7.0`, `vector 0.8.7`) and `valkey:9.2.1`; verified all DB/Valkey/API integration tests. | Keep `compose.test.yaml` isolated on `15433`/`6380`. | `RESOLVED` |
| `BLK-002` | Host Tooling | GNU `make` is not installed on Windows host (`make : MISSING`). | Local Engineering | Raw `make <target>` commands cannot run directly on Windows PowerShell without GNU Make. | Provided cross-platform Python runner `scripts/task.py` (`uv run python scripts/task.py <target>`) plus `Makefile` with identical target names. | Install GNU Make or use `uv run python scripts/task.py <target>` / WSL2 Ubuntu. | `MITIGATED_WITH_EQUIVALENT` |
| `BLK-003` | Security Scanners | `trivy` is not installed globally on Windows host (`gitleaks 8.30.1` and `pip-audit 2.10.1` ran locally; `pre-commit 4.6.2` present). | Local Engineering / CI | Local `trivy` FS/container vulnerability & SBOM scan cannot execute locally (`task.py audit` exits `2`); hosted GitHub Actions `security.yml` has not run. | Configured `.github/workflows/security.yml` with `gitleaks`, `pip-audit`, and `trivy`; ran `gitleaks` (0 leaks) and `pip-audit` (0 CVEs) locally. | Install `trivy` locally or run `.github/workflows/security.yml` on GitHub Actions. | `OPEN` |
| `BLK-004` | Git Baseline | Workspace was not a git repository at baseline (`.git` absent); user subsequently authorized `git init -b main` for project `K A I R O S`. | User / Repo Admin | Initial baseline had no git history; local repo now initialized on `main`. | Preserved baseline note; created `.gitignore` and `.pre-commit-config.yaml`. | Complete initial commit and GitHub remote setup as requested. | `RESOLVED` |
| `BLK-005` | Product / Pilot Approvals | AVIO-approved pilot crops/regions/languages (AP/paddy/Telugu-first is provisional only), accounting rounding rule, agronomist/legal reviewers, and OIDC/partner policy are unconfirmed. | AVIO / Human Stakeholders | Blocks `P02` full security/auth/tenancy policy, `P03+` ingestion, and `P14` pilot/production release. | Documented open approvals in `docs/adr/0001`–`0004` and `docs/architecture/source-access-inventory.md`. | Confirm `docs/MASTER_SPEC.md` §15.2 checklist items with AVIO stakeholders. | `SCOPE_CONFIRMED` (region/crops, 2026-12-06); languages, rounding, reviewers, OIDC and production approval still `OPEN_EXTERNAL` |
| `BLK-006` | External Providers | No Groq, Gemini, OpenRouter, OGD, IMD, Copernicus, or AVIO API credentials or verified terms exist in workspace. | AVIO / External Providers | Blocks live weather, market, satellite, and remote LLM provider calls. | Documented sources/permissions in `docs/architecture/source-access-inventory.md`; `.env.example` keeps provider vars blank/commented. | Provision credentials securely via ignored `.env` / secret manager in `P03`/`P08`/`P10`. | `OPEN_EXTERNAL` |

## Codex recovery update

- BLK-003 remains open: missing trivy keeps full audit/verify nonzero; no P01 full-gate claim. Pure CD-P02-01 work proceeded under the assignment section 1.3 independent-work exception.
- Prior isolated test containers were no longer running. A new project farmmargin-codex-1205 was created from existing images on 15433/6380; all 5 real integration tests passed. No other project was changed.
- BLK-005 does not prevent synthetic exact primitives: ADR-0005 explicitly keeps half-up provisional. Live policy approval is still required.
- Test-integration false success with missing connection fixtures was fixed; command now returns 2 until both URLs are configured.

- 2026-12-06 (Claude Code, CD-P03-02): the user provided an OGD API key, stored only in the git-ignored `.env`. Read-only schema discovery against api.data.gov.in returned HTTP 502 for both mandi resources, so BLK-006 stays open for OGD until discovery succeeds and the GODL terms are reviewed. See artifacts/p03_02_ogd_discovery.log.
- Update 2026-12-06: the 502s came from the gateway stalling the `python-httpx` User-Agent, not from the key. The key works, the variety-wise schema is verified and the live smoke passes. The remaining OGD gates are GODL terms confirmation and the reviewed alias tables.
- Update 2026-12-06: the project owner accepted GODL-India for the AVIO FarmMargin AI pilot, subject to applicable dataset conditions and company authorization. The OGD terms gate is closed for the pilot. Remaining OGD gate: reviewed alias tables, which depend on BLK-005 pilot scope.
- Update 2026-12-06 (BLK-005 scope confirmed by the project owner):
  - **Pilot scope:** Andhra Pradesh as the initial pilot, not a permanent restriction. All crops and varieties with verified data, all AP districts with data, all verified AP markets/APMCs. Primary market source: OGD AGMARKNET.
  - **Crop-agnostic:** the product must not be restricted to or defined by a single crop.
  - **Mapping review:** generated mapping tables are reviewed by Claude Code (AI review; problems reported to the owner). The owner gives explicit approval before live ingestion is enabled. Mapping approval stays pending until then, and production authorization remains subject to AVIO approval.
