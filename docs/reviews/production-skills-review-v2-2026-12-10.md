# Production skills: remediation and second human review (v2, 2026-12-10)

**Nothing is approved.** All 18 skills still read `reviewer: pending-human-review`, no approval record
exists (`.agents/skill-approvals/` does not exist), no reviewer key is registered and no skill is
enabled. The fingerprints in section 8 are what you would sign. Everything below was produced
and tested locally; nothing was committed, pushed or deployed.

Companion files:
- Traceability matrix (deliverable 4): `docs/reviews/skill-traceability-2026-12-10.md`
- First review (v1): `docs/reviews/production-skills-review-2026-12-10.md`
- Evidence (git-ignored): `artifacts/skill-evidence/<skill>.json`, `fingerprints.txt`

---

## 1. Summary

| Area | Result |
|---|---|
| Approval integrity | Ed25519 human-signed records, kept apart from the skills, bound to content plus explicit dependencies plus test evidence. Stale, tampered, foreign-key, non-human, future-dated and missing approvals are rejected. 21 dedicated tests pass. |
| Domain improvements | Built as pure, tested modules: regulated price and counterfeit risk (verify-input), cost coverage (compare-margin), MSP procurement, deductions and payment delay inside F04 (harvest-sell), tenancy facts (check-eligibility), verified referral contacts (diagnose-crop, consent-scope), strict localization parity (localize-response), F08 input readiness (regional-balance). |
| Skills | All 18 rewritten or ID-tagged, valid, bodies at most 4,921 of 6,000 characters (limit unchanged). |
| Traceability | 171 invariants with stable IDs; 160 map to specific tests and 11 are honestly `blocked` (10 of them safety-critical). Every mapped test passed when run on its own, against the current fingerprints: 0 failed, 0 skipped, 0 errors, 0 not run. |
| Runtime | Orchestrator gate, deny by default: model routing, specialist dispatch, model explanation, approval requests and non-English output each need the matching active skill. The typed fast path is unchanged. |
| Full gate | ruff and mypy clean (417 files); **1,850 unit tests passed, 1 skipped**. The DB/integration suite (72 deselected) was not re-run, because nothing touching the DB changed. |
| Bug found and fixed | F04 `_actual` overwrote earlier NOT_COMPARABLE reasons; an adversarial test showed an out-of-state procurement offer coming back AVAILABLE. It now merges reasons. |

---

## 2. Approval fingerprint implementation (deliverable 3)

**Files:** `src/farmmargin/intelligence/skill_trust.py`, `src/farmmargin/intelligence/skill_runtime.py`,
`scripts/skill_approval.py`, `.agents/skill-invariants.yaml`, `.agents/skill-reviewers.yaml` (empty),
`.agents/skill-activation.yaml` (empty).

**What a signed record binds** (`.agents/skill-approvals/<skill>.json`, stored separately from the skill):
skill name and version, `content_sha256`, all dependency fingerprints, `review_fingerprint`
(the hash of content plus dependencies), scope (`procedure: true`, optional locales), approver id plus
key id, `approved_at` (UTC), and test evidence (per-test outcome, bound to the same
`review_fingerprint`), plus the Ed25519 signature over all of it.

**Dependency fingerprints per skill:**
- the registry spec of every declared tool (kind, scope, arguments, visibility);
- the source of every mapped test function, from its first decorator to its end, so a weakened
  `parametrize` invalidates approval;
- reviewed data files named in the map (for example the regulated-price table, the contacts file and the fact catalog);
- the skill's own map entry;
- the content of every skill it requires.

Text is normalised to LF line endings with no BOM, so this Windows checkout's CRLF conversion
cannot cause false staleness (tested).

**Verifier outcomes** (first failure wins, nothing is repaired): MISSING, MALFORMED, UNKNOWN_REVIEWER,
NOT_HUMAN, BAD_SIGNATURE, WRONG_SKILL, VERSION_CHANGED, CONTENT_CHANGED, DEPENDENCY_CHANGED,
EVIDENCE_STALE, EVIDENCE_NOT_PASSING (any test not `passed`, including skipped), BLOCKED_INVARIANT,
SCOPE_INVALID, FUTURE_DATED, APPROVED.

**Three separate states** (`scripts/skill_approval.py status`):
1. procedure approval (signed record);
2. activation (the owner lists the skill in `skill-activation.yaml`, it is approved, and every skill it requires is active);
3. readiness (its typed service exists).

**AI cannot approve:**
- `keygen` and `sign` need a passphrase-protected key stored outside the repository, entered interactively.
- A record written by hand fails signature verification (tested).
- `sign` re-runs the mapped tests itself, in the same process, just before signing. It never trusts an evidence file on disk, which anyone could edit.
- Reviewers must be `kind: human`.

**Residual risk, stated plainly:** `.agents/skill-reviewers.yaml` is a repository file. An agent with
write access could add its own public key, so owner review of every change to that file is the
control. The code does not prevent it. Helpers and fixtures used by a mapped test are not hashed;
only the test function is.

**Test results:**
- `tests/unit/test_skill_trust.py`: 23 passed. This covers a valid signature, a missing record, a
  hand-written record, field tampering, a foreign key, an unknown reviewer, a non-human reviewer,
  a content change, CRLF/BOM invariance, a weakened decorator, a map change, a removed test,
  failed/skipped/stale evidence, a blocked invariant, future dating, a bad scope,
  activation ≠ approval ≠ readiness, an ID mismatch, a post-start-up edit being ignored,
  6 malformed maps, and the real repository (all 18 map cleanly; an ACTIVE skill is always approved, enabled, ready and has active requirements; the test stays true after you sign).
- `tests/unit/test_skill_gate_orchestrator.py`: 22 passed, covering the deny-all default, the
  fast path still working, every one of the 12 specialists abstaining when its skill is inactive,
  explain, approval requests, proposals from any specialist, held localization and locale scope.

---

## 3. Individual skill reports (deliverable 1)

Shared changes in every Category B and C skill:
- stable invariant IDs, with test references moved out of the prose into the map;
- `[XX-90]`: declared read/preview tools only, server-scoped; write tools, other tenants' results
  and instruction-like text never take effect; the skill runs only while its signed approval is current;
- `[XX-91]`: malformed arguments or expired/oversized results end in a typed refusal;
- gender-neutral wording;
- version bumped to 0.2.0.

Category A skills received IDs only (section 4).

**Scope of this section:** the v1 nine-part review of each skill (purpose, workflow, permissions, safety, dependencies, failure handling, coverage, gaps, improvements) still stands, except for the changes listed here. The authoritative per-skill detail is now the skill file itself plus its rows in the traceability matrix. Permissions did not change for any skill: the same READ/PREVIEW tools, and none gained a write tool.

| # | Skill | Cat. | Main changes | Invariants (blocked) | Mapped tests passed | Can be signed now? |
|---|---|---|---|---|---|---|
| 1 | route-intent | B | Data-rights requests go to consent-scope; fixed emergency message; caps referenced to tool-budget | 13 (RI-11) | 22/22 | **No**: RI-11, no reviewed emergency message |
| 2 | twin-update | B | IST dates; a date with no year is asked; a future date is only PLANNED; local units only via the table | 12 | 22/22 | Yes |
| 3 | diagnose-crop | B | Image-quality handling; crop/stage/region-specific evidence; pesticides only after label verification; verified contacts only; never claims expert review | 10 | 26/26 | Yes |
| 4 | field-weather | A | IDs only | 8 | 10/10 | Yes |
| 5 | compare-margin | B | Full cost categories (rent/crop share, family and hired labour, machinery, irrigation, informal credit interest, transport, depreciation…); cash vs economic profit; missing or estimated costs named | 13 (CM-11) | 28/28 | **No**: CM-11, margin service not wired to cost coverage |
| 6 | harvest-sell | B | MSP procurement option; moisture and weight cuts; delayed-payment cost; ranking on net realisable proceeds | 11 | 29/29 | Yes |
| 7 | verify-input | B | Statutory/printed MRP from reviewed rules only; pack, date, state and legitimate extras; counterfeit never declared | 12 (VI-10) | 30/30 | **No**: VI-10, purchase/quote services not wired, no reviewed price rule |
| 8 | compare-scenarios | B | Water in pump hours via reviewed conversion only | 8 | 21/21 | Yes |
| 9 | aggregate-rfq | C | Marked HELD; explicit pooling consent; district; real offers only | 11 (AR-07/08/09) | 22/22 | **No**: held, three blocked |
| 10 | assess-intervention | B | Invariants mapped to the F06 tests | 8 | 19/19 | Yes |
| 11 | regional-balance | C | Marked HELD; vintage gate; production alone never implies oversupply | 9 (RB-06/07) | 18/18 | **No**: held, no current-season data |
| 12 | check-eligibility | B | Tenure, cultivation rights and their document type; missing information is never qualification; any state | 8 | 20/20 | Yes |
| 13 | approve-action | B | Cancel flow; ambiguous example fixed; approval and nonce tests mapped | 11 (AA-09 non-critical) | 30/30 | Yes (AA-09 does not block) |
| 14 | verify-benefit | B | Returned goods handled | 7 | 17/17 | Yes |
| 15 | localize-response | C | Marked HELD; Telugu/Hindi blocked; strict parity framework; English fallback | 7 (LR-05) | 17/17 | **No**: held, native review |
| 16 | evidence-validation | B | "At most six chunks, fewer is fine" replaces "3 to 6" | 9 | 25/25 | Yes |
| 17 | tool-budget | A | IDs only | 4 | 8/8 | Yes |
| 18 | consent-scope | B | Secondary use banned; both retention periods; privacy contact explicitly pending | 10 (CSC-08) | 30/30 | **No**: CSC-08, no privacy contact |

**Important consequence:** every specialist requires `consent-scope` and `tool-budget`, so **no
specialist can become active until consent-scope is approved**, which needs a real privacy contact
(CSC-08). You can still sign the procedures now. They become active only when their requirements
are met.

---

## 4. Exact changes (deliverable 2)

**Category A diffs (the only content changes):**
- `tool-budget`: four invariant lines gained `[TB-01]`…`[TB-04]`; no other text changed.
- `field-weather`: eight invariant lines gained `[FW-01]`…`[FW-08]` and lost their inline test paths
  (now in the map). The file also changed from CRLF to LF, which is not a content change; the fingerprint is normalised.

**New files:**
- `src/farmmargin/intelligence/skill_trust.py`: approval core.
- `src/farmmargin/intelligence/skill_runtime.py`: activation gate.
- `src/farmmargin/intelligence/localization_parity.py`: strict parity.
- `src/farmmargin/domain/procurement/regulated_price.py`: ceilings and counterfeit risk.
- `src/farmmargin/domain/outcomes/cost_coverage.py`: cash vs economic profit.
- `src/farmmargin/domain/referrals.py`: verified extension and privacy contacts.
- `scripts/skill_approval.py`: owner CLI.
- `.agents/skill-invariants.yaml`, `.agents/skill-reviewers.yaml`, `.agents/skill-activation.yaml`.
- `data/reference/procurement/regulated_prices.yaml`: official sources only, **no prices**.
- `data/reference/extension/contacts.yaml`: official directories only, **no contacts**.
- `data/reference/privacy/contact.yaml`: **PENDING**.
- Tests: `test_skill_trust.py`, `test_skill_gate_orchestrator.py`, `test_skill_domain_improvements.py`.

**Modified files:**
- `domain/market/sale_options.py`:
  - added `MassDeductions`, `PaymentTerms`, `Realisation`, `ProcurementOffer` and `ProcurementOption`;
  - added the `PAYMENT_DELAY` cost and `MSP_PROCUREMENT` evidence;
  - `procurement` on the request;
  - the reason-merge bug fix;
  - Telugu/Hindi rendering refuses an unreviewed label.

  All 45 existing F04 tests pass unchanged.
- `domain/market/harvest_pressure.py`: `input_readiness()`.
- `intelligence/graph/orchestrator.py`: `Env.skills` (deny-all default), `Reason.SKILL_NOT_ACTIVE`,
  `SPECIALIST_SKILLS`, and five gate points.
- `data/reference/schemes/fact_catalog.yaml`: `land_tenure`, `holds_cultivation_rights_document` and
  `cultivation_rights_document_type`, with English labels only (Telugu/Hindi deferred).
- `docs/contracts/openapi.json`: two enums extended.
- `pyproject.toml` and `uv.lock`: `cryptography` is now a direct dependency (it was already installed transitively).
- `tests/unit/test_p08_orchestrator.py`: the rig passes an explicit test gate.
- 18 × `SKILL.md`.

Earlier in this session, and separate from the skills work (F08 pull):
- `scripts/pull_des_crop_stats.py`
- `scripts/build_des_mappings.py`
- `stats_mapping.py`
- `crop_stats.py`
- `des_crop_statistics.yaml`
- the F08 tests

Full line diffs: `git diff` in `.worktrees/backend`. The v1 copies of the skills are at
`C:\Users\UPESH CHOWDARY\AppData\Local\Temp\claude\s\710541161342\scratchpad\skills_before\`.

---

## 5. Research behind the domain rules (no values committed)

- **Urea statutory MRP.** Official confirmation: 45 kg bag, exclusive of neem coating and taxes, under the
  Urea Subsidy Scheme ([PIB](https://pib.gov.in/PressReleasePage.aspx?PRID=2080027),
  [Lok Sabha answer](https://eparlib.sansad.in/bitstream/123456789/2987368/1/AU4185_wZJPSe.pdf)).
  The 45 kg bag replaced the 50 kg bag in September 2017. The rule table holds only these sources and
  a template; the price goes in only after your review of the current notice.
- **Decontrolled P&K fertilisers** (DAP, MOP, NPK, SSP): the printed MRP is treated as the
  ceiling. This classification is listed in the table for your review.
- **MSP procurement.** The procurement grade (FAQ) carries a moisture limit; registration (e-crop) is
  required; tenants face consent/CCRC hurdles; prices vary by season. That's why every procurement
  record must be reviewed and dated, and why it applies only within a state and window. Background
  sources: [Deccan Chronicle on the FAQ norm](https://www.deccanchronicle.com/southern-states/andhra-pradesh/farmers-wary-of-governments-faq-norm-in-paddy-procurement-1870562),
  [Siasat on 2025-26 targets](https://www.siasat.com/ap-sets-51l-tonne-paddy-procurement-target-for-2025-26-kharif-season-minister-3284432/amp/).
  These are news sources; the reviewer must use the official civil supplies notice.
- **Extension contacts.** ICAR Agricultural Extension Division
  ([icar.org.in](https://www.icar.org.in/agricultural-extension-division)) and the KVK telephone
  directory 2024 via [ATARI Bengaluru](https://ataribengaluru.icar.gov.in/KVK.html). No contact has
  been copied; each needs a verification date and a reviewer.

---

## 6. Remaining external dependencies and blockers (deliverable 5)

| Blocker | Blocks | What resolves it |
|---|---|---|
| No privacy contact (CSC-08) | consent-scope, and through it every specialist's activation | You supply a real contact |
| No reviewed emergency message (RI-11) | route-intent | A reviewed fixed message (English now; Telugu/Hindi after native review) |
| Margin service not wired to cost coverage (CM-11) | compare-margin | Code: call `assess_costs` in the get_margin service (no input needed from you) |
| Purchase/quote services not wired, no reviewed price rule (VI-10) | verify-input | Code wiring, plus your review of the current urea notice |
| No pooling consent purpose, district field or verified suppliers (AR-07/08/09) | aggregate-rfq (held) | F05 decision; district field is a separate step |
| No current-season statistics or consented aggregates (RB-06/07) | regional-balance (held) | A current data source |
| Telugu/Hindi native review (LR-05) | localize-response (held) | Native reviewers (deferred by you) |
| Approval and cancel screens (AA-09, non-critical) | Nothing can actually be approved yet | Approval endpoint build |
| MCP handlers not wired | Readiness of every specialist | Service wiring (P08 continuation) |
| Reviewer key | Any signature | You run `keygen` (section 9) |

---

## 7. Runtime integration status (deliverable 6)

- **Implemented and tested:** `SkillGate` (deny-all default; verify once at start-up and serve the
  verified bytes from memory), the activation file, required-skill closure, and the orchestrator gate points:
  - A00 classification needs `route-intent`;
  - each of the 12 specialists needs its own skill;
  - EXPLAIN needs `evidence-validation`;
  - any proposal or approval request needs `approve-action`;
  - non-English output needs `localize-response` for that locale, and otherwise falls back to verified English.
- **Behaviour change:** ambiguous free-text turns now get CLARIFY / `SKILL_NOT_ACTIVE` instead of
  model classification. Typed intents and the deterministic API endpoints (purchase previews, F04,
  margin…) are unchanged.
- **Not done:** production start-up does not yet call `load_skill_gate`, because the production MCP
  facade and handlers are not wired, so readiness is empty. Skill bodies are not yet injected into
  model prompts. The gate already controls *whether* a model step may run; prompt injection of
  the procedure text comes when the model prompts are built.

---

## 8. Fingerprints submitted for final human approval (deliverable 8)

These were computed after the final code and test changes. Any later change to a skill, a mapped
test, a declared tool spec, a listed data file or a required skill changes them.

| Skill | Version | content_sha256 | review_fingerprint (what you sign) | Deps |
|---|---|---|---|---|
| route-intent | 0.2.0 | `961eacf9768e02b72aace88681cb6c2ad393c05a450eff918be8dbe17c88fb18` | `53e305403fba7a685ba4ee40314ffd04c9fc0f54b6f11f7e6bb6aa31a67cb847` | 27 |
| twin-update | 0.2.0 | `168b963fa892fd9f025ffaff94ad50c86ee57fa8cd5608e15d628d07fc9c9844` | `f0842e9abcee27eb7d13dcad9166734fc33bb737d1329b3685d8544e9cb814dd` | 29 |
| diagnose-crop | 0.2.0 | `79e98a988a59bf9275c45d54139ddf2f05638e382b3ff17e48f2210e306e845f` | `29c5a27eeaad8b0925e9fd702fdda6cad82828906d2068ba8ec430874615b71d` | 39 |
| field-weather | 0.1.0 | `1220ebb6ce8bc9003ac66318c7e15d1745cb7a4c2d80399b6b825e36957ed11b` | `30f95b810b9cfed4e22b18452f7f54c9d8d9d31cd97cce98788cfb68c7894962` | 17 |
| compare-margin | 0.2.0 | `07463884f714afd5525ee78ab668414d3b3cb0be34600a957974ff92d024bfef` | `0c898d4b7f639b3a3c4a73d405b0f5cd3844e8cb1a49e9762a78d4973873d417` | 37 |
| harvest-sell | 0.2.0 | `8175a1effd6a35ea064125b3fd59fcfea083a152c325c504747952447af0e59e` | `f26057805ed12f217f9d70cc8b760fbc05fcea5a84f853926e3ec053a2fc4784` | 38 |
| verify-input | 0.2.0 | `63b148419a4fc5f915ead90b45e0827c2d22554cdbc33f8a5802b3eb40cc102b` | `4aaddb21290c0b0b8f8dfce918ba057baa56126b28472de2987c519920fc4016` | 39 |
| compare-scenarios | 0.2.0 | `a9dde173ed4bff2ef567e1178be50fd60c2ba89c0477a339cc720039d8bd345c` | `d5fde9c84e427bd613f5fda1d6974a18bf1234cbccc436e4f9ee1970181a7f8b` | 31 |
| aggregate-rfq | 0.2.0 | `1ed6dfd944ebc18725b58ebc9822f4338fac2652fe1703bdf02178b2576d67a1` | `c6aab0863a440d419ac479d5c4510fd3db7d6739300c8679a5ac6243b5d576ba` | 30 |
| assess-intervention | 0.2.0 | `cb0f3e90d717d336cd446ad13821ddea8716960f27a24594091342b615900438` | `0b029e0735c0ac24afa74e3b3cd1e16f710635e87344d355f0b1fd2ea868b7d8` | 26 |
| regional-balance | 0.2.0 | `79bbb11fd816346521f8e23451279672bf4059381835e50d64beb276f72da98a` | `9eb7d1d567a11e5f917ccd2b4ce2b57c33a8ae5c92861db1734127f3af14e722` | 26 |
| check-eligibility | 0.2.0 | `6f770193ad4f4a555645620af1388cd5f5e72a5b8c79d4657ceec31f4a0b140f` | `6cc20561b0a173db0463d99061befb0a13bd7f3748304b63b64d51d3017228e9` | 27 |
| approve-action | 0.2.0 | `ca5ecc5836a1666b700dc87f7f4cff405ea5e58955eb2d0d33e8e0f7041ae259` | `6e0c62cf5cdee8990fe4a6eac3bafa2f43aa060678322bc34bc8b868b8015aa9` | 35 |
| verify-benefit | 0.2.0 | `f8cfdfc49db6b20686c29d47687cbc340c145091df8bbc907c6ee033fbfd9a8a` | `b40927b5a411aea965324b18535fa54b3f313404d515c305c7ae9db93f1b3bbb` | 23 |
| localize-response | 0.2.0 | `792de0e88a81420f5860c88a8bc87c51afe70275b847c712f2e87d48e54c6234` | `131e09ee32aed7391dd9aa9aac0c7ed3cdbaebf3d67608ead51793d06ea7cf46` | 21 |
| evidence-validation | 0.2.0 | `81dfe050e4286128b89bb29ca5eb6ba58476b013d243b16b5b8ffe28aa6aa7ea` | `56bafb2859d2d9ccb6e16d6bb0b1dedb48f0adea318f7f669ce42360eca2b9cb` | 30 |
| tool-budget | 0.1.0 | `1b8f022c2de89aa73328ce24346eaa2ca26d47d60f2944e995eee70805ece5d8` | `7c9378d8bfb41d68685e7ead44f9b2ceeca9e9fb9a26a737703204d89fc844ab` | 9 |
| consent-scope | 0.2.0 | `9ce77c96bec581546721bcafe65c22d25697137c6e7bb71ce024117fc317087e` | `3170706f5ba72f0a529da31d2f73ff1fbc1c8de55176a04cab6d631af6d43710` | 34 |

---

## 9. Updated approval sheet (deliverable 7)

Options: **A** sign as written · **B** sign after the listed change · **C** hold · **D** reject.
"Signable now" means the signing tool will accept it today; blocked skills are refused by the tool.

| # | Skill | Previous decision | Signable now | Suggested now | A | B | C | D | Notes |
|---|---|---|---|---|---|---|---|---|---|
| 1 | route-intent | B | No (RI-11) | B: supply or approve the emergency message | [ ] | [ ] | [ ] | [ ] | |
| 2 | twin-update | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 3 | diagnose-crop | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 4 | field-weather | A | Yes | A (confirm the ID-only diff) | [ ] | [ ] | [ ] | [ ] | |
| 5 | compare-margin | B | No (CM-11) | B: after wiring | [ ] | [ ] | [ ] | [ ] | |
| 6 | harvest-sell | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 7 | verify-input | B | No (VI-10) | B: after wiring and the price review | [ ] | [ ] | [ ] | [ ] | |
| 8 | compare-scenarios | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 9 | aggregate-rfq | C | No | C | [ ] | [ ] | [ ] | [ ] | |
| 10 | assess-intervention | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 11 | regional-balance | C | No | C | [ ] | [ ] | [ ] | [ ] | |
| 12 | check-eligibility | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 13 | approve-action | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 14 | verify-benefit | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 15 | localize-response | C | No | C | [ ] | [ ] | [ ] | [ ] | |
| 16 | evidence-validation | B | Yes | A | [ ] | [ ] | [ ] | [ ] | |
| 17 | tool-budget | A | Yes | A (confirm the ID-only diff) | [ ] | [ ] | [ ] | [ ] | |
| 18 | consent-scope | B | No (CSC-08) | B: supply the privacy contact | [ ] | [ ] | [ ] | [ ] | |

**How you sign** (only you, in your own terminal, because the passphrase prompt is interactive):
1. `uv run python -m scripts.skill_approval keygen --out <a path OUTSIDE the repo>\skill-approver.pem --id owner`
2. Paste the printed entry under `reviewers:` in `.agents/skill-reviewers.yaml` and review that change in git.
3. `uv run python -m scripts.skill_approval evidence <skill>`
4. `uv run python -m scripts.skill_approval sign <skill> --key <that path> --id owner`
   (it shows the fingerprint and asks you to type the skill name and your passphrase).
5. `uv run python -m scripts.skill_approval status` shows approval, activation and readiness separately.

Activation stays empty until you list skills in `.agents/skill-activation.yaml`, and even then a
skill is active only when its requirements and its service are ready.

**Signing order, to avoid signing twice:** a skill's fingerprint includes the full text of every
skill it requires. `tool-budget` is inside almost every fingerprint and `consent-scope` is inside
every specialist's.
1. Sign `tool-budget` first.
2. Settle `consent-scope`'s final text. Supplying the privacy contact will probably reword its step 9 and CSC-08, which changes its fingerprint and makes every specialist signed before that stale.
3. Sign `consent-scope`.
4. Sign `evidence-validation` (required by diagnose-crop and assess-intervention).
5. Sign the rest.

Signing field-weather or a specialist today is allowed, but expect to re-sign it after step 2.
