---
name: mcp-security
description: Enforce scoped allowlisted MCP schemas, server-side tenant/consent checks, and prompt-injection isolation.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# mcp-security

## Purpose & Activation
Activate when designing, reviewing, or testing MCP servers/tools (`src/farmmargin/mcp/`) or evaluating third-party MCP tools. Do **not** activate for Python package CVE scanning (`dependency-auditing`).

## Required Inputs
- `docs/MASTER_SPEC.md` §7.6, §12.1–§12.2

## Procedure
1. Verify curated allowlist registration only (never arbitrary dynamic third-party MCP discovery).
2. Confirm actor/tenant/consent are resolved server-side, never trusted from caller tool arguments.
3. Keep execution write tools disabled by default; require one-time authenticated approval tokens outside LLM context.
4. Bound response bytes, page sizes, and deadlines (5–15s reads), and treat all tool outputs as untrusted data.
5. Test wrong-tenant access, forged approval, replay, excessive output, and injected text payloads.

## Permitted Development Tools
- Schema validators, static analysis, negative security pytest suite

## Output & Evidence Contract
- Typed MCP tool schemas + adversarial injection/authz test results.

## Invariants
- MCP is never a standalone security boundary (`MASTER_SPEC.md` §7.6).
- No production DB MCP with write access or raw shell/browser tools.

## Abort & Escalation
- Block any MCP tool exposing arbitrary SQL, shell execution, filesystem traversal, or unauthenticated remote HTTP.

## Activation Examples
- **Positive:** Reviewing `farm-state-mcp` or `execution-mcp` tool schemas in `P08`/`P10`.
- **Negative:** Running `pip-audit` or `gitleaks` on `uv.lock` (`dependency-auditing`).
