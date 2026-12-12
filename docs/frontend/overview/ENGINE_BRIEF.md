# Engine agent brief: `<DepthScene>` 2.5D engine + ch01 proof (written by the director, 2026-12-09)

## Ownership (write ONLY here)
- `frontend/components/depth-engine/**` (engine, shaders, store, hooks)
- `frontend/app/lab/depth/page.tsx` (+ the minimal layout, `robots: noindex`); a test route, not linked from any nav
- `frontend/tests/unit/depth-engine/**`, `frontend/tests/e2e/depth-lab.spec.ts`, `frontend/scripts/capture-depth-lab.mjs`
- `frontend/package.json` + `pnpm-lock.yaml`: ONLY to add `detect-gpu` (MIT) and `leva` (MIT, used in dev only). Check the licences at install.

**Never touch:** `components/story/**` and the live Overview, other routes, `lib/data`, `lib/route-map.ts`, the asset pipeline, docs (except an engine README in the component folder) and git. If `tests/unit/protected-routes.test.ts` objects to the lab route, report it to the director; do not edit the test.

Read `frontend/AGENTS.md` (this Next.js version differs from training data; read `node_modules/next/dist/docs/` for anything route-related) and `docs/frontend/overview/{SCENE_ASSET_CONTRACT,INTERACTION_PLAN,PIVOT_NO_RENDER}.md`.

## Owner's quality bar (non-negotiable)
Best quality, 4K ultra-real, smooth. **Never a cheap cartoon, or an AI/vibe-coded look.** Every effect must look like real optics or real weather as a documentary camera would record it: subtle, physically motivated and restrained. Banned: glowing particles, bloom haze, neon, chromatic-aberration gimmicks, toy shading, gradient blobs, "sci-fi scan" lines, emoji-ish UI. Judge every frame against the source photograph: the 2.5D treatment must never look worse than the still photo.

## Architecture (from INTERACTION_PLAN §2)
- **One persistent R3F `<Canvas>`** (WebGL2, `antialias:false`, explicit DPR clamp by tier); scenes swap textures and the canvas is never remounted. `frameloop="demand"` when idle, and it pauses when off-screen or the tab is hidden.
- **Scroll:** Lenis → one GSAP ScrollTrigger master timeline → a transient store (plain mutable object + `subscribe`; no React re-render per frame). The scroll is exactly reversible.
- **Geometry:** each layer is a subdivided plane (about 384–512 segments on the long side) displaced in the vertex shader by **unprojecting** the decoded metric depth with `fovYDeg` (`pos = rayDir(uv) * depthM`; camera at origin; sky → far-sphere). Real perspective means the depth buffer gives real occlusion for everything else. On `fg`: discard alpha below about 0.5, use premultiplied soft edges and kill stretched triangles at depth discontinuities. Depth decode follows the contract (`log-u16`).
- **Camera:** scroll-keyed dolly/pan/rise capped at **≤ 6 % of the median scene depth** (no tearing); pointer/gyro look-around ≤ 1.5 %; critically damped springs. The gyro is enabled only after an explicit tap (iOS permission).
- **Tiers:** `detect-gpu` + drei `PerformanceMonitor` → DPR 1–2, depth-of-field samples, rain counts and simulation resolution. On low tier, DOF and lens rain are simplified.
- **Fallbacks:** `prefers-reduced-motion` or the Motion Off toggle → graded poster + crossfades, with tap-focus jumping instead of pulling. No WebGL → the AVIF poster + DOM.

## ch01 proof: effects to build (each one physically grounded)
1. **Grade:** convert the sRGB photo to linear → exposure, white balance and soft contrast → back to sRGB. Two presets: `storm` (cool, −0.6 EV, lower saturation) and `golden` (warm, low sun), interpolated on scroll. Subtle: it must look like the same photo at another time, not a filter.
2. **Depth of field + tap-to-focus (T2):** a thin-lens circle of confusion from the real focal length (derived from fovY at a 36×24 sensor) and an f-number. A gather bokeh with near/far separation (no foreground halo bleed), about 24–48 golden-angle samples by tier. Tapping picks depth from a CPU-side downsampled copy and springs the focus plane there.
3. **Rain with real occlusion and splashes (M1):** instanced thin streaks in world space inside the frustum. Streak length = fall speed × 1/50 s shutter, so it is physically correct. Brightness comes mostly from back-light against dark areas (real rain is nearly invisible against bright sky). The depth test against the scene geometry gives occlusion. Splashes are small, short crowns at random surface points whose normals face up (sampled from depth + normals), with a stateless seed so the motion stays deterministic. Intensity follows scroll: none → first drops → steady.
4. **Wet granite (M2):** a wetness map grows over the rock mask (A) on up-facing normals, as noise-thresholded spots that merge. Albedo darkens about 30–40 % and a sky-reflection sheen appears at grazing angles. This is "the sky decides first".
5. **Lens rain + wipe (T1):** a low-resolution ping-pong droplet simulation (spawn, grow, merge, slide when heavy, leave trails). Each drop renders as a small **refractive lens** (an inverted, defocused sample of the scene behind, a thin dark rim and a tiny specular). The pointer or finger paints a clear streak that slowly re-beads. It only appears during the heavy-rain phase.
6. **Lightning relight (M3):** a rare, rate-limited flash (≥ 6 s apart, never more than 3 flashes/s). The sky brightens, plus a Lambert term from the storm direction using the scene normals. It is disabled in reduced motion.
7. **Headline in depth:** the ch01 title is rendered in 3D with drei `<Text>` (troika; self-hosted Fraunces from `@fontsource-variable/fraunces`), placed at a depth between the foreground rock and the far ridge, so the rock occludes it naturally. The same text exists in the DOM for screen readers (visually hidden). The copy comes from `lib/i18n/overview.en.json` via the ch01 `copyKey` in `SHOT_MANIFEST.json`; no literal copy in components.

The lab page has a tall scroll track (about 400 vh) with phases: calm → storm approaches → first drops and wet rock → heavy rain with the lens and lightning → the golden preview. It also has a minimal chapter UI (Motion Off toggle, Play/Pause), styled in the existing design tokens (`frontend/design`, `styles`).

## Verification (self-evaluate, honestly)
- `pnpm typecheck && pnpm lint && pnpm test` (add unit tests for depth decode, CoC maths, damping, the tier mapping and the lightning rate limiter) and `pnpm build`.
- `scripts/capture-depth-lab.mjs` (Playwright, headed Chromium with a GPU if possible) captures 3840×2160 and 1920×1080 + a 390×844 portrait at 6 scroll positions, plus a performance trace (frame times). **LOOK at every capture** at full size and as 100 % crops next to the source photo. List the defects (stretching, halos, DOF bleed, streaks that look painted, lens drops that look like stickers) and fix them before reporting.
- Targets: ≥ 58 fps at 1080p on this RTX 4070 laptop with p95 frame ≤ 20 ms; main thread ≤ 4 ms per frame; no long tasks over 50 ms during scroll; the poster paints before WebGL.

## Final reply (≤ 300 words)
The files created, how to run the lab, the capture paths, the measured fps/p95, the defects you fixed, and the defects that remain (be honest).
