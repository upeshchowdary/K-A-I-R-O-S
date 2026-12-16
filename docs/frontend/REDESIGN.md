# KAIROS redesign — "The Almanac" (2026-12-12, owner request)

> **2026-12-16:** pages under `/app` now follow `WORKSPACE_DESIGN.md`, and `/demo/start` was removed. This document still governs the public pages.

Owner brief: redesign and restructure the UI so it reads as a professional, premium (~$100k agency) site, not "vibe-coded": researched motion, scroll, 3D and button effects; researched page and button placement; evaluate, repair and re-run until it meets the bar.

## Concept
KAIROS is a modern **field almanac**: every number is dated, sourced and limited. The design shows that discipline.
- **Editorial × instrument.** High-contrast serif display (Bodoni Moda, optical size) for public headlines and the few big workspace numbers. A newspaper grotesk (Schibsted Grotesk) for the UI. Mono "coordinate stamps" (IBM Plex Mono) for dates, sources and units: `16.51° N · 80.61° E · 12 DEC 2026`.
- **Palette "monsoon estate".** Deep moss night `#0E1A11`, cream paper `#F3EEE3`, bone `#E7E0CF`, ink `#151B13`, moss `#23402A`, brass `#B08A3E` (ornament and one accent only). Status colours stay semantic, with icon and label.
- **Signature motifs.** Hairline rules with a brass tick, the contour line, and the coordinate stamp. One idea per page.

## Research applied
- NN/g menu design: visible top nav on desktop, current location shown, click (not hover) submenus, no gimmick nav, sticky header on long pages. The owner rule also applies: top navigation only, no sidebar.
- NN/g scrolljacking: no scroll-jacking. Pinned or scrubbed sections only below the fold, never on mobile, no key text inside them, and normal sections around them.
- Above-the-fold attention: the main CTA sits in the first screen (Linear's pattern: two hero CTAs, one repeat at the end).
- References viewed live (2026-12-12): Farm Minerals (Awwwards SOTD Feb 2026): olive and cream, split photo and text, a statement whose words fill in as you scroll, botanical line art. Linear: tight hero, two CTAs, product UI directly below. Agrumea Farm (SOTD Nov 2026): Three.js + GSAP + Lenis journey.
- Stack (verified in node_modules): gsap 3.15.1 ships SplitText, ScrollTrigger and Flip under the no-charge standard licence. Lenis is on public pages only. CSS scroll-driven animations sit behind `@supports`. React/Next view transitions need the experimental channel, so a CSS page entrance is used instead.

## Hard constraints (unchanged)
Top nav only (8 named + More; two-row phone). All 39 routes, with `route-map.ts` as the source. The `/` depth film is untouched (only its chrome is restyled). Same-origin CSP and self-hosted OFL fonts. Every string lives in `en.ts`. "Not recorded" never shows as 0. Status uses icon plus label. Hatching marks no-data. Evidence buttons stay. Actual, forecast and sample stay separate. Real photos only, no AI imagery. The workspace stays calm: no Lenis, particles or magnetic buttons. Every effect has `data-motion="reduced"` and `"off"` versions.

## Remove (vibe-coded tells)
Corner-bracket "tactical" buttons, magnetic buttons in the workspace, tactile drop shadows on buttons, icon-in-a-rounded-square tiles, the same radius, shadow and gradient on every card, pills everywhere, an icon on every heading, and duplicated "Demo · Illustrative" labels.

## Motion system (one moment per page)
| Where | Moment | Tech |
|---|---|---|
| Public headlines | Line-mask reveal (SplitText lines, 0.9 s, expo out, 60 ms stagger) | GSAP SplitText |
| Features | Scroll-filled statement, a pinned horizontal "Observe / Decide / Act / Verify" gallery (desktop only), a capability index with a cursor-follow photo preview | ScrollTrigger, CSS scroll timeline fallback |
| About | Sticky split principles, and a contour loop drawn by scroll | ScrollTrigger scrub on stroke-dashoffset |
| Buttons | Label roll on hover (duplicate label slides up), ink fill sweep; magnetic only on public hero CTAs | CSS + GSAP quickTo |
| Images | Clip-path reveal and slow scale on enter | CSS scroll timeline / IO |
| Workspace | Page entrance (8 px rise, 240 ms), staggered first paint of cards, 120 ms press, skeletons | CSS |

## Rubric (scored 1–5 per pass; ship at ≥4 everywhere)
1. Brand and craft: distinct type and colour, nothing generic, logo integrity, 100% crops sharp.
2. Hierarchy: one focal point per screen, one primary action, scannable headings.
3. Navigation: top-only, current location clear, ≤2 selections to every feature, keyboard and focus.
4. Motion: motivated, smooth (no jank in a real-GPU Chrome), reduced or off honoured, no scroll-jacking.
5. Responsiveness: 390 / 768 / 1440 / 1920 with no overflow; tap targets ≥ 44 px.
6. Data truth: sources, dates, "Not recorded", status labels and evidence intact.
7. Accessibility: axe has no serious or critical violations; contrast is checked.
8. Gates: typecheck, lint, unit, build and e2e all green.

## Passes
Each pass covers screenshots (390 / 1440 / 1920), a Chrome real-GPU review, a score against the rubric, fixes and a commit (only `frontend/` and `docs/frontend/`, never pushed). The log follows.

## Pass log
### Pass 1 (2026-12-12)
Built:
- Tokens: moss/cream/brass, Bodoni Moda + Schibsted Grotesk + IBM Plex Mono. Fraunces is kept only on the film routes for its WebGL title.
- Controls: pill buttons with label roll and fill sweep, sharp surfaces, hairline tables with mono headers.
- Shell: solid workspace header with an ink underline, mono context line, Bodoni page titles, a page-entrance stagger, a dark focal band.
- Today: rebuilt as a masthead with a live weather instrument, focal task with a quick list, a ruled ledger and a coming-up list.
- Public pages: a floating island header. `/features`, `/about` and the part of `/` after the film were rebuilt: real Krishna delta 3D terrain (Sentinel-2 + Copernicus DEM, contours, NDVI by scroll), word-fill statements, stacked sticky panels, a capability index with cursor preview, a tilt specimen, the close and the wordmark footer.
- Assets: `scripts/build-redesign-assets.mjs` builds `public/story/v2/` (4.6 MB) from in-repo photos, the downloaded Sentinel pass and the DEM, plus a transparent logo copy. Credits are in the footer.
- Data: the sample farmer is renamed to Upesh Chowdary (owner request).

Score against the rubric (1–5):
- Brand 4
- Hierarchy 4
- Navigation 5
- Motion 4
- Responsive 4
- Data truth 5
- Accessibility 4
- Gates 5

Fixed during the pass:
- headline overflow on short windows
- terrain labels drawing over the copy
- contour noise on the plains
- sticky panels hiding their own rows
- the clipped wordmark
- table row headers rendered in mono
- an out-of-range pointer tilting the terrain edge-on on `/`
- a SplitText aria-label on a paragraph

Accepted:
- axe flags the not-yet-reached words of the scroll-fill statements (opacity 0.2) for contrast. They reach full ink mid-screen; the effect is full-motion only.

Not redesigned (old components kept): `StoryPage.tsx`, `Chapters.tsx`, `styles/story.css` and `TopographicFieldCanvas` are no longer used by the public routes. Delete after owner review.

### Pass 2 (2026-12-12)
Fixed after an independent review:
- **Today:** the greeting and date come from the live IST clock; due dates are absolute; a line marks the sample-data date; the avatar now reads UC.
- **Money figures:** set in Schibsted, because Bodoni's small display comma could make ₹35,000 read as ₹35.000.
- **`/features`:** the "Eleven / Twelve" mismatch is resolved. The Verify panel now uses a real drop-on-leaf frame instead of the defocused background plate. Sentinel textures are at native 2048 px.
- **Overview film:** the WebGL title renders in Bodoni, the film chrome is restyled, and the old Fraunces imports are removed.
- **`/demo/start`:** rebuilt as one calm screen with farmer-facing copy, all of it in `en.ts`.
- **Accessibility:** scroll-fill words tween colour (ink-soft to ink, large text) instead of opacity. Brass text on light panels uses gold-ink. The Ask file input has a label. Axe reports no serious or critical issues on `/`, `/features`, `/about`, `/demo/start`, `/app/today`, `/app/ask`, `/app/money`, `/app/markets`, `/app/maps` and `/app/farm/weather`.
- **`?nowebgl=1`:** now also switches off the delta terrain.

Checked:
- widths 390, 768, 1440 and 1920
- Reduced motion and no-WebGL (every heading and statement visible)
- Chrome on a real GPU for `/`, `/features`, `/today` and `/demo/start`

Score (1–5): Brand 4.5, Hierarchy 4.5, Navigation 5, Motion 4.5, Responsive 4.5, Data truth 5, Accessibility 5, Gates 5.

Not done: a Lighthouse or performance trace (`/` runs two WebGL contexts, so profile before any public launch), 3840-wide 100% crops, and deleting the unused old story components.

### Pass 3: overview content, text placement and scroll (2026-12-12)
Owner asks: check what appears while scrolling the overview, keep only relevant content, place the text properly, scroll less, scroll more smoothly, remove the film's Pause/Motion buttons, and keep the opening title from jumping.

**Content**
- The film shows two copy beats per chapter (`BEAT_WINDOWS` in `story.ts`; the second beat of each lives in `overview.en.json` → `more`):
  - ch01: live weather, with a one-line live reading from `/api/weather`;
  - ch02: model agreement and dated warnings;
  - ch03: the run of season decisions.
  - Before this, text was gone for about 2.3 viewports of ch01.
- Every claim maps to a real route or the live API. The a11y descriptions now match the rice footage (they described guava and tomato). Faded beats stay in the accessibility tree; only a faded call to action is made inert.
- Removed from `/`:
  - the "Why KAIROS" statement, which repeated the film;
  - the 3D delta block, which repeated the `/features` hero (captions included) and was a second WebGL context.
- Replaced with "Seven more decisions": copy-deck chapters 04–10 as one ruled list. Each row opens its workspace page (farm, maps, scenarios, label check, quotes, markets, money).

**Placement**
- Header: it floats over a full-bleed stage, so there is no black band once it hides.
- Grid and anchoring: copy shares the content grid's left edge with the sections below. It anchors on the lower third, except ch02, which uses the upper third so it keeps off the hero drop. ch01 is centred on the path.
- Headlines are sized by `min(5.2vw, 9.4vh)` and capped at 17ch, so they fit short screens.
- Scrims sit only where text sits.
- The ch01 headline is one DOM heading. The in-scene WebGL copy that replaced it once loaded was removed (`title3d` off), so it no longer jumps from the middle to the top.
- One bar along the foot: chapter rail on the left (progress fill; click to jump), "Skip the film" on the right. The film is stopped with Motion: Off (or Reduced) in the header's display settings.

**Scroll**
- Film length: 1050vh → 810vh (`spanVh` 320/230/230, transitions 84/80, end 30). Page at 1707×735: 12,160 → 9,759 px.
- Lenis: `lerp 0.075`, `wheelMultiplier 1.3`.
- Copy fades are frame-driven, with no CSS transition lagging behind.
- Under sustained slow frames the DPR may step down to 0.75 and recovers afterwards. Measured before this: ch02 ran at ~40 ms a frame at DPR 1.5 on this machine.

**Checked**
- tsc, eslint (0 errors), vitest 231 (new: beats stay clear of transitions), build, e2e 14/14.
- axe clean at 1440 and 390, no horizontal overflow.
- Screenshots at 390×844, 1440×900, and no-WebGL with reduced motion.
- Chrome: skip lands on the list and moves focus there.

**Measured** (headed Chromium, Intel UHD integrated GPU, 1707×735 at DPR 1.5, 75 wheel notches through the whole film):
- Frames over 33 ms: 64 of 729 (9%), down from 74 of 348 (21%). Median 4.2 ms, p90 12.7 ms.
- Resting in ch02 the DPR steps down to 0.75 and holds at ~25 ms a frame, from ~40 ms.
- A discrete GPU keeps the full DPR.
- What is left is render cost: DOF samples and rain on an integrated GPU. Scroll tuning will not reduce it further.
- Axe tree: all 6 beat headings present; the faded call to action is inert. `/preview/story` and `/lab/depth` load with no console errors.
