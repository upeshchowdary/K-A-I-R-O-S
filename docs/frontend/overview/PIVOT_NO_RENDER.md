# Overview pivot: 2.5D "living photographs" + live browser graphics, no GPU rendering (D-OV-022 rev 2, 2026-12-08)

The owner asked for quality above the Blender route, without GPU or training hours. Revision 1 (stock video) was superseded the same day because 2.5D gives more control and higher fidelity at lower cost. **Decision:** park the Blender film pipeline. Build the Overview from **real high-resolution photographs** turned into **2.5D scenes**: per-pixel depth, a separated foreground layer and an inpainted background. A WebGL shader then animates each scene in real time, with the camera driven by scroll. The "evidence" chapters stay as **live maps and charts**. The Blender scripts stay in `asset-pipeline/cinema/` (parked, not deleted).

## 1. Options compared
| Route | Realism | Camera control | Cost and hours | Verdict |
|---|---|---|---|---|
| Blender/Cycles film | CG look at distance | Full | About 340 laptop-GPU hours, about 3 months | Parked |
| Stock video (rev 1) | Real | None (you get the shot as filmed). Scroll-scrubbing video stutters | 0 GPU, heavy bandwidth | Fallback for 1–2 cinemagraphs |
| AI video / AI worlds (Veo, Kling, World Labs Marble) | AI look (rejected); Marble needs the $35/mo Pro tier for commercial rights | Partial | Credits | Reject |
| Phone capture → Gaussian splat (LichtFeld Studio or Brush trainers + Spark renderer) | Real, 6-DoF | Full | Owner site visit + about 30 min training per scene | Upgrade path for one or two scenes |
| **2.5D living photographs** | **Real pixels** (photos at 6–8K, sharper than most video) | **Push, drift, small rise, rack focus, relight**, frame-exact on scroll | **Under 1 GPU hour in total** (depth and inpainting take seconds per image) | **Primary** |
| **Live maps/charts (MapLibre + SVG, Sentinel-2)** | Real data | Full | 0 | **Primary for chapters 04, 05, 09** |

## 2. How a 2.5D scene works (one reusable component, `<DepthScene>`)
Asset build, offline and once per shot:
1. Pick a real photo (Pexels/Unsplash, or the owner's own) and record its licence in `ASSET_MANIFEST.json`.
2. **Depth + normals:** MoGe-2 (code and weights MIT, metric depth with sharp edges). Fallback: Depth Anything V2 *Small* (Apache-2.0); its Base and Large weights are non-commercial, so they are not used.
3. **Layers:** split at depth discontinuities into foreground and background. **LaMa** (Apache-2.0) inpaints the background behind the foreground, so camera moves reveal plausible pixels instead of stretched ones.
4. **Masks:** sky, foliage, water and ground, from depth/normal thresholds plus a quick hand touch-up. These drive the effects below.
5. Export AVIF colour + 16-bit depth + masks: about 1–2 MB per shot.

Runtime, a WebGL2 shader in R3F (already installed):
- **Camera:** the layers are displaced meshes in true perspective. Scroll drives dolly, pan, a small rise and FOV. Moves are capped at roughly 5–8% of scene depth so nothing tears.
- **Rack focus:** a depth-based circle of confusion with an animated focus plane. This is the brief's "rain curtain → drop" device, done exactly.
- **Atmosphere and time:** depth fog, haze, a sky relight and a grade LUT per chapter. The **bookend** (storm → golden calm) is one photo with two lighting states.
- **Life without decoration:** wind sway on foliage masks (noise-based vertex displacement), water flow on water masks (flow-map), rain streaks only in rain chapters, light shafts only where the sun motivates them.
- **Text in depth:** the DOM copy can sit *behind* foreground occluders (a ridge or a stake) using the depth mask. That is the premium "the page lives inside the photo" effect.
- **Transitions:** depth-aware dissolves and the water-line SVG handoff between chapters. No video decoding, so scroll is frame-exact at 60 fps and reverses cleanly.
- **Fallbacks:** reduced motion or low tier shows the graded still plus overlays; no WebGL shows the AVIF poster.

## 3. Chapter mapping
- **2.5D scenes:** 01 sky, 02 drop (rack focus; optional real macro cinemagraph), 03 furrow, 06 bund, 07 shed/label, 08 packs, 10 rephotography (two photos of the same framing, or one photo with a relit and regraded state), 11 bookend.
- **Live graphics:** 04 rise → map handoff, 05 evidence map (Sentinel-2 L2A composite, attributed "Contains modified Copernicus Sentinel data [year]"), 09 market chart (road curve → chart baseline).
- Feature pages: a 2.5D hero per feature → the real feature UI → one bespoke chart. Data only through `lib/data`.

## 4. Photo rules
No identifiable people, faces, logos or brands, and no vehicles in motion. Prefer Indian or AP landscapes, monsoon light, paddy and orchards. Prefer photos with clear depth layering (foreground subject, mid field, distant ridge), which gives the strongest parallax. Store each photo's source URL, author, licence and SHA-256.

## 5. Steps
1. Proof of concept: one scene (ch01 sky/bookend) with depth, layers, camera, rack focus, fog, relight and in-depth text → owner review. **1 session.**
2. Asset pipeline `asset-pipeline/depth/` (MoGe-2 + LaMa + masks + AVIF export, hashes into the manifest). **1 session.**
3. Photo hunt and contact sheet (2–3 candidates per chapter) → owner picks. **1 session.**
4. Re-map `SHOT_MANIFEST.json` to photo IDs + camera/focus/grade keyframes; build the 11 chapters. **3–4 sessions.**
5. Feature and About pages, then polish, accessibility, performance and end-to-end tests. **3–4 sessions.**
