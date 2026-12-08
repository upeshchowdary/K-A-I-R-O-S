# KAIROS Overview: next-session prompt (paste into a new Claude Code session)

You are continuing, not restarting, the KAIROS Overview: a photoreal 84 s nature film that the visitor scrubs by scrolling, plus the page that presents it.

- **Repo:** `C:\Users\UPESH CHOWDARY\Desktop\001`
- **Branch:** `feat/kairos-frontend`
- **Roles:** director, DP, Blender technical director, VFX, design engineer and QA lead.
- **The owner's words:**
  - "4K ultra sharp and ultra realistic… nature itself, how nature looks to a human eye"
  - "focus on the drop but don't over-zoom; show some background"
  - "cinematic storytelling, not a slideshow"
  - "peak quality; don't waste GPU hours"
  - "use only English"
  - "local GPU about 2 hours a day"

## 1. Read first (only these, in order)
1. `docs/frontend/HANDOFF.md`: live status and the next step.
2. `docs/frontend/overview/PRODUCTION_PLAN.md`: **the plan**. Story, shots, copy, realism, physics, page, gates, compute, tools, schedule, keep/remove.
3. `docs/frontend/overview/DECISIONS.md`: the last 8 entries.
4. Only when a step needs it:
   - the brief section the plan cites (`[§n]` = `KAIROS_Overview_Cinematic_Master_Prompt_v3 (1).md`)
   - `FEATURE_TRUTH_MATRIX.md`
   - `BASELINE.md` §6 (protected paths)

## 2. Hard rules (never break)
- **Code and git boundaries**
  - Edit only `frontend/` and `docs/frontend/`. Never edit the backend or repo infra: `src/`, root `tests/`, `scripts/`, `infra/`, `data/`, `.agent/`, `docs/MASTER_SPEC.md`.
  - Keep BASELINE §6 protected paths byte-identical; `tests/unit/protected-routes.test.ts` must stay green.
  - Commit locally after each verified milestone (D-OV-006). Never push or deploy.
- **Content and truth**
  - No humans, hands or silhouettes. No fake data. No generated pixels in the film (no upscale, interpolation or AI video).
  - Every number shown comes from `lib/data`. Copy and the in-film label are English only.
- **Compute and providers**
  - **No Kaggle**: its AUP bans "activity unrelated to ML data science". Never use friends' or anyone else's accounts or keys.
  - Local GPU: at most about 2 h/day, logged automatically by the worker.
  - Cloud only on providers the owner signed up for. Re-check their terms at first use. Show a cost estimate and get an explicit "yes" before any paid run.
- **Secrets**
  - Never ask for or print tokens, passwords or cards. The owner logs in with `! modal token new` (or the provider's own CLI login).
  - No logo, app code or secrets in cloud bundles. Bundles hold CC0 assets and our scene files only.
- **Licences:** use only CC0 or reviewed licences, logged in `ASSET_MANIFEST.json` with checksums.

## 3. What already exists (do not redo)
**Committed:**
| Commit | Phase | Contents |
|---|---|---|
| `2569bba` | FE-00–02 | Foundation, shell, Today, More, onboarding |
| `29d50d2` | FE-03 | Farm, Maps (MapLibre), Money, Markets, Inputs, swappable `lib/data` |
| `78795fc` | FE-04 | Scenarios, group buying, knowledge, Ask, schemes, actions |
| `5459b6d` | FE-05 | Overview (rejected by the owner; it stays live until OV-05), Features, About |
| `b2471df` | OV-00 | Audit, baseline, protected-routes test, `scripts/trace-overview.mjs` |

**Uncommitted OV-01/02 work in the tree:**
- Docs in `docs/frontend/overview/`: SHOT_MANIFEST v0.1 (11 chapters, 2,016 frames), STORYBOARD, STORY_BIBLE, FEATURE_TRUTH_MATRIX, ASSET_MANIFEST, GPU_BENCHMARK, RESEARCH, DIRECTION (superseded), PRODUCTION_PLAN, this file.
- `frontend/tests/unit/shot-manifest.test.ts`.

**Cinema pipeline** (`frontend/asset-pipeline/cinema/`):
- `config/world.json` v0.2 and `config/assets.json` (12 texture sets, 4 HDRIs, 19 scans).
- `lib/`: `kw_terrain`, `kw_blend`, `kw_veg` (guava/mango generator and the v10 leaf shader), `kw_scans`.
- `scripts/`: `build_world`, `build_vegetation`, `build_macro_leaf` (ch02 hero), `build_shed_set` + label pipeline (`assets/label/label.html` → `render_label.mjs`), `build_opening_eye`, `fetch_assets`, `render_still`, `specimen`, `gpu_smoke`, `make_storyboard.mjs`.

**Tools** (outside the repo, `~/kairos-tools`):
- `bpy-5.2.5`: Blender 5.2.5 LTS as a Python 3.13 venv. `PY="$HOME/kairos-tools/bpy-5.2.5/Scripts/python.exe"`. Run with `-I`; import bpy before bmesh; quote paths (the username has a space).
- FFmpeg 9.0.2, which has libsvtav1, x265, x264, libvmaf and xpsnr.

**Best reference renders** (`artifacts/frontend/cinema/lookdev/`):
- `ch02_branch_v10_4k.png`: the realistic wet guava leaf. The owner liked only the drop.
- `ch07_label_v3_4k.png`
- `ch01_eye_v1.png`: a negative example; too high, it reads as CG.

**Measured costs** (laptop RTX 4070 8 GB, 4K): ch02 full scene 760 s; ch02 tight macro 291 s; ch07 label 171 s. 8 GB OOMs on a 16k uncapped HDRI or full-LOD scrub, so use `texture_limit` 8192 and remove `*_full`.

## 4. Do this, in order (each step ends with its gate evidence and a HANDOFF update)
0. **Preflight**
   - Run `git status` and `pnpm -C frontend test` (must pass).
   - Confirm the owner's decisions from PRODUCTION_PLAN §0.2 are recorded in DECISIONS; if not, ask once.
   - If the owner OKs it, commit a checkpoint of the docs and pipeline.
1. **Cleanup: DONE 2026-12-08 (D-OV-018).** Do not redo it. FE-05 runtime code removal waits for OV-05.
2. **World v0.3**
   - Update `world.json`: wind from 225°; Pose B outcrop at the guava block's west edge; heroTree becomes the occluding guava with furrow F-B3 under it; shed east loading opening and the bench on the east wall; Pose R in plotB; palmyra positions.
   - Adapt `kw_terrain` for the outcrop.
   - Add a Python check script for the landmark invariants.
3. **SHOT_MANIFEST v0.2**
   - Re-block from plan §4 and §5: shots, camera keys, lens, f-stop, focus target, holds (`loop` or `still`), transitions, `mobileCrop`, copy keys, cost class.
   - Extend `shot-manifest.test.ts`: holds lie inside chapters; loop holds have a locked camera; CTA routes are valid; copy keys exist.
   - Regenerate STORYBOARD.
4. **Camera and animatic (G0)**
   - `scripts/build_shots.py`: arc-length splines, quintic easing, look-at splines, DOF focus objects, Camera Shakify **CC0 data only**, vendored into `cinema/lib/shake/` with attribution (check LICENSE_DATA.md first).
   - `scripts/export_camera_metadata.py`: per-frame view and projection matrices as JSON, for the overlays.
   - `scripts/render_animatic.py`: Workbench/EEVEE, 960×540, 2,016 frames, with frame and shot burn-in.
   - Encode with ffmpeg at GOP 12 into the git-ignored `frontend/public/_animatic/`.
5. **Scroll prototype with the animatic (OV-03 early)**
   - Build a noindex dev route `app/overview-next/`. `/` stays FE-05 until OV-05.
   - Build the modules: ChapterManifest (typed from SHOT_MANIFEST), ScrollCoordinator (one GSAP ScrollTrigger, `scrub: true`, piecewise map with holds), MediaTransport A (video seek coalescing + requestVideoFrameCallback), CinematicStage, ChapterContent (copy deck), placeholder projected overlays, MotionPreferences, StaticStory.
   - Record a scroll video for the owner. **Fix pacing here, before any final render.**
6. **Assets and lookdev (G1)**
   - Build: tomato in 3 stages (extend `kw_veg`, 4K specimen turntable first); palmyra palm; `build_bookend.py` (Pose B); shed east opening; road crates.
   - Fetch the plan §6.3 scans and the phase HDRIs. A/B the HDRIs per phase.
   - Produce 11 hero stills at 4K with labelled 100% crop contact sheets, then get owner sign-off.
7. **Motion tests (G2) and cost (G3)**
   - Test each effect in plan §7: wind, rain layer, drop, Mantaflow splash, ripples, runoff, crane, walk, shafts and dust, exposure adaptation, loop holds.
   - Set sampling presets with NVIDIA FLIP against 4× references plus a temporal check.
   - Benchmark G3 on Modal L40S (and a 4090 on route B).
8. **Pilot (G4):** render f160–420 at 4K. Run the media engine A/B (A video vs B Mediabunny + WebCodecs) and write `MEDIA_BENCHMARK.md`. Owner review.
9. **Finals (G5):** shot by shot with `render_worker.py` (resumable, budgeted, EXR + sidecars), then `verify_frames.py` and contact sheets. Archive.
10. **Post (G6)**
    - Apply AgX once with OIIO + OCIO from EXR, and grade per phase.
    - Write the global frame manifest.
    - Encode the ladder with `crf_search.py` against VMAF targets.
    - Make AVIF posters and the 9:16 crops.
11. **OV-05 integration**
    - Promote `overview-next` to `/`.
    - Remove the FE-05 story code, Lenis/R3F use and `public/story/*`.
    - Add real projected overlays from fixtures, reduced and static modes, and the mobile path.
12. **OV-06 polish and OV-07 release** per the brief's §11–§12, with the skills below. Final report: implemented / tested / rendered / blocked / excluded / owner action.

## 5. Skills and tools: when and how
| Step | Skills and tools |
|---|---|
| 5 | `gsap-scrolltrigger`, `gsap-react`, `gsap-performance`, `animation-performance`, `react-best-practices` |
| 6, page side | `ui-ux-pro-max` → `frontend-design` (3 compositions each for the hero, ch06 and ch07) → `design-taste-frontend` → `impeccable` critique; pick one, record it in `SKILL_RUNS.md` |
| 11 | `dataviz` (ch06 range, ch09 band, ch10 waterfall), `animate` + `emil-design-eng` (overlay reveals, controls), `make-interfaces-feel-better` |
| 12 | `a11y-review`, `web-design-guidelines`, `improve-animations` (UI only), `impeccable` audit, Playwright + axe, `scripts/trace-overview.mjs`; Chrome DevTools MCP only with owner OK |
| Once, early | `graphify-setup` for `frontend/` to cut code-reading tokens |

Blender side: Cycles OptiX/CUDA (measured per shot), OIDN GPU, Geometry Nodes and simulation zones, Mantaflow (bake once on the CPU), Poly Haven API via `fetch_assets.py`. FLIP Fluids only if the splash fails G2 and the owner approves the source build.

## 6. Compute operations
- **Local:** `render_worker.py --device CUDA|OPTIX --budget-min 115`. Log every run in GPU_BENCHMARK.md.
- **Modal (after the owner's sign-up):**
  - `cinema/cloud/modal_app.py` uses debian-slim, Python 3.13 and `bpy==5.2.5`, with a Volume `kairos-cinema` and L40S GPUs.
  - Workflow: `modal volume put` the bundle, then `modal run modal_app.py --shot … --frames … --confirm`, then `modal volume get` the results.
  - Print the estimated $ first. The free $30/month comes first.
- **Route A was chosen (D-OV-011b): no paid GPU.** Route B, only if the owner switches later: the same container on a RunPod or Vast RTX 4090 over SSH and tmux; rsync frames back; verify; destroy the pod. The owner funds the account. State the $ estimate and wait for a "yes".

## 7. Stop and ask the owner only when
- G1 stills are ready for sign-off.
- A paid run is next (give the $ estimate).
- A deletion outside the tracked repo is next.
- A provider's terms look incompatible.
- The same gate fails twice.

Otherwise decide (memory: "decide, don't ask").

## 8. Token rules
- Read only §1 up front.
- One `ov.py` CLI per stage with one-line JSON output.
- Review one ≤2048 px contact sheet per check.
- Run renders in the background with notifications (no polling).
- Batch independent tool calls.
- No subagents except `web-fetch` for docs.
- Update HANDOFF, then `/compact`, at each milestone.
