---
name: dependency-auditing
description: Verify package compatibility, licenses, lockfile pins, and secret/CVE scans before adopting or upgrading dependencies.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# dependency-auditing

## Purpose & Activation
Activate when adding, upgrading, or auditing Python packages, Docker images, model weights, or external skills. Do **not** activate for MCP runtime tool authorization (`mcp-security`).

## Required Inputs
- `pyproject.toml`, `uv.lock`, `.agent/TOOL_REGISTRY.yaml`, container Dockerfiles

## Procedure
1. Check official upstream URL, exact release version/digest, Python 3.12 compatibility, and code/weight/dataset license separately.
2. Lock dependencies via `uv lock` and verify with `uv sync --locked` (never hand-edit `uv.lock`).
3. Run `gitleaks`, `pip-audit`, and `trivy` (or document missing host scanner honestly in `.agent/BLOCKERS.md`).
4. Update `.agent/TOOL_REGISTRY.yaml` with verified version/digest and license status.

## Permitted Development Tools
- `uv`, `pip-audit`, `gitleaks`, `trivy`, PyPI/Docker Hub metadata inspection

## Output & Evidence Contract
- Updated `.agent/TOOL_REGISTRY.yaml` and sanitized scan logs/exits in `.agent/TEST_EVIDENCE.jsonl`.

## Invariants
- Never add unrequested heavyweight stacks prematurely (`STAGE01` §0.2).
- Never use `latest` Docker image tags (`MASTER_SPEC.md` §4.2).

## Abort & Escalation
- Abort installation if license is non-commercial-only for business runtime or critical CVEs lack a reviewed mitigation.

## Activation Examples
- **Positive:** Auditing `fastapi`, `psycopg`, and `valkey` metadata or running `scripts/task.py audit`.
- **Negative:** Auditing MCP tool schemas (`mcp-security`).
