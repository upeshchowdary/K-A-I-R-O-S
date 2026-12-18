# Overview v3 — OV-00 Baseline (2026-12-07)

The full logs and captures are in `artifacts/frontend/overview/baseline/` (git-ignored). The screenshots are concept-level evidence of the FE-05 overview. They do not prove code-level behaviour.

## 1. Repository state
- Branch `feat/kairos-frontend`, HEAD `5459b6d` (FE-05). `frontend/` and `docs/frontend/` were clean before OV-00 edits.
- Unrelated uncommitted backend work (CD-P03-03: `src/`, `tests/`, `data/`, `scripts/`, `.agent/`) is present. **Do not touch it.**
- `docs/MASTER_SPEC.md` SHA-256 is `1084844d…7775932`, which matches AGENTS.md.
- Stack: Next 16.5.0, React 19.3.1, pnpm 10.30.2, GSAP 3.15.1 (+@gsap/react), Lenis 1.3.30, three 0.187 + R3F 9.8 + drei 10.7, motion 15, maplibre-gl 6.21, Tailwind 4.3. Tests use Vitest 5 and Playwright 1.65 with @axe-core/playwright.
- Local tools (outside repo): Blender 5.3.0 portable (`~/kairos-tools`, non-LTS), ComfyUI + SDXL, FFmpeg/ffprobe 9.0.2 (winget Gyan build). GPU: NVIDIA RTX 4070 Laptop, 8 GB, driver 621.24. Local GPU rendering is **not authorized** (DECISIONS D-OV-004).

## 2. Baseline checks (production build, before any OV edit)
| Check | Result |
|---|---|
| `pnpm typecheck` | pass |
| `pnpm lint` | pass, 0 errors, 6 pre-existing warnings (unused vars/directives, one exhaustive-deps) |
| `pnpm test` | pass, 22/22 |
| `pnpm build` | pass |
| New `tests/unit/protected-routes.test.ts` | pass, 62/62 (every route-map route has a page file; protected paths, Maps in primary nav and F01–F11 entries are present) |
| e2e | `tests/e2e/` does not exist, so there is no e2e suite yet (gap, planned for OV-07) |

## 3. Browser baseline (`pnpm start`, headless Chromium, software GL)
- Captures: viewport hero at 1440×900, 1920×1080, 390×844 and 3840×2160; full page at 1440×900 and 390×844; scroll video (`trace/*.webm`). There are 0 console errors.
- Trace at 1440×900 (`trace/trace-1440x900.json`):
  - Scroll height 12,014 px, 14 sections, 1 WebGL canvas.
  - 71 requests, all same-origin (0 external): scripts 554 KB decoded, images 863 KB, fonts 161 KB, 36 RSC fetches.
  - rAF intervals during wheel scroll: p50 16.8 ms, **p95 133 ms, p99 283 ms, 198 of 459 frames over 33 ms**. Headless software GL exaggerates this, but the R3F canvas plus Lenis is the prime jank suspect. Real-GPU verification is pending.

## 4. Diagnosis of the FE-05 overview (why it was rejected)
1. **Content hidden until JS animation fires.** The desktop full-page capture shows chapters 2–9 as blank ivory panels because the `.reveal` content stays at opacity 0 until ScrollTrigger runs. This violates v3 §09 ("no hidden initial content if JS fails").
2. **The imagery reads as synthetic.** Palm crowns are blobby, rice blades are uniform and there is a flat haze sky. It is a paddy-only landscape (v3 §03 forbids paddy-only). The stills are lit and composed as separate plates, with no continuous camera.
3. **No film.** "Motion" is an R3F canvas plus still plates with depth parallax. There is no continuous camera, no physics and no story thread (water). This fails v3 §03–§05 outright.
4. **A persistent chapter rail (01–09) sits over the imagery** at the right edge. v3 §08 forbids a persistent side menu.
5. **4K layout does not scale.** At 3840×2160 the copy column is a thin strip and the header controls are tiny, while the image dominates.
6. **Card-and-preview pattern.** Chapters 4–8 are headline + body + 2–3 CTAs + a mini preview card. That is the "identical headline + cards" rhythm v3 §08 rejects, with too many CTAs per section (v3: at most one primary route per section).
7. **Story mismatch.** There are 9 chapters (weather, contour, field trace, decide, spend, knowledge/Ask, actions, money, finale). v3 replaces this with 11 water-led chapters, and F06/F09/F11 move to the Features page.
8. Positive: the semantic structure (one H1, labelled sections), real route links, demo-scope disclosure, footer, locale and motion controls, and zero external requests are all sound.

## 5. Inventory — KEEP / REWORK / REMOVE
| Item | Location | Decision | Rationale |
|---|---|---|---|
| PublicHeader (logo, Overview/Features/About, locale, prefs, Open demo) | `components/layout/PublicHeader.tsx` | KEEP (tune sizes for 4K/mobile per §08) | Working, branded, accessible. It is the protected public navigation. |
| Logo assets | `public/brand/*` | KEEP unmodified | Original artwork. |
| Hero copy block + CTAs + skip link + illustrative disclosure | `StoryPage.tsx` ch1 | REWORK | New ch01 copy ("Every season begins with conditions."). Keep Open demo + Explore. |
| Chapter rail 01–09 + Pause motion | `StoryPage.tsx` | REMOVE the rail; REWORK pause into Motion Off/Reduced/Full + Play/Pause | §08: no persistent side nav. Replaced by a subtle 01/11 progress and a chapter picker. |
| R3F `StoryWorld` canvas | `components/story/StoryWorld.tsx` | REMOVE from the overview (keep three/R3F deps if used elsewhere) | Browser-primitive world; §05/§09: the film is rendered, not built from WebGL primitives. |
| Lenis | `StoryPage.tsx` | REMOVE by default (OPTIONAL after benchmark) | §02.2: native scroll by default. A jank suspect. |
| Plate + depth stills (`public/story/*`, 15 MB) | `Plate.tsx`, `assets.generated.ts` | REMOVE after OV-05 (keep until a replacement exists) | Synthetic look; paddy-only. Static posters will come from the new film frames. |
| `Contour`, `FieldTrace` SVGs | `Chapters.tsx` | REWORK | The idea of camera-projected lines stays, but it must derive from exported Blender camera matrices. |
| `DecidePreview` (scenario A/B) | `Chapters.tsx` | REWORK into ch06 | It uses real fixtures. One tradeoff only. |
| `SpendPreview` (receipt + unit price) | `Chapters.tsx` | REWORK into ch07/08 | It becomes the label-OCR draft + delivered-cost comparison. |
| `MoneyPreview` (waterfall) | `Chapters.tsx` | REWORK into ch10 | Actual vs modelled. |
| `KnowPreview` (Ask/schemes/knowledge) | `Chapters.tsx` | REMOVE from the overview | v3 §04.1: F06/F09/F11 live on the Features page. |
| `ActionsPreview` | `Chapters.tsx` | REMOVE from the overview (optional link in ch10) | v3: F10 is preview-only and optional. |
| `FeatureIndex` "Everything in KAIROS" | `Chapters.tsx` | KEEP (below the film, before the footer) | It makes every feature discoverable without forcing it into the film. |
| StoryFooter | `StoryFooter.tsx` | KEEP | A normal footer with demo scope. |
| Features / About pages | `FeaturesPage.tsx`, `AboutPage.tsx` | KEEP, no change | Out of scope. |
| `useStoryTier` (quality/motion tiers) | `useStoryTier.ts` | REWORK into `QualityPolicy` + `MotionPreferences` | Same purpose, new contract (§09). |
| Story strings | `lib/i18n/story.ts` | REWORK | New 11-chapter copy keys with en/te/hi. |

## 6. Protected paths (must stay byte-identical unless a DECISIONS entry says otherwise)
- Backend and repo infra: `src/`, `tests/` (root), `scripts/` (root), `infra/`, `data/`, `.agent/`, `docs/MASTER_SPEC.md`.
- Workspace: `frontend/app/app/**`, `frontend/app/demo/**`, `frontend/components/{features,maps,data,layout/AppHeader.tsx}`, `frontend/lib/demo/**`, `frontend/lib/route-map.ts`, `frontend/lib/store.ts`, `frontend/lib/format.ts`.
- Public pages other than the overview: `frontend/app/{features,about}/`, `FeaturesPage.tsx`, `AboutPage.tsx`.
- Guarded by `tests/unit/protected-routes.test.ts`, with a `git diff --stat` review at every phase gate.

## 7. Blocked at OV-00
- **Film rendering:** no authorized GPU (see DECISIONS D-OV-003/004).
- **Blender LTS pin:** the official site returns 403 to automated fetches (D-OV-005).
- **Real-GPU frame pacing and Firefox/WebKit/real-device baselines:** not yet captured. Only Chromium headless was run.
