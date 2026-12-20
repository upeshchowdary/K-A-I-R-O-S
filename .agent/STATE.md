# Agent State

## 2026-12-20 CDSE public catalogue search and regional map refresh

- Committed the uncommitted 12-12 work: CDSE STAC moved to `stac.dataspace.copernicus.eu/v1`, client credentials optional (both or neither), `clear_pixel_fraction` left null (scene cloud is not field cloud), `scripts/refresh_regional_map_weather.py` feeds the frontend's `public/regional` snapshots.
- Gates: ruff, mypy, traceability, 1942 unit passed; 108 DB tests skipped (Docker down; no DB change).
- Open: the script reads roads from OSM's editing API (`api.openstreetmap.org/api/0.6/map`) outside the manifest/egress pattern; move to Overpass or a local extract before scheduling it.
- **P08 state lives on `feat/farmmargin-p08`** (not merged: its readiness report says decide the `.gitleaksignore` and `observations` consent first). The 2026-12-10 'Next' list below is already done there.

## 2026-12-10 Production skills: signed-approval system, remediation, runtime gate (NOTHING APPROVED)

- Owner decisions applied (A: tool-budget, field-weather; B: 13; C hold: aggregate-rfq, regional-balance, localize-response). No approval record, reviewer key or activation exists; agents must never run `keygen`/`sign` or write `.agents/skill-approvals/`.
- `intelligence/skill_trust.py` + `scripts/skill_approval.py`: Ed25519 human-signed records bound to normalised content, tool specs, mapped test sources (decorators included), map entry, listed data files, required skills and passing evidence. `skill_runtime.py`: deny-all gate, verified once; approval / activation / readiness separate. Residual risk: `.agents/skill-reviewers.yaml` is a trust anchor needing owner review.
- `.agents/skill-invariants.yaml`: 171 invariants, 160 mapped to tests (all pass), 11 blocked (10 safety-critical: RI-11, CM-11, VI-10, AR-07/08/09, RB-06/07, LR-05, CSC-08). consent-scope is required by every specialist, so nothing can activate until a privacy contact exists.
- Domain: `procurement/regulated_price.py` (no prices committed), `outcomes/cost_coverage.py`, F04 MSP procurement + deductions + payment delay (fixed reason-overwrite bug), tenancy facts in fact catalog (en labels only), `domain/referrals.py` (no contacts), `localization_parity.py` (te/hi blocked), `harvest_pressure.input_readiness`.
- Orchestrator: `Env.skills` deny-all; gates on A00 classification, specialists, EXPLAIN, A11 proposals, non-en A14. Behaviour change: ambiguous turns CLARIFY with SKILL_NOT_ACTIVE.
- Reports: `docs/reviews/production-skills-review-v2-2026-12-10.md` (fingerprints, sheet), `docs/reviews/skill-traceability-2026-12-10.md`. Gates: lint+mypy clean (420 files), 1850 unit passed; DB suite not re-run (no DB change). `sign` re-runs mapped tests itself; shipped-data tests assert invariants, not today's emptiness. Sign order: tool-budget, final consent-scope, evidence-validation, then the rest.
- **Next:** wire cost coverage into get_margin (CM-11) and price checks into check_purchase/compare_quotes (VI-10); emergency message (RI-11); production start-up calls `load_skill_gate`; owner: privacy contact, keygen, signing.

## 2026-12-10 F08 source: DES web APY report (`CD-F08-SRC-02` IN_PROGRESS, nothing approved)

- New source `des_apy_web` (data.desagri.gov.in): AP district APY 2015-16..2022-23, all crops; 2023-24+ not on the public site (UPAg API needs an owner account). Rights UNKNOWN ("All rights reserved" footer): raw data only in git-ignored `artifacts/des_apy_web/`.
- TLS: the site sends leaf <- YR2 only and certifi lacks Root YR; `providers/http.tls_context_with` adds the fingerprint-pinned Let's Encrypt cross-sign `data/trust/letsencrypt-root-yr-by-x1.pem` (still verifies to ISRG Root X1). Manifest schema now allows `text/html`.
- Cross-check vs the data.gov.in channel (2013-14/2014-15): 1340 match, 17 differ (mostly coconut), 105 OGD-only and 73 web-only keys (same crop under different season labels: never mix channels in one baseline); no independent check from 2015-16; OGD `crop_year` is the START year of the agri year. TLS context clears PARTIAL_CHAIN (3.13 default). Mapping rows carry the version's LGD code (region hash 2ab1071a...7790).
- Mapping candidate (`scripts/build_des_web_mappings.py`, PENDING): AdminHistory eras 2014 / 2022 (26 districts) / 2025-12-31 (28 districts); 2021-22 and 2025-26 straddle and are quarantined; Annamayya 2021-22 = pre-existence. No crosswalk exists, so nothing is split or summed. Current-era districts have 0 clean seasons (need 3); no arrival-quantity source; price history starts 2025-12-06. Report: `docs/reviews/F08-source-and-mapping-approval.md`.
- F08 evaluator `domain/market/oversupply_evaluation.py` + `scripts/evaluate_f08_backtest.py` (`CD-F08-EVAL-01`): baselines, backtest, abstaining classifier capped LOW by ARRIVALS_UNAVAILABLE. Real run 0/4394 cells until the 2015-07..2022-06 OGD price backfill (artifacts/ogd_history, ~4 h, data.gov.in flaky) and crop alias approval land. OGD prices carry no arrival quantity; Agmarknet arrivals report is CAPTCHA-gated (never bypass); UPAg `/agmarknet/trade` may have arrivals (needs owner account).
- Open: `build_des_web_mappings.py` should reuse `des_apy_web.parse_report`; `certifi` is imported directly but only a transitive dependency (add to pyproject on the next dependency review).

## 2026-12-10 F08 first real DES pull (`CD-P09-02` data step); table PENDING owner approval

- Pulled `des_crop_statistics` (data.gov.in resource 35be999b-..., "District-wise, season-wise crop production statistics from 1997", last updated 2021-07-13) with the real adapter: 9,628 AP rows, sha256 d2016447..., in git-ignored `artifacts/des/2026-12-10/` (raw.json, rows.jsonl, quality.json, rejections.jsonl, quarantine.jsonl, crop_aliases.pending.yaml). New `scripts/pull_des_crop_stats.py` (5000-row pages = 2 requests, within 10 rpm; key read from `.env` only).
- **Network note:** data.gov.in stalls requests with httpx's default User-Agent (read timeout); `build_client` sets `farmmargin-ingest/0.1`, which works. Earlier 502/timeouts were therefore probably real outages, not this.
- Batch gate PUBLISHABLE (0 rejections/duplicates/conflicts) but **not written to the DB**: Coconut is in nuts (median "yield" ~10,000 t/ha), Cotton(lint)/Mesta in bales, and Cucumber/Bottle Gourd/Other Vegetables (all rows) + Cabbage (19/80) report production 0 with positive area (missing coded as zero). 67 rows have no production; 56 low-yield outliers are mostly drought years.
- API sends bare `crop_year` (1997). Decided `crop_year_convention: start_year` in the DES config (evidence: statewide Kharif yield crashes at "2002" and "2009" = 2002/2009 monsoon failures). New `source_crop_year()` rewrites only under that reviewed convention (None = fail-closed). Fixed `crop_year_window` century bug ("1999-00" was rejected). `build_des_mappings.py` now applies MIXED_GRANULARITY (was never called) and writes per-row quarantine with `--quarantine`.
- Result: 8,927 BEFORE_FIRST_ERA (1997-2013), 39 MIXED_GRANULARITY (Rice 2014-15, all 13 districts: Kharif+Rabi+Whole Year), **662 usable rows, all 2014-15**, 243 of them on MAPPED crops. Candidate table: 15 MAPPED, 54 REVIEW (47 no exact catalog name, 7 basis hazards). All 13 DES district labels resolve to `@2014` versions.
- **F08 conclusion:** this resource ends at 2014-15, so it cannot drive current-season oversupply; at best a historical district baseline. Need a current area/production source before the endpoint is worth building.
- Gates: lint+mypy clean, 1718 unit passed.

## 2026-12-10 P08 batch 2: durable approval ledger, preference API, turn orchestrator

- `CD-P08-06b` v027 `fm.approval_consumed` + `infrastructure/nonce_ledger.py` (`DbNonceLedger`): single use across workers, fail closed. `ActorRole` now lives in `intelligence/roles.py` (graph/preferences re-exports it). Open: approval endpoint, key service, purge scheduler. When the endpoint is built, the nonce consume and the action it authorizes MUST commit in one transaction (consume runs uncommitted in the caller's transaction, so separate commits would let a rolled-back nonce be replayed).
- `CD-P08-03f` v028 + `api/v1/preferences.py`: opt-in `personalization` consent (field `preferences`, added to identity SCOPES/Purpose/FieldName); revoke stops writes and hides prefs from context at once, no deletion; DB-clock retention purge (tombstone first). Open: purge scheduler, reviewers unsupported, revoke-vs-write race untested. OpenAPI snapshot and pinned path list updated.
- `CD-P08-04b` `graph/orchestrator.py`: framework-free A00-A15 runner; A00, A01, A11, A14, A15 and explain are real, the rest are ports with refusing defaults. Open: handlers, durable journal, number words in prose, native-speaker templates.
- Gates: lint+mypy clean, 1710 unit, 68 DB/integration, identity drill ok.

## 2026-12-10 P08 batch: preference store, shared health, approval token, retrieval core, 18 skills

- `CD-P08-03f` preference persistence v026 (`infrastructure/preference_store.py`): append-only typed tables, advisory lock per farm, tombstones on erase. Open: API, consent wiring, retention purge.
- `CD-P08-02c` `providers/health_store.py`: kill switch + breaker shared via Valkey (fail closed). Slots still per process.
- `CD-P08-06b` `mcp/approval.py`: HMAC approval token verifier + single-use nonce protocol. Open: approval endpoint, DB nonce ledger, key service, facade handler wiring.
- `CD-P08-07a` `context/retrieval.py`: pure hybrid-retrieval core. Open: pgvector/FTS tables, embeddings, current-version catalog.
- `CD-P08-05a` 18 production skills + `intelligence/skills.py` validator (reviewer pending-human-review).
- Removed legacy `choose_provider`/`Provider`; F09 uses `answer_turn`.
- Gateway behaviour change: a success during an active cooldown no longer closes the breaker; `open_until` never moves earlier.
- `mcp/approval.py` imports `ActorRole` from `graph/preferences.py`; move to a neutral module later.
- Gates: lint+mypy clean, 1558 unit passed, 51 DB passed, identity drill ok.

## 2026-12-10 P08 preferences core and checkpoint store (`CD-P08-03d`, `CD-P08-03e` IN_PROGRESS)

- `graph/preferences.py`: closed registry of 7 typed keys (no free text), PROPOSED -> CONFIRMED (authorized farmer/reviewer, never the model) -> REVOKED event fold, retention 365 d (90 d observed), consent gate, erase tombstones. Store later: append-only, `check_append` in the insert transaction, keep tombstone ids.
- `infrastructure/checkpoint_store.py` + migration `v025`: AES-256-GCM (key ring from caller, `cryptography` via pyjwt[crypto]), head table for replay/stale protection, newest-row-only load, 24 h expiry, purge/erase. `save` needs state tenant == str(tenant uuid) and refuses checkpoints >5 min ahead of DB clock.
- **Still open:** wire store + preferences into LangGraph nodes, preferences table/API, retention scheduler, key service.
- DES retried again (api.data.gov.in timed out); F08 mapping still unapproved.

## 2026-12-10 P08 transport, shared budgets, F09 bridge (`CD-P08-02b`, `CD-P08-03c` IN_PROGRESS)

- `providers/transport_http.py`: OpenAI-compatible transport (Ollama/llama.cpp); LOCAL entries only on literal loopback/private IPs; missing usage = TRANSIENT (never invented); no retries of its own.
- `providers/counters.py`: `CounterStore` (in-memory default, Valkey Lua atomic multi-scope reserve, hashed keys, 25 h TTL, fail-closed `BUDGET_UNAVAILABLE`). Gateway takes `counters=`; slots, kill switch and breaker stay per process.
- `graph/routing.py`: `turn_request`/`turn_result`/`answer_turn` over the gateway (PII >= PERSONAL, unlabeled = RESTRICTED); `choose_provider` is legacy. `graph/usage.py`: `record_usage(state, outcome, seq)` (calls always, tokens only if reported, `USAGE_UNKNOWN`; replay guarded by never-decreasing `usage_seq`, which survives a refresh).
- **Still open:** reviewed real model entries + benchmark, LangGraph nodes, Postgres checkpointer, shared breaker/kill switch if workers > 1.

## 2026-12-10 P08 typed agent state and checkpoints (`CD-P08-03b` IN_PROGRESS)

- `intelligence/graph/state.py`: `AgentState` (ids, canonical-JSON facts, counters only), declared-field reducer, fact conflicts escalate, approval lifecycle (service-only), HMAC-signed tenant-scoped `Checkpoint`, `resume` revalidates and drops stale facts/evidence/approval.
- Facts are canonical JSON so equality means same value; a conflict keeps the old value and sets `FACT_CONFLICT` until a trusted `resolve_conflict`.
- **Still open:** LangGraph graph wiring (A00-A15 nodes), Postgres checkpointer (encrypted retention, key from secret store, `seq` ordering and replay of an older checkpoint), durable preferences with revocation, provider usage reconciliation into `calls_used/tokens_used`.

## 2026-12-10 P08 provider policy and gateway (`CD-P08-02a` IN_PROGRESS)

- `intelligence/providers/policy.py`: reviewed allowlist (fails at startup on unknown/paid cost, missing review/terms, PERSONAL/RESTRICTED remote, INTERNAL remote without approval), `classify` (highest wins, unknown = RESTRICTED), eligibility by data class, capability, locale, context.
- `intelligence/providers/gateway.py`: Indian-day tenant/global/model budgets with reserve and reconcile, concurrency cap, per-provider breaker with one half-open probe, 429 honoured without retry, one safe retry for reads, max 3 calls, request deadline, kill switch, audit with codes only. Outcome is OK, UNAVAILABLE or DETERMINISTIC_ONLY.
- **Shipped allowlist is empty on purpose:** real entries need a reviewed exact model id, terms and a tested locale. Tests use SYNTHETIC entries. Until reviewed entries exist every request is DETERMINISTIC_ONLY.
- **Still open:** LiteLLM transport adapter (maps its errors to `ErrKind`), shared counter store (Valkey) so budgets are exact across workers, real reviewed entries, local Ollama/llama.cpp benchmark, F09 use of this gateway instead of `routing.choose_provider`.

## 2026-12-10 P08 MCP facade contract (`CD-P08-06a` IN_PROGRESS)

- `intelligence/mcp/registry.py`: 41 typed tools over the 15 spec namespaces; no caller-supplied tenant/actor/approval/trace argument; write tools hidden from models.
- `intelligence/mcp/facade.py`: fail-closed dispatcher (same NOT_FOUND for unknown/forbidden/unimplemented, exact arg typing, tenant/freshness/size/JSON checks on results, sanitized errors, UNTRUSTED_TEXT labelling, call guard for model callers). Tools with no real handler are never listed, so there is no placeholder endpoint.
- **Still open:** MCP SDK transport with pinned protocol revision, real handlers (each needs its service), auth/approval-token verification for execute, deadline-bound job tools, injection/forged-approval/replay/quota tests.
- DES retried once more: no response; mapping still unapproved.

## 2026-12-10 F05 persistence/API deliberately NOT started; branch re-verified

- DES retry: connect timeout this time (was 502 earlier); still no pull, F08 mapping unapproved.
- **Decision: do not build F05 intents/groups storage or endpoints yet.** (1) `fm.farms` has no district or location attribute, so there is no honest coarse cluster key for matching; (2) no real supplier offers or RFQ adapter exist (P10 partner approval), so allocation-preview and rfq-previews would be always-empty placeholders, which AGENTS.md forbids; (3) groups span tenants while all storage is tenant-RLS, and a cross-tenant aggregate path (SECURITY DEFINER, k>=5, active consent only) needs legal review per the F05 release blocker. Building storage first would only add dead surface.
- **What would unblock it:** a farm district/location attribute (own feature, farmer-declared then verified), a `collective_purchase` consent purpose with a `purchase_intent` field, a product catalog id on intents, and a real offer source. Then: migration v025 (tenant-RLS intents + withdrawal events + k-floored aggregate function), store, endpoints, DB tests.
- Re-verified at HEAD: lint, mypy, 768 unit tests, check_requirements, 19 DB/integration tests, identity drill all pass.

## 2026-12-10 Review fixes to F05/F06/F09/P08 cores (advisor review)

- Fixed fail-open and overclaim defects found on review, each with a regression test: A15 policy now passes only on the exact value `PASS` and core checks cannot be waived; F06 promotion needs both roles and two different reviewers, and no causal claim without assessed balance or declared confounders; F09 parses `1,500` / `1,50,000` / `2.5` exactly and never falls through to a later number, parity compares every number and unit; token estimate bounded by utf-8 bytes; F05 has one `dispatch_blockers` gate over the CURRENT offer and intents.
- P08 rows renamed `CD-P08-03a` / `CD-P08-04a` and marked IN_PROGRESS (they cover only the ContextBuilder core and A15 policy/call guard).
- Evidence corrections appended for CD-P09-01/02 (their tests lacked the unit marker, so the standard gate had not run them). Standard gate now: 768 passed, 1 skipped.
- **Next:** F05 persistence + API from migration v025.

## 2026-12-10 P08 context builder + A15 policy + call guard (`CD-P08-03` VERIFIED_LOCAL)

- `intelligence/context/builder.py`: protected facts byte-for-byte and never trimmed (over budget = abstain); cross-tenant/farm and stale-snapshot facts refused; revoked-consent facts dropped; same-key conflicts and missing required keys reported, never guessed; conservative token estimate; tools filtered by actor scope and model; evidence ranked, duplicates dropped, omissions listed; cache key over every scope dimension; no semantic cache for financial/action/agronomy.
- `intelligence/graph/policy.py`: A15 is fail-closed (missing/UNKNOWN = REVIEW, FAIL = DENY, writes need human review + approval; embedded instructions recorded, not obeyed); call guard (no repeated tool+args, 4-call cap, writes never retried); typed intents route to services with no LLM.
- **Still open for P08:** LangGraph state/checkpoint/resume, MCP facade + registry (§7.6), hybrid retrieval over reviewed evidence (pgvector/FTS not set up), provider budgets/LiteLLM allowlist, the 18 skills, A00-A15 node wiring. P08 is NOT complete.
- **Next:** persistence + API for F05/F06/F09 (migrations from v025) or the MCP facade contract.

## 2026-12-10 F09 conversation safeguards built (`CD-P09-05` VERIFIED_LOCAL)

- `intelligence/graph/understanding.py` + `routing.py` (pure, 22 tests, SYNTHETIC): a transcript never commits; ASR alternatives that disagree or sit on fifteen/fifty-style pairs force confirmation; bag/sack never becomes kg; negation and done-vs-planned read from markers (UNKNOWN is not done); translation parity on number, unit, polarity; farm scope limited to the caller's tenant (other tenant's farm looks like missing; same-name farms are asked about); image routing by intent/shape with embedded instructions flagged and ignored; provider choice needs approval + quota + PII clearance else DETERMINISTIC_ONLY; offline drafts sync once and external actions need online + live approval.
- A test caught a real bug (a `\w` tokenizer split Telugu/Hindi words at combining marks); fixed.
- **Still open for F09:** native-speaker review of the Hindi/Telugu number lexicon (read-back only until then), ASR/VAD/TTS/translation integration, typed ledger fast path wiring (F09-T01 total paddy expenses), SSE, conversation/consent tables and endpoints, gold evaluation suite.
- **Next:** P08 (context builder, MCP facade), then persistence + APIs for F05/F06/F09 (migrations from v025).

## 2026-12-10 F06 causal estimate core built (`CD-P09-04` VERIFIED_LOCAL)

- `domain/causal/estimate.py` (pure, 10 tests, SYNTHETIC data with known truth): post-treatment covariates invalidate the design; withdrawn-consent and other-crop/region rows dropped and counted; <5 farms in an arm = SUPPRESSED with no numbers; <30 = INSUFFICIENT_EVIDENCE (labelled confounded raw difference only); no overlap = NO_OVERLAP; else ATT by exact stratification, farm-clustered bootstrap CI (fixed seed), SMD, ESS, dropped-treated share. Causal claim only if all declared confounders measured, |SMD|<0.1, interval present, little non-overlap; promotion needs an agronomist AND a statistician, and expires.
- **Still open for F06:** typed evidence graph storage and ingestion, DoWhy refuters / sensitivity to unmeasured confounding / multiple-testing control, query-differencing limits and stable cohorts, runtime applicability matching, E2E-07, endpoints.
- **Next:** F09 voice/chat core, then P08; F05/F06 persistence + API.

## 2026-12-10 F05 collective purchase core built (`CD-P09-03` VERIFIED_LOCAL); DES still 502

- Retried the DES pull once: still an empty 502, so no alias table; F08 stays blocked as in the entry below.
- Built `domain/collective/allocation.py` and `negotiation.py` (pure domain, 17 tests): one authorized offer per group; eligibility = opted in, not withdrawn, unexpired, same product, whole packs, window overlap; the group also needs ONE common delivery date; exact subset search (<=16 members, else TOO_LARGE) maximising units served then lowest invoice with every member's own cap enforced; integer paise with largest-remainder split of tax and shared delivery so shares equal the invoice; approvals bind to a revision hash + actor + expiry; supplier view = offer id and total units only; counteroffer drafts are real-offer, price-reducing, floor- and round-bounded, never binding; callbacks applied once per event id.
- **Found and fixed a gate gap:** four unit test files lacked `pytestmark = pytest.mark.unit`, so `task.py test` silently skipped them (the F08 pressure and mapping tests among them). All are marked now; the gate runs 713 tests.
- **Still open for F05:** consent storage and group tables (migration v025+), intent/withdraw/group/RFQ-preview/allocation-preview endpoints, RFQ send via F10 (needs partner approval), CP-SAT for groups over 16 (ortools not installed; adding it is a dependency decision), E2E-06.
- **Next:** F05 persistence + API, then F06, F09, P08.

## 2026-12-10 F08 mapping decided and built (`CD-P09-02` VERIFIED_LOCAL); API still blocked

- **Owner delegated the mapping decision ("do what's best") on 2026-12-10.** Decided: region = district *version* `id@era` from `AdminHistory`; no second mapping format; crop aliases reuse `AliasTable` with `source_id: des_crop_statistics`.
- Built `domain/market/stats_mapping.py`: crop year = 1 Jul-30 Jun and must sit inside ONE era (pre-2014 undivided state, 2021-22 and 2025-26 quarantined; 2014-15 resolves); fixed season vocabulary, WHOLE_YEAR mixed with seasonal rows quarantined (no double count); rice/paddy, cotton, coconut, groundnut, jute/mesta, areca/cashew never auto-MAP (the normalizer's blanket "tonnes" is wrong for them); candidate crop aliases only on exact unambiguous catalog name.
- `scripts/build_des_mappings.py` turns a real pull (JSONL under git-ignored `artifacts/`) into a PENDING table plus quarantine counts. **No table is committed or approved**: `api.data.gov.in` returned 502 on 3 attempts today, so no real DES vocabulary was observed, and an approval needs observed rows with counts like the IN-AP market table.
- **Real remaining F08 blockers:** (1) first successful DES pull, then run the script and approve by hash; (2) no current-season area/production source, and DES is published with a lag (check max `crop_year` on the first pull; last-season persistence may be years stale); (3) arrival share, crop-calendar fractions and thresholds still need data. The endpoint stays unbuilt.
- **Next:** P08 (RAG/context/MCP), F05, F06, F09 (migrations from v025).

## 2026-12-10 F08 API/data layer — BLOCKED on a reviewed region/crop mapping (no code change)

- `GET /regions/{id}/oversupply` is deliberately not built: it would return INSUFFICIENT_EVIDENCE for every request (a placeholder endpoint, forbidden by AGENTS.md).
- Sourced already: `fm.regional_crop_stats_as_of` (v009: free-text state/district/crop, area_ha, production_tonnes, yield_t_ha) and `fm.market_arrivals_as_of` (v008, REPORTED arrival_kg). Reference kinds in v012 are only CATALOG_PRODUCT and LABEL_RULE.
- **Missing, needs owner approval:** a reviewed mapping from source state/district/crop text to a region id and `crop_id` (no name-matching fallback: renamed/split districts, transliterations would mis-join), a district boundary-era check (v010 `effective_district_boundary_era`; seasons from another era must not count toward `MIN_REFERENCE_SEASONS`), crop-calendar harvest fractions, arrival share, reviewed pressure thresholds.
- Readers to write once the mapping exists: stats reader (t->kg, NULL stays None, filter product_class/spatial_support), reference-arrival reader (REPORTED only, count fully supported seasons, any unreported market-day = season unsupported). Last season's production must be typed as a persistence estimate.
- **Next without approval:** P08 (RAG/context/MCP), F05, F06, F09.

## 2026-12-10 P09 F08 harvest-pressure core (`CD-P09-01` VERIFIED_LOCAL)

- `domain/market/harvest_pressure.py` (pure, Decimal): production = area x yield; weekly split with explicit out-of-window mass (fractions must sum to exactly 1); district->state by sample-wise sum; pressure ratio only with an evidence-backed arrival_share and a positive reference backed by >=3 seasons; classified only against reviewed thresholds, else INSUFFICIENT_EVIDENCE; demand stays unknown.
- Not done: API/DB for F08 (`GET /regions/{id}/oversupply`), M02 yield model, crop-calendar weights, F08-T03 held-out evaluation (needs real arrivals/official releases).
- **Verified:** lint, 7 new unit tests, traceability.
- **Next:** F08 API/data layer, or P08 / F05 / F06 / F09.

## 2026-12-10 P07 F04 sale options API + F02 durable scenario runs (`CD-P07-03`, `CD-P07-04` VERIFIED_LOCAL)

- F04: `POST /api/v1/farms/{farm_id}/sale-options`, read-only, farmer + `margin_analysis`/sales consent. Server-side evidence only (`application/market_evidence.py`): latest REPORTED modal per market from `fm.market_prices_as_of` (exact grade/variety; missing = listed, never invented); wait = served M01 baseline `ROLLING_MEDIAN_28` at the latest 09:00 IST issue, horizons 1/3/7/14. Champion check always serves the labelled baseline (no promoted-model runtime); corrupt registry fails closed. No bid partner: `bids_unavailable`.
- F02: `POST /api/v1/farms/{farm_id}/scenario-runs` (Idempotency-Key) + `GET /api/v1/scenario-runs/{run_id}`; `python -m farmmargin.local_jobs scenario-worker`. v024 `fm.scenario_runs` (FORCE RLS owner+consent; append-only request; result once, only when job SUCCEEDED); `fm.jobs.kind` so the consent-review worker never claims scenario jobs. Client sources must be approved FARMER_ASSUMED; forecast price references resolve at submit via the same baseline and are stored resolved (season-end sale dates beyond 14 days are UNSUPPORTED with the horizon named, never extrapolated).
- Known limits: baseline horizons make F02 forecast prices usable only for near-term sales; `latest_prices` scans the whole source as of `as_of` (fine at pilot size, needs a filtered query for all-India history); spec path `/seasons/{id}/harvest-options` not used (farm-scoped instead); OpenAPI schema names for shared `OptionResult`/`CostLine` are now module-qualified.
- **Verified:** lint, 670 unit (1 skipped), DB 19 passed, drill 0 HTTP 500, traceability.
- **Next:** P08 (RAG/context/MCP) or remaining P09 features (F05/F06/F08/F09); F04-T03 out-of-time backtests and F02-T04 need real series.

## 2026-12-10 P07 F02 simulator core (`CD-P07-01` VERIFIED_LOCAL)

- Pure `domain/scenarios/` (policy `fm-f02-scenario-2026-12`, PROVISIONAL): provenance-typed options; a missing, unapproved or disallowed input makes the option UNSUPPORTED (never zero). Exact acre->ha. Integer-paise cash-basis margin (net sales + verified subsidy - production - finance; principal moves cash, not margin) and a dated cash timeline. Spec A Rs25,000 vs B Rs24,000 reproduced exactly.
- Hard worst-case liquidity floor plus land/labour/water/calendar give INFEASIBLE: shown, never ranked. Ranking E[margin] - lambda*CVaR with lambda=0 (no approved risk preference); not a recommendation.
- Float-free SHA-256 counter CRN Monte Carlo (role-keyed streams): bit-identical replay, exact zero paired delta, exact fractional CVaR, type-1 quantiles; typed TIMEOUT with no partial statistics. Unknown cultivar UNSUPPORTED unless an approved, labelled farmer yield. `scientific_model=NONE_ASSUMPTION_BASED`.
- Known limits: no API, async job, persistence, cache or OR-Tools/HiGHS solver (enumeration only); F02-T05 DSSAT not started; inputs sampled independently, uncalibrated; simple ACT/365 loans; calendar admissibility is a caller flag; profile yield treated as saleable; repo crop profile is REVIEWED so the profile adapter refuses it.
- **Verified:** 621 unit/property (13 new, 1 skipped), lint, traceability.
- **Next:** API/async job layer for F02 scenarios and F04 sale options (loader from `fm.market_prices_as_of`, champion serve check), then P08 or remaining P09 features.

## 2026-12-10 P07 F04 net sale options (`CD-P07-02` VERIFIED_LOCAL)

- Pure domain `domain/market/sale_options.py`: sell-now (reported modal price or authorized bid) vs wait (M01 forecast only), integer paise, exact quintal conversion, every cost stated FLAT/PERCENT/UNKNOWN (unknown never zero: net unknown, unranked), spoilage reduces kg before price.
- Only AVAILABLE sell-now options are ranked; `actionable=true` only for an authorized unexpired bid with a fully known net. Wait options are never ranked or actionable: P10/P50/P90 net at the spoilage bounds, flagged only when even the P10 net beats the best actual (the farmer holding stock carries the downside). Grade/variety mismatch or UNSPECIFIED grade is NOT_COMPARABLE; prices older than 3 days STALE; expired bid EXPIRED; bid outage keeps the reported-price comparison. Deterministic en/te/hi display with identical numbers.
- Known limits: no API/DB loader yet (needs `fm.market_prices_as_of` loader and champion serve check in the app layer); baseline forecasts only; wait band is a bound-based sensitivity, not a joint distribution; no partial sales/split lots; `latest_sale_date` supplied by the caller; 3-day staleness provisional; no real AGMARKNET or bid data. F04-T03 out-of-time backtests stay with M01.
- **Verified:** 608 unit/property (26 new), lint, traceability.

## 2026-12-09 M09 field evaluation

The offline scorer matches OCR drafts to annotated stored-image hashes and measures pre-confirmation errors, omissions and review load. Only synthetic scorer fixtures have been exercised. See the M09 handoff and `docs/contracts/ocr-field-evaluation.md`.

## 2026-12-09 E2E-03 receipt, quote comparison and action refusal

The HTTP/DB scenario uses a synthetic image and OCR adapter. Two 500 g packs at ₹300 each rank at ₹600/kg against one 1 kg pack at ₹550/kg when payment terms agree and delivery is explicitly zero. The lower price cannot establish label suitability or authorize an action preview. Real-document evaluation remains open under M09/F03-T05.

## 2026-12-09 receipt and product-label OCR draft integration

`CD-P06-03` integrates the existing parser, migration 023 and draft/confirmation API with the optional Paddle engine. Farmers select a supported recognition language and explicitly resolve critical fields. A timed-out recognition worker retains its slot until it exits. Missing unit prices leave line arithmetic incomplete. Synthetic verification passed with 579 unit/property tests, 16 database/integration tests, and the identity/farm-ledger drill. One optional test was skipped. F03-T02 and P06 remain in progress. See the latest handoff for the pending merge and outstanding real-data gates.

## 2026-12-09 P06 PaddleOCR engine adapter (`CD-P06-04` VERIFIED_LOCAL)

- Engine-neutral contract `intelligence/multimodal/ocr_types.py` (`OcrResult`/`OcrToken`: page, polygon, text, Decimal confidence proxy or None, engine/model versions, languages, preprocessing version, source SHA-256).
- PaddleOCR 3.8.0 / PaddlePaddle 3.3.1 adopted after a Windows CPU probe as the optional `ocr` extra (`uv sync --extra ocr`). `PaddleOcrEngine` (`infrastructure/ocr_paddle.py`): PP-OCRv5 mobile det + one rec model per read (te+en->te, hi+en->devanagari, en; te+hi refused), models pinned by revision and SHA-256 under `OCR_MODEL_DIR`, download only with `OCR_ALLOW_MODEL_DOWNLOAD` (local/test demo); oneDNN forced off (crash in 3.3.1); limits refuse, never truncate.
- Wired as `app.state.ocr_engine` (None by default; `OCR_ENGINE=none|paddle`).
- Known limits: synthetic only, no accuracy claim; Telugu/Devanagari vowel signs dropped on synthetic text (benchmark on real annotated receipts, M09); ~3 s/image CPU and one lock (needs a worker under load); single-page images only, no PDF/Docling; no rotation/deskew; the paddle stack is ~730 MB and the single universal lock pins numpy 2.3.5 / PyYAML 6.0.2 for the whole project (move OCR to a separate worker project if that becomes a problem).
- **Verified:** 548 unit/property (19 new) with paddle absent, opt-in `ocr_model` real-inference test online and offline, lint, pip-audit clean.

## 2026-12-09 P06 farm media retention and erasure (`CD-P06-02` VERIFIED_LOCAL) and M05 review on recorded quotes (`CD-P05-04` VERIFIED_LOCAL)

- Migration `021_media_retention`: append-only `fm.farm_media_erasures` (CONSENT_REVOKED if revoked before expiry, else CONSENT_EXPIRED; trigger re-checks lapse and reason, stamps erased_at; owner-only FORCE RLS, no app grant). `fm.farm_media` stays append-only; erased rows keep only ids, hashes, sizes, quality metrics; bytes go.
- Job `uv run python -m scripts.media_retention [--dry-run] [--grace-hours 24]` (schema-owner login, like purge_expired_content): erasures page by page, then a sweep. An object is deleted only when no un-erased record of any farm names its hash (refcount after a per-hash advisory try-lock); the upload takes the same lock before `put` until commit, so the sweep either sees the row or the upload rewrites the object; held = `busy`, retried next run. Orphans and crashed `.incoming-` writes go only after the grace period. Only `<sha[:2]>/<sha>` names; links/junctions/reparse points refused; output is counts only.
- M05 on F03 quotes (`application/quote_review.py`): priced on the F03 counter total (no delivery/own fetch cost); unstated costs, refusals, products not in the catalog are not reviewable; net content verified only if recorded verified and still a catalog pack (else NOT_SCORABLE). Cohort only from `fm.pooled_quotes` (opt-in, non-retroactive, person hash), same payment terms, tenant pool scope (quotes carry no region); shop = SHA-256 of the farmer-stated shop key (own shop excluded across farms); <= 3 shops per person, < 5 people abstains.
- `POST /quotes/{id}/price-reviews?consent_id` (Idempotency-Key) + `GET /quote-price-reviews/{id}`: farmer only, own farm (else 404), margin_analysis/expenses + the quote's consent active (else 403). Migration `022_quote_price_reviews` (after 021; append-only, owner-only RLS). OpenAPI regenerated.
- Known limits: retention runs on the owner login, no per-image erasure (revoke the consent), full-root scan, hashes kept, no scheduler, an old app instance without the lock could race; M05 pool is tenant-wide (no district), farmer-stated shop names (spelling variants split, same names merge), 2x pack rule differs from F03 exact pack, 2000-row pool cap fails closed (503), stored reviews stay visible after revocation, thresholds uncalibrated.
- Test lessons: in single-outer-transaction DB tests, transaction-level advisory locks stay held, and the app clock must be injected after startup.
- **Verified:** 529 unit/property (30 new, 1 skipped), 15 db/integration, drill exit 0 (0 HTTP 500), lint, traceability. Built by 2 parallel agents, merged and DB-verified centrally.
- **Next:** F03-T02 OCR drafts on stored receipt/label images (P06; needs a reviewed OCR dependency decision), or M04 image quality calibration set; real-data M01/M05 metrics stay blocked on authorized data.

## 2026-12-08 P06-T01 secure farm image upload and quality gate (`CD-P06-01` VERIFIED_LOCAL)

- `POST /seasons/{id}/media?consent_id&kind=CROP_PHOTO|RECEIPT|PRODUCT_LABEL` (raw body, Idempotency-Key), `GET /media/{id}`. Farmer only, own season, new consent purpose `farm_media` (field `photos`). Another farm is 404; revoked consent is 403 and hides stored records.
- Security gate (`intelligence/multimodal/image_gate.py`, policy `fm-media-gate-2026-12`): format from magic bytes only (JPEG/PNG/WebP), only that decoder; 10 MiB / 20 MP checked before decode; corrupt, truncated, animated, 16-bit refused; orientation applied, RGB ICC to sRGB; re-encoded to a fresh JPEG and re-decoded to prove no EXIF/GPS/XMP/IPTC/ICC/comment/trailing data. The original is never stored; a filename (Content-Disposition) is refused.
- Quality (not diagnosis): ACCEPTED or RETAKE (TOO_SMALL, BLURRY, UNDEREXPOSED, OVEREXPOSED) from exact integer Laplacian variance and histogram exposure on the stored bytes. RETAKE stores nothing.
- Local content-addressed store (`OBJECT_STORE_ROOT/media/<sha[:2]>/<sha>`, atomic writes, re-hashed reads). Duplicates per farm by upload or stored hash return the first record. Migration `020_farm_media` (after `019_model_registry`): append-only, owner-only, visible only while its consent is active, ACCEPTED rows only. Settings `MEDIA_MAX_BYTES`, `MEDIA_MAX_PIXELS`.
- New dependency: Pillow 13.0.0 (pip-audit clean).
- Known limits: thresholds are uncalibrated candidates; no malware scanner (only re-encoded pixels are stored); decoding is in-process (2 concurrent, pixel cap first), no OS-level sandbox; HEIC/AVIF refused; CMYK converted without profile; files stay on disk after revocation until a retention/erasure job exists (shared by hash across farms, so it needs reference counting; failed inserts can leave orphans); no download endpoint, OCR or classifier; stored hash depends on the Pillow version.
- **Verified:** 500 unit/property (23 new), 13 db/integration, drill exit 0 (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next (all three parallel tracks merged):** media retention/erasure job with reference counting and orphan sweep; then F03-T02 OCR drafts on stored receipts/labels (P06), or an F03 quote -> M05 adapter and API. Real-data M01/M05 metrics stay blocked on authorized data.

## 2026-12-08 P05 model registry and model cards (`CD-P05-02` VERIFIED_LOCAL)

- `intelligence/ml/registry/` (pure): `ModelCard` (uses, sources with licence and training rights, feature version, policy, paired backtest metrics by report hash, limits, subgroup notes, data_kind REAL|SYNTHETIC), SHA-256 card hash. `beats_baselines`: every baseline, every declared horizon, paired n >= min_paired (>= 30), no horizon worse than baseline x (1+tolerance, max 0.25), strictly better in total, unknown metric fails, optional coverage floor.
- `Registry`: REGISTERED -> CANDIDATE -> CHAMPION / REJECTED; CHAMPION -> RETIRED; RETIRED -> CHAMPION is rollback. PROMOTE only by an agronomist reviewer who is a different person from registrant and submitter (a second role does not help), only on REAL authorized data, review expiry <= 366 days; an expired champion is not served (callers use the baseline). One champion per (target, scope): a promotion names and retires the current one in the same event. No auto-promote.
- Migration `019_model_registry`: `fm.model_cards`, `fm.model_registry_events` (append-only, contiguous per-scope sequence, staff-only insert RLS); triggers re-check transitions, roles, four-eyes, synthetic/rights and champion replacement.
- Admin API `/api/v1/admin/models/{cards,submissions,reviews,champion}` with Idempotency-Key; loads re-hash cards and replay all events (fail closed `REGISTRY_INTEGRITY`). OpenAPI regenerated.
- Known limits: the metric gate runs in the app, not the DB trigger; `report_sha256` is the submitter's claim until backtest reports are stored; reviewer role is `agronomist_reviewer` until a model-risk role exists; no shadow evaluation, MLflow/DVC, training CLI, inference reading the champion, or HTTP acceptance script. No REAL card exists; nothing promoted.
- **Verified:** 477 unit/property (26 new), 12 db/integration (log `artifacts/p05_registry_db.log`), lint, traceability.

## 2026-12-08 P05 M05 expense/quote anomaly review score baseline (`CD-P05-03` VERIFIED_LOCAL)

- `intelligence/ml/anomaly/` (pure, policy `m05-cohort-baseline-2026-12`): an item is compared only with the same registration, formulation, region and canonical unit (paise/kg never vs paise/L), verified net content within 2x pack size, observed within +/-30 days and recorded by `as_of`. The item and its own shop are excluded; each shop counts once (its latest reading).
- Score: robust z (x - median)/(1.4826 MAD); IQR/1.349 when MAD is 0; exact median x (1 +/- 1%) bounds for a uniform cohort (MRP). HIGH/LOW/WITHIN with bounds; INSUFFICIENT_COHORT under 5 shops, NOT_SCORABLE for unverified net content. "Needs review" wording, never a fraud claim; carries cohort size, median, bounds, exclusion counts, policy version, inputs hash, `registry_status=UNREGISTERED_BASELINE`.
- `evaluate_reviews`: precision@k (by |z|), recall, flags per 100 scored, false flags; abstentions and unlabelled items counted separately, never WITHIN or negative.
- `core/robust_stats.py`: shared median/MAD/quantile; F03 pricing and M01 now use it (behaviour unchanged).
- Known limits: no real quotes or reviewer labels, so no metrics are claimed; no Isolation Forest; no DB loader, API or adapter from F03 `Quote` yet. Defaults (30-day window, 2x pack, threshold 3.5, 5 shops, 1% band) are provisional, not field-calibrated. A shop's own earlier price is never used to judge its later one.
- **Verified:** 451 unit/property (15 new, including a Hypothesis no-leakage property), lint, traceability. Built in parallel with the P05 registry and P06-T01 media tracks.

## 2026-12-08 P05-T01 M01 point-in-time price features, naive baselines, backtest (`CD-P05-01` VERIFIED_LOCAL)

- `intelligence/ml/forecast/` (pure). `series.py` (feature version `m01-features-2026-12`):
  - One series per market x crop x variety x grade. A missing variety or grade is `UNSPECIFIED` and never merges with a named one.
  - "Known at t" is the highest revision with `available_at <= t`, the same rule as `fm.market_prices_as_of`. A price cannot be published before its market day begins.
  - Features: calendar lags 1/3/7/14/28 with status (REPORTED / SOURCE_CLOSED / NOT_REPORTED, never filled), last reported price and its age, median 7/28, MAD 28, counts, the same-weekday price, target weekday and month, reported days in the last 365, data cutoff, and an inputs hash.
  - Label: the target day's price as later published. Closed or unreported targets are counted, never scored as zero.
- `baselines.py` (policy `m01-baselines-2026-12`), daily issue at 09:00 India time, horizons 1/3/7/14:
  - Methods: LAST_OBSERVED (at most 14 days old), SEASONAL_NAIVE_7 (same weekday, at most 4 weeks back), ROLLING_MEDIAN_28 (needs at least 5 prices). Each abstains when it has no basis.
  - Under 56 reported days in the last year is UNSUPPORTED.
  - P10/P90 come from the method's own errors over the last 90 supported past issues whose target was already published, using inverted-CDF quantiles. Fewer than 20 errors gives no interval. Bounds are clamped so P10 <= P50 <= P90 and P10 >= 0.
  - Each forecast carries the typed contract: target, unit INR/kg, issue, target date, expiry (+1 day), support, reason, model and feature version, data cutoff, inputs hash, and `registry_status=UNREGISTERED_BASELINE`.
- `backtest.py`: rolling-origin over issue dates. Point metrics (MAE, RMSE, bias, MASE, P50 pinball) use one shared set per horizon where every method forecast and the target has a label. Interval metrics (P10/P90 pinball, coverage, width) report their own count. The MASE scale is the mean one-day change before the first issue, and is None when it is 0. No MAPE.
- `infrastructure/market_series.py`: `load_history` replays every revision of a series. The DB test checks it equals `fm.market_prices_as_of` at 4 as-of times.
- Known limits:
  - No real mandi history yet: OGD ingestion waits on the reviewed AP alias tables (BLK-005 scope). No baseline metrics on authorized data exist, so nothing is claimed.
  - No arrivals or weather features yet.
  - No StatsForecast, CatBoost, LightGBM or Chronos challengers, and no registry, model cards, MLflow/DVC or training CLI. These need real data first.
  - Calendar-day lags: on a Monday, lag 1 is usually a Sunday closure.
- **Verified:** 436 unit/property (9 new, including a Hypothesis no-leakage property), 11 db/integration, lint, traceability.
- **Next:** P05 model registry (model card schema, reviewer-approved champion pointer, no auto-promote) and M05 quote anomaly baseline (median/MAD cohort, already partly in F03 pricing), or P06-T01 secure image upload and quality gate. Real-data M01 metrics are blocked until OGD history is ingested with reviewed aliases.

## 2026-12-08 F10 in-person purchase preview (`CD-P10-01` VERIFIED_LOCAL)

- `POST /actions/previews {purchase_check_id}` (Idempotency-Key), `GET /actions/{id}`, `POST /actions/{id}/cancel`. Farmer only, own farm. Built only from an unexpired, approvable purchase check that names a recorded quote (else 422 `QUOTE_REQUIRED` / 409 `CHECK_EXPIRED` / `CHECK_NOT_APPROVABLE`). The check is re-run now under its own consent (it does not count itself as a later purchase); any change in results or evidence (twin revision, plans, stock count, label/catalog, quote superseded or expired, another check of the product since) is 409 `CHECK_STALE` naming what changed. Revoked consent is 403.
- Preview (`domain/execution/preview.py`, policy `fm-action-preview-2026-12`): action `SUBMIT_APPROVED_ORDER`, `execution=IN_PERSON_ONLY`, `submittable=false`, `data_shared=[]`; supplier (name, verified flag, pickup/delivered), product (brand, name, registration, catalog sha), pack, count, quantity; charges in paise (per pack, goods, tax or included, fees, discount, counter total, transport, paid-out total, terms); quote validity; check results, reasons and not-assessed parts verbatim (so "price not compared" travels with a pass); evidence (check id and outcome sha, quote id and sha, label sha, twin revision); consequences (no order placed, pay at shop only, check label and pack at the counter, keep the bill, not an authenticity guarantee). SHA-256 over canonical JSON; expires with the check.
- Migration `018_action_previews`: `fm.actions` (append-only, owner-only RLS, one preview per check, DB trigger refuses a preview from a non-approvable or expired check or with another expiry) and `fm.action_events` (append-only; only `CANCELLED` as seq 1 before expiry). State is derived: PREVIEWED, EXPIRED once past validity, CANCELLED (terminal).
- `api/v1/purchase_checks.py` split into `check_inputs` + `evaluate` (same logic, reused by the preview re-run).
- Not built (no partner adapter, F10-T04): approvals, outbox/dispatch, partner webhooks, receipt reconciliation. F10-T01..T04 stay NOT_STARTED; the route guard test now asserts approvals and partner webhooks are absent.
- **Verified:** 427 unit/property, drill exit 0 (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next:** with no AVIO partner sandbox, P10 approvals/dispatch stay blocked. Remaining open: F03-T02 OCR (P06) and the F03-T05 real receipt gold set. Next buildable stage: P05 (models) or P06 (OCR) per MASTER_SPEC phase order.

## 2026-12-08 F03 purchase check bound to a recorded quote (`CD-P04-12` VERIFIED_LOCAL); P04 exit review

- `POST /purchase-checks` takes an optional `quote_id` (this farm's recorded quote; another farm's is 404). Product, pack, count, counter price and payment terms come from the stored quote, re-hashed on load; restating any of them is 422 `QUOTE_FACTS_CONFLICT`, a NO_RESPONSE/WITHDRAWN quote is 422 `QUOTE_NOT_PRICED`. Price uses the counter total against the pool with the quote itself excluded; budget/cash uses the paid-out total (delivery or own fetch cost included). An expired quote, or one the same shop has since re-quoted or withdrawn, gives INSUFFICIENT_EVIDENCE (`quote:QUOTE_EXPIRED` / `quote:SUPERSEDED_BY:<id>`), never approvable. Expiry is capped at the quote validity; evidence keeps quote id, sha and validity.
- P04 exit review: every CD-P04 row and F01-T01..06, F07-T01..04, F11-T01..03, C02 are VERIFIED_LOCAL. Open: F03-T02 (OCR; needs P06 OCR pipeline) and F03-T05 gold test on annotated redacted real receipts/labels (no such set exists; not fabricated). P04 row stays IN_PROGRESS until those two have real evidence; nothing else in P04 is pending.
- **Verified:** 417 unit/property, drill exit 0 (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next:** F10 purchase preview (binds checked quotes; preview expiry; no order side effects).

## 2026-12-08 F01 season schedule API (`CD-P04-11`) and F07-T04 prediction log (VERIFIED_LOCAL)

- `GET /seasons/{id}/schedule?consent_id&observed_stage` (farm_records or margin_analysis consent with `crop`). Only APPROVED, hash-intact crop profiles produce windows; the repository paddy profile is still REVIEWED, so the live answer is UNKNOWN / UNAPPROVED_PROFILE (no invented calendar). A district season (`IN-AP.guntur`) uses its state profile, never another state's; `profile_region` says which. India date for "today"; closed season has no schedule; sowing outside the reviewed window and a sowing date ahead are flagged; a mistyped reported stage is refused (UNKNOWN_STAGE). Calendar only: `weather_adjusted=false`.
- `domain/outcomes/predictions.py` (F07-T04): frozen predictions (re-issue with other content is a conflict), outcomes append checks with signed misses; gross vs saleable never compared; outside horizon or known before the prediction is NOT_COMPARABLE; VERIFIED needs evidence and is the only `attribution_verified`; current check = comparable, then VERIFIED, then latest; consent gate (`margin_analysis`), every read logged; erasure drops values and keeps a verifiable hash chain.
- Known limits: paddy day 0 is "sowing/transplanting" in the profile (nursery vs transplant date ambiguity stays until an approved profile states it); the prediction log has no persistence/API until the first real producer (P05 models).
- **Verified:** 416 unit/property, drill exit 0 (0 HTTP 500), lint, traceability. Commits 8c4c535 (schedule) and the F07-T04 commit.
- **Next:** P04 exit review (all P04 rows), then the purchase check referencing a recorded quote id, then F10 purchase preview.

## 2026-12-08 F11 reviewed scheme rules + farmer scheme screening API (`CD-P04-10` VERIFIED_LOCAL)

- Reference log kind `SCHEME_RULE` (`/admin/scheme-rules/revisions|reviews`): operator or reviewer drafts, a different person (agronomist reviewer) publishes with a review expiry of at most 366 days; withdraw ends it. Publishing is refused when the rule's own boundary truth table fails or the effective window overlaps another live version of the scheme in the same geography. A wrong rule is corrected by re-drafting the same `scheme_id|version` key. The stored document is the reviewer's JSON (units as written); the AST and hash are rebuilt on every load.
- Domain: `SchemeRuleVersion` gains a URL-safe `scheme_id`, version pattern and `titles` (en required, te/hi). Boundary cases are typed (`BoundaryCase`). New `coerce_fact` types JSON facts by the fact catalog (a decimal stays a decimal, an area needs a convertible unit such as acre or cent; floats, negatives and unknown units are refused). Version selection uses the India date (a 1 April amendment applies from 00:00 IST, not 05:30).
- Farmer API: `GET /schemes?state=IN-AP&language=te` (discovery with official clauses, link and rule text in the language), `POST /schemes/{id}/eligibility-checks`, `GET /eligibility-checks/{id}`. Consent purpose `scheme_eligibility` (field `eligibility_facts`). Facts are stamped FARMER_CONFIRMED by the server (a client cannot claim VERIFIED). Region = `state_code` fact; without it a state-only scheme answers UNKNOWN / `STATE_NEEDED`. Only facts the selected rule reads (plus state) are stored. A read-back says `rule_still_current` (false after amendment, withdrawal or lapsed review).
- Migration `017_scheme_eligibility`: kind/action check replaced; append-only, owner-only `eligibility_checks`.
- Canonical encoding now accepts calendar dates (ISO); this was needed for audit hashes.
- Known limits:
  - No real scheme rules are published. Each needs an official source document hash, reviewer sign-off and truth tables.
  - Scheme rules are reviewed by the agronomist reviewer role; there is no scheme-policy reviewer role.
  - Facts are farmer-stated only; nothing is derived from the farm twin or verified land records.
- **Verified:** 411 unit/property, 11 integration, 9 db, drill (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next:** finish P04: an endpoint for the crop schedule, then F07-T04 (prediction vs outcome log, append-only).

## 2026-12-08 F03 tenant price pool for the purchase check price verdict (`CD-P04-09` VERIFIED_LOCAL)

- New consent purpose `price_benchmark` (field `prices` only; `prices` is refused under other purposes): the farmer opts in to their recorded quotes joining the tenant's anonymous price pool.
- Migration `016_price_pool`: SECURITY DEFINER `fm.pooled_quotes(product, since)`. It returns, for the session tenant only, RESPONDED quotes whose recording consent is still active and whose farm has an active `price_benchmark` consent granted no later than the quote was recorded (no retroactive sharing). The contributor is an opaque hash of the recording *person* (user), so one farmer with several farms or memberships counts once. No farm, membership, user or consent ids leave the function.
- `domain/procurement/pricing.py` (policy `fm-price-cohort-provisional-2026-12b`):
  - Only a source's latest price counts per contributor and shop; at most 3 readings per person.
  - INSUFFICIENT_EVIDENCE below 8 readings or 5 people (MASTER_SPEC privacy floor 5); no median is shown then.
  - MAD 0 (most shops at one price) falls back to the mean absolute deviation (z = (x - median) / (1.253314 * MeanAD)). Every reading equal (a fixed MRP such as urea): more than 1% above is HIGH_PRICE_ALERT, below LOW_PRICE_REVIEW.
  - Only the cohort SHA-256 of observation ids is kept as evidence.
- Purchase check: new optional `payment` CASH/CREDIT + `credit_days`. The price is judged against pooled quotes of the same product, catalog pack size and payment terms, at the counter (goods + tax + other - discount; transport and the farmer's own fare excluded, as the counter total has none). No payment terms: `price:PAYMENT_TERMS_NOT_STATED`; unlisted pack: `price:PACK_SIZE_NOT_IN_CATALOG` (both NOT_ASSESSED).
- Known limits:
  - Shop identity is farmer-typed, so the same shop named by two farmers counts as two sources.
  - The pool is tenant-wide, not district-specific; no MRP ceiling from the catalog.
  - Real purchases (receipts) are not observations yet; only quotes are.
- **Verified:** 409 unit/property, 11 integration, 9 db, drill (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next:** the purchase check references a recorded quote id (the counter price and terms come from the farmer's own quote, not retyped), then F10 preview of a purchase.

## 2026-12-08 F03 farmer-recorded quotes `POST /quotes`, `POST /quotes/{id}/compare` (`CD-P04-08` VERIFIED_LOCAL)

- `application/quotes.py`: the farm owner records what a shop quoted, refused (`NO_RESPONSE`) or withdrew (`WITHDRAWN`, e.g. out of stock).
  - The supplier is the farmer-stated shop name (`supplier_verified=false`; there is no supplier registry). The product must be an EXACT catalog identity.
  - Pack content counts as verified only when it is a catalog-listed pack size; other sizes are stored, never ranked.
  - Every cost is stated: tax amount or included, delivery (the shop's fee, or for PICKUP the farmer's own cost to fetch it), other charges, discount (0 when none). Payment is CASH or CREDIT with days.
  - India dates: `received_on` ≤ today, within 30 days. Valid through the end of a stated day, at most 30 days after receipt.
- `domain/procurement/quotes.py`: only a shop's latest quote per product counts (`SUPERSEDED`). With a basis, ranking is like-for-like on total quantity (`DIFFERENT_QUANTITY`: a bulk price is not a 2-bag price) and payment terms (`DIFFERENT_TERMS`: a credit price is not a cash price).
- Compare: ranks the anchor quote against the farm's current quotes for the same product by delivered unit cost. The result is frozen (append-only `quote_comparisons` with each quote's SHA-256) and expires with the earliest ranked quote. An anchor that is expired, superseded, withdrawn or not a catalog pack size gets 409 `QUOTE_NOT_COMPARABLE`. Quotes under a revoked consent are not processed.
- Migration `015_quotes`: append-only, owner-only `quotes` and `quote_comparisons`. The comparison must reference a quote of the same farm.
- Consent: `margin_analysis` with `expenses`.
- Known limits:
  - Supplier identity is unverified.
  - No MRP ceiling check (the catalog has no MRP).
  - Quotes do not yet feed the price cohort; the purchase check does not reference a quote id.
  - There is no F10 preview.
- **Verified:** 407 unit/property, 11 integration, 9 db, drill (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next:** a price observation store (observed purchases and quotes pooled across the tenant under consent, with available_at), so the purchase check price assessment can give a verdict.

## 2026-12-08 F03 need inputs: input plans + stock counts (`CD-P04-07` VERIFIED_LOCAL)

- `application/input_plan.py`:
  - The farm owner proposes a season's input plan (per product, in the catalog's unit kg/L, typo cap 100,000). The plan pins crop and season area for the reviewer. An empty plan means "no inputs" explicitly.
  - An agronomist reviewer who is a different *person* (not just another membership) approves or rejects exactly the latest proposal. Approval copies the document. The previous approval stays live while a new proposal waits.
  - A stock count is the farm owner's statement now (FARMER_CONFIRMED): on hand, on order, and applied so far per active season.
  - Need is farm-wide, because the shed is shared: every ACTIVE season must have an approved plan. `remaining = sum(max(0, planned - applied))`; `need = max(0, remaining - on_hand - on_order)`.
  - UNKNOWN (never zero) when a plan is missing, the count is missing or older than 14 days, an applied total is missing, or a purchase check of the product came after the count (`RECOUNT_AFTER_CHECK`, since a purchase may have happened).
  - A product in no approved plan: KNOWN need 0, REVIEW_REQUIRED `need:NOT_IN_APPROVED_PLANS` (not blocked: an outbreak needs a plan amendment).
- The purchase check now loads the plans, the latest count and the checks since it. Evidence lists `plan_revisions` and `stock_count_id`. REVIEW_REQUIRED stays approvable after the farmer acknowledges it, per the existing decide rule; PASS_CHECKS is now reachable.
- Migration `014_input_plans`:
  - Append-only `input_plan_revisions`: the trigger enforces contiguous revisions, an owner-only PROPOSE, and reviews only of the latest proposal by an agronomist reviewer who is a different user, with the document unchanged.
  - Append-only owner-only `stock_counts`.
  - Reviewers see plans only while the farmer's area+crop consent is active (via the SECURITY DEFINER `fm.plan_consent_active`).
  - The reference review log now also rejects same-person approval across memberships.
- API: `POST /seasons/{id}/input-plan/proposals|reviews`, `GET /seasons/{id}/input-plan`, `GET /input-plans/pending`, `POST /farms/{id}/stock-counts`.
- Known limits:
  - The quantities in a plan are judged by the reviewer; there are no dose tables or label-maximum checks on plans.
  - The stock count is a statement, not reconciled with receipts or applications yet.
  - The same-person reference-review trigger is not exercised by the drill.
  - There is no price observation store.
  - Quotes (`/quotes`, compare) are not exposed yet.
- **Verified:** 397 unit/property, 11 integration, 9 db, drill (0 HTTP 500, PASS_CHECKS reached), lint, traceability. OpenAPI regenerated.
- **Next:** `POST /quotes` + `/quotes/{id}/compare` (verified offers only), or a price observation store so price checks can give a verdict.

## 2026-12-08 F03 purchase checks `POST /purchase-checks`, `GET /purchase-checks/{id}` (`CD-P04-06` VERIFIED_LOCAL)

- `application/purchase_check.py` runs the counter check from farmer-stated facts (identifiers, pack, pack count, all-in quoted total, cash, pest, stage, planned harvest, applications so far) + the farm twin + the live reviewed catalog and label rules:
  - The crop comes from the registered season (a `crop_id` in the facts is refused); a closed season is 422 SEASON_CLOSED; a planned harvest before today or sowing is 422.
  - Unstated facts stay UNKNOWN for the label rule that needs them (stage, PHI, application count), never zero. Farmer-stated facts are listed in `evidence.farmer_reported`.
  - Pack must be a catalog pack size of the identified product; a 50 kg bag of a 45 kg product (short-weight or relabelled) gives REVIEW_REQUIRED `pack:PACK_SIZE_NOT_IN_CATALOG`. Units now include `ml` (pesticide bottles); `bag` without verified weight is refused.
  - Need stays UNKNOWN (no approved-plan or inventory store yet), so nothing is approvable yet; label restrictions still block (BLOCKED_RESTRICTION).
  - Price: delivered unit cost from the quoted total; no stored comparables, so INSUFFICIENT_EVIDENCE with sample 0, never a verdict. Name-only identity is not priced.
  - Budget needs a quoted total and expense consent (margin_analysis), else NOT_ASSESSED with the reason; over budget asks for review and never reduces need.
  - Result expires after 72 h or at the label review expiry, whichever is first; GET reports `expired`.
- Migration `013_purchase_checks`: append-only, owner-only RLS (actor pinned), season must belong to the farm, DB checks that `primary_result`/`approvable` match the stored outcome and that a blocking result is never approvable. Idempotency-Key replay 200, reuse 409.
- No order, cart or ledger entry is created (drill asserts farm_events unchanged).
- Found in the drill: one tampered reference row makes every purchase check fail closed (500 REFERENCE_INTEGRITY); the reference drill's planted row now carries a valid hash.
- Known limits: no approved crop-plan or inventory store (need always UNKNOWN); no price observation store; vendor not recorded; no alternatives offered; quotes (`/quotes`, compare) not yet exposed.
- **Verified:** 392 unit/property, 11 integration, 9 db, drill (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next:** `POST /quotes` + `/quotes/{id}/compare` (verified offers only, no invented prices), or an approved crop-plan/inventory store so need can be assessed.

## 2026-12-08 F03 reference review log: catalog + label rules (`CD-P04-05` VERIFIED_LOCAL)

- Migration `012_reference_review`: `fm.reference_revisions` (kind CATALOG_PRODUCT or LABEL_RULE, per-key contiguous revisions, jsonb document + hash, request hash, Idempotency-Key, actor). Trigger: append-only, contiguous, and APPROVE/PUBLISH must review the immediately preceding DRAFT by a different member. Tenant RLS; the write check pins the actor to the bound member.
- `application/reference_review.py` (maker-checker rules):
  - Authors (operator, agronomist_reviewer) post DRAFT only; review fields from a client are refused. `expected_revision` guards stale editors. Label key = normalized registration + label version, so a respelled registration is the same entry.
  - A different agronomist_reviewer approves or publishes exactly the latest draft. The server copies the draft and stamps reviewer and time, so the reviewer cannot change content. Label review expiry is mandatory, at most 366 days.
  - A draft never affects live checks: editing an approved product keeps the reviewed version live until the edit is reviewed.
  - Retire and withdraw act on the live revision, fail closed and need no second person. Retired products are not loaded, so their barcode or registration matches nothing.
  - Reviews that would break the live set (one GTIN or registration on two products, overlapping published label windows) give 409 REFERENCE_CONFLICT.
  - `build_catalog` / `build_label_registry` load the live set for purchase checks.
- API (`/api/v1/admin/catalog/revisions|reviews`, `/admin/label-rules/revisions|reviews`): farmers 403; retry replays 200, key reuse 409; loaded rows are re-hashed (500 REFERENCE_INTEGRITY on tamper).
- Known limits:
  - Label source hashes are reviewer-asserted, not yet linked to ingested official documents.
  - There are no list/read endpoints yet.
  - No real catalog or label data is loaded (curation from official CIB&RC/PPQS documents is a human task).
- **Verified:** 386 unit/property, 11 integration, 9 db, drill (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next:** `POST /purchase-checks` on top of the live catalog, the label registry, farm snapshot facts (crop, stage unknown unless recorded), need/inventory (UNKNOWN when not recorded) and the C02 budget, persisted append-only and with no order side effect.

## 2026-12-08 Farm snapshot `GET /farms/{id}/snapshot?as_of=` (`CD-P04-04` VERIFIED_LOCAL)

- Owner-only (role farmer, others 404/403); names a consent. Sections are shown by consent: `fields`+`geometry_history` need area, `seasons` need crop (farm_records or margin_analysis), `money` needs expenses AND sales under margin_analysis (totals mix both). Uncovered sections are null and listed in `withheld`; none covered gives 403. Provider/lab data (weather, indices, observations) is outside the farmer consent taxonomy and never shown.
- `as_of` means what had been recorded by that instant (`basis: RECORDED_BY_AS_OF`), not what happened by then: a July bill entered in August is absent from a 31 July view. Future `as_of` gives 422 `FUTURE_AS_OF`; before the first event gives revision 0, empty.
- `money.outstanding_paise`: per open PENDING posting, still owed (credit bill) or still to come (trader net of mandi fees, subsidy); fully paid ones drop out, an undone payment reopens the debt. This answers "how much do I still owe the shop".
- **Verified:** 381 unit/property, 11 integration, 9 db, identity drill (0 HTTP 500), lint, traceability. OpenAPI regenerated.
- **Next:** F03 API (`/purchase-checks`, `/quotes`) needs an approved catalog and label rules; without real data it can only answer NOT_ASSESSED. Decide between persisting catalog/label-rule versions (operator-reviewed, no fake rows) and other unblocked P04 items.

## 2026-12-08 Real-world ledger behaviour review (`CD-P04-03` VERIFIED_LOCAL)

Walked the farmer route against everyday AP use and fixed what broke:
- Credit (udhaar) bills and late trader or subsidy payments: a SETTLED posting with `settles` pays off a PENDING cost or receipt, in instalments, never above the outstanding net. The cost or revenue is counted once, and cash moves on the payment day. Sale deductions are realized with the first payment. A posting with active payments cannot be reversed until its payments are. Before this, the only route was reverse-then-repost, which could show an unpaid cost as zero in between.
- Intake guards for new farmer entries (`check_intake`):
  - Dates are exact ASCII YYYY-MM-DD India dates. A money date or `closed_at` must equal the IST date of `effective_at`, so nothing lands on a future day.
  - 5 min phone clock skew tolerated; sowing at most 120 days ahead (pre-sowing costs need a registered season).
  - Per-entry cap Rs 1 crore (`AMOUNT_IMPLAUSIBLE`).
- Double taps are flagged, not blocked: `possible_duplicate_of` on the POST response (also on replays, excluding self).
- Area units `cent` and `gunta`, exact from the acre factor.
- Deliberately unchanged: money may still post to a CLOSED season (late bills and late payments are real), and pre-sowing costs are allowed.
- Known limits:
  - Refunds apply only to originally settled costs.
  - Every request replays the full farm log (fine at smallholder volume; snapshot caching is a later optimisation).
  - Paddy "bag" stays unsupported (bag weight varies, so it is never guessed).
- Next: F03 API (`/purchase-checks`, `/quotes`) on the event store, or `GET /farms/{id}/snapshot?as_of=`.

## 2026-12-08 Durable farm event log + season ledger API (`CD-P04-02` VERIFIED_LOCAL; P04 synthetic e2e)

- Migration `011_farm_event_store`:
  - `fm.farm_events` gains actor, recorded/available time, source, quality, expected revision and content hash, plus kind and quality checks. It fails loudly if legacy rows exist, rather than inventing provenance for them.
  - A trigger makes the log append-only (UPDATE, DELETE and TRUNCATE raise) and requires contiguous sequences.
  - A restrictive owner-only RLS policy is added, and its write check pins the actor to the bound member.
  - New `fm.season_farms` table (season to farm lookup), with tenant and owner RLS.
- `FarmDigitalTwin.restore`: replays the stored log through the normal append path. A gap, reordering, foreign scope or inexact replay fails closed. The stored log replays under its historical grant; the caller's verified consent governs only new appends.
- `infrastructure/farm_store.py`: owner check with a per-farm advisory lock for writers. Every loaded row is re-hashed against its stored content hash, so tampering gives 500 `LEDGER_INTEGRITY`. Unique-constraint races give 409 `WRITE_CONFLICT`.
- `application/farm_ledger.py`:
  - The farmer route accepts only geometry, season start/close, expense, sale and correction events. Quality is forced to REPORTED and the source to `farmer_api`.
  - Consent scopes: geometry needs area, season events need crop (`farm_records` or `margin_analysis`), expenses and sales need `margin_analysis`. A correction inherits its target's scope.
- API:
  - `POST /api/v1/farms/{id}/events` requires an `Idempotency-Key`. A retry replays with the stored server stamps (200); different content gives 409; a stale revision gives 409; a future `effective_at` gives 422; season_id must be a lower-case UUID.
  - `GET /api/v1/seasons/{id}/cashflow` needs consent for expenses and sales. `GET /api/v1/seasons/{id}/margin` needs consent for all four fields.
  - Only the owner can post or read; anyone else gets 404, and a non-farmer role gets 403. Consent is rechecked under a share lock in the same transaction.
- `scripts/farm_ledger_acceptance.py` runs inside `scripts/drill_identity.py` (real PostgreSQL, over HTTP). It covers:
  - outsider 404, a records-only consent being denied money (403), the stale-revision 409, and the idempotent replay and conflict;
  - refund and deductions, with cashflow equal to margin cash net (5,300,000 paise), and the payable kept out of the dated series;
  - the correction removing the refund, the DB refusing UPDATE and DELETE, and revocation blocking both reads and writes.
- **Deviation:** the relational `fm.seasons` and `fm.ledger_entries` tables (v002) remain unused. The event log is the single money source (F07 decision), so they are not dual-written.
- **Verified:** 372 unit/property, 11 integration, 9 db tests and the identity drill pass; lint, mypy and traceability pass. The OpenAPI snapshot was regenerated.
- **Next:** F03 API (`/purchase-checks`, `/quotes`) on top of this store, or a GET snapshot (`/farms/{id}/snapshot?as_of=`).

## 2026-12-08 C02 actual cashflow + F03 step-5 budget check (`C02` VERIFIED_LOCAL)

- `src/farmmargin/domain/outcomes/cashflow.py`:
  - `season_cashflow`: daily series of SETTLED movements only (receipts net of sale deductions, refunds, cash costs, financing in/out), with running cumulative and lowest cash position. Pending receivables/payables and not-received subsidy are totals, never put on a guessed date. Non-cash costs are excluded. The operating total equals `LedgerTotals.cash_net_paise` (parity enforced and property-tested), so cashflow and F07 margin share one money engine.
  - `check_budget`: purchase vs recorded season budget; spending = settled + payable cash costs net of refunds (non-cash costs and loan principal excluded). No recorded budget gives NOT_ASSESSED; no stated cash gives cash UNKNOWN.
- `SeasonState.planned_budget_paise` is now `None` when not recorded (it was silently 0); a recorded 0 is a real budget.
- `decide(..., budget=)`: OVER_BUDGET or cash SHORTFALL gives REVIEW_REQUIRED (never blocks, never reduces need); missing budget adds the reason `budget:NOT_ASSESSED`.
- C02 functions are now all present: normalize_quantity, line_total_paise, post (build_entry/check_posting), reverse (EVENT_CORRECTED/check_reversal), margin, cashflow, compare_delivered_cost (procurement.quotes). Rounding stays provisional (ADR-0005, BLK-005).
- **Verified:** 367 unit/property (7 new), 11 integration, 9 db tests pass; lint/mypy/traceability pass.
- **Next:** F01 remaining P04 items or F03 API/persistence (`/purchase-checks`, `/quotes`, `GET /seasons/{id}/cashflow`). Check P04 gate row (MASTER_SPEC §13) before choosing.

## 2026-12-08 F03 purchase firewall, P04 deterministic slice (`F03-T01`, `T03`, `T04` VERIFIED_LOCAL; `T02`, `T05` IN_PROGRESS)

New package `src/farmmargin/domain/procurement/`:
- **`catalog.py` (identity):**
  - Identity is anchored only by an exact product id, a check-digit-valid GTIN or a registration number on an APPROVED entry.
  - A name or alias match is only a CANDIDATE. For regulated products, a name never becomes exact.
  - Observed registration, formulation or concentration that contradicts the catalog gives CONFLICT, so fake label text cannot override a verified registration.
  - Identifiers pointing to different products also give CONFLICT.
- **`labels.py` (reviewed CIB&RC/PPQS label versions):**
  - Versions need a source hash and allowlisted https sources (ppqs.gov.in, cibrc.nic.in, agriwelfare.gov.in). PUBLISHED needs a reviewer and a review expiry. Overlapping published windows are rejected.
  - Rules return ALLOW/DENY/UNKNOWN/REVIEW_REQUIRED. They cover regulatory status (suspended, withdrawn, banned, expired registration), crop, target, stage, pre-harvest interval, max applications and expert review.
  - A stale review requires review; a missing fact gives UNKNOWN; no label version gives UNKNOWN_REGISTRATION or NO_LABEL_VERSION_FOR_DATE.
  - No dose is ever computed. The reviewed label dose text passes through verbatim, and only when the verdict is ALLOW.
- **`quotes.py`:**
  - delivered_unit_cost = total delivered (packs × price + tax + delivery + fees − discount) / verified quantity, in INR/kg or INR/L.
  - Ranks only the same product and unit. Exclusions are reported: expired, not yet received, no response (never priced), unverified net content, different product or unit.
  - A preview binds the quotes' earliest validity; an expiry after the preview invalidates approval.
- **`need.py`:** additional_need = max(0, approved requirement − usable confirmed on-hand − confirmed commitments), for the same product and unit only.
  - No approved plan, unrecorded inventory or commitments, or an unconfirmed lot give UNKNOWN (never zero).
  - Expired or unusable lots are excluded.
- **`pricing.py`:** median/MAD modified z-score. Fewer than 8 fresh comparables, or no dispersion, gives INSUFFICIENT_EVIDENCE (no flag). The cohort uses only data available as of the check (no look-ahead). Policy `fm-price-cohort-provisional-2026-12`.
- **`decision.py`:** gives the spec result codes with all reasons. `approvable` is False for BLOCKED_RESTRICTION, UNKNOWN_IDENTITY or INSUFFICIENT_EVIDENCE, and there is no override path. PASS_CHECKS carries a no-guarantee disclaimer.
- **Verified:** 360 unit/property tests pass (31 new). Lint, mypy and traceability pass. Integration tests were not re-run (no DB code changed).
- **Pending:**
  - F03-T02 OCR range/line checks and duplicate invoice hash (P06).
  - F03-T05 redacted receipt/label gold set (needs real annotated documents).
  - Real catalog entries and label rules (reviewer curation from official documents).
  - API endpoints (`/purchase-checks`, `/quotes`) and persistence.
- **Next:** C02 cashflow/budget check (feeds F03 step 5), or the F03 API and persistence. Check MASTER_SPEC §P04 gates first.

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

## 2026-12-08 P04 Progress — `F01` Living Farm Digital Twin (`F01-T01..T06` `VERIFIED_LOCAL`)

- **Implemented `src/farmmargin/domain/farm/` (`geometry.py`, `events.py`, `twin.py`, `schedule.py`):**
  - Geodesic WGS84 polygon & manual area validation (`2 acres = 0.80937128448 ha`), self-intersecting ring rejection, manual-vs-polygon mismatch review flagging, and season-pinned geometry versions.
  - Append-only 14-kind `FarmEvent` log with strict `idempotency_key` replay vs `IdempotencyConflict`, `EVENT_CORRECTED` reversals, `VERIFIED > REPORTED > ESTIMATED` quality precedence (preserving secondary unverified estimates), `as_of` availability cutoffs, and exact `incremental == rebuild` `state_sha256` parity.
  - Cloud-masked `FIELD_INDEX_UPDATED` (`< 0.50` clear pixels) & coarse `COARSE_GRID` weather caveats, `TenantIsolationError` cross-tenant boundary enforcement, optimistic `RevisionConflict` on structural sync edits while allowing independent append-only observations, and `ConsentRevokedError` blocking.
  - Deterministic `derive_personal_schedule()` anchored to `APPROVED` crop cultivation profiles (`UNKNOWN` on missing/unapproved profiles).
  - Updated `docs/requirements.csv` (`F01` -> `IN_PROGRESS`, `F01-T01..T06` -> `VERIFIED_LOCAL`). Next independent `P04` tasks: `F07` Actual Net Margin (`src/farmmargin/domain/outcomes/`) or `F11` Kleene scheme eligibility (`src/farmmargin/domain/schemes/`).

## 2026-12-08 P04 Started — `CD-P04-01a` Crop Cultivation Profiles (`VERIFIED_LOCAL`)

- **Implemented `CD-P04-01a` (`src/farmmargin/domain/agronomy/profiles.py`, `data/reference/agronomy/crop_profiles.yaml`):**
  - Strictly typed `CropCultivationProfile`, cross-year `SeasonWindow`, `YieldRange` (canonical `kg/ha`), `CostRange` (canonical `paise/ha`), `GrowthStage`, `CropProfileRegistry`, and `CropSupportDecision`.
  - Fail-closed governance (`DRAFT -> REVIEWED -> APPROVED` with human `profile_sha256` signature), zero cross-region reuse (`WRONG_REGION`), missing yield/cost values retained as `MISSING`, and `data/reference/market_aliases/` untouched.
  - Checked in 3 non-approved baseline AP profiles (`IN-AP.paddy-common.KHARIF` `REVIEWED`, `IN-AP.paddy-common.RABI` `DRAFT`, `IN-AP.groundnut.RABI` `DRAFT`) using FAO-56 stages and leaving `expected_yield`/`cultivation_cost` `MISSING` awaiting human DES/ANGRAU document approval.
  - Updated `docs/requirements.csv` (`P04`, `F01-T04` -> `IN_PROGRESS`) and `.agent/tasks/CD-P04-01a-crop-profiles.md` (`VERIFIED_LOCAL`). Next `P04` tasks: `F01` farm twin/event ledger or `F07` actual net margin.

## 2026-12-08 Antigravity Takeover After Codex Checkpoint (`00:51`)

- **Candidate alias tables (`PENDING` retained, production `55ab917a...` intact):** Extended `scripts/validate_candidate_aliases.py` with all 11 owner checks (`entries_sha256`, `729/729` baseline preservation, normalized collision/whitespace/case/scope checks, LGD/`IN-AP-districts` authoritative evidence, `50,062`-row `2025–2026` canonical ingestion parity). Both `IN-AP.candidate-2014-2025.yaml` (`09a91b30...`, `0/6` historical probes) and `IN-AP.candidate-v2-2014-2025.yaml` (`43ddfdff...`, `1/6` historical probes) remain strictly `PENDING` while awaiting verified `2014–2022` market scopes; archived rollback snapshot `data/reference/market_aliases/history/IN-AP.55ab917a66ea42a8.yaml` verified.
- **31 Held Market Coordinates (`PENDING` candidate `3f071e4f...`):** Generated individual evidence dossier (`docs/reviews/IN-AP-31-markets-coordinate-report.md`) and non-overwriting candidate claims (`data/reference/locations/IN-AP.market-claims.candidate.jsonl`, SHA-256 `3f071e4f253fd45903d7428bf6832e34b916b31d2467a13dc21ed33a9675e568`). Result: `215 VERIFIED + PASS`, `5 CONFLICT/HELD` (`kodumur`, `maddipadu`, `nagaram`, `narsipatnam`, `udayagiri`), `0 QUARANTINE`, `1` routing-eligible `MARKET_EXACT` yard (`IN-AP.mkt.atmakur-nandyal-district-apmc` via `osm:way/356964996` + `wikidata:Q11028771`), and `214 MARKET_TOWN` coarse proxies (`routing_eligible: False`). Active `IN-AP.market-claims.jsonl` untouched until owner approval.
- **Historical backfill, quality & temporal leakage (`v010` + `ogd_history.py`):** Fixed Codex lint/mypy/Windows `save_review` issues, added legacy CSV header normalization & `build_historical_coverage_report` (`REPORTED`, `NOT_REPORTED`, `SOURCE_UNAVAILABLE`, `NOT_FETCHED`, `UNMAPPED`, `QUARANTINED`) across `2014-06-02..2025-12-31` (`4,230 NOT_FETCHED`, `1 SOURCE_UNAVAILABLE`, `0` fabricated `NOT_REPORTED`), confirmed live `api.data.gov.in` (`35985678` & `9ef84268`) returns `ReadTimeout`, verified `v010_revision_availability` (`fm.source_revision_timeline`) & DuckDB/Parquet `as_of` leakage tests, and documented in `docs/reviews/IN-AP-historical-backfill-and-leakage-report.md`.

## 2026-12-08 P03 historical candidate v2

Four date-bounded historical Prakasam market scopes added for review, candidate hash `43ddfdff2cfc03fa201516b9913e44ebdef465efe38d00320b128356c22aab48`, PENDING. Five of six historical counterexamples still fail. Current district/market checks pass. See `docs/reviews/IN-AP-historical-v2.md`. P03 remains IN_PROGRESS.

## 2026-12-07 P03 historical alias gate reopened

P00–P02 are VERIFIED_LOCAL in the requirements ledger. P03 is IN_PROGRESS and P04 is NOT_STARTED. The historical alias gate for CD-P03-02 takes the approved table, pending candidate, cached AGMARKNET directory and era registry as inputs. Its outputs are a read-only review, a pinned rollback snapshot and a regression-tested restore operation. Production activation requires explicit owner approval of the exact entries hash. All six historical examples failed while 220 current scoped lookups resolved. See `docs/reviews/IN-AP-historical-mapping-candidate.md` and `scripts/validate_candidate_aliases.py`. The original 11 owner checks and market-level transfer evidence remain outstanding.

## 2026-12-07 (Antigravity Session): P03 Weather, Satellites, Coordinates, Backfill & v009 Projections COMPLETE

- **IMD removed (SUPERSEDED via ADR-0006):** Replaced completely with ECMWF IFS (`ecmwf_ifs_0p25`), ECMWF AIFS (`ecmwf_aifs_0p25`), NOAA GFS (`noaa_gfs_0p25`, 4 daily synoptic cycles + 12 variables), Open-Meteo (`open_meteo_daily`, non-commercial personal tier), GDACS (`gdacs_alerts`), NASA POWER (`nasa_power_daily`, all 8 variables), CHIRPS v3.0 (`chirps_v3`, prelim SAT `.tif` & final RNL `.cog` at 0.05 deg), and deterministic KAIROS-derived risk advisories (`issuer="KAIROS"`, `is_official_government_warning=False`).
- **FAO-56 & crop simulation review:** Implemented deterministic FAO-56 Penman-Monteith (`ET0`, `ETc`, Kc, USDA-SCS effective rainfall, soil water balance, irrigation need, GDD, stress indicators) in `src/farmmargin/domain/agrometeorology/fao56.py` and evaluated PCSE/WOFOST vs AquaCrop-OSPy vs DSSAT in `docs/reviews/crop-simulation-evaluation.md`.
- **Soil, DES stats, Satellites (CD-P03-04), Reviewed Docs:** Enabled SoilGrids 2.0 (7 chunked properties x 3 depths), DES regional crop statistics (`des_crop_statistics`), authenticated CDSE Sentinel-2 L2A + Sentinel-1 GRD (real OAuth2 + STAC), USGS/MPC/Element84 Landsat C2 L2 (bounded Planetary Computer SAS COG windows; AWS Requester Pays strictly prohibited), and review-gated document intake (`PENDING_REVIEW` gate).
- **AP Market Coordinates (`189 VERIFIED + PASS`):** Fixed `district_key` (`Sri Potti Sri Ramulu`, `YSR`), 4-hop `P131` harvest, `MDG S.O` regex, and added Geofabrik OSM extract (`ODbL 1.0`) cross-check without overwriting the 146 prior PASS markets (`6/8` SPSR Nellore verified; 0 quarantine). Review report in `docs/reviews/IN-AP-market-coordinates-update.md`.
- **OGD 2014–2025 Backfill & Candidate Alias Table:** Production `IN-AP.yaml` (`55ab917a...`) untouched; generated `IN-AP.candidate-2014-2025.yaml` (`PENDING`, `entries_sha256: 09a91b308fbf1d842dd073e1e67689fbb64ccbcddd451d8945a3bb1e21fd9469`, `740` entries). Review & upstream availability notes (`data.gov.in` timeout; Agmarknet report CAPTCHA-gated) in `docs/reviews/IN-AP-historical-mapping-candidate.md`.
- **P03 Projections, ETL & APIs:** Migration `009_p03_projections` adds 6 `as_of` SQL functions (`weather_observations`, `weather_forecasts`, `soil_priors`, `regional_crop_stats`, `satellite_scenes`, `disaster_events`), `infrastructure/analytics.py` adds `source_events` consumption + Polars/PyArrow Parquet + DuckDB `as_of` queries, plus read-only `/api/v1/sources/manifests` & `/api/v1/sources/coverage`.
- **Verification:** `288` unit/property passed, `11` Docker PostgreSQL/PostGIS/Valkey DB/integration tests passed, `002 -> 009_p03_projections` restore drill passed, identity drill passed, `check_requirements.py` passed, `gitleaks` + `pip-audit` clean, live smoke checks passed across all newly enabled weather, soil, and satellite providers.

## 2026-12-07: IN-AP mapping APPROVED by the owner

The owner explicitly approved the IN-AP market mapping table in chat. The hash was recomputed before recording: entries_sha256 55ab917a66ea42a8463556479a8801550b2f30b257166d02a4d5e58354bc93c1, unchanged; any edit voids the approval. The OGD market-price manifest is now ENABLED (its only blocker was this table). The CD-P03-05 OGD historical backfill is unblocked.

## 2026-12-07 (third round): owner delegates decisions; personal project

- This is the owner's **personal project**, not AVIO's. Compare the options and pick the best; ask only for actions that need the owner's own identity or accounts, and for the mapping approval (55ab917a…, still pending).
- **Boundaries:** OpenStreetMap was chosen (current 28 districts, ODbL). India-WRIS is shelved.
  - All 146 VERIFIED markets PASS the district-polygon check. The 17 conflicts stay HELD.
  - The NASA POWER manifest is ENABLED (runs only when started by the owner).
- **Next:** wire GFS into the runner; SoilGrids adapter (Phase A, CC-BY accepted).

## Owner decisions 2026-12-07 (second round) and progress

- **India-WRIS:** do not ingest, bulk-download, persist or redistribute boundary or Census layers until licensing is established. The permission request is drafted in `docs/drafts/india-wris-permission-request.md` and must NOT be sent without owner approval.
- **Boundary sources:** evaluated in `docs/reviews/IN-AP-boundaries-and-coordinates.md`.
  - LGD is adopted for codes and mandals (26 districts; the 2025 districts are not in LGD yet).
  - G.O.Ms.No.524 is documented; Polavaram is reported only.
  - geoBoundaries is the 2021 vintage, usable for historical validation only.
  - NWDP has no licence terms.
  - The OSM check is deferred (Overpass down).
  - Survey of India terms need a person.
  - Point-in-polygon validation is still blocked, so the weather manifests stay BLOCKED.
- **Versioned districts:** `domain/admin.py` and `IN-AP-admin-history.yaml` (13/26/28 versions with evidence status). Coordinate kinds and `represents` are enforced.
- **Quarantine:** 17 conflicts stay quarantined; none is explained by restructuring. The 391 reversed DoP records are rejected, with evidence and 4 leads that are not promoted.
- **GFS:** forecast model and adapter done (53a79f8). Live smoke passed.
- **CD-P03-05:** `docs/operations/ingestion-scheduling.md` covers free schedulers, the pgpass/secret-store password, and recovery.
- **Mapping:** final approval for 55ab917a… stays pending owner review. The verifier re-run on 2026-12-07 gave an unchanged hash.

## Branch layout and CD-P03-05 weather runner (2026-12-07)

- **Branches:**
  - Backend work is on `feat/farmmargin-backend`, in the worktree `.worktrees/backend` (locally excluded).
  - Frontend work stays on `feat/kairos-frontend` in the main checkout.
  - The backend copies moved out of the frontend checkout are in stash 66bf7ad ("backend-moved-to-feat-farmmargin-backend-2026-12-07").
- **NASA POWER runner done:** ingest credentials setting, `farmmargin.ingest_cli`, cadence, paced dispatch and source report.
- **Verify:** exit 0, with 237 unit/property and 10 PostgreSQL integration tests. The live POWER smoke passed.
- **Manifest:** stays BLOCKED until official boundary checks are done. A boundary source needs an owner decision.
- **Mapping:** final approval for 55ab917a… is pending owner review.
- **Next:** the GFS forecast model.

## CD-P03-03 market coordinates (2026-12-07)

DoP pincode directory (official) plus a Wikidata (CC0) cross-check gives 146 of 220 IN-AP markets VERIFIED (two independent sources agree), 17 CONFLICT (real source errors, held for review) and 57 unverified or without a claim. Those 146 markets need 49 NASA POWER requests a month. 225 unit/property tests pass, plus lint, types and traceability. DB tests were not run because Docker is stopped. Details are in .agent/tasks/CD-P03-03.md. Owner confirmation of both coordinate sources is pending. The paced POWER dispatcher and the reviewed request config are also done (232 unit/property tests pass). Nothing is committed (the branch is feat/kairos-frontend).

## CD-P03-03 offline weather planning (2026-12-07)

Market claim review now produces monthly NASA POWER partition keys with location lineage. Usage is in .agent/tasks/CD-P03-03.md. Backend checks passed: 209 unit/property, 9 DB/integration, Ruff and mypy. Repository-wide formatting reported three frontend scripts. Full phase remains in progress. Next weather dependency is collecting independently sourced, reviewed market coordinates. Final mapping approval and soil/groundwater plan approval remain pending.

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
- **Soil/groundwater engine:** the owner requested it 2026-12-06. Feasibility study at docs/feasibility/soil-groundwater-intelligence.md. AWAITING owner review, and implementation must NOT start before approval.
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

- Current task: CD-P02-01 shared primitives verified locally; CD-00 audit recovery remains incomplete.
- Canonical specification: docs/MASTER_SPEC.md.
- Verified SHA-256: 1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932; original backend prompt identical.
- Historical supplied-source hash difference was already recorded by Antigravity; canonical source was not edited.
- Branch/base revision: main / bf53a3d (full revision in TEST_EVIDENCE.jsonl).
- Preexisting untracked file: AVIO_FarmMargin_Codex_Master_Implementation_Prompt.md; preserved.
- P00: prior VERIFIED_LOCAL inventory retained; doctor and canonical hash independently rechecked.
- P01: IN_PROGRESS on full re-verification; unit/static/real infrastructure checks pass, mandatory local audit incomplete because trivy is absent. Earlier Stage 01 evidence is preserved.
- P02: IN_PROGRESS. Bootstrap retained. Exact money, canonical units, shared result/evidence/uncertainty/preview contracts and deterministic serialization implemented locally.
- P03-P14: NOT_STARTED. All feature/agent/model end-to-end claims remain unverified.
- CD-00 repair: integration command now exits 2 when either isolated test URL is absent, even if Docker runs. Three regression cases passed.
- New test project: farmmargin-codex-1205, ports 15433 and 6380; generated local credentials are in Docker container environment only. Other projects untouched.
- Verification (2026-12-05 UTC): 112 unit/property passed; 5 real integration passed; lint/type and traceability passed. Full verify exit 1, audit exit 2 solely for missing trivy. Log: artifacts/codex_verify_checkpoint.log. Evidence capture completed before its console hit a Unicode rendering error; full output and hash are intact.
- Next task: finish CD-00 audit gate where feasible, then CD-P02-02 schema/migrations. Inspect backend-architecture, database-optimization, dependency-auditing and current P02 source sections before dependency changes.
- Accounting half-up, pilot scope, live OIDC/provider policies and external rights remain unapproved. Demo guard remains enforced.
- No commit or push was made; changes remain reviewable in the working tree.
