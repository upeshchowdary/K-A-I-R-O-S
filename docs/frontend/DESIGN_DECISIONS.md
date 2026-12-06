# Design & Engineering Decision Log

Single canonical decision log for the KAIROS frontend. `DESIGN.md` holds the visual system; this file records *why*.

## FE-00: authority, inputs and constraints (2026-12-06)

| # | Decision | Rationale / evidence |
|---|---|---|
| D-001 | Frontend root is `frontend/` at the repo root. The backend (`src/`, `tests/`, `scripts/`, `infra/`, `docs/` outside `docs/frontend/`) is never modified. | Master §0 frontend-only contract. No existing frontend was found (no `package.json` anywhere in the repo). |
| D-002 | `docs/MASTER_SPEC.md` SHA-256 verified as `1084844D…5932` (matches AGENTS.md). Feature semantics come from `docs/features/F01–F11.md` and MASTER_SPEC. | Master §0 authority order. |
| D-003 | The logo is `Kairos Green Fields Emblem.png` (2172×724 RGB, white background). The spec names a `.webp`, but only the PNG exists and the owner explicitly said to use the emblem in the folder. The original is preserved, copied to `frontend/public/brand/`, and optimized variants are derived without regenerating the wordmark. It always sits on white or ivory and is never inverted. | Master §0 logo rule. |
| D-004 | The V2.1 patch was supplied only in chat. It is saved to `docs/frontend/MASTER_PROMPT_V2.1_PATCH.md`. | Recoverability across sessions. |
| D-005 | Uncommitted backend changes (`.agent/STATE.md`, `.agent/TEST_EVIDENCE.jsonl`, `docs/feasibility/`) predate this work. They are left untouched and never staged. | Preserve user changes. |
| D-006 | Owner approvals (in chat, 2026-12-06): review-then-install skills locally; Blender plus ComfyUI with SDXL weights; npm, OFL fonts and CC0 Poly Haven downloads; one local commit per verified phase, covering only `frontend/` and `docs/frontend/`, never pushed. | AskUserQuestion answers. |

## Stack (FE-00)

| Layer | Choice (pinned at install) | Alternatives rejected and why |
|---|---|---|
| Framework | **Next.js 16.5 App Router + React 19.3**, static-first. Public pages are server-rendered or static; interactive islands are client-only. | Vite SPA: MASTER_SPEC anticipates Next.js/PWA, and App Router gives route-level code splitting and titles. |
| Language | **TypeScript 5.9.3 strict** | TS 7.0 (native compiler) is too new for Next's type-check integration, and its compatibility is unverified. |
| Styling | **Tailwind CSS 4.3 + CSS custom properties** (`styles/tokens.css`), with typed token aliases | CSS-in-JS adds runtime cost. |
| A11y primitives | **Radix UI** (dialog, popover, tabs, etc. as needed), fully custom-styled | See the registry. |
| Icons | **lucide-react**, imported per icon | Mixing icon sets. |
| Narrative motion | **GSAP 3.15 + ScrollTrigger + @gsap/react `useGSAP`** (Standard "no charge" license, verified from the npm `license` field) | ScrollSmoother: members-only historically and redundant with Lenis. Only one smooth-scroll owner. |
| Smooth scroll | **Lenis 1.3** on public routes only, for fine pointers with motion allowed. Driven from the GSAP ticker (`lenis.raf(time*1000)`, `lenis.on('scroll', ScrollTrigger.update)`, `lagSmoothing(0)` scoped to the overview and restored on unmount), per the Lenis README. | Native scroll everywhere else. |
| 3D | **three 0.187 + @react-three/fiber 9.8 + drei 10.7**, one lazily mounted canvas on `/` only. Postprocessing is high-tier only. | WebGPU/TSL is optional and deferred until a WebGL2 baseline exists. Multiple canvases. |
| Component motion | **motion 15** (Motion for React) for presence and layout of sheets, menus and lists only. Never on GSAP-owned elements. | CSS covers simple states. |
| Maps | **maplibre-gl 6.21** with a local style JSON, local GeoJSON and no remote tiles, glyphs or sprites. An SVG fallback uses the same data model. | deck.gl: unnecessary at this data size. |
| Charts | **Custom SVG components** (interval, time-series with forecast band, waterfall, bars) plus paired data tables | Recharts: about 100 KB and harder to control the craft. ECharts: too heavy. |
| State | **zustand 5** with versioned `persist`, safe parse and reset, for demo state (ledger, actions, drafts, preferences) | Redux or React Query: no server data. |
| Validation | **zod 4** for local-storage parsing and form schemas | — |
| i18n | Typed in-house dictionaries `en` / `te` / `hi` with a React context, `Intl` formatting (`en-IN`, Asia/Kolkata) and `<html lang>` sync | next-intl locale routing is extra complexity with no gain for a client-side demo switch. |
| Tests | **Vitest 5 + Testing Library + jsdom** (unit and component), **Playwright 1.65 + @axe-core/playwright** (e2e, a11y, screenshots), **Lighthouse 13** CLI (lab perf) | — |
| Package manager | **pnpm 10.30** with a lockfile in `frontend/` | — |
| Demo data | `lib/demo/` typed fixtures plus a `DemoRepository` adapter. Money is integer paise (`bigint`-free: safe-integer paise with exact integer arithmetic). No `fetch` to APIs. | Master §7. |
