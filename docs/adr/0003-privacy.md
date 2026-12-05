# ADR-0003: Privacy, Secret Hygiene & Fail-Closed Bootstrap Policy

- **Status:** Accepted (Foundation Safeguards); Production Privacy & Retention Policy Proposed (Pending AVIO/Legal Review)
- **Date:** 2026-12-05
- **Source:** `docs/MASTER_SPEC.md` §0.1, §4.2, §5.2, §12.1; `AVIO_FarmMargin_Antigravity_Stage_01_Prompt.md` §0.2, §9, §10

## Context

FarmMargin AI will eventually process sensitive farmer records, financial ledgers, receipts, voice audio, and field geometries. Stage 01 does not implement OIDC, RBAC, consent management, or PostgreSQL RLS.

## Decision

1. **Fail-Closed Mode Guard:** `FARMMARGIN_MODE` defaults to `demo`. Any bounded `P02` bootstrap application **must refuse startup** in `pilot` or `production` modes until Codex implements OIDC, consent, tenant RLS, and release gates.
2. **Zero Secrets in Repo or Logs:** `.env`, raw credentials, farmer records, and `artifacts/` are git-ignored. `doctor.py`, test evidence, and telemetry redact user paths/secrets and never emit connection strings, headers, raw bodies, or stack traces in API error envelopes.
3. **No Public Feature/Auth Stubs:** No dev login bypass, fake JWT, or mocked tenant IDs.

## Alternatives Considered

- Allowing `pilot` mode with a warning or static dev bearer token: rejected as unsafe per Stage 01 §9 and Master §12.1.

## Consequences & Open Approvals

- Stage 01 runtime is strictly local synthetic `demo` mode only.
- **Pending AVIO/Legal Approval:** Retention schedules, consent purpose taxonomy, deletion/export workflows, encryption key management, and Indian data protection compliance sign-off.
