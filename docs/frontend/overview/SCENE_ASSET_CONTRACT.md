# 2.5D scene asset contract v1.2 (owner: director; producers: `asset-pipeline/depth`; consumer: `components/depth-engine`)

One folder per shot: `frontend/public/overview/scenes/<shotId>/` (for example `ch01-sky`). The pipeline writes it, the engine reads it, and neither side changes this contract without the director.

## scene.json
```jsonc
{
  "contract": 1,
  "shotId": "ch01-sky",
  "source": { "file": "<original filename>", "url": "...", "author": "...", "licence": "Pexels|Unsplash|CC0|CC-BY-4.0", "attribution": "...", "sha256": "..." },
  "width": 6000, "height": 4000,            // processed master size (px); aspect is preserved for every tier
  "fovYDeg": 48.2,                           // vertical FOV estimated by MoGe-2 (pinhole, centred principal point)
  "depth": { "encoding": "log-u16", "nearM": 0.8, "farM": 4000 }, // metres = near * (far/near)^(v/65535); sky = 65535
  "layers": [
    { "id": "bg", "color": { "3840": "bg_3840.avif", "2560": "bg_2560.avif", "1600": "bg_1600.avif" }, "depth": "bg_depth.png", "normals": "bg_normals.webp" },
    { "id": "fg", "color": { "3840": "fg_3840.avif", "2560": "fg_2560.avif", "1600": "fg_1600.avif" }, "depth": "fg_depth.png", "normals": "fg_normals.webp", "alpha": "in-color" }
  ],
  "masks": "masks.webp",                     // RGBA packed, same aspect: R=sky G=foliage/grass/crop B=water A=rock/hard ground
  "poster": "poster.avif",                   // 1920 wide, graded neutral; painted before WebGL
  "focusHints": [ { "id": "drop", "u": 0.62, "v": 0.41 } ],  // optional named points (UV, origin top-left)
  "stats": { "moge": "moge-2-vitl-normal", "inpaint": "big-lama", "seconds": 0 }
}
```

## v1.1 addition: sky plates (optional, 2026-12-09)
```jsonc
"skyPlates": {
  "calm":  { "color": { "3840": "sky_calm_3840.avif", "2560": "...", "1600": "..." }, "source": "self" },
  "storm": { "color": { "3840": "sky_storm_3840.avif", "2560": "...", "1600": "..." },
             "source": { "file": "...", "url": "...", "author": "...", "licence": "...", "sha256": "..." },
             "horizonV": 0.71 }   // v (0 = top) where the plate's own horizon sat, so the engine can align it
}
```
- `calm` = the scene's own sky: the bg colour with land pixels inpainted upward (LaMa), so the sky continues behind the ridges. `storm` = the sky region of another photo above its horizon (its own MoGe sky mask), with the ground inpainted out and extended down to at least the scene's lowest sky pixel. Plates are equirect-free flat images mapped by the engine onto the far sphere at the scene's FOV, scaled to cover.
- The engine blends the plates by the scene mask R (sky) and grades the land to match the chosen sky (storm: −EV, cooler, lower contrast and sun patches).
- First use: `ch01-sky` = base `pexels-28656057` (Hampi, Roman Saienko) + storm plate `pexels-39202415` (Josias Salinas, sky only; its ground is Mexican and must never be shown).

## v1.2 addition: byte budget and lite geometry (2026-12-09)
The first ch01 build measured 6.5 MB for the 2560 tier, against a 2.5 MB target. Lossless half-resolution geometry accounted for most of it. Changes (backwards compatible; the v1.1 fields keep their meaning):
- Each layer may add `"lite": { "depth": "bg_depth_lite.png", "normals": "bg_normals_lite.webp" }`. This is geometry at a **quarter** of the master resolution (long side ≤ 1280). Depth stays 16-bit PNG, log-encoded with the same near/far. The engine uses `lite` for the 2560 and 1600 tiers and the full geometry only for the 3840 tier. Colour edges come from the colour texture, so the lower-resolution depth is invisible there. Before unprojecting, the engine applies edge-aware (joint-bilateral) upsampling guided by the colour.
- Normals (full and lite) are **lossy** WebP, quality about 90. Lossy normals are fine for relighting and sheen.
- `masks.webp` is lossy WebP (quality about 85) at a quarter of the master resolution. The masks are soft by nature.
- Budget per scene, all layers + geometry + masks, sky plates excluded:
  - 3840 tier: ≤ 9 MB.
  - 2560 tier: ≤ 3 MB.
  - 1600 tier: ≤ 1.8 MB.
- Sky plates: 2560 wide AVIF (q ≈ 55) for every tier except 3840.
- `verify_scene` reports the per-tier byte totals and fails any scene over budget.

## Rules
- `bg` = the full image with foreground regions **inpainted** (LaMa), plus depth and normals that are also filled behind the foreground (depth is extended from the neighbouring background). `fg` = the near-field objects only, with soft alpha (2–4 px feather) and their own depth. A single-layer scene has no `fg`.
- Depth and normals are half the master resolution (long side ≤ 3072). Depth is a 16-bit greyscale PNG. Normals are camera-space, encoded `n*0.5+0.5` into RGB (WebP lossless).
- Colour is sRGB AVIF (quality about 60–70, 4:4:4 for 3840) **with no grading baked in**. The engine grades.
- No people, faces, logos, brands or vehicles may remain visible. The pipeline refuses a shot whose source licence is not in the allowed list.
- Every source photo is recorded in `docs/frontend/overview/ASSET_MANIFEST.json`, which is merged by the director.
