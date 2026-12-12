# asset-pipeline/depth — photo → 2.5D scene folder

Builds one `frontend/public/overview/scenes/<shotId>/` folder per photo, following
`docs/frontend/overview/SCENE_ASSET_CONTRACT.md` (v1 + v1.1 sky plates). Offline, local GPU, permissive
models only. Weights and the venv live outside the repo in `~/kairos-tools/depth/` (never commit them).

```
process.py        photo -> scene folder (geometry, fg layer, LaMa inpaint, masks, sky plates, export)
verify_scene.py   contract validation + bytes per tier
preview.py        debug sheet (colour, depth, normals, masks, fg alpha, inpaint, sky plates, 100 % crops)
kdepth/           models.py (runners), layers.py (fg selection/alpha/fills), imgops.py, encode.py,
                  skyplates.py, lama_ffc.py (vendored LaMa generator, Apache-2.0)
shots/            per-shot config overrides (<shotId>.json)
```

## Setup (Windows, Git Bash; RTX 4070 Laptop 8 GB)

```bash
TOOLS="$HOME/kairos-tools/depth"; mkdir -p "$TOOLS" && cd "$TOOLS"
uv venv --python 3.12 .venv
uv pip install --python .venv/Scripts/python.exe torch==2.11.0 torchvision==0.26.0 --index-url https://download.pytorch.org/whl/cu128
uv pip install --python .venv/Scripts/python.exe -r "<repo>/frontend/asset-pipeline/depth/requirements.txt"

# weights (pinned revisions)
mkdir -p weights/{moge-2-vitl-normal,big-lama,oneformer_ade20k_swin_large,depth-anything-v2-small} bin
curl -L -o weights/moge-2-vitl-normal/model.pt https://huggingface.co/Ruicheng/moge-2-vitl-normal/resolve/cb0e8bbd6b1e243589717c78e750b1ba4c093acf/model.pt
curl -L -o weights/big-lama/big-lama.zip https://huggingface.co/smartywu/big-lama/resolve/05cb2be7f8dbe6ca7c6e78f4fc827a4b2baaa4a9/big-lama.zip
for f in config.json preprocessor_config.json tokenizer_config.json special_tokens_map.json vocab.json merges.txt pytorch_model.bin; do
  curl -L -o weights/oneformer_ade20k_swin_large/$f https://huggingface.co/shi-labs/oneformer_ade20k_swin_large/resolve/4a5bac8e64f82681a12db2e151a4c2f4ce6092b2/$f; done
curl -L -o weights/oneformer_ade20k_swin_large/ade20k_panoptic.json "https://huggingface.co/datasets/shi-labs/oneformer_demo/resolve/4d683bd5bf84e9c8b5537dce306230bde409fe89/ade20k_panoptic.json"
for f in config.json preprocessor_config.json model.safetensors; do
  curl -L -o weights/depth-anything-v2-small/$f https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf/resolve/5426e4f0f36572d16453bbda7a8389317b1bef99/$f; done
# libavif avifenc (10-bit AVIF with alpha); ffmpeg 9's AVIF muxer segfaults on colour+alpha
curl -L -o bin/libavif-windows.zip https://github.com/AOMediaCodec/libavif/releases/download/v1.4.2/windows-artifacts.zip
mkdir -p bin/libavif-1.4.2 && unzip -o bin/libavif-windows.zip -d bin/libavif-1.4.2
```

`KAIROS_DEPTH_HOME` overrides the tools folder; `KAIROS_AVIFENC` overrides the avifenc path.
On first use the official big-lama Lightning checkpoint is converted to `big-lama-generator.safetensors`
with a restricted unpickler (only torch tensors are materialised, every other pickled object becomes an
inert stub), so no code inside the checkpoint can run.

### MoGe-2 (geometry backend in use)
Installed by the director after owner approval (not on PyPI, so from GitHub, pinned):
```bash
uv pip install --python .venv/Scripts/python.exe "utils3d @ git+https://github.com/EasternJournalist/utils3d.git@3fab839f0be9931dac7c8488eb0e1600c236e183"
uv pip install --python .venv/Scripts/python.exe --no-deps "moge @ git+https://github.com/microsoft/MoGe.git@07444410f1e33f402353b99d6ccd26bd31e469e8"
```
`geometry.backend: "auto"` picks MoGe-2 whenever `moge.model.v2` imports and the weights exist (metric
depth, predicted normals, FOV from the recovered intrinsics, sky = MoGe's invalid mask); otherwise it falls
back to Depth Anything V2 Small and `stats.moge` says so. Commit `07444410` is the last MoGe-2 commit before
the MoGe-3 rewrite, whose CUDA-extension dependencies do not build on Windows.

## Models and licences (verified 2026-12-09 on the official repos / Hugging Face cards)

| Role | Model / revision | Code licence | Weights licence | SHA-256 (weights) |
|---|---|---|---|---|
| Geometry (in use) | MoGe-2 ViT-L normal, [Ruicheng/moge-2-vitl-normal](https://huggingface.co/Ruicheng/moge-2-vitl-normal) @cb0e8bb | MIT ([microsoft/MoGe LICENSE](https://github.com/microsoft/MoGe/blob/main/LICENSE): MIT + Apache-2.0 for DINOv2 parts) | MIT (card `license: mit`) | `280741fd09bc3f40…` |
| Geometry (fallback) | [Depth Anything V2 **Small**](https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf) @5426e4f via transformers | Apache-2.0 (transformers) | Apache-2.0 (card) | `3152477ce0d8d697…` |
| Inpaint | LaMa big-lama, [advimman/lama](https://github.com/advimman/lama) @786f593; weights from the URL in its README, [smartywu/big-lama](https://huggingface.co/smartywu/big-lama) @05cb2be | Apache-2.0 | Apache-2.0 (card) | zip `f1b358ca24093b93…` |
| Semantic masks | OneFormer Swin-L ADE20K, [shi-labs/oneformer_ade20k_swin_large](https://huggingface.co/shi-labs/oneformer_ade20k_swin_large) @4a5bac8 | MIT ([SHI-Labs/OneFormer](https://github.com/SHI-Labs/OneFormer)), transformers Apache-2.0 | MIT (card) | `c0b2fe11dfecee6f…` |
| AVIF encoder | [libavif 1.4.2](https://github.com/AOMediaCodec/libavif/releases/tag/v1.4.2) avifenc (aom 3.14.1) | BSD-2-Clause | — | zip `cb2d9fea43dcbab1…` |

Deliberately **not** used: SegFormer (NVIDIA non-commercial weights), Mask2Former ADE checkpoints on HF
(card `license: other`), Depth Anything V2 Base/Large (CC-BY-NC-4.0), Depth Anything V2 Metric-Outdoor
Small (no licence on the card).

## Usage

```bash
PY="$HOME/kairos-tools/depth/.venv/Scripts/python.exe"; cd frontend/asset-pipeline/depth
export HF_HUB_OFFLINE=1          # everything is local; this guarantees no hub calls
"$PY" process.py --photo <photo.jpg> --shot <shotId> --out ../../public/overview/scenes/<shotId> \
      --meta <meta.json> [--config shots/<shotId>.json] \
      [--sky-plate <other.jpg> --sky-plate-name storm --sky-plate-meta <other-meta.json>] [--allow-flagged]
"$PY" verify_scene.py ../../public/overview/scenes/<shotId>
"$PY" preview.py ../../public/overview/scenes/<shotId> --photo <photo.jpg> --out <sheet.png>
```

`meta.json`: `{"url": "...", "author": "...", "licence": "Pexels|Unsplash|CC0|CC-BY-4.0|CC-BY-3.0",
"attribution": "..."}` — the run is refused for any other licence, for missing url/author, and for CC-BY
without attribution. The run is also refused when OneFormer sees people, vehicles, boats, signage or
screens (> 0.05 % of the frame); `--allow-flagged` overrides after a human check and is recorded.
A pipeline report (timings, peak VRAM, fg components, config) and an fg debug image go to
`<out>/../_reports/<shotId>.json` (or `--report`). **Delete `_reports/` before deploying** if `--out` is
inside `public/`.

## Pipeline

1. Load: EXIF orientation, ICC → sRGB, master capped at 6144 px long side (Lanczos).
2. Segmentation (OneFormer, 640 px short side) → class probabilities grouped into masks, people/vehicle flags.
3. Geometry at half master resolution: MoGe-2 (depth, normals, FOV, sky = invalid mask) or the fallback
   Depth Anything V2 Small (relative disparity, flip-averaged, mapped to `geometry.nearM..farM` in inverse
   depth; sky from segmentation; FOV from EXIF 35 mm focal or `defaultFovYDeg`; normals from the depth).
   `nearM/farM` in scene.json = 0.5th/99.5th percentiles of finite depth.
4. Foreground: candidates are near (≤ auto percentile cap), not ground (normal·up), not mostly foliage;
   cut along the far side of depth discontinuities; a component is kept when ≥ `minEdgeFrac` of its
   outline (frame edge excluded) is an occlusion edge (depth ratio ≥ `edgeRatio`). Kept parts grow along
   continuous surfaces up to `growFactor` × the cap (bounded, leak-checked). Manual `include`/`exclude`
   UV points override. Alpha: two colour-guided filter passes at master resolution, smoothstep, ~3 px
   feather; fg colour is decontaminated (interior colour pushed outward) so composites have no halo.
5. Inpaint (LaMa, fp32 — big-lama overflows to black in fp16): hole = fg dilated 1.5 % of the short side. Pass 1 fills the whole hole
   at ≤ 768 px (structure); pass 2 re-fills only the outer `revealBandFrac` band — the part a capped
   camera move can reveal — at up to 2048 px, conditioned on the real surround. The never-revealed
   interior is low-passed (hides LaMa's lattice). Missing grain is re-injected in the band when pass 2
   ran below master scale. bg depth/normals behind fg: push-pull from background pixels only, forced ≥ 3 %
   behind fg; sky continues where the surround is sky. fg depth: interior minus a 1 px rim, extended outward.
6. Sky plates (v1.1): `calm` = bg with all land (sky mask dilated 0.6 %) inpainted by the same two-pass
   LaMa, so sky continues behind ridges. A foreign plate (`--sky-plate`) is cover-cropped to the scene
   aspect (top anchored), everything at/below its own horizon (per-column first land row, minus a 1 %
   margin, running-min smoothed) is removed and inpainted, so no ground pixel of that photo survives;
   `horizonV` = median first-land row. Refused if flagged objects sit inside its kept sky.
   Foreign plates are then **denoised, non-generatively** (`sky.denoise`): one OpenCV fastNlMeans pass in
   CIELab (luma h 6, chroma h 5) at the 3840 plate size, blended back by a darkness weight (full in dark
   cloud, 35 % in bright sky) and applied as a delta on the float plate so no 8-bit banding is introduced.
   NLM averages similar patches: cloud edges and rain-shaft streaks keep their structure, grain goes; no
   sharpening, no upscaling, nothing invented.
6a. Optional difference matte (`fg.diffMatte.enabled`): after LaMa, pixels in the outer band of the fg alpha
   whose colour matches the inpainted background are removed (the depth edge swallowed them). Reliable
   only against smooth backgrounds (macro bokeh); enclosed holes are refilled, parts not connected to the
   fg core are dropped.
6b. Optional macro water-drop mask (`masks.drops.enabled`, `kdepth/drops.py`, no model): Hough circles on
   the luminance gradient inside the fg alpha, kept only when the interior is much more textured than the
   blade around it and carries a specular highlight; written into mask B. A debug overlay
   `<shot>_drops_debug.png` goes next to the report — check it before trusting the channel.
7. Export (contract v1.2): 10-bit AVIF via avifenc from 16-bit PNG intermediates (sRGB, CICP 1/13/1,
   full range), libaom `tune=iq`, speed 4, 4:4:4 on every tier, alpha q95 (straight, not premultiplied).
   Quality is **budget-driven**: each tier starts at q94 (3840) / q90 (2560, 1600) and steps down by 4
   only while colour + that tier's geometry + masks exceed 97 % of the contract budget, so every tier
   ships at the highest quality the budget allows (the chosen q is `tierQuality` in the report). No
   sharpening anywhere; downscales use area averaging (no ringing). Per layer: full geometry at half master resolution (depth = 16-bit PNG log code
   `metres = near·(far/near)^(v/65535)`, sky 65535, codes rounded to 2^`depthDropBits`; normals = lossy
   WebP q90) plus `lite` geometry at a quarter of the master, long side ≤ 1280 (depth codes point-sampled
   from the full map so no mixed depths are invented at edges; normals area-averaged, renormalised, lossy
   WebP q90). masks.webp = quarter resolution, lossy WebP q85, alpha lossless (`alpha_quality` 100),
   `exact`. Sky plates: 3840 (q76, 4:4:4) and one 2560-wide file (q66 — above the contract's "about 55",
   because smooth skies band first) used by both the 2560 and 1600 tiers. Poster = 1920 wide original colour (no inpaint, no grade).
   `verify_scene.py` fails a scene whose tier total (colour of all layers + geometry for that tier + masks,
   sky plates excluded) exceeds 9 / 3 / 1.8 MB (10^6 bytes) for 3840 / 2560 / 1600.

### Conventions the engine must know
- **Normals**: OpenGL view space (+x right, +y up, **+z toward the viewer**), encoded `n*0.5+0.5`, sky = (0,0,1).
- **Masks**: R sky (guided-filtered geometry sky), G foliage, B water, A rock/hard ground, each soft.
  Load masks.webp with `premultiplyAlpha: false` / `colorSpaceConversion: none`, otherwise A=0 pixels lose RGB.
  Lossy WebP stores R/G/B as YUV 4:2:0, so the three packed channels bleed slightly into each other at
  their edges (A is separate and lossless); the report's `masksMeanAbsErr` gives the measured error.
- **fg depth outside the alpha** is the fg depth extended outward (no stretched silhouette triangles).
- ADE20K → mask mapping: G = tree, grass, plant, field, flower, palm, flora; B = water, sea, river, lake,
  waterfall, swimming pool, fountain; A = rock, mountain, earth, sand, road, sidewalk, path, dirt track,
  land, hill, floor, stairs, stairway, step, bridge, wall, fence, pier, runway, bulletin board, building,
  house, hovel, skyscraper, tower, column. Flags: person, car, truck, bus, van, minibike, bicycle,
  airplane, boat, ship, signboard, poster, trade name, screen, crt screen, television receiver.

## Shot config (`shots/<shotId>.json`, all keys optional; defaults in `process.py: DEFAULTS`)

```jsonc
{
  "geometry": { "backend": "auto|moge|dav2", "fovYDeg": null, "defaultFovYDeg": 50, "nearM": 1.5, "farM": 400, "inputShort": 770 },
  "fg": { "enabled": true, "maxDepthM": null, "autoMaxDepthPercentile": 50, "edgeRatio": 1.35,
          "edgeWindowFrac": 0.006, "minEdgeFrac": 0.10, "minAreaFrac": 0.002, "groundDot": 0.8,
          "maxFoliageShare": 0.6, "growFactor": 1.8, "growPxFrac": 0.1, "growMaxRatio": 1.6,
          "include": [[0.62, 0.41]], "exclude": [[0.1, 0.9]],
          "guideRadiusFrac": 0.004, "guideEps": 1e-4, "alphaLow": 0.3, "alphaHigh": 0.7, "featherPx": 3,
          "openPx": null },   // sliver removal radius (default 0.15 % of the short side; lower it for thin blades)
  "masks": { "drops": { "enabled": false, "rMinFrac": 0.006, "rMaxFrac": 0.06, "texRatio": 1.6, "specular": 40 } },
  "inpaint": { "dilateFrac": 0.015, "maxSide": 2048, "coarseSide": 768, "revealBandFrac": 0.06, "grain": true },
  "seg": { "shortEdge": 640, "failOnFlags": true, "flagAreaFrac": 0.0005 },
  "sky": { "calm": "auto|true|false", "minSkyFrac": 0.02, "landDilateFrac": 0.006, "horizonMarginFrac": 0.01, "bandFrac": 0.10,
           "plateRetouch": [[0.542, 0.477, 0.02]],
           "denoise": { "enabled": true, "hLuma": 6, "hChroma": 5, "darkLum": 0.25, "brightLum": 0.65, "baseMix": 0.35 } },   // u, v, radius (fraction of short side) in the output plate frame
  "avif": { "qMax3840": 94, "qMax": 90, "qMin": 60, "qStep": 4, "budgetFill": 0.97, "yuv444All": true,
            "alphaQ": 95, "speed": 4, "posterQ": 70, "skyQ3840": 76, "skyQ": 66 },
  "export": { "depthDropBits": 3, "normalsBlurPx": 1.0, "normalsQ": 90, "masksQ": 85 },
  "focusHints": [ { "id": "drop", "u": 0.62, "v": 0.41 } ]
}
```

## Test run (2026-12-09, RTX 4070 Laptop 8 GB, fallback geometry, contract v1.1 export)
Photo: Pexels 39697267 (mossy boulder in forest, Christina Dahl), master 4080×3072, depth 2040×1536.
Output in `artifacts/frontend/depth-test/out/`, sheet `artifacts/frontend/depth-test/sheet_v7.png`.

| stage | s | peak VRAM |
|---|---|---|
| OneFormer segmentation | 19.6 | 3847 MB |
| Depth Anything V2 Small (flip TTA) | 2.9 | 419 MB |
| foreground + alpha | 12.0 | — (CPU) |
| LaMa two-pass inpaint + fills | 19.8 | 3338 MB |
| masks | 7.2 | — |
| export (avifenc speed 6, 7 AVIFs) | 52.8 | — |
| **total** | **114.7** | **3.85 GB** |

Bytes: shared depth+normals+masks 6.38 MB; tier 3840 9.47 MB, 2560 7.96 MB, 1600 7.22 MB (colour bg+fg:
3.09 / 1.58 / 0.84 MB). The 2.5 MB target is missed by the shared lossless maps, not by colour.
Headless Chromium (Playwright) decodes every AVIF; fg alpha arrives intact (80.6 % transparent,
18.7 % opaque, 0.7 % soft edge at 3840).

## ch01-sky (first real shot)

```bash
D=../../../artifacts/frontend; C=$D/photos/candidates/ch01-sky
HF_HUB_OFFLINE=1 "$PY" process.py --photo $C/pexels-28656057.jpg --shot ch01-sky   --out ../../public/overview/scenes/ch01-sky --config shots/ch01-sky.json   --meta $D/depth-test/meta-ch01-base-28656057.json   --sky-plate $C/pexels-39202415.jpg --sky-plate-name storm --sky-plate-meta $D/depth-test/meta-ch01-storm-39202415.json   --report $D/depth-test/_reports/ch01-sky.json --allow-flagged
```
`--allow-flagged`: OneFormer flagged "boat" (0.15 %) and "van" (0.06 %); checked by eye, they are thatched
huts behind a green net and a stone mandapa, so no people or vehicles. `shots/ch01-sky.json` inpaints 7
sensor-dust spots and a dark streak found in the storm plate's sky (high-pass inspection).
**v1.2 run on MoGe-2 (2026-12-09):** `stats.moge = moge-2-vitl-normal`, fovY 47.03°, near/far 50.67 /
1471 m (metric), sky 35.9 % of the frame; the far blue range is now land, not sky. No fg layer: MoGe shows
no occlusion edge at the near bushes (depth ratio over 12 px: 99th pct 1.18, outline edge share ≈ 0), so
the scene stays single-layer + calm/storm plates. Timings 239 s (geometry 7.5 s, sky plates 150 s,
export 66 s), peak VRAM 5.67 GB. Quality q94 / q90 / q90 (4:4:4); bytes 3840 5.33 MB, 2560 2.11 MB,
1600 1.39 MB (sky plates 0.55 / 0.11 MB, excluded). Sheet: `artifacts/frontend/depth-test/sheet_ch01-sky.png`.

## ch02-drop and ch03-furrow (2026-12-09, MoGe-2)
- ch02-drop (Unsplash RA1Qbpr4Hnk, Josie Weiss): fovY 48.78°, 0.345–0.914 m. fg = blade + drops + stem
  (clean MoGe edge, outline edge share 0.91) tightened by the difference matte. `drop` hint measured by
  hand on the master: centre (1840, 1897) px, radius 222 px → u 0.3993, v 0.5489, r 0.0642 (of height);
  `tip` = lowest point of the pendant drip under it (1872, 2110). Drop-mask heuristic tried and left off:
  it missed the lead drop. 3840 / 2560 / 1600 = 3.94 / 1.40 / 1.06 MB.
- ch03-furrow (Pexels 28220707, Rasik Mohan Munda): fovY 54.4°, 0.295–11.5 m. fg = defocused near blades
  (right edge + one left blade) forced by include points (MoGe edge share only 0.04, depth ratio ≈ 1.2–1.5),
  `featherPx` 28 to match the defocus. Water B on the lane and sky R from MoGe. 7.36 / 2.79 / 1.71 MB.

## Known limits
- With the fallback backend (no MoGe-2), depth is relative only (heuristic `nearM..farM`, FOV from EXIF/
  default) and over-steepens receding surfaces; `stats.moge` then names the fallback.
- Depth is ~770 px native, upsampled: thin occluders (branches, needles, grass blades) are not separable.
  Foliage-dominant components stay in bg by design (no matting model); the engine sways them instead.
- LaMa interior fills of very large holes are soft (low-passed); only the reveal band is sharp.
- Size: depth + normals at half master resolution are lossless and shared by all tiers; for detailed scenes
  (forest) they alone exceed the 2.5 MB 2560-tier target. Levers: `depthDropBits`, `normalsBlurPx`, a
  smaller master; a contract change (per-tier depth/normals) would be the real fix.
