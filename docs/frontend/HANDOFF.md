# Frontend Handoff — live status

## Overview v3 (active, 2026-12-07)
> **2026-12-08 PIVOT (D-OV-022):** Blender/GPU film pipeline is PARKED. The new route is 2.5D living photographs (real photos + depth, shader camera) + live browser maps/charts. See `docs/frontend/overview/PIVOT_NO_RENDER.md`. The first step is the ch01 2.5D proof, which waits on owner approval for photo + MoGe-2/LaMa downloads; first step is a 1-scene proof. The OV-02…OV-04 Blender rows below are history. Interaction/motion plan: `docs/frontend/overview/INTERACTION_PLAN.md` (D-OV-023).

The authority is `KAIROS_Overview_Cinematic_Master_Prompt_v3 (1).md` (Overview route only). The docs are in `docs/frontend/overview/`.
| Phase | Status | Evidence |
|---|---|---|
| OV-00 Audit & boundaries | DONE | BASELINE.md, DECISIONS.md (D-OV-001…008), TOOLS_LOCK.md, `tests/unit/protected-routes.test.ts`, `scripts/trace-overview.mjs`, captures in `artifacts/frontend/overview/baseline/` |
| OV-01 Research & art direction | IN PROGRESS | Done: SHOT_MANIFEST.json (11 chapters, 2016 f; tested by `tests/unit/shot-manifest.test.ts`), generated STORYBOARD.md, STORY_BIBLE.md, FEATURE_TRUTH_MATRIX.md, `asset-pipeline/cinema/config/world.json`. Open: RESEARCH.md / SKILL_RUNS, 3 art-direction comps (they wait on lookdev stills), static prototype |
| OV-02 World & technical proof | IN PROGRESS (lookdev) | Blender 5.2.5 LTS via official `bpy` wheel in `~/kairos-tools/bpy-5.2.5` (Python 3.13). Scripts in `asset-pipeline/cinema/{lib,scripts}`: kw_terrain (shared numpy heightfield + field cells), build_world, build_vegetation (kw_veg tree generator), render_still, specimen, fetch_assets (48 CC0 Poly Haven maps → ASSET_MANIFEST.json). Lookdev stills: `artifacts/frontend/cinema/lookdev/` (ch01 v1–v8, specimen v1–v2). Local RTX 4070: OK (CUDA faster than OptiX on the smoke scene). |
| OV-03…OV-07 | TODO | Compute: local GPU ≤2 h/day (D-OV-011); Kaggle withdrawn (D-OV-003b). Cloud routes are in PRODUCTION_PLAN §10. |

**Lookdev status (2026-12-07, local RTX 4070, Blender 5.2.5 LTS):**
- ch01 opening v15: granite heroTor foreground, bund-lined valley, groves, rain shaft. Blocking-lookdev quality, not yet photographic at distance.
- ch02 macro v4: guava leaf (physical-space venation, bullate lamina), sessile beads, pendant drop. Native 4K full frame 291 s @192 spp; 100% crops verified.
- ch07 label v3: shed set, sealed HDPE jar, fictional label (`assets/label/label.html` → `scripts/render_label.mjs`, OCR boxes in `label_boxes.json`). Native 4K 171 s; text verified sharp at 100%.
- Kaggle `kairos-ov-env-smoke` v2: still QUEUED while quota rises (1.69 h used). It needs cancelling from the Kaggle web UI (the CLI has no cancel command).

**2026-12-08 (plan delivered, awaiting owner approval):**
- **Authority:** `overview/PRODUCTION_PLAN.md`, which supersedes DIRECTION.md.
  - The story is a morning walk from storm to harvest, with the bookend at Pose B and rephotography at Pose R.
  - It contains the 11-chapter shot plan with frames and cameras, an English copy deck, realism and physics recipes, the page design, gates G0–G7, compute routes and the keep/remove list.
- **Continuation prompt:** `overview/NEXT_SESSION_PROMPT.md`.
- **Kaggle withdrawn (D-OV-003b):** its AUP bans "activity unrelated to ML data science". Owner actions: cancel and delete `kairos-ov-env-smoke` and revoke the API token.
- **Compute (D-OV-011a):** local ≤2 h/day, plus Modal's $30/month free credit, plus optional Lightning AI. **The owner chose route A (free only, D-OV-011b).** Waste cleanup is done (Recycle Bin, D-OV-018).
- **New decisions:** D-OV-013 English only; D-OV-014 Pose B low outcrop and Pose R; D-OV-015 SW monsoon (kharif), wind from 225°; D-OV-016 living holds and sharp-at-rest stills; D-OV-017 tools.
- **Best stills so far:** `lookdev/ch02_branch_v10_4k.png` (realistic leaf and drop) and `lookdev/ch07_label_v3_4k.png`. `lookdev/ch01_eye_v1.png` is a negative example (the vantage is too high).

**2026-12-08 (session 2): plan APPROVED (D-OV-019); NEXT_SESSION_PROMPT §4 steps 0–3 DONE**
- ec5810b: checkpoint of the OV-01/02 docs and pipeline.
- 8ac1397: world.json v0.3. `cinema/scripts/check_world.py` passes 36 landmark invariants (D-OV-020):
  - outcropB, Pose B and an old `guava_old` heroTree that fills only 5.4% of frame 0;
  - ch01 is now a 3.7 m walk with a 60° turn left into its crown.
- 8269e22: SHOT_MANIFEST v0.2 (37 shots), **generated** by `cinema/scripts/block_shots.py`. Copy is in `frontend/lib/i18n/overview.en.json`. STORYBOARD is regenerated. `shot-manifest.test.ts` has 67 checks. Plan deviations are in D-OV-021.
- Commands: `$PY -I .../check_world.py`, then `$PY -I .../block_shots.py`, then `node asset-pipeline/cinema/scripts/make_storyboard.mjs` (from frontend/).

**Step 4 status (uncommitted, in the working tree):**
- Written:
  - `lib/kw_shots.py`: shared camera evaluation (PCHIP runs).
  - `scripts/build_blocking.py`: clay proxies. It ran OK, giving `world03_P1_blocking.blend`.
  - `scripts/build_shots.py`: ran OK, giving `world03_shots.blend` (10 s).
  - `scripts/export_camera_metadata.py`: ran OK, giving `frontend/public/_animatic/camera.json` (295 KB, git-ignored).
  - `scripts/render_animatic.py`
- 05C yaw was removed in block_shots.
- **Blocker:** the first Workbench test render (3 frames) wrote nothing in 11 min. The profiling run (open, frame_set, render timings) was killed by Claude Code because system memory was critically low. Next: re-run the scratch profile when memory is free, find the slow phase (suspects: the frame_set matrix cross-check on 25k GN instances, or Workbench without a GPU context in bpy), fix it, render the animatic, then commit.
- `render_still.py` still uses the v0.1 schema (camStart/camEnd). Port it to `kw_shots.pose()`.

**Next (precise): step 4, G0 animatic**
1. `scripts/build_blocking.py`: clay proxies in the world `.blend`. These are the shed (west door, east opening, bench, jar), tomato stakes near Pose R and F-B3, a gate post, road crates, palmyras and a leaf-tip marker.
2. `scripts/build_shots.py`: one camera keyed from the manifest. It uses a quintic ease between keys, constant lens and f-stop steps per shot, and a DOF focus distance. Shakify CC0 data comes later; check its LICENSE_DATA first.
3. `scripts/export_camera_metadata.py`: per-frame view and projection matrices as JSON, written to git-ignored `frontend/public/_animatic/`.
4. `scripts/render_animatic.py`: Workbench 960×540, 2,016 frames, with shot burn-in. Encode with ffmpeg (GOP 12).
5. Then step 5, the `/overview-next` scroll prototype.

Earlier plan (kept for reference): after owner approval, run NEXT_SESSION_PROMPT §4 steps 0–5:
1. Preflight, then cleanup.
2. world.json v0.3.
3. SHOT_MANIFEST v0.2 and tests.
4. Camera rigs and the 960×540 clay animatic.
5. A scroll prototype at `/overview-next` that uses the animatic, so pacing is fixed before any final render.

**Commands:** `PY=~/kairos-tools/bpy-5.2.5/Scripts/python.exe`
- `$PY -I frontend/asset-pipeline/cinema/scripts/build_world.py --out artifacts/frontend/cinema/scenes/world_P1_preview.blend --phase P1_overcast_rain --lod preview`
- `$PY -I .../build_vegetation.py --blend <world> --out <world_veg>`
- `$PY -I .../render_still.py --blend <world_veg> --frame 0 --res 960x540 --samples 64 --out <png>` (diagnostics: `--hide`, `--exposure`, `--override-black`)

The FE-05 overview below stays live until OV-05 replaces it. The FE phase table below is historical: FE-03 to FE-05 were committed (29d50d2, 78795fc, 5459b6d).

_Last updated: 2026-12-08 session 2 (Claude Code). Update at every phase checkpoint._

## Phase status
| Phase | Status | Evidence |
|---|---|---|
| FE-00 Inspect & decide | DONE | DESIGN_DECISIONS.md (D-001…D-006, stack), SKILL_RESOURCE_REGISTRY.md, MASTER_PROMPT_V2.1_PATCH.md, REQUIREMENTS_DIGEST.md |
| FE-01 IA & art direction | DONE (internal; no farmer validation) | INFORMATION_ARCHITECTURE.md, DESIGN.md (candidate A), RESEARCH.md, fe01-candidates screenshots |
| FE-02 Tokens, shell, Today, More, settings, onboarding | DONE | `pnpm typecheck`/`lint`/`test` clean (11 unit tests). Nav fit verified for en/te/hi × 360–1440 px (0 overlaps, 0 clips). Screens in `artifacts/frontend/screens/fe02/` |
| FE-03 F01 + Maps, F07, F04, F03 | NEXT | — |
| FE-04 F02, F08, F05, F06, F11, F09, F10 | TODO | — |
| FE-05 Cinematic overview, Features, About | IN PROGRESS (assets) | The Blender world script and native 4K master batch are running (`artifacts/frontend/renders/masters/render_times.txt`) |
| FE-06 Polish & a11y audit | TODO | — |
| FE-07 Perf, e2e, final report | TODO | — |

## Implemented routes so far
- `/app/today`
- `/app/more/{home,notifications,settings,help}`
- `/demo/start`

All other routes in `lib/route-map.ts` are not built yet, so they currently 404. They are tracked here, not stubbed.

## Next task (precise)
FE-03, in this order:
1. Farm (`/app/farm`, fields list/detail with 4 tabs, season detail, tasks, weather).
2. Maps Explorer `/app/maps` (MapLibre with a local style and SVG fallback).
3. Money (overview, ledger with reversal and CSV, new entry, cash flow, attribution, outcomes).
4. Markets (overview, detail chart, harvest, supply).
5. Inputs check and documents.

## Known limitations / notes
- The te/hi dictionaries currently cover the nav and fixture narratives only. The full translation pass is planned after FE-04, once all strings exist; native-speaker review is pending.
- Render batch gotcha: background bash loops are not stopped by `taskkill` on blender.exe. Stop them by task ID or `Stop-Process` on `render_masters.sh` bash PIDs.

## PAUSED 2026-12-08 (owner usage limit). Resume here.
- **Contract:** `docs/frontend/overview/SCENE_ASSET_CONTRACT.md`. **Plans:** `PIVOT_NO_RENDER.md` (2.5D) and `INTERACTION_PLAN.md` (effects).
- **Photo scout (stopped mid-run):** candidates for ch01–ch03 are in `artifacts/frontend/photos/candidates/`, with `licences.json`, `contact/` sheets and a partial `docs/frontend/overview/PHOTO_SHORTLIST.md`. Resume from ch03 onward (ch06, 07, 08, 09, 10, feature heroes) and re-check the ch01 ranking.
- **Depth pipeline (stopped mid-run):** partial code in `frontend/asset-pipeline/depth/` (`process.py`, `kdepth/`, `requirements.txt`). The venv and weights are in `~/kairos-tools/depth/` (`src-ref`, `weights`). The test photo is in `artifacts/frontend/depth-test/`. No test scene has been produced yet. Re-verify the code against the contract, then finish: masks (permissive licence), AVIF export, `verify_scene.py`, `preview.py`, README.
- **Next after both:** the director picks the ch01 photo → runs the pipeline → spawns the ENGINE agent (owns `frontend/components/depth-engine/**` + a test route; old StoryPage untouched) → evaluate and iterate.
- **Owner rules:** best quality, 4K ultra-real, smooth; never a cheap-cartoon or AI/vibe-coded look; effects must read as real optics and weather. Downloads are approved (photos and MoGe-2/LaMa weights).

## RESUMED 2026-12-09 (status as of this entry)
- Photo scout: DONE. See `PHOTO_SHORTLIST.md` + the director decisions at its end. ch01 = Hampi pexels-28656057 + the storm sky plate from pexels-39202415 (sky only). Contract is v1.1 (sky plates).
- Depth pipeline agent and ENGINE agent (brief: `docs/frontend/overview/ENGINE_BRIEF.md`) were both RUNNING in the background after a rate-limit resume. The depth agent ended once before its safety review: review its code and outputs before use. Expected outputs: `frontend/public/overview/scenes/ch01-sky/` and the lab route `frontend/app/lab/depth`.
- Next: director review of the depth debug sheet + lab captures at 4K and 100% crops → iterate → show the owner the ch01 proof.

## PAUSED 2026-12-09 (afternoon, usage limit)
- Round 1 done:
  - Engine: `/lab/depth`, 204/204 tests, typecheck + lint clean.
  - Depth pipeline: ch01-sky v1.1 on the Depth Anything V2 Small fallback.
  - Depth code reviewed and safe (restricted unpickler, local weights only, subprocess = avifenc only).
- Owner approved MoGe-2. Director installed `utils3d@3fab839` and `moge==2.0.0@0744441` into `~/kairos-tools/depth/.venv`; the import was checked.
- Contract is now v1.2: `lite` quarter-resolution geometry, lossy normals and masks, per-tier byte budget (2560 tier ≤ 3 MB).
- `frontend/.gitignore` now ignores `public/overview/scenes/test-*/`.
- Round 2 was in progress when paused (agents told to stop at a safe point and hand back status):
  - Engine (aa958e79171c0bb6c):
    - Prod build + captures (4K / 1080p / 390×844) + fps.
    - Fixes: depth-based atmosphere instead of the milky haze, cloud shadows, rain as distant curtains, sky seam check, v1.2 `lite` support.
  - Depth (a81c2a63683b3c12c): implement v1.2, re-run ch01-sky on MoGe-2 (only with ≥ 4 GB free RAM), try an fg layer of the near bushes/palms, 100% crops.
- Owner quality bar (standing): max, ultra-sharp, native 4K, 100%-crop review before showing; one continuous scroll film, never a slideshow.
- Resume: read both agents' hand-backs, resume each via SendMessage, then director review of the captures.
- OWNER REQUEST (2026-12-09): after ch01–ch03 pass the 100% review, assemble them in the real site as the final overview will be (site header/nav, continuous scroll, transitions, live effects) on a preview route, leaving `/` untouched until the owner approves, so the owner can scroll-test motion/effects early. Unbuilt chapters simply end; no placeholder filler.
- Director review of engine it3 (1080p):
  - Calm (p03) is good, but drop the near-field DOF blur (miniature/tilt-shift look; wide shot = sharp).
  - Storm (p48):
    1. A hard grey band with a straight edge at the horizon seam (worst defect).
    2. Blotchy, posterised noise in the dark storm clouds (grade precision; needs linear grading plus dither).
    3. Rain reads as a few thick white overlay lines; it needs fine, dense, low-contrast streaks plus distant veils.
    4. The yellow field is too saturated for storm light.

## 2026-12-12 Live weather and real 3D map (owner request)
- Owner decision: weather and maps must be live and accurate, with 3D views. This overrides the spec's demo-only rule for these two surfaces.
- Weather page and Today: live via `/api/weather`. Maps default view "Live area": 3D terrain, Sentinel-2 true colour / NDVI / NDMI by pass date, point values, drawn field history, place search.
- Sample fields / markets / supply modes are unchanged and labelled as samples (market coordinates and F08 mapping still await owner approval).
- Not built: real soil layer, official IMD warnings, scheduled refresh (run `pnpm maps:refresh`, or `--watch`).
- Licences: Copernicus DEM GLO-30 has no entry in `data/reference/licences.yaml` yet (backend branch); add before any public use. Open-Meteo hosted API is non-commercial only.
- Unused leftovers from an earlier attempt: `components/maps/RegionalData.tsx`, `public/regional/{noaa_gfs_0p25,cdse_*}.json`, backend `scripts/refresh_regional_map_weather.py`.

## 2026-12-12 Redesign "The Almanac" (owner request)
- The canonical design is now `REDESIGN.md`; `DESIGN.md` is superseded. Commits are on `feat/kairos-frontend`.
- The overview `/` keeps the depth film (its title is now rendered in Bodoni Moda). After the film come the Almanac sections and the real 3D delta.
- Assets are rebuilt with `node scripts/build-redesign-assets.mjs`, which needs `pnpm maps:refresh` first to provide the Sentinel image and DEM.
- The sample farmer is now Upesh Chowdary (owner request).

