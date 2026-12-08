# Overview v3 — GPU benchmark log (measured; updated as evidence arrives)

All numbers are wall-clock times of `bpy.ops.render.render` as printed by the scripts. They include scene sync and BVH build. The local machine is an RTX 4070 Laptop (8 GB VRAM, 16 GB RAM, driver 621.24) with Blender 5.2.5 LTS (bpy wheel) on Windows 11. Logs are in `artifacts/frontend/cinema/{bench,lookdev}/`.

## Smoke (factory scene, 1920×1080, 64 spp adaptive 0.02, OIDN)
| Device | Cold | Warm |
|---|---|---|
| OptiX | 19.2 s | 19.6 s |
| CUDA | 11.1 s | 10.6 s |
A trivial scene is dominated by setup and denoise, so this is not used to pick the backend. Representative scenes will be re-run on both.

## ch01 opening (world preview LOD, P1 overcast)
| Version | Res / spp | Time | Note |
|---|---|---|---|
| v10 (nested leaf instancing) | 640×360 / 48 | 186 s | — |
| profile: full / no volumes / no vegetation / bare | 640×360 / 32 | 182 / 186 / 42 / 38 s | Vegetation ≈ 140 s, caused by nested instancing (millions of cluster instances flattened by Cycles) |
| v11 (realized leaves, 3-level LOD) | 640×360 / 32 | 67 s | 2.7× faster with more visible foliage |
| v12–v13 | 1920×1080 / 96 | 96–105 s | — |
| v14–v15 (+ rain shaft volume) | 960×540 / 64 | 67–72 s | — |

## ch02 macro (guava leaf + pendant drop, 100 mm, f/8)
| Version | Res / spp | Time |
|---|---|---|
| v1 | 960×540 / 128 | 27.5 s |
| v2 | 1920×1080 / 256 | 136 s |
| v2 native 4K | 3840×2160 / 192 | 290.7 s (full frame) |
| v3/v4 4K crop iterations (render border, ~30% of frame) | 3840×2160 / 192 | 78–104 s |

## ch02 branch (D-OV-010 reframe: 60 mm @ ~24 cm, f/11, HDRI sky, scanned orchard floor, real guava trees)
| Version | Res / spp | Time | Note |
|---|---|---|---|
| v1 (16k HDRI unlimited + full-LOD bg trees) | 960×540 / 128 | OOM | 16k float HDR ≈ 2 GB VRAM. Fixed with texture_limit 8192 + mid LOD beyond 5 m |
| v3 | 3840×2160 / 192 | 751.9 s | Full frame |
| v4–v9 leaf crops (render border ~10% of frame) | 3840×2160 / 192 | 133–160 s | Leaf micro-surface iterations: speckle traced to a domain-warp unit bug; zipper fixed by a denser hero mesh |

| v10 (areole leaf shader, translucency 0.3) | 3840×2160 / 192 | 759.7 s | Full frame; reads as a real wet guava leaf. Next pass: deeper green, translucency 0.2 (already applied) |

## ch01 eye-level opening (D-OV-010 attempt 1)
| Version | Res / spp | Time | Note |
|---|---|---|---|
| eye v1 (16k HDRI uncapped) | 1280×720 / 96 | OOM | 16k float sky (~2 GB) + full-LOD scrub prototypes (millions of leaf polys) exceed 8 GB |
| eye v1 (8k sky cap, full-LOD scrub removed, no ground subdiv) | 1280×720 / 96 | 109.2 s | Renders, but the vantage is ~150 m above the valley, so it still reads as an aerial overview of procedural fields. **Design finding: distant valley vistas are the realism weak point; the plan must redesign them.** |

## Local GPU usage log (owner cap ~2 h/day from 2026-12-08)
| Date | Approx. local GPU time | Main jobs |
|---|---|---|
| 2026-12-07 | ~3 h | World/vegetation lookdev, ch02 macro, ch07 label (pre-cap) |
| 2026-12-08 | ~1.2 h | ch02 branch 4K ×2, leaf crops ×6, eye-level opening |

## Budget implication (provisional — not a forecast)
- 2,016 frames at native 4K: if hero frames average ~6–10 min locally, the total is ~200–340 GPU-hours on one RTX 4070 Laptop. That is well beyond the 60 h planning allowance.
- Levers, in order:
  1. Per-shot LOD and visibility culling (only what the camera sees).
  2. Adaptive threshold 0.02–0.03 with an sample cap per shot, validated for temporal stability.
  3. Volumes only where visible.
  4. Persistent data across frames.
  5. Splitting batches between the local GPU and Kaggle T4s.
- If still over budget: render native 4K for hero beats and an honestly labelled 1440p master elsewhere (brief §05.5/§06). No upscale is ever labelled as native.
