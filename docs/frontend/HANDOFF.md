# Frontend Handoff — live status

## Overview v3 (active, 2026-12-07)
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
