# Codex checkpoint: CD-00 / CD-P02-01 / P03 Completion

## 2026-12-09 M09 critical-field scorer

Run `uv run python -m scripts.evaluate_ocr_fields --gold GOLD.jsonl --drafts DRAFTS.jsonl` on pre-confirmation draft exports. The input contract is in `docs/contracts/ocr-field-evaluation.md`. Evaluate each candidate on the same independently annotated holdout and retain failed reads in its denominator. The scorer reports annotated fields by language and document type, including separate field-level results. M09 is in progress. The next evidence needed is an approved redacted holdout, its rights and split provenance, and native-speaker-reviewed annotations. No real-document score has been established.

## 2026-12-09 receipt-to-purchase acceptance (E2E-03)

The isolated PostgreSQL test `test_e2e_03_receipt_confirmation_and_quote_comparison` uploads a synthetic receipt image, supplies deterministic OCR tokens for its stored hash, confirms the critical fields over HTTP, and uses the farmer-confirmed pack and price to record a separately barcode-verified shop offer. The scenario covers missing delivery, a catalog mismatch, different credit terms, and refusal of an action preview when the pesticide has no reviewed label. The next F03/M09 evidence gate requires approved redacted receipts and labels with human field annotations. The synthetic scenario measures workflow behavior only.

## 2026-12-09 backend takeover — receipt and product-label drafts

The backend worktree combines `6bb5c9f` with Claude's saved draft `e8cdf86` in a pending merge. The startup conflict is resolved. Keep the optional engine builder and its one-worker limit together. The new API defaults to Telugu plus English and accepts Hindi or English on first draft creation. Consent, owner isolation, duplicate invoice handling and critical-field confirmation were exercised against isolated PostgreSQL. A confirmation never posts a ledger entry.

Record per-language exact money, unit and identity results before enabling real use. The derived draft and correction records are append-only and consent-filtered. Include their retention and deletion in the pilot review separately from image-byte erasure.

Verification logs: `artifacts/ocr_draft_verify.log` and `artifacts/ocr_draft_identity.log`. Keep the draft worktree until the pending merge is committed.

## 2026-12-08 F11 scheme eligibility engine (`F11-T01..T03` VERIFIED_LOCAL)

- `src/farmmargin/domain/schemes/`: typed rule AST (AND/OR/NOT/EQ/LT/LTE/GT/GTE/IN/RANGE/EXISTS) over the whitelisted `data/reference/schemes/fact_catalog.yaml` (12 facts, en/te/hi labels, sensitive flags); units converted to canonical at parse; no eval/regex; depth/size limits; AST hash computed, never trusted.
- Kleene evaluation with trace; missing/unconfirmed (REPORTED/INFERRED)/stale/future/conflicting/unit-less facts → UNKNOWN with reason; only decisive missing facts are asked, sensitive ones separated.
- Versions: PUBLISHED needs reviewer + review expiry + reviewer boundary truth tables (run at load); overlapping windows rejected; WITHDRAWN / stale review / no version → UNKNOWN; official links https + allowlisted gov domains, no creds/port/redirect params. Cache key = tenant + rule hash + fact hash + exact as-of instant.
- Deterministic en/te/hi rendering preserves numbers and negation. Eligibility carries no money (benefit only via verified F07 receipt).
- No real scheme rules published (needs source-hashed official documents + reviewer). 329 unit/property, 11 integration, lint/mypy/traceability pass.
- **Next:** `F03` purchase firewall P04 slice — catalog and PPQS/CIBRC label rules + delivered-unit-cost comparison (`F03-T01`, `F03-T03`), `src/farmmargin/domain/procurement/`.

## 2026-12-08 F07 basic actual margin (`F07-T01..T03` VERIFIED_LOCAL)

- **Single ledger:** money stays on the F01 event log (`EXPENSE_POSTED`/`SALE_POSTED`), typed by `src/farmmargin/domain/farm/ledger.py` (categories → flows CASH_COST / NONCASH_COST / FINANCING_IN/OUT / RECEIPT; SETTLED vs PENDING; sale deductions; partial refunds via `refund_of`; dedupe on document line and supplier invoice line among active postings). Only REPORTED/VERIFIED actuals post.
- **Margin:** `src/farmmargin/domain/outcomes/margin.py` — `cash_net` (settled only, financing and sanctioned-not-received subsidy excluded) and `economic_net` (adds receivables/payables + policy non-cash costs) under PROVISIONAL policy `fm-accounting-provisional-2026-12`; explicit gaps (SEASON_OPEN, NO_VERIFIED_HARVEST, NO_CROP_SALES, SALE_QUANTITY_MISSING, PARTIAL_SALE, NO_INPUT_COSTS_RECORDED, RECEIVABLES/PAYABLES_OUTSTANDING); per-ha only when the pinned geometry is not under review.
- **Savings:** `savings.py` MEASURED only vs real comparable quote (product, quantity, grade, terms, ≤7 days); MODELED → ESTIMATED; signed; `AttributionBook` one decision per posting. **Drafts:** `drafts.py` OCR draft posts only when every required field is confirmed.
- **Twin changes:** `OUTCOME_VERIFIED` requires VERIFIED quality, one per season (correct to replace), stores `harvested_kg`; reversal blocked while refunds are active; as-of views never count a refund before its original.
- **Verified:** 322 unit/property, 11 integration, lint/mypy/traceability pass. `F07-T04` (prediction vs outcome log) is P05/P09.
- **Next:** `F11` Kleene (3-valued) scheme eligibility evaluator (`src/farmmargin/domain/schemes/`), then `F03` catalog/label rules.

## 2026-12-08 Claude Code takeover — F01 hardened (`F01-T01..T06` VERIFIED_LOCAL, re-reviewed)

Took over from Antigravity's uncommitted P03+P04 tree (verified: lint/mypy clean, 307 → 314 unit/property pass, traceability pass). Independent review of F01 found and fixed:
- **Area accuracy:** spherical (authalic) area over-reported AP fields by ~0.35%; now exact WGS84 ellipsoid geodesic (Karney, `pyproj 3.8`, MIT). GeoJSON float coordinates normalized exactly to `Decimal(repr(x))`.
- **Fail-closed append:** events are validated against current state and dry-run folded before commit; rejected events (`EventRejected`) change nothing. Previously a `SEASON_STARTED` without `region_id` was committed and broke every later snapshot.
- **Ledger:** amounts must be positive (reversal only via `EVENT_CORRECTED`); expense/sale/outcome must reference an existing season; duplicate `season_id`/`event_id` rejected; a correction can't repeat and must target a ledger or observation event.
- **Ordering:** fold by ledger `sequence` (a back-dated correction previously failed to reverse its target); observation winner is order-independent (quality, effective, available, sequence); correcting a winner promotes the next-best.
- **Concurrency/idempotency:** structural edits require `expected_revision`; idempotency hashes all semantic fields, not only payload; ledger append is lock-protected; incremental snapshot is truly incremental (O(1) read) and `rebuild()` is the from-scratch replay.
- **Determinism:** `state_sha256` was process-dependent (a `set` was hashed under random PYTHONHASHSEED); now sorted tuple, proven across 3 seeds.
- **Weather/schedule:** STATION is no longer a field measurement (`FIELD_SENSOR` is); calendar stage is `ESTIMATED_FROM_CALENDAR`, reported stage is `OBSERVED`, a specific variety without reviewed coverage is `UNKNOWN`.
- **Not re-run:** Docker was down, so the v009/v010 DB integration tests (Antigravity reported 11 pass) were not re-verified this session.
- **Owner-gated items unchanged and NOT promoted:** alias candidates `09a91b30…` (0/6 historical probes) and `43ddfdff…` (1/6) fail the owner's own conditions; 31-market candidate `3f071e4f…` and crop profile yield/cost values need real evidence (DES/ANGRAU) before approval.
- **Next:** `F07` basic actual margin (`src/farmmargin/domain/outcomes/`, consumes `OUTCOME_VERIFIED` + ledger), then `F11` Kleene scheme evaluator, then `F03` catalog/label rules.

**2026-12-08 `F01` Living Farm Digital Twin (`F01-T01..T06` VERIFIED_LOCAL):** Implemented `src/farmmargin/domain/farm/` (`geometry.py`, `events.py`, `twin.py`, `schedule.py`) & `tests/unit/test_farm_twin.py`. All 6 `F01-T01..T06` acceptance specs (`Money` integer paise idempotency/reversals, GeoJSON/acre conversion & season geometry pinning, `VERIFIED` soil precedence & incremental==rebuild `state_sha256`, sowing-date schedule derivation & unsupported crop `UNKNOWN`, cloud/weather staleness & tenant isolation, offline sync `RevisionConflict` & consent revocation) verified. Next `P04` tasks: `F07` actual net margin, `F11` Kleene scheme evaluator, `F03` purchase firewall.

**2026-12-08 P04 Started (`CD-P04-01a` VERIFIED_LOCAL):** Implemented `src/farmmargin/domain/agronomy/profiles.py`, `data/reference/agronomy/crop_profiles.yaml` (`REVIEWED`/`DRAFT` FAO-56 calendars with `MISSING` yield/cost awaiting human approval), and `tests/unit/test_crop_profiles.py`. Updated `docs/requirements.csv` (`P04`, `F01-T04` -> `IN_PROGRESS`). Next independent `P04` slices: `F01` digital twin / ledger / events (`F01-T01..T03`), `F07` actual net margin, `F11` Kleene scheme rules, and `F03` purchase firewall (keeping `F04` logistics & historical `P05` backtests gated on P03 owner approvals).

**2026-12-08 Antigravity Takeover Checkpoint:** Continued from Codex's `00:51` checkpoint (`review_flagged_markets.py` / `v010` / `ogd_history.py`), fixed all remaining lint/mypy/Windows `save_review` bugs, verified all 11 alias checks (`09a91b30...` & `43ddfdff...` kept `PENDING`; `55ab917a...` active), built individual 31-market coordinate report (`docs/reviews/IN-AP-31-markets-coordinate-report.md`, candidate hash `3f071e4f253fd45903d7428bf6832e34b916b31d2467a13dc21ed33a9675e568`, `215 VERIFIED + PASS`, `5 CONFLICT/HELD`, `1` `MARKET_EXACT` routing-eligible yard), added 6-state `2014-06-02..2025-12-31` historical coverage aggregator + unit suite (`tests/unit/test_ogd_history.py`), and generated `docs/reviews/IN-AP-historical-backfill-and-leakage-report.md`. Ready for `P04` independent deterministic tasks (`CD-P04-01a`, `F01`, `F07`, `F11`, `F03`) while keeping historical `P05` backtests & route-precise `F04` logistics gated until owner approvals/upstream OGD recovery.

**December 8 historical candidate.** The v2 candidate adds four date-limited Prakasam scopes, resolving one of the six historical examples. Continue evidence collection for the five listed in `docs/reviews/IN-AP-historical-v2.md`. Production uses the approved 729-row table. Unit/property 292 passed, isolated integration 11 passed; lint and traceability passed.

**2026-12-07 historical validation checkpoint.** The P03 completion statement below describes the earlier adapter pass. The P03 requirements row remains IN_PROGRESS. Candidate 09a91b30 fails all six supplied historical lookups. Use `scripts/validate_candidate_aliases.py` to reproduce. The approved baseline is archived and rollback was tested against a temporary path. Continue with the outstanding checklist and evidence-backed historical scopes before historical activation or P04. See the candidate review for limitations in the backfill prototype.

## 2026-12-07 P03 Multi-Source Integration & Verification (Antigravity Session)

- All P03 adapters, domain models, migrations (`009_p03_projections`), analytics ETL (`Polars`/`PyArrow`/`DuckDB`), FAO-56 ET0 engine, read-only source APIs, and live/Docker verifications are complete in `.worktrees/backend` (`feat/farmmargin-backend`).
- **Pending explicit owner approvals before activating:**
  1. Expanded candidate alias table `data/reference/market_aliases/IN-AP.candidate-2014-2025.yaml` (`status: PENDING`, `entries_sha256: 09a91b308fbf1d842dd073e1e67689fbb64ccbcddd451d8945a3bb1e21fd9469`; active `IN-AP.yaml` `55ab917a...` stays untouched until approved).
  2. Review of the `31` non-verified AP markets (`15` UNVERIFIED, `12` CONFLICT, `4` NO_CLAIM, incl. `atmakur-spsr-nellore` and `udayagiri-apmc`) documented in `docs/reviews/IN-AP-market-coordinates-update.md`.
  3. Re-run `uv run python scripts/backfill_ogd_history.py --full-backfill` once `api.data.gov.in` upstream responsiveness recovers (earlier attempts timed out; Agmarknet v1 report endpoint requires CAPTCHA and was intentionally not automated).

## Owner decisions and commits (2026-12-06, Claude Code)

- **Commits:** CD-P03-01 committed as 020b210 and CD-P03-02 as a36eb37. Each tree was verified on its own in a clean worktree.
- **CD-P03-03:** committed separately as WORK IN PROGRESS. The task is **not** complete.
- **Mapping:** the owner approved the IN-AP mapping in principle (2026-12-06) and all targeted checks passed. FINAL approval is still pending for candidate `entries_sha256 55ab917a66ea42a8463556479a8801550b2f30b257166d02a4d5e58354bc93c1`. Approval is bound to that hash, so any edit voids it. Never set APPROVED on the owner's behalf.
- **Data terms:** the owner accepted NASA POWER, SoilGrids (CC BY 4.0), CHIRPS and NOAA GFS for pilot development, subject to AVIO authorization. The record is `data/reference/licences.yaml`, verified quotes only; NOT_FOUND items are listed there.
- **Weather locations:** coordinate-based and dynamic.
  - Primary: farm coordinates or field polygons. Secondary: verified market locations. Fallback: regional proxies, labelled as proxies.
  - Coordinates come from authoritative geospatial sources, with provenance, precision and verification status, under stable location IDs.
  - Requests are deduplicated by provider grid cell, with caching and rate limits.
  - The first scheduled ingestion prioritizes verified market coordinates. Next: build the location registry.
- **Continue autonomously:** follow the blueprint, nationwide and crop-agnostic, with no fabricated data and no bypassed gates.

## CD-P03-02 market adapter checkpoint (2026-12-06, Claude Code)

CD-P03-02 VERIFIED_LOCAL (synthetic only). The new pieces are:
- domain/sources/market.py: role-bound mandi normalization. Prices are converted exactly from INR/quintal to INR/kg in one canonical text form, so formatting changes are not revisions. Prices must be > 0 and satisfy min <= modal <= max.
- Names resolve through scoped reviewed aliases (market within district, district within state, variety/grade within crop).
- A documented closure (SOURCE_CLOSED) is kept distinct from a missing report (NOT_REPORTED). Rows outside the partition date are rejected as OUT_OF_PARTITION.
- Market freshness counts non-closure Indian local days (stale after more than 2).
- infrastructure/providers/ogd.py: OGD adapter. A response that fills the page is refused as possibly truncated, and the API key shape is checked and never echoed.
- data/manifests/ogd_market_prices.yaml: BLOCKED_EXTERNAL; its field list is unverified.
- Revision 008_market_projections: typed fm.market_prices_as_of and fm.market_arrivals_as_of.
- The adapter protocol now binds the normalizer to the partition.

Bug caught by the tests: the price-order check had min/modal/max unpacked in the wrong order. Full verify exit 0: 179 unit/property and 9 integration tests, plus lint, types, traceability and audit. The restore drill (002 to 008) passed. Evidence: artifacts/p03_02_*.log and .agent/tasks/CD-P03-02.md. Live OGD: key works. The variety-wise schema has been verified, and the opt-in live smoke passes (17,336 rows/day, no drift, 0 invalid or conflicting rows). GODL-India was accepted by the owner on 2026-12-06 for the pilot, subject to dataset conditions and company authorization, and attribution is required. Enablement now waits only on the reviewed pilot alias tables, which also need the pilot crop/region confirmed (BLK-005). IN-AP mapping table verified by AI (second pass with G.O.Ms.No.524, relabel evidence and record lineage): 729/729 mappings, 49 corrections, 0 unresolved, 100% of 50,062 rows resolved, 0 held days. See docs/reviews/IN-AP-mapping-verification.md. Approval PENDING (owner). CD-P03-03 IN_PROGRESS: weather domain + NASA POWER adapter done (manifest BLOCKED_EXTERNAL pending terms and point registry); next SoilGrids, DES/OGD statistics, GFS, IMD (access pending). See .agent/tasks/CD-P03-03.md. The OGD multi-year historical backfill is planned in .agent/tasks/CD-P03-05.md (owner request, 2026-12-06), after mapping approval. Committed a36eb37 (CD-P03-03 work: see the top section).

## CD-P03-01 source framework checkpoint (2026-12-06, Claude Code)

P03 started. CD-P03-01 VERIFIED_LOCAL: manifests, typed fetch errors, allowlisted bounded HTTPS fetch, immutable content-addressed raw store, strict CSV parsing, batch gates (schema drift, row quarantine, conflicts, future availability, reject threshold, missing-not-zero), leased runs and atomic point-in-time publication. Revision 007_source_ingestion adds public source tables, an append-only revision trigger, fm.source_records_as_of and the new restricted farmmargin_ingest role. Full verify exit 0: 143 unit/property and 8 integration/DB tests, plus lint, types, traceability and audit. The restore drill (002 to 007) and the identity drill passed. Evidence: artifacts/p03_01_*.log, .agent/tasks/CD-P03-01.md, docs/contracts/source-ingestion.md. No live provider is enabled (BLK-006). P03 and C04 remain IN_PROGRESS. Next: CD-P03-02 market adapters. Not committed.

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
