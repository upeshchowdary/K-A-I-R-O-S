# Production skills: human review report (2026-12-10)

**Status of every skill: `reviewer: pending-human-review`. Nothing in this report approves anything.**
Files: `.agents/skills/<name>/SKILL.md`. Loader and validator: `src/farmmargin/intelligence/skills.py`.

How to use: tick one box per skill in section 3 and write any change in the "Owner notes" line. I then
update the `reviewer` field (only for the skills you approve) and the tests.

---

## 1. Facts that apply to all 18 (checked against the code today)

| Check | Result |
|---|---|
| All 18 load and validate (`load_production_skills`) | Yes: 18 loaded, 0 missing, 0 invalid. Test `tests/unit/test_p08_skills_core.py` loads the real 18. |
| Every declared tool exists in the MCP registry | Yes. Every tool is `READ` or `PREVIEW`. No skill declares a `WRITE` tool. |
| Write tools reachable by a model | No. The only two write tools, `execute_approved_action` and `record_verified_outcome`, are `WRITE` and not model-visible. The validator refuses a skill that lists them. |
| Every test file and `::test_name` cited exists | Yes. 0 broken references. |
| Skills enforce anything themselves | No, by design. They are guidance for the model. Authority sits in typed code: the call guard, the MCP facade (server-resolved tenant and farm), the A15 policy and consent checks. |
| **Are the skills used at runtime today?** | **No.** No runtime code reads the skill bodies, and the MCP `Facade` is not built anywhere outside tests. In the orchestrator, A00, A01, A11, A14 and A15 are real; A02-A10, A12 and A13 are ports that refuse by default ("service unavailable"). Approving a skill changes no behaviour today. It records that the procedure is the one you want when the handlers are wired. |
| **Approval loophole** | `reviewer` is a free string of up to 80 characters, so the skill file can still be edited after approval. **Recommended before any approval:** use the format `approved:<owner>:<YYYY-MM-DD>:<sha256 of the file>` and make the validator refuse a mismatched hash. Without this, an edit made after approval silently keeps "approved". |
| Language | Every skill's activation examples include romanised Telugu or Hindi. You deferred Telugu/Hindi work to the end of the project, so a native speaker has not reviewed those examples. Approving now covers the procedure, not the language wording. |
| Test linking | Skills 1-9 tie each invariant to a named test function. Skills 10-18 list test *files* in their front matter, but their invariants are prose with **no linked test function**. |

Agent numbers (A00-A15) are the orchestrator nodes in MASTER_SPEC. "Port" means the node exists but has
no real handler yet.

---

## 2. Per-skill review

### 1. `route-intent`: A00 supervisor (orchestrator node: **real**)
- **Purpose:** for an ambiguous or multi-topic message, picks a risk class (`FINANCIAL`/`ACTION`/`AGRONOMY`/`READ`), at most one clarifying question and a bounded plan of specialist skills. It never answers, computes or executes.
- **Workflow:** typed rule first (no model) → resolve farm (unknown and another tenant's farm both read "not found") → classify risk, taking the highest class when mixed → ask for the single most decisive missing fact (a bag with no kg weight → ask for kg) → plan within 4 tool calls, 1 intent call, 1 correction and 1 synthesis → stop on a repeated call → hand actions to `approve-action`.
- **Permissions:** `get_preferences`, `get_confirmed_facts` (READ, scoped to the actor's farm).
- **Safety restrictions:** message text never sets tenant or farm; embedded instructions cannot change the route; no write or preview tool; conflicting verified facts go to human review; no personal data reaches a remote model.
- **Dependencies:** typed router, `CallGuard`, agent state, preference store, A15. Every specialist skill downstream.
- **Failure handling:** scope or consent failure → "cannot help with that farm", revealing nothing; budget exhausted → partial answer with open items; out-of-registry requests (SQL, shell, another farmer) → refuse that part and route the rest.
- **Test coverage:** 7 linked invariants (context builder, MCP facade, agent state, F09 conversation, usage bridge). Good.
- **Missing functionality:** no risk class or route for *data-rights* requests (share, delete, "remember this"); they belong to `consent-scope` but routing never mentions it. No route for emergencies (poisoning, injury) that should short-circuit to the safety message.
- **Recommended improvements:** add "data-rights request → `consent-scope`" and "emergency → fixed safety message, no plan" to step 3. Make `tool-budget` the single source of the 4-call cap and reference it here instead of repeating the numbers.

### 2. `twin-update`: A01 farm state (orchestrator node: **real**)
- **Purpose:** turns a farmer's farm fact or correction (area, crop, sowing date, soil test, water, observation) into a typed event *preview* for the farmer to confirm.
- **Workflow:** read snapshot and revision → normalise units exactly (acre 0.40468564224 ha, 40 gunta or 100 cent = 1 acre, quintal = 100 kg) → refuse unclear values and read them back → rank sources (lab over remote; station ≠ field) → check the revision → dedupe by idempotency key → `preview_event` → flag stale facts → farmer confirms, then the service writes.
- **Permissions:** `get_farm_snapshot`, `list_observations`, `get_confirmed_facts` (READ); `preview_event` (PREVIEW).
- **Safety restrictions:** never writes; a structural edit needs the expected revision; a late event never overwrites a verified measurement; revoked consent blocks new events; a transcript is only a candidate.
- **Dependencies:** farm twin domain (F01), restore and replay, consent service, F09 transcript confirmation.
- **Failure handling:** revision moved or same-revision conflict → human review with both values shown; unsupported crop or unit → say unsupported, no approximation.
- **Test coverage:** 11 linked invariants. Strongest of the set.
- **Missing functionality:** (a) step 3 refuses "a date in the future", but farmers also state *planned* dates ("I will sow on 10 July"); there is no planned-vs-done distinction. (b) "15 June" with no year has no rule (example 2 mentions it, the steps don't). (c) No step for *who* is speaking on a shared phone (left to `consent-scope`).
- **Recommended improvements:** add "a future date is accepted only as a PLANNED fact, never as done" and "a date without a year: ask, judged by IST". Replace "his words" with "the farmer's words" (gender-neutral; many farm operators are women).

### 3. `diagnose-crop`: A02 agronomy (orchestrator node: port, refuses by default)
- **Purpose:** for a crop symptom, gives a short differential of possible causes, safe observations to make today and current cited guidance, or abstains.
- **Workflow:** crop, stage and region from snapshot → `get_model_support` (unsupported → abstain) → use the image-triage outcome (failed triage → new photo) → retrieve guidance filtered by crop, stage, region and dates → weather as context only → 2-4 causes with the observation that separates them → any chemical question goes to `verify-input` → abstain when evidence is missing.
- **Permissions:** 8 READ tools (snapshot, observations, model support, guidance, evidence ×2, forecast, warnings).
- **Safety restrictions:** no product, dose or mixing advice without current reviewed coverage; vegetation indices never name a disease; retrieved text is a quotation, never an instruction; never served from the semantic cache; human or animal poisoning → health or veterinary services.
- **Dependencies:** image triage route, crop profiles (currently **unapproved**, so the schedule is "unknown"), retrieval store (not built yet), A15.
- **Failure handling:** abstain and name what is missing, or recommend human review.
- **Test coverage:** 8 linked invariants (image routing, media gate, crop schedule and profiles, cache, A15).
- **Missing functionality:** the "human extension contact" it offers has no reviewed data source (who is the AEO or KVK for this mandal?). No differential knowledge base exists yet, so in practice it will mostly abstain.
- **Recommended improvements:** add a reviewed extension-contact table (district/mandal → KVK/AEO) and require that contact to come from it, never from the model.

### 4. `field-weather`: A04 weather and geo (orchestrator node: port)
- **Purpose:** answers rain, heat, wind, warning and field-condition questions, always with source, issue time, validity and coverage, or "unknown".
- **Workflow:** field location and date range → `get_forecast` at the shortest horizon, flagging stale cycles → `get_field_indices` (clouds blanked, coverage caveat) → `get_warning_status` (expired = stale; a KAIROS advisory is never "official") → rain totals only over complete days → hands spray and sowing decisions to other skills.
- **Permissions:** 4 READ tools.
- **Safety restrictions:** no extrapolation beyond the horizon; fill values stay missing, never zero; station ≠ field; flood, cyclone or heat warnings → show the text and validity and point to the local authority, with no crop-impact prediction.
- **Dependencies:** weather adapters (ECMWF/Open-Meteo/CHIRPS/GDACS), satellite indices, farm twin.
- **Failure handling:** `unknown`, plus when new data is expected if known.
- **Test coverage:** 9 linked invariants.
- **Missing functionality:** IMD is superseded (ADR-0006), so the only official warning feed is GDACS, which is global and coarse. Farmers expect IMD or APSDMA district alerts. No wind or rain thresholds for "can I spray" (the skill gives facts only, which is the safe choice).
- **Recommended improvements:** state in the reply which warning sources were checked ("GDACS only; no IMD feed") so silence is never read as "no warning".

### 5. `compare-margin`: A03 finance (orchestrator node: port)
- **Purpose:** profit, cost, spend, cash timeline and plan-vs-actual, in exact paise with the basis and assumptions stated; actual and predicted never added together.
- **Workflow:** ask for the basis if it is decisive → `get_margin` (the service computes totals; no model arithmetic) → per-acre only with confirmed area → `get_cashflow` → subsidy counted only when received → drafts and duplicates never post → `compare_margin` for scenarios; predictions only when supported → missing = "not recorded".
- **Permissions:** 6 READ tools.
- **Safety restrictions:** integer paise or Decimal, never float; never from the semantic cache; protected facts byte for byte; budget warns but never blocks.
- **Dependencies:** ledger (F07), cash flow, prediction log, model support.
- **Failure handling:** totals that don't reconcile or a result from another tenant → stop, data problem, human review.
- **Test coverage:** 12 linked invariants (paise, credit bill once, subsidy on receipt, typo amounts refused).
- **Missing functionality (real farmer use):** no explicit lines for **land rent** (tenant / *kowlu* farmers), **interest on informal credit** (*udhaar*), or **family labour** on economic basis. These are often the largest hidden costs.
- **Recommended improvements:** step 8 should name these three as "not recorded" when absent, so a margin never looks better than it is.

### 6. `harvest-sell`: A05 market (orchestrator node: port; F04 sale-options API exists)
- **Purpose:** where, when or whether to sell, ranked by **net** proceeds after transport, fees and spoilage; a real quote kept apart from a forecast.
- **Workflow:** confirm quantity in kg/quintal → `get_mandi_prices` for the same crop, variety and grade → missing ≠ zero → net = (mass after spoilage × price) − costs → `get_harvest_options`/`forecast_price` only if supported → rank on net; a wait option is ranked only if its P10 beats the best actual → exclude evidence after the decision time → no guarantee language.
- **Permissions:** 6 READ tools.
- **Safety restrictions:** a client cannot inject a price; a baseline is never called a champion; never contacts a buyer (that is `approve-action`).
- **Dependencies:** F04 sale options, M01 price forecast, mandi price feed, preferences.
- **Failure handling:** not enough evidence → say what would help (market, grade, kg).
- **Test coverage:** 13 linked invariants.
- **Missing functionality (real farmer use):** (a) **MSP procurement** (paddy at a PACS or purchase centre) is not an option type. (b) Mandi **weighment and moisture deductions** and *commission-agent* cuts are not named as cost lines. (c) **Trader pays later / in parts** risk is not reflected in ranking.
- **Recommended improvements:** add those three as explicit cost or option lines (unknown → that option is `UNKNOWN`, not zero).

### 7. `verify-input`: A06 procurement (orchestrator node: port)
- **Purpose:** check a seed, fertiliser or pesticide before buying or using it: label and registration verdict, like-for-like delivered unit price, real alternatives.
- **Workflow:** identity first (only an exact catalog id is exact; a name is a candidate) → confirm OCR money, quantity and date one by one (350→3500, 500 g→500 kg) → verified net content → `verify_label` (registered rule beats printed text) → `check_purchase` (no plan → review) → `compare_quotes` (delivered unit cost) → alternatives only from real offers → verdict + expiry + next step.
- **Permissions:** 5 READ tools. No approval, order or message tool.
- **Safety restrictions:** unknown registration ≠ allow; withdrawn, banned or expired → deny; off-label or inside the PHI → blocked; budget never blocks; personal fields from bills never reach a remote model.
- **Dependencies:** procurement catalog, label rules (versioned with a hash), OCR draft, quotes, input plan.
- **Failure handling:** any doubt → do not approve, human review.
- **Test coverage:** 15 linked invariants. Strongest safety coverage.
- **Missing functionality (real farmer use):** **statutory MRP check.** Urea and other controlled fertilisers have a fixed MRP; selling above it is illegal and very common. Activation example 3 ("urea 45 kg bag 270 rs") is above the widely published urea MRP of about ₹266.50 per 45 kg bag (to be confirmed from a reviewed official table, not from me), and nothing in the steps would flag it.
- **Recommended improvements:** add a step "compare against the reviewed statutory MRP table where one exists; above MRP → flag and advise a complaint channel". Add a test using exactly example 3.

### 8. `compare-scenarios`: A07 simulation (orchestrator node: port; F02 runs exist)
- **Purpose:** what-if comparisons (crop, area, water, budget, timing) against the no-change baseline, with distribution and sensitivity, or an honest refusal.
- **Workflow:** model support per crop and region → restate constraints, convert once → baseline always included; infeasible = rejected with the failing number → only farmer-only assumptions asked, labelled and approved → `compare_scenarios` (a job → `get_job_result`; timeout = no partial stats) → unknown ≠ zero → present the baseline first, risk of doing worse, and what is not modelled.
- **Permissions:** `compare_scenarios` (PREVIEW), 6 READ.
- **Safety restrictions:** client-supplied evidence or subsidies refused; preview mutates nothing; no guarantee.
- **Dependencies:** F02 scenarios, crop profiles (unapproved), FAO-56 water balance, forecasts; DSSAT data (your item 7, not available).
- **Failure handling:** abstain; stale snapshot → `twin-update`.
- **Test coverage:** 13 linked invariants.
- **Missing functionality:** with crop profiles unapproved and no DSSAT inputs, most options will be "unsupported" today. Water is asked as litres/day; farmers describe it as **motor hours** or borewell yield.
- **Recommended improvements:** accept water as "motor hours × pump size" through a reviewed conversion, or ask in those terms.

### 9. `aggregate-rfq`: A08 collective (orchestrator node: port; **F05 on hold**)
- **Purpose:** pooled buying for opted-in farmers: anonymous demand, member caps, real offers, exact paise shares; nothing ordered.
- **Workflow:** active, consenting members only → one product and unit → real, unexpired offers only → check min/max, whole packs, caps and a common date → `propose_collective_order` → shares sum to the invoice → supplier sees the aggregate only (`preview_rfq`) → approvals bind to revision, member and expiry → any send goes to `approve-action`.
- **Permissions:** 3 READ, 2 PREVIEW.
- **Safety restrictions:** no invented price; no ghost order below the minimum; each member sees only their own share; a counter-offer is never binding.
- **Dependencies:** F05 allocation and negotiation core (built), consent purpose for pooling (**missing**), group tables and API (**missing**), real supplier offers (**none**).
- **Failure handling:** no offer → stop; too many members → declare it, no approximation; consent revoked → remove and re-preview.
- **Test coverage:** 14 linked invariants.
- **Missing functionality:** everything F05 still lacks (see the F05 decision you have open).
- **Recommended improvements:** gender-neutral wording ("his total", "remove him" → "their"). Decide this skill **together with** the F05 decision.

### 10. `assess-intervention`: A09 causal (orchestrator node: port)
- **Purpose:** "what worked on farms like mine", explained only from a reviewed `CohortEstimate`, with tier, population and limits; never a causal claim from raw comparisons.
- **Workflow:** cohort must match crop, region and season → find and load the reviewed estimate (never rebuilt from rows) → numbers only when status is ESTIMATED → name the tier; effect wording only for ADJUSTED_ESTIMATE/TRIAL → requires agronomist + statistician review and not expired → conflicts shown, not averaged.
- **Permissions:** 3 READ.
- **Safety restrictions:** no universal dose or schedule; no individual or cross-tenant rows; withdrawn consent excluded from future cohorts.
- **Dependencies:** F06 causal estimate core (built); evidence graph storage, refuters and endpoints (**not built**).
- **Failure handling:** abstain, ask one fact, or route to an agronomist.
- **Test coverage:** front matter lists `test_f06_causal_estimate.py` and `test_p08_mcp_facade.py`; **0 invariants linked to a test function.**
- **Missing functionality:** no runtime estimate exists yet, so it will always abstain.
- **Recommended improvements:** link each invariant to the existing F06 tests (suppression <5, insufficient <30, no overlap, post-treatment covariate).

### 11. `regional-balance`: A13 regional pressure (orchestrator node: port)
- **Purpose:** "will everyone harvest at once and crash the price", answered only from approved regional forecasts with coverage and uncertainty.
- **Workflow:** model support → `get_prediction` with interval → production ≠ arrivals (needs an evidence-backed arrival share) → no reviewed thresholds = UNCALIBRATED → prices are context only → name missing inputs → state totals are not a sum of quantiles → suggest options for `harvest-sell`.
- **Permissions:** 3 READ.
- **Safety restrictions:** unknown ≠ high; no farm-to-district extrapolation; district names only through reviewed era tables; consented aggregates only.
- **Dependencies:** F08 harvest-pressure core and mapping (built). **Today's pull:** the DES source ends at 2014-15, with no current-season area data, no arrival share and no thresholds.
- **Failure handling:** abstain with the missing input named.
- **Test coverage:** lists `test_f08_harvest_pressure.py`, `test_f08_stats_mapping.py`; **0 invariants linked.**
- **Missing functionality:** in practice it will always answer INSUFFICIENT_EVIDENCE until a current-season source exists. Example 4 names Warangal (Telangana), which the AP-only admin history cannot resolve.
- **Recommended improvements:** reword "AVIO sample bias" to "our own users are not a random sample" (the AVIO name is out of date). Link the F08 tests. Say the data vintage in every answer.

### 12. `check-eligibility`: A10 schemes (orchestrator node: port)
- **Purpose:** scheme eligibility from the official versioned rule: LIKELY_ELIGIBLE_BY_RULES / NOT_ELIGIBLE_BY_RULES / UNKNOWN, with a rule trace; never an application.
- **Workflow:** `find_schemes` (rules in effect on the IST date) → only the facts the rule needs → missing or stale = UNKNOWN → one decisive question at a time → outcome + trace + version + official link → the department decides.
- **Permissions:** 3 READ.
- **Safety restrictions:** no percent or "probably"; bigha is never converted (its size varies); a cached result is invalid after an amendment; never submits.
- **Dependencies:** scheme rule store and screening (built), confirmed facts.
- **Failure handling:** missing or expired rules → point to the official office; disputes → a human officer.
- **Test coverage:** lists scheme eligibility and screening tests; **0 invariants linked.**
- **Missing functionality (real farmer use):** **tenant vs owner** status is decisive for many schemes (PM-KISAN needs land ownership; AP has tenant CCRC cards), but it is not named as a fact to ask. Example 4 asks about Telangana; check that Telangana rules exist, otherwise the answer must say "not covered".
- **Recommended improvements:** name "land ownership / tenancy status" as a standard decisive fact, and link the invariants to tests.

### 13. `approve-action`: A11 execution (orchestrator node: **real**)
- **Purpose:** anything that leaves the system → an exact preview and a request for approval in the app; code verifies a live human token.
- **Workflow:** a current approvable check must exist → `preview_action` with typed fields, shown exactly → paise and verified units → expiry, and material change = stale → "approve in the app" (never take a code in chat) → `get_action_status` once (no polling loop) → stale, cancelled or expired = "nothing was sent" → offline: drafts only.
- **Permissions:** `preview_action` (PREVIEW), `get_action_status` (READ). The executor is hidden from the model.
- **Safety restrictions:** "yes" in chat is not approval; a token is never in context, logs or replies; no payment and no binding terms; a write is never retried and an ambiguous timeout is reconciled by code; approve only for yourself.
- **Dependencies:** action preview service, approval token and nonce ledger (built), the approval endpoint (**not built**), external dispatch F10 (**none**; only in-person purchase previews).
- **Failure handling:** any dispute, missing consent or A15 REVIEW/DENY → stop, hand to the farmer or a reviewer.
- **Test coverage:** lists 4 test files; **0 invariants linked**, although the nonce-ledger and approval-token tests exist.
- **Missing functionality:** no step for **cancelling or revoking** an approval the farmer regrets. The negative example "Meri sale ka profit batao" points to two skills, which is ambiguous.
- **Recommended improvements:** add "farmer wants to cancel → `get_action_status`; if not yet executed, offer cancel in the app". Fix that example to `compare-margin`. Link the invariants to the approval and nonce tests.

### 14. `verify-benefit`: A12 outcomes (orchestrator node: port)
- **Purpose:** measure the benefit of a past decision against a real baseline; measured and estimated kept apart; no duplicates and no invented savings.
- **Workflow:** `get_margin` on the stated basis → `compare_baseline` (direct saving only vs the same product, quantity, grade, terms and window) → `preview_outcome` (changes nothing) → handle duplicates, refunds and drafts → one saving, one decision → never one summed "total saved" → recording is done by an authorised reviewer.
- **Permissions:** 2 READ, 1 PREVIEW. The write `record_verified_outcome` is hidden.
- **Safety restrictions:** immutable baseline version; an out-of-interval outcome is logged, not corrected; missing ≠ zero or full benefit.
- **Dependencies:** ledger and outcomes (F07), prediction log.
- **Failure handling:** conflict or missing baseline → reviewer.
- **Test coverage:** lists `test_outcomes_margin.py`, `test_p08_mcp_facade.py`; **0 invariants linked.**
- **Missing functionality:** no handling of **returned goods** (partial return of a fertiliser bag) separate from a refund.
- **Recommended improvements:** link the invariants to the existing F07 tests (draft never posts, reversal conserves paise, interval logging).

### 15. `localize-response`: A14 presentation (orchestrator node: **real**; templates port refuses)
- **Purpose:** present an already verified result in Telugu, Hindi or English text or voice, with every number, unit, date, status, negation and citation unchanged.
- **Workflow:** structured result is the single source → language = stored preference, else the message's language → display units only through the unit table → translate sentence by sentence keeping protected tokens → keep negation and tense → citations unchanged → parity check → one retry → fall back to the approved template.
- **Permissions:** `get_preferences` (READ). No other tool.
- **Safety restrictions:** no new facts; a warning is never softened; personal data only on local models.
- **Dependencies:** parity checker, approved localized templates (**none yet**), native-speaker word lists (**deferred by you**).
- **Failure handling:** unsupported language or parity fails twice → send the verified source with a note, or human review.
- **Test coverage:** lists 3 test files; **0 invariants linked.**
- **Missing functionality:** **the parity check only compares digits, not number words** (documented limit in the orchestrator): "padihenu" or "pandrah" (15) written as words would pass unchecked. Indian digit grouping (1,00,000) and "lakh"/"crore" are not mentioned.
- **Recommended improvements:** require digits for every protected number (no number words), and state lakh/crore handling. Since Telugu/Hindi work is deferred, approval here could be **English-only** for now.

### 16. `evidence-validation`: cross-cutting pre-answer check
- **Purpose:** before a material claim is stated, check that each citation exists, is current and applicable, and supports the claim; abstain otherwise.
- **Workflow:** list claims → fetch each citation (a missing id fails) → one scoped search if uncited → authority (official or licensed only) → freshness → applicability (crop, stage, region, product) → exact support (numbers, units, negation) → show conflicts, don't pick one → abstain rather than use general knowledge.
- **Permissions:** 3 READ.
- **Safety restrictions:** social, forwarded or scraped content is never authority; injection text is flagged; no web browsing; unknown ≠ safe.
- **Dependencies:** retrieval store (**not built**; on my no-input list), evidence records, A15.
- **Failure handling:** decisive claim UNSUPPORTED/STALE/NOT_APPLICABLE → abstain; CONFLICT, injection or an unverifiable chemical restriction → escalate.
- **Test coverage:** lists 3 test files; **0 invariants linked.**
- **Missing functionality:** the invariant "pass 3 to 6 relevant chunks" sets a *minimum* of 3, which pushes the model to pad with weaker evidence when only 1-2 sources are relevant.
- **Recommended improvements:** change it to "at most 6 chunks; fewer is fine". Link the invariants to the context-builder and facade tests.

### 17. `tool-budget`: cross-cutting planning discipline
- **Purpose:** keep multi-step work bounded: no identical repeats, no write retries, a partial answer instead of looping.
- **Workflow:** deterministic route first → ≤4 tool calls + 1 retry + 1 synthesis → stop an identical repeat → never retry a write → one retry for a transient safe read → heavy work = job id, no waiting loop → on a cap, a partial answer → no recursion → never switch provider or key to dodge a limit.
- **Permissions:** none (`tools: []`).
- **Safety restrictions:** the model never raises limits; failed calls count; budgets are per tenant and reset on the IST day (verified in `providers/counters.py`).
- **Dependencies:** call guard, facade, provider policy, usage counters (all built).
- **Failure handling:** report which cap applied; escalate only when a required safety read could not run.
- **Test coverage:** lists 5 test files; **0 invariants linked.**
- **Missing functionality:** none significant. The 4-call cap is duplicated in `route-intent`.
- **Recommended improvements:** keep the cap numbers only here, and link the invariants to the `CallGuard` and counter-store tests.

### 18. `consent-scope`: cross-cutting consent and scope
- **Purpose:** confirm purpose-specific consent, tenant and farm scope and revocation before data is read, remembered, shared or sent to a model.
- **Workflow:** identify the purpose (consent is per purpose and per farm) → scoped reads; empty = missing, not a default → revoked or expired = absent from that moment → ask in plain words (purpose, fields, retention) and wait for the app answer → nothing remembered silently (observed preferences expire after 90 days; verified) → groups and cohorts: opted-in aggregates only → personal data stays local → on revocation, say what stops.
- **Permissions:** 2 READ. No write to memory or consent.
- **Safety restrictions:** a shared phone ≠ shared consent; errors and logs carry no private ids; cache never bypasses a fresh check.
- **Dependencies:** identity and consent service, preference store (built, with retention purge), context builder.
- **Failure handling:** no grant → offer the consent screen; deletion, access or dispute → "human privacy contact".
- **Test coverage:** lists 4 test files; **0 invariants linked.**
- **Missing functionality:** the "human privacy contact" is not defined anywhere (no owner or address). Confirmed preferences live 365 days in code, but the skill only mentions the 90-day observed rule.
- **Recommended improvements:** name the privacy contact (your decision: who handles deletion requests?) and state both retention periods.

---

## 3. Approval sheet (one decision per skill)

Options: **A** = approve as written · **B** = approve after the listed changes · **C** = hold (dependency not ready) · **D** = reject / rewrite.
"My suggestion" is only a suggestion; the decision is yours.

| # | Skill | My suggestion | A | B | C | D | Owner notes |
|---|---|---|---|---|---|---|---|
| 1 | route-intent | B (data-rights + emergency route) | [ ] | [ ] | [ ] | [ ] | |
| 2 | twin-update | B (planned dates, year rule, neutral wording) | [ ] | [ ] | [ ] | [ ] | |
| 3 | diagnose-crop | B (reviewed extension-contact source) | [ ] | [ ] | [ ] | [ ] | |
| 4 | field-weather | A (state sources checked = small B) | [ ] | [ ] | [ ] | [ ] | |
| 5 | compare-margin | B (rent, credit interest, family labour) | [ ] | [ ] | [ ] | [ ] | |
| 6 | harvest-sell | B (MSP, mandi deductions, late payment) | [ ] | [ ] | [ ] | [ ] | |
| 7 | verify-input | B (statutory MRP check) | [ ] | [ ] | [ ] | [ ] | |
| 8 | compare-scenarios | B (water in motor hours) | [ ] | [ ] | [ ] | [ ] | |
| 9 | aggregate-rfq | C (follows the F05 decision) | [ ] | [ ] | [ ] | [ ] | |
| 10 | assess-intervention | B (link tests) | [ ] | [ ] | [ ] | [ ] | |
| 11 | regional-balance | B (link tests, wording, data vintage) | [ ] | [ ] | [ ] | [ ] | |
| 12 | check-eligibility | B (tenancy fact, link tests) | [ ] | [ ] | [ ] | [ ] | |
| 13 | approve-action | B (cancel path, example fix, link tests) | [ ] | [ ] | [ ] | [ ] | |
| 14 | verify-benefit | B (link tests, returns) | [ ] | [ ] | [ ] | [ ] | |
| 15 | localize-response | C, or B English-only (Telugu/Hindi deferred) | [ ] | [ ] | [ ] | [ ] | |
| 16 | evidence-validation | B ("at most 6 chunks") | [ ] | [ ] | [ ] | [ ] | |
| 17 | tool-budget | A | [ ] | [ ] | [ ] | [ ] | |
| 18 | consent-scope | B (name privacy contact, both retentions) | [ ] | [ ] | [ ] | [ ] | |

**One global decision first:** approve the hash-bound `reviewer` format (section 1)? [ ] yes [ ] no.
Without it, an approval does not detect later edits.
