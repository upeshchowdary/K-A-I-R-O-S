# Overview v3 — Research & source matrix (living; accessed 2026-12-07/08)

ADOPT means used in production scripts. OPTIONAL/REJECT reasons are recorded. Licences were checked at the source. CC0 assets carry per-file URL, md5 and sha256 in `ASSET_MANIFEST.json`.

| Source | Version / pin | Licence | Purpose | Test result | Decision |
|---|---|---|---|---|---|
| Blender (official `bpy` wheel, PyPI, Blender Foundation) | 5.2.5 LTS (the build reports "5.2.5 LTS"), CPython 3.13 | GPL-3.0 (tool); outputs are ours | Headless scene build and Cycles render, same build for local and Linux workers | Local RTX 4070 CUDA/OptiX renders verified (GPU_BENCHMARK.md) | ADOPT |
| Cycles GPU | bundled | GPL-3.0 | Path tracing | CUDA faster than OptiX on the factory scene; to be re-checked per shot | ADOPT |
| Poly Haven textures (48 maps) | API 2026-12-07 | CC0 | Soil/laterite, granite, bark, gravel, timber, sheet metal, concrete | md5-verified | ADOPT |
| Poly Haven HDRIs (4 pure skies, 16k) | API 2026-12-08 | CC0 | Photographed sky and light per phase (owner realism direction, D-OV-010) | First macro with the overcast sky: clearly more natural than the procedural sky | ADOPT |
| Poly Haven scanned models (granite boulders, grasses, Bermuda grass, weeds, periwinkle, shrubs, island trees, bark litter) | API 2026-12-08 | CC0 | Real foreground/midground nature | Grass/weed/periwinkle scans render in the ch02 background | ADOPT |
| Procedural guava/mango/scrub (`kw_veg.py`) | in-repo | ours | Species-correct orchard (no CC0 scans of guava/mango exist) | Specimen and macro OK; distant LOD reads as CG | ADOPT with scans around it |
| Procedural sky + world-shader cloud plane | in-repo | ours | Fallback | Owner judged procedural shots "not real" | REJECT for finals (kept as fallback) |
| Kaggle (T4) | CLI 2.2.5 (+six) | Kaggle AUP bans "activity unrelated to ML data science" (read 2026-12-08) | — | The smoke kernel never ran | **REJECT** (D-OV-003b) |
| Erosion/Terrain Mixer, Sapling/Modular Tree, Add Camera Rigs, Blender MCP, FLIP Fluids, Material Maker | — | various | — | Not needed: native bpy/GN and scans cover the needs | REJECT (maintenance and licence risk without measured benefit) |
| ComfyUI / Wan / LTX / Real-ESRGAN / RIFE | — | model licences vary | — | Generated pixels conflict with "nature itself" and native 4K | REJECT for masters |
| GSAP + ScrollTrigger | 3.15.1 (existing) | GSAP standard licence | Page timeline | Existing in repo | ADOPT (OV-05) |
| Lenis | 1.3.30 (existing) | MIT | Smooth scroll | Jank suspect in baseline | OPTIONAL, default off |
| Mediabunny/WebCodecs | — | MPL-2.0 | Frame-accurate decode challenger | Not yet benchmarked | OPTIONAL (OV-03) |

## Creative references (techniques only, no assets copied)
- Selva (isolume): continuous spatial progression. Applied as one world, hidden cuts and a water through-line.
- Nature-documentary macro and landscape practice: natural lenses (35–60 mm for eye-level views), light from real skies, a foreground → mid → background depth stack, and DOF that keeps context readable (owner direction D-OV-010).
- Not yet done in a browser: measured review of the reference sites (planned for OV-01 compositions).

## 2026-12-08 additions: compute providers, assets and tools (PRODUCTION_PLAN §10–§11)
| Source | Licence / terms | Finding | Decision |
|---|---|---|---|
| Kaggle AUP https://www.kaggle.com/aup and Terms https://www.kaggle.com/terms (rendered headlessly 2026-12-08) | — | AUP: "abuse resources … including … activity unrelated to ML data science". Terms: "You will not share your account or password with anyone." Forum staff: multiple accounts are banned (https://www.kaggle.com/discussions/general/225763). | REJECT (D-OV-003b) |
| Free-GPU survey https://gpuperhour.com/blog/free-cloud-gpus-and-credits (21 Sep 2026) | — | Colab free: interactive only, runtime ends without interaction. SageMaker Studio Lab: closed to new users. GCP trial: GPUs blocked. Paperspace free: M4000. Modal: $30/month. Lightning: 4 h restarts. | Basis for §10.1 |
| Modal https://modal.com/pricing , https://modal.com/legal/terms | Terms list crypto mining, DoS and P2P as prohibited purposes; no ML-only clause found | Starter $30/month free credit; L40S ≈ $1.95/h | ADOPT after owner sign-up (re-check terms) |
| Lightning AI free plan (tracker https://www.usagepricing.com/blueprint/activity/lightning-ai-2026-11-16-free-plan-gpu-hours-storage-cut ; https://lightning.ai/docs/platform/overview/faq/billing.md) | Terms not verified | About 50 GPU h after the Nov 2026 cut; the monthly vs one-time grant is unclear | OPTIONAL (verify at sign-up) |
| SheepIt https://www.sheepit-renderfarm.com/faq | Free community farm | 2 GB projects; frames visible to renderers; ~20 min per frame/tile on the reference machine (2023 figure); supports Blender 5.x | REJECT for masters (4K tiling, seam risk) |
| RTX 4090 / 5090 rental https://www.beam.cloud/blog/nvidia-rtx-4090-pricing , https://www.thundercompute.com/blog/nvidia-rtx-5090-pricing , https://www.runpod.io/gpu-models/rtx-5090 | Paid | 4090 ≈ $0.20–0.44/h; 5090 ≈ $0.40–0.80/h (Nov 2026) | Route B option |
| Blender 5.2 OptiX medians https://irendering.net/how-does-the-rtx-5090-perform-in-blender/ | — | RTX 4090 11,553; RTX 5090 16,111 (Nov 2026). The laptop 4070 is estimated at ≈3× slower than a 4090 (to be measured at G3). | Budget basis |
| Poly Haven API https://api.polyhaven.com | CC0 | Same-location HDRI families: Qwantani (13 times of day, 24k, pure-sky variants), Kiara (9 times + backplates), Kloofendal (overcast/misty/clear, 24k), Belfast sunset (24k). Scans: crates, jerrycans, baskets, compost bags, extra namaqualand boulders and rocks, roots, stumps. | ADOPT (plan §2.2, §6.3) |
| Camera Shakify https://github.com/EatTheFuture/camera_shakify | Code GPL-3; shake data CC0 | Real recorded camera shake | ADOPT data only |
| FLIP Fluids https://github.com/rlguy/Blender-FLIP-Fluids | Addon GPL-3, engine MIT, some Standard Royalty Free assets | Builds from source (python build.py) | OPTIONAL (owner permission, only if Mantaflow fails) |
| ab-av1 https://github.com/alexheretic/ab-av1 | MIT | VMAF-targeted CRF search | REJECT install; replicate with our own `crf_search.py` on local FFmpeg (libvmaf present) |
| Chrome DevTools MCP https://github.com/ChromeDevTools/chrome-devtools-mcp | Apache-2.0 | Performance traces with summarised insights | OPTIONAL (owner OK to install) |
| Scroll-scrub practice: MDN WebCodecs https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API ; Mediabunny https://github.com/Vanilagy/mediabunny | MPL-2.0 | Demux + VideoDecoder + canvas; keyframe interval is the main lever (all-intra is too large) | OPTIONAL challenger B (OV-03) |
