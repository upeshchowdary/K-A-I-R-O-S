# depth-engine: the `<DepthStage>` 2.5D engine

Turns one scene folder (`docs/frontend/overview/SCENE_ASSET_CONTRACT.md`, v1 and v1.1) into a real-perspective, depth-correct "living photograph".

## Files
| File | Role |
|---|---|
| `DepthStage.tsx` | The one persistent R3F canvas (WebGL2, `antialias:false`, DPR clamped by tier, `frameloop="demand"`, paused off-screen or when the tab is hidden). It owns the camera (an off-axis crop of the photo's pinhole), the springs, focus, lightning and lens simulation, and the in-depth title (drei `<Text>`, bundled Fraunces WOFF). |
| `pipeline.ts` | Imperative three.js passes: scene → rain → half-res DOF → lens → final grade. |
| `shaders/` | `layer` (unprojection, sky plates, storm land, wet rock, golden relight, lightning, haze), `rain` (streaks + splashes), `post` (DOF prefilter/gather, lens clear field, droplets, final). |
| `loadScene.ts`, `scene.worker.ts`, `png16.ts`, `analysis.ts` | Loading. ImageBitmaps are decoded with premultiplication off, so the packed masks survive. The 16-bit depth PNG decoder and the CPU analysis run in a worker: focus grid, depth stats, splash sites, title depth and sky radiance. |
| `store.ts`, `timeline.ts` | The transient store (a mutable object plus `subscribe`) and the ch01 keyframes. GSAP plays them scrubbed, and `sampleChannels` is the same curve as a pure function. |
| `math.ts`, `view.ts`, `tiers.ts`, `detectTier.ts`, `lightning.ts`, `lensSim.ts` | Pure, unit-tested logic (`tests/unit/depth-engine`). |
| `DepthLab.tsx` | The `/lab/depth` page body: a 400vh track, Lenis, the master timeline, Motion and Play/Pause controls, and the capture hook `window.__depthLab`. |

## Physics notes
- **Geometry:** `pos = (ndc·tan(fov/2), −1) · z` with z-depth from `log-u16`. The sky sits on a far sphere (`max(6·farM, 2 km)`). The fg layer is drawn twice: a solid pass (α ≥ 0.5, writes depth, kills stretched triangles) and then a premultiplied soft fringe.
- **DOF:** thin lens with f = 12 mm / tan(fovY/2) and f/4. CoC below about 3 px uses a full-resolution 12-tap disc. Larger CoC comes from a half-res golden-angle gather with near/far separation (Gustafsson): far samples cannot spill over a sharper centre, and the blurred near field does spill.
- **Rain:** drop diameter 0.7–3.6 mm, Atlas fall speed, streak = v/50 s. Opacity follows the coverage time fraction D/L, radiance ≈ the ambient sky, and the streak widens by its own CoC. It is occluded by the scene depth.
- **Wet rock:** cellular drop marks (2.8 cm) on rock/ground, up-facing first, which merge into a sheet. Albedo goes to ×0.6 with a slight saturation increase, plus Fresnel (F0 = 0.02) sky reflection.
- **Lightning:** strikes are ≥ 6 s apart and never more than 3 flashes in any 1 s. Sky glow plus hemisphere and Lambert relight from the normals. It is off in reduced motion.
- **Sky plates (v1.1):** `c = I + m·(S − B)`, where B is the calm plate and S is the drifting calm ↔ storm mix. This is matte background replacement, so a neutral state reproduces the photo exactly. Drift is bounded (scroll + `tanh` of time) and the flow uses two phases, so warping never accumulates.

## Lab
`pnpm dev`, then open `/lab/depth`. The default is `ch01-sky` when it exists, otherwise `test-lab`. Query parameters: `?scene=<id>`, `?cx=<0..1>` (portrait crop), `?tier=0..3`, `?nowebgl=1`, `?hud=1`, `?view=1|2|3|4|5` (masks, normals, wetness, lens heights, rain alpha). Captures: `node scripts/capture-depth-lab.mjs [outDir] [baseUrl] [sceneId]`.

## Story mode (ch01–ch03 preview, `/preview/story`)
- `story.ts`: the chapter config (scene, scroll span, keyframes, focus plan, effects, transition out) and pure `storyAt(p)`. It returns the chapter, local progress and transition, `chapterChannels`, the lead drop (M5) and the drop-follow path. Unit-tested.
- `pipeline.ts`: `SceneSlot`s keep several scenes resident on the one canvas. `render(scene, camera, f, slot, target)` can render offscreen, and `composite(kind, t)` mixes two frames. The kinds are `drop-follow`, `ripple` and `lens-wipe` (the fallback). A shared T4 height field (`rippleImpulse` / `stepRipple`) drives both the ripple transition and the ch03 water.
- `chapterRuntime.ts`: per-scene springs, optics, weather and grade. It turns channels into `FrameUniforms` and is shared by the lab and story mode.
- `StoryStage.tsx`: loads the chapter scenes in order (a missing scene keeps its poster) and renders the active chapter or a transition. Pointer input does tap-to-focus (T2) and water ripples (T4).
- `StoryPreview.tsx`: the page body. It has the public header, Lenis → ScrollTrigger → progress, chapter copy in the DOM, and the footer as the quiet end. Its test hook is `window.__depthStory`.
- Layer effects per chapter: fg sway (ch02 blade), fg parting (ch03 dolly), crop wind M4 (mask G), water ripples T4 (mask B). The lead drop is drawn in the final pass as a refractive cap with motion blur and defocus.
- Captures: `node scripts/capture-depth-lab.mjs <out> <base> --story`. Frame-time traces run at 1080p and 4K (`--trace=`).
