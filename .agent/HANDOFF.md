# Codex checkpoint: CD-00 / CD-P02-01

## P02 accuracy review

Exact unit conversions preserve representable results at the scale boundary. Authenticated responses request private, no-store caching. The restore drill asserts the actual Alembic head. Local verification passed with 113 unit/property and 7 integration tests. Evidence: artifacts/p02_harden_verify.log, artifacts/p02_harden_identity.log and artifacts/p02_harden_restore.log. Demo scope and next task P03-01 remain current.

## P02 local verification complete

All five P02 tasks passed local verification. The final addition supports encrypted synthetic sale evidence with consent-checked access, revocation and expiry. Full verify passed with 112 unit/property tests, 7 integration tests, lint, traceability and audit. Evidence is in artifacts/p02_exit_verify.log and artifacts/artifact_seed_drill.log. The runnable profile remains demo. Next task is P03-01 ingestion and source provenance.

## Current durable jobs checkpoint

CD-P02-04 VERIFIED_LOCAL for owner-scoped consent-review jobs. Revision 005, job/outbox atomicity, fenced attempts, retry exhaustion, cancellation, ordered SSE resume, audit, worker and hourly scheduler verified. Full verification exit 0: 111 unit/property and 7 integration tests, lint/types/traceability/audit. Two former pending-command cases were replaced by real worker and scheduler drill coverage. See artifacts/durable_jobs_final_drill.log, artifacts/durable_jobs_verify.log and docs/contracts/local-jobs.md. Local demo uses PostgreSQL and authorized single-cycle commands. Next CD-P02-05: bounded artifact storage, evidence access and API foundation completion. P02 remains IN_PROGRESS.

## Current identity checkpoint

CD-P02-03 VERIFIED_LOCAL for the authorized synthetic demo. Signed tokens, current DB membership, farm ownership, purpose/field/version/expiry checks, grant/revoke and audit passed the HTTP-to-PostgreSQL drill. No live provider connected. Full verification passed: 113 unit/property, 7 integration, lint/types/traceability/audit. Evidence: artifacts/identity_final_drill.log and artifacts/identity_final_verify.log. Next CD-P02-04 durable jobs/outbox/audit, including a fresh consent recheck at dispatch. P02 remains IN_PROGRESS.

## Current checkpoint

CD-P02-02 VERIFIED_LOCAL. Populated upgrade, ownership constraints and separate-database restore passed; 112 unit/property and 7 integration tests passed, audit/lint/type/traceability green. Evidence: artifacts/schema_restore_drill.log and artifacts/ownership_verify.log. Next: CD-P02-03 identity, membership, farm authorization and consent. P02 remains IN_PROGRESS.

## 2026-12-06 database checkpoint

CD-P02-02 initial schema implemented locally: Alembic revisions 001 and 002, migrations command, restricted-login transaction helper, role separation, tenant RLS and composite references. Tests exercised fresh upgrade, replay, geodesic area, denied cross-tenant writes, historical table privileges and physical connection reuse after commit/rollback. Final verification: 112 unit/property and 7 DB/integration passed, lint/types/requirements/audit exit 0. See artifacts/schema_verify_final.log and docs/contracts/database-foundation.md. All database changes in tests used the isolated local stack. Rollback of test transactions was exercised; persistent backup restore and a populated prior-revision upgrade drill remain outstanding. Next: finish those CD-P02-02 drills and relationship constraints for farm ownership before CD-P02-03 identity/consent. P02 remains IN_PROGRESS. No commit.

## Current checkpoint

CD-00 audit recovery complete. Trivy 0.77.0 installed via hash-verified WinGet package. DS-0002 resolved by running the PostgreSQL image as postgres. Fresh isolated startup, UID 999, write, PostGIS and pgvector probes passed. Full verify exit 0: 113 unit/property and 5 integration tests, lint, traceability, and audit passed. Evidence: artifacts/codex_verify_nonroot.log. Next: CD-P02-02 database migrations and tenant isolation. BLK-003 is resolved.

## Earlier checkpoint

Read AGENTS.md, STATE.md, BLOCKERS.md, .agent/tasks/CD-00-P02-01.md, ADR-0005 and docs/contracts/common-v1.md. Verify canonical hash with:
`uv run python scripts/session_checkpoint.py --strict-hash --json`.

Antigravity baseline is main/bf53a3d. The sole preexisting untracked file was the Codex assignment. No master/lockfile edits, commits, pushes or external provider calls were made.

Completed local work:
- scripts/task.py now requires both isolated test URLs for test-integration; Docker availability alone previously allowed 4 required skips to look successful.
- core/numeric.py enforces bounded exact decimal inputs independent of ambient arithmetic context.
- core/money/ implements Money, checked add/subtract/reversal, sum_money, line_total_paise, INR formatting and mass-normalized comparison.
- core/units/ implements exact canonical conversions and validates original-to-canonical consistency, dimension and bag-weight evidence.
- core/contracts/ implements EvidenceRef, Uncertainty, preview-only ActionOption, DecisionResult, Result[T], canonical JSON/hash.
- Tests exercise gold numeric slices, Hypothesis invariants, boundary rejection, JSON round trips, stale/missing/future-evidence rejection and schema snapshot.
- ADR-0005 documents numeric bounds, provisional rounding, serialization and remaining application responsibilities.

Final verification: 112 unit/property passed, 5 real integration passed, lint/type and traceability passed. Full verify exit 1: audit exit 2 for missing trivy. The ignored capture helper encountered a Unicode console error after saving evidence; it was corrected without changing application code.

Evidence is appended to TEST_EVIDENCE.jsonl, with individual full logs and SHA-256 under ignored artifacts/codex_*.log. Earlier failure logs remain available. Do not confuse individual script-shell exit with nested command exit; use recorded exit_code.

Test infrastructure:
- Dedicated project farmmargin-codex-1205 created from existing images, no rebuild/pull; DB 15433, cache 6380. It is separate from all other Docker projects.
- Ignored artifacts/codex_with_test_env.py reads only these exact labelled test containers and injects test URLs without printing credentials.
- Re-run: `uv run python artifacts/codex_with_test_env.py uv run python scripts/task.py test-integration`.
- Do not rerun artifacts/codex_infra_check.py against existing project; it deliberately refuses to overwrite.
- Standard portable setup remains compose.test.yaml with securely injected FARMMARGIN_TEST_* values.
- Test services were left running for the next task; no volumes were removed.

Next: resolve missing trivy audit where feasible, then CD-P02-02. Review actual schema sections 5.1/5.2/12/P02 and select compatible Alembic/OIDC dependencies only after upstream/license review. Implement tenant-safe migrations with a separate limited application role and real PostgreSQL RLS tests. Do not jump ahead to agents or fabricated feature endpoints.

Still absent: identity/RBAC/tenant RLS/consent, domain migrations, durable jobs/outbox, uploads, all F01-F11 end-to-end services, model training and agent orchestration. P02 remains open. Local numeric tests do not approve accounting policy or pilot release.
