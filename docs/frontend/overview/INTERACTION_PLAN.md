# Overview + feature pages: interaction, motion and smoothness plan (D-OV-023, 2026-12-08)

This builds on `PIVOT_NO_RENDER.md` (2.5D living photographs + live maps/charts). The owner wants the best quality, smooth scrolling, and rich effects: touch, moving, falling and more. **Rule:** every effect is *motivated by the story or the data*. Nothing exists only to decorate (brief §03). Every effect has a reduced-motion version and a low-tier fallback.

## 1. The key idea: the depth map turns a photo into a world
Each photo carries metric depth + normals (MoGe-2), so the browser knows each pixel's distance and surface direction. That lets real 3D effects interact *with the photograph*:
- **Occlusion:** rain, drops and leaves pass *behind* a foreground leaf or rock, and text can sit behind a ridge.
- **Collision:** a falling drop or rain streak stops *on the surface it hits* and splashes there.
- **Relighting:** lightning, sun sweeps and golden hour shade the scene by its normals, so it looks lit rather than tinted.
- **Flow:** water slides down a leaf along its real slope (from the normals), and water runs along the channel mask.

## 2. Runtime architecture (built for smoothness)
| Decision | Why |
|---|---|
| **One persistent WebGL2 canvas** (R3F) behind the DOM; scenes swap textures and are never remounted | No context churn and no shader recompiles mid-scroll |
| **WebGL2 + GLSL now**, not WebGPU | WebGPU in three.js still varies on Safari and Firefox (a Firefox 145 regression, no compute in the WebGL fallback). WebGL2 runs everywhere. GPGPU state (ripples, particles) uses ping-pong render targets |
| **Lenis → one GSAP ScrollTrigger master timeline → a transient uniform store** (refs/zustand `subscribe`, no React re-render per frame) | One clock and one source of truth; scroll can be reversed exactly |
| **CSS scroll-driven animations** for pure-DOM reveals (Baseline since Firefox 159 / Safari 26) | They run on the compositor thread and stay smooth even if JS is busy |
| **View Transitions API** between Overview ↔ Features ↔ workspace (shared-element morph of the logo and chapter → feature hero) | App-like page changes; graceful no-op where unsupported |
| **KTX2/Basis GPU-compressed textures** + AVIF posters; the next chapter preloads during idle time | No decode jank when scrolling into a chapter; low GPU memory |
| **Adaptive quality:** `detect-gpu` tier + drei `PerformanceMonitor` → DPR 1–2, simulation resolution, particle counts | 60 fps on mid-range Android and full detail on desktop |
| **Frame budget:** ≤ 4 ms main thread and ≤ 10 ms GPU per frame; no layout reads in the scroll loop | Sustained 60 fps (120 fps where the display allows) |

## 3. Effect catalogue
### Touch / pointer (works with mouse, touch and pen; each one also responds to the keyboard)
| # | Effect | Where | How |
|---|---|---|---|
| T1 | **Wipe the rain off the lens:** a finger or cursor clears a streak that slowly fogs and beads up again | ch01 storm | Lens-droplet layer (refraction of the scene behind) + wipe mask render target that decays |
| T2 | **Tap to focus:** tap any point and the focus pulls there (the "attention" grammar) | ch01, 02, 07 | Read the depth under the pointer → animate the focus-plane uniform → depth-of-field |
| T3 | **Release the drop:** tap the leaf and the drop swells, detaches, falls, and splashes where it lands | ch02 | Refractive drop (screen-space refraction), gravity + drag, collision with depth, splash sprites + ripple |
| T4 | **Touch the water:** the pointer leaves ripples and a tap makes a splash ring | ch03 furrow, channel, reservoir | Height-field wave simulation (ping-pong) restricted to the water mask; normals perturb the reflections |
| T5 | **Pointer wind:** leaves and paddy bend away from fast pointer movement and settle back | ch03, 06, 10 | Pointer-velocity field → vertex displacement on the foliage mask |
| T6 | **Look around:** a subtle parallax follows the cursor, or the gyroscope on phones (after a permission tap on iOS) | all 2.5D scenes | Camera offset ≤ 1–2 % of depth, critically damped |
| T7 | **Swipe-compare the evidence:** drag a liquid-edged divider between true colour and NDVI/NDMI | ch05, Maps page | MapLibre layers + SVG mask with a meniscus-shaped edge |
| T8 | **Hold to let time pass:** press and hold to advance clouds and light ("Later in the season") | ch10 | Hold drives the same timeline as scroll; release eases back |
| T9 | **Hover a field:** the boundary lifts, and a sparkline plus quality label appears | ch04/05, Maps | MapLibre feature-state + DOM tooltip |
| T10 | **Drag the plan:** drag between Plan A and Plan B and the P10–P90 fan morphs | ch06, plan page | SVG path interpolation driven by data from the adapter |
| T11 | **Dust in the light:** moving the pointer stirs the motes in the shed's sun beam | ch07 | Light shaft by depth + about 300 motes in a curl-noise field with a pointer impulse |
| T12 | Magnetic CTAs; the cursor becomes a soft lens over 2.5D scenes (off on touch) | site-wide | Spring physics; respects reduced motion |

### Moving / falling (ambient, story-driven)
| # | Effect | Where |
|---|---|---|
| M1 | **Rain with depth collision:** streaks fall behind foreground objects and splash on the surface they hit. Intensity follows scroll (the storm builds, then clears in ch03) | ch01–03 |
| M2 | **First drops darken the granite:** wet spots bloom on the rock (a wetness mask lowers albedo and raises gloss) | ch01 |
| M3 | **Lightning and cloud motion:** sky-mask cloud flow + a normal-based lightning relight flash (rate-limited, never a strobe) | ch01 |
| M4 | **Wind wave across the paddy:** a travelling gust pattern rolls over the field | ch04, 06, 10 |
| M5 | **Drops sliding along a leaf** following the leaf's real slope | ch02 |
| M6 | **Water flowing** in the channel (flow-map) with glints | ch03, 06 |
| M7 | **Sun sweep and golden hour:** relighting by normals; the bookend storm → calm from one photo | ch10, 11 |
| M8 | **A few falling leaves**, depth-sorted, tumbling, landing on the ground surface | ch10, 11 |
| M9 | **The water line:** one SVG path that draws itself on scroll and hands off rain streak → furrow → field boundary → label edge → road → chart baseline | all |

### Scroll and transitions
- **Depth dissolve:** near pixels leave first, as if walking forward. **Rain-wipe:** drops reveal the next scene. **Focus-pull cut:** blur to bokeh, then resolve into the next chapter.
- Scroll velocity lengthens rain streaks and adds a little motion blur (clamped).
- Text: masked line reveals (GSAP SplitText); numbers roll with tabular figures; charts draw along the water line.

### Optional senses (off by default)
- **Sound** (Web Audio, after an explicit tap): rain ambience whose volume follows rain intensity, a soft "plink" when a drop lands, and gentle stereo pan by position.
- **Haptics:** Android only (`navigator.vibrate`) on drop landing or tap focus. iOS has no Vibration API, and the switch-checkbox workaround was patched in iOS 26.5, so iOS gets none.

## 4. Feature pages: one signature interaction each
Today: the live rain-intensity scene (M1 driven by forecast data) · Maps: T7 + T9 · Label check: a 2.5D jar label that tilts like a held object; tap fields to confirm OCR · Cost: a delivered-cost "pour" bar (price → +transport → +loss) · Markets: a chart with a draggable time scrubber (observed vs forecast) · Plan: T10 · Money: season flows (recorded vs modelled) drawn as streams. All data comes through `lib/data` hooks.

## 5. Accessibility and fallbacks
`prefers-reduced-motion` or the Motion Off toggle → graded stills + crossfades; taps still work (focus jumps instead of pulling). All meaning lives in the DOM (no information only in WebGL). Keyboard: arrows step chapters, Enter triggers the chapter's interaction. No flashes over 3 per second (lightning is rate-limited). No sound without an explicit tap. No-WebGL → AVIF posters + full DOM.

## 6. Libraries (all free; licences checked or to be re-checked at install)
three, @react-three/fiber, drei (MIT; installed) · GSAP + ScrollTrigger + SplitText (free GSAP licence; installed) · Lenis (MIT; installed) · MapLibre (BSD; installed) · detect-gpu (MIT) · leva (MIT, dev-only tuning panel) · KTX-Software / gltf-transform (Apache-2.0, build-time) · MoGe-2 (MIT) + LaMa (Apache-2.0), build-time Python · reference only: PavelDoGreat WebGL-Fluid-Simulation (MIT) for the ripple/advection maths.

## 7. Quality gates
60 fps on desktop and ≥ 50 fps on a mid-range Android (Chrome trace via `scripts/trace-overview.mjs`) · LCP ≤ 2.5 s (the AVIF poster paints first; WebGL hydrates after) · INP ≤ 200 ms · GPU texture memory ≤ 256 MB · axe clean · reduced-motion and no-WebGL Playwright snapshots.

## 8. Build order (sessions)
1. **Engine + proof (ch01, 2 sessions):** persistent canvas, depth scene, scroll camera, T1 lens wipe, T2 tap focus, M1 rain with collision, M2 wet granite, M3 lightning relight, text behind the ridge → **owner review**.
2. Depth pipeline (MoGe-2 + LaMa + masks + KTX2) and the photo shortlist (2).
3. Chapters 02–11 with their effects and transitions (4–5).
4. Feature pages + View Transitions (3).
5. Performance, accessibility, end-to-end tests and polish (2).
**Total ≈ 13–14 sessions. GPU: under 1 hour** (depth + inpainting at build time only).
