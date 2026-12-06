# KAIROS Frontend: Requirements Digest (token-lean checklist)

This is a compact restatement of `KAIROS_Claude_Code_Frontend_Master_Prompt_FINAL_v2.md` (cited as **M§**) and `MASTER_PROMPT_V2.1_PATCH.md` (cited as **P§**). Load this file first. Open the source sections only when you are implementing that specific area. If this digest and a source disagree, the source wins.

## Hard rules
- **Frontend only.** No backend edits, fetch/API calls, LLM, OIDC, DB, secrets, deploy or payments. Use typed `DemoRepository` fixtures only. Make no runtime external requests: fonts, tiles and assets are all self-hosted (M§0, M§7, M§8).
- **Demo labelling.** Show a visible `Demo workspace · Illustrative data` label, and `No real transactions are sent` on action screens. Never make every flow succeed: simulate unavailable, unsupported, low-quality, empty, stale, delayed, partial, denied, loading, validation, conflict, offline and retry states (M§0).
- **No unsupported claims.** No standalone Profit Guardian. No groundwater depth, precise soil nutrients, diagnosis, dosage, profit guarantees, fake testimonials, fake stats or live counters (M§0, M§2).
- **Logo.** Use the supplied PNG, white-backed, never inverted, distorted or regenerated (M§0).
- **Navigation.** TOP horizontal nav only: no sidebar, drawer or bottom tab bar (M§2.2).
  - Desktop ≥1280: Logo · Today · My farm · Maps · Markets · Money · Inputs · Ask KAIROS · More. Search, language, notifications and profile sit on the right.
  - 768–1279: a utility row plus a full-width nav row; if it does not fit, fall back to the mobile model.
  - <768: row 1 has the logo, Search and language; row 2 has Today · Farm · Maps · More, with targets ≥48px. More opens a top-anchored full-width panel. Markets, Money, Inputs and Ask appear as quick actions on Today.
  - More panel groups: quick destinations; More features (Compare plans, Check purchase, Group buying, Supply outlook, Knowledge, Schemes, Actions); account/help (Notifications, Settings, Help, Back to overview); plus an `All features` link. It closes on Escape, an outside click or a route change, and returns focus. Use plain links, not a menubar.
  - Mark the active item with `aria-current`, derived from the typed route map. When the active route's group is hidden, mark More as active.
  - Every F01–F11 feature and Maps must be reachable from Today in ≤2 selections without using search.
  - Search covers all routes with te/hi synonyms; the Ctrl/Cmd+K shortcut is optional.
  - Use `scroll-padding-top` equal to the header height. Name the nav `Main navigation`.
- **Accessibility.** Target WCAG 2.2 AA: focus not obscured, 48px targets (24px minimum floor), no colour-only status, 320px reflow, 200% zoom, skip link, landmarks, dialog focus trap and restore, reduced motion in both CSS and JS (M§7.1).
- **Locales.** en, te and hi for all chrome and core flows; `Intl` with en-IN and Asia/Kolkata; no letter-spacing on Indic scripts; set `<html lang>`.
- **Money.** Integer paise only, no float ledger maths. Use Indian digit grouping. Keep actual, planned and committed separate. Unknown values show "Not recorded", never 0.

## 39 routes (P = primary action; full S actions in M§3 table rows 01–39)
**Public and onboarding:**
- 01 `/` (P: Open demo)
- 02 `/features` (all 11 grouped Observe/Decide/Act/Verify, plus Maps)
- 03 `/about`
- 04 `/demo/start` (language, then sample farm, then preferences; skippable)

**Workspace:**
- **Today and farm**
  - 05 `/app/today`
  - 06 `/app/farm`
  - 07 `/app/farm/fields`
  - 08 `/app/farm/fields/:id` (tabs: Overview, Satellite, Soil & water, Observations)
  - 09 `/app/farm/seasons/:id` (tabs: Plan, Events, Resources)
  - 10 `/app/farm/tasks`
  - 11 `/app/farm/weather`
- **Scenarios**
  - 12 `/app/farm/scenarios`
  - 13 `/app/farm/scenarios/new` (4 steps)
  - 14 `/app/farm/scenarios/:id` (P10/P50/P90)
- **Markets**
  - 15 `/app/markets`
  - 16 `/app/markets/:id`
  - 17 `/app/markets/harvest`
  - 18 `/app/markets/supply`
- **Money**
  - 19 `/app/money`
  - 20 `/app/money/ledger`
  - 21 `/app/money/entries/new`
  - 22 `/app/money/cashflow`
  - 23 `/app/money/attribution`
  - 24 `/app/money/outcomes`
- **Inputs**
  - 25 `/app/inputs`
  - 26 `/app/inputs/check`
  - 27 `/app/inputs/documents`
  - 28 `/app/inputs/quotes`
  - 29 `/app/inputs/groups`
  - 30 `/app/inputs/groups/:id`
- **Knowledge, Ask and Schemes**
  - 31 `/app/knowledge`
  - 32 `/app/knowledge/:id`
  - 33 `/app/ask`
  - 34 `/app/schemes`
  - 35 `/app/schemes/:id`
- **Actions**
  - 36 `/app/actions` (tabs: Review, In progress, History)
  - 37 `/app/actions/:id`
- **More**
  - 38 `/app/more/:section` (home, notifications, settings, help)
- **Maps**
  - 39 `/app/maps`

Entering any route directly must not force the intro or onboarding. Every button must either work locally or be disabled with a stated reason.

## 13 overlays (M§3.1)
1. Farm/season switcher
2. Search
3. Field/geometry draft
4. Observation/event/task editor
5. Attachment/sample selector
6. OCR/transcript confirmation
7. Evidence drawer
8. Mobile filter sheet
9. Scenario assumptions
10. Quote terms inspector
11. Confirm draft/reversal/withdrawal
12. Immutable action review
13. Demo reset

Never stack modals; approval navigates to a route instead.

## Feature fixture truths (exact numbers must reconcile)
- **F03 unit price.** 500 g at ₹300 = ₹600/kg. 1 kg at ₹550 plus ₹100 shipping = ₹650/kg. Verdicts: unknown identity, blocked restriction, insufficient evidence, price alert, possible duplicate, PASS_CHECKS (not a guarantee). For user files, show "Extraction unavailable for user files in this demo".
- **F05 minimum order.** Members order 10, 20 and 30 against a minimum of 50, so the group qualifies. Withdrawing the 30 leaves 30 < 50, which is infeasible and must bump the revision. Do not identify other members. Approval goes through Actions only.
- **F07 margin.** Revenue ₹80,000 − inputs 20,000 − labour 10,000 − irrigation 5,000 − transport 6,000 − interest 4,000 = ₹35,000 actual net. Do not count the subsidy until it is received. Loan principal is separate. Reversal appends a new record. Savings: ₹5,000 vs ₹4,800 = ₹200 verified; negative savings stay visible. CSV export carries the "Illustrative demo data" header and guards against formula injection.
- **F04 markets.** Show observed min/modal/max separately from the forecast interval and from bids. A missing day is not zero, and closures are explicit. The harvest option with the highest gross can lose on net.
- **F08 supply.** Classes: HIGH/NORMAL/LOW pressure, INSUFFICIENT_EVIDENCE and DEMAND_UNKNOWN. Production ≠ arrivals.
- **F11 schemes.** Three-valued Kleene logic: LIKELY_ELIGIBLE_BY_RULES / NOT_ELIGIBLE_BY_RULES / UNKNOWN. Name the missing facts. The only official link is myscheme.gov.in. No Aadhaar or bank details, and no submission.
- **F10 actions.** States: PREVIEWED → APPROVED → QUEUED → SUBMITTING → SUBMITTED / PARTIALLY_CONFIRMED / CONFIRMED / FAILED / RECONCILIATION_REQUIRED → RECONCILED, plus CANCELLED and EXPIRED. The approve button reads `Approve demo action`, and the toast `Simulated approval saved — nothing was sent`. Expired or tampered actions are blocked; an unknown outcome means manual review, not a retry.
- **F09 assistant.** Scripted flows only, plus transcript confirmation for amounts, units, dates, products and negation. The mic is local only; otherwise use a sample. No dosage. Honest fallback.
- **F06 knowledge.** Tiers: farmer report, association, adjusted estimate, experimental. Include an "Insufficient evidence" state. Run a local search.
- **F01 farm.** NDVI/NDMI fixture with date, sensor, resolution, coverage and quality: valid, stale, cloudy or insufficient. Soil is split into observation and coarse estimate.
- **F02 scenarios.** Baseline is required. Compare up to 2–3 alternatives. Show P10/P50/P90 as an interval plus a table. Feasible vs blocked by cash or water; never pick a blocked option.

## Maps (M§6.2a)
- Modes: Field (layers: boundary/stage, NDVI, NDMI, soil, weather), Markets, Regional.
- Desktop layout: a toolbar (mode, layers, date, search, map/list, reset) above a map (~68%) with an inspector panel (320–380px) beside it.
- Phone: map at 45–55vh.
- Controls are 48px.
- Use hatched grey for cloud, no-data and stale areas.
- Selection syncs between list and map.
- URL query holds `{mode, layer, date, selected}`.
- Fallback without WebGL: SVG.
- No remote tiles or geolocation.

## Visual system (M§4)
- Tokens: brand-950 #063822, brand-800 #14532D, brand-700 #246344, leaf-500 #619A43, leaf-200 #DCEBCF, leaf-50 #F2F7EE, canvas #F8FAF6, warm-paper #F6F3E9, ink #14251B, ink-muted #506357, border #D9E3D8, gold #B98926, water #216B83, earth #79563D, warning-ink #85520A, danger-ink #A52E35. Verify contrast for every token.
- Type: display serif (Fraunces or Cormorant) on public pages only; Manrope or Inter for UI; Noto Sans Telugu and Noto Sans Devanagari; tabular numerals.
- Sizes: public H1 clamp(42px, …, 88px); workspace H1 26–34px, H2 20–24px; body ≥16px.
- Spacing on a 4px grid. Radii: 8 for inputs, 10–12 for controls, 14–18 for surfaces.
- One filled primary action per context.
- Buttons sit near the object they act on, using explicit verbs.

## Cinematic overview (M§5, P§5)
- Nine chapters: First light · Decision gap · Living farm + Maps · Decide before acting · Spend wisely together · Knowledge within reach · Insights into actions · Every rupee · Next season.
- Treat it as one continuous world. Sun moves from morning to golden harvest, with a consistent wind direction and horizon.
- Effect families (P§5.1 lists 12 prototypes):
  - rice wind
  - leaves and pollen
  - water reflection
  - sky, clouds, mist and sun
  - antigravity specimen
  - aerial camera
  - contour reveal
  - light and season grade
- One canvas, a single GSAP master timeline and one scroll owner (Lenis on desktop only).
- Quality tiers: Static, Balanced and Immersive. Controls: Motion Off/Reduced/Full and Quality Auto/Lightweight/High.
- All text lives in the DOM, and the CTA is visible at first paint.
- Pause rendering when offscreen; handle WebGL context loss.
- 4K masters must be native (Blender), never presented upscales.
- Budgets: app JS ≤250KB, public ≤350KB; poster ≤350KB on mobile and ≤600KB on desktop; scene ≤2–3MB.

## Phases & exits (M§9)
- **FE-00** inspect and decide.
- **FE-01** IA, wireframes and 3 art-direction candidates, then DESIGN.md.
- **FE-02** tokens, primitives, shell, routes, i18n, fixtures, Today, More, settings and onboarding, with screenshots at 390/768/1024/1280/1440.
- **FE-03** F01 and Maps, F07, F04 and F03.
- **FE-04** F02, F08, F05, F06, F11, F09 and F10.
- **FE-05** cinematic story (static first), plus Features and About.
- **FE-06** polish and a11y audit.
- **FE-07** perf, e2e and handoff.

Run three critique passes (static, features, final). The rubric target is ≥95/100 (P§11) with an independent reviewer.

## Docs to keep (docs/frontend/)
- RESEARCH
- DESIGN
- DESIGN_DECISIONS
- INFORMATION_ARCHITECTURE
- ROUTES_AND_ACTIONS
- MOTION_SYSTEM
- CINEMATIC_STORYBOARD (= STORYBOARD)
- EFFECT_PROTOTYPES
- ASSET_PROVENANCE (= ASSET_MANIFEST)
- DEMO_DATA_CONTRACT
- MAPS_SPEC
- SKILL_RESOURCE_REGISTRY (+ SKILL_RUNS)
- REVIEW_ISSUES
- VISUAL_REVIEW
- ACCESSIBILITY_REPORT
- PERFORMANCE_REPORT
- QA_REPORT
- FINAL_VERIFICATION
- HANDOFF

Also add `frontend/CLAUDE.md`.
