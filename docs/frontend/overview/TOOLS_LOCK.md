# Overview v3 — Tools lock (OV-00 initial; updated at each gate)

Statuses: ADOPT (pinned and verified here), PENDING (needs a test or owner action), OPTIONAL, REJECT. Nothing is installed without the license/manifest review in `RESEARCH.md`.

## Pinned now (verified locally, 2026-12-07)
| Tool | Version / pin | Source of truth | Status | Purpose |
|---|---|---|---|---|
| Next.js / React | 16.5.0 / 19.3.1 | `frontend/pnpm-lock.yaml` | ADOPT (existing) | App framework. Do not duplicate. |
| GSAP + @gsap/react | 3.15.1 / 2.1.2 | lockfile | ADOPT (existing) | The single ScrollTrigger timeline for overlays and progress. License: GSAP standard no-charge license (verify the text at OV-01). |
| Lenis | 1.3.30 | lockfile | OPTIONAL (default off) | Only adopted if a benchmark shows a benefit. |
| three / R3F / drei | 0.187 / 9.8.2 / 10.7.9 | lockfile | REJECT for the overview film | Kept only if other routes need them (checked at OV-05). |
| maplibre-gl | 6.21.0 | lockfile | ADOPT (existing Maps route only) | The overview uses projected SVG, with no live map. |
| Playwright + axe-core | 1.65.2 / 4.14.1 | lockfile | ADOPT (existing) | Captures, a11y, traces. |
| FFmpeg / ffprobe | 9.0.2 full_build (Gyan, winget) | local | ADOPT (CPU encode/inspect) | Review the codec license for H.264 delivery at OV-04. |
| Blender | 5.3.0 windows-x64 portable, zip SHA-256 `3ac567a6…abfa8` (`~/kairos-tools/blender.sha256`) | local | INTERIM (script authoring/headless validation only) | Non-LTS. See below. |

## Pending
| Tool | Status | Blocker / next step |
|---|---|---|
| Blender LTS (same build for authoring and render workers) | PENDING — owner approved download | blender.org returns 403 to automated fetch. The owner should download the current LTS Windows x64 zip plus its `.sha256` to `~/kairos-tools/` (and the matching Linux tarball for any cloud worker). |
| Cycles CUDA/OptiX | PENDING | Needs an authorized GPU (DECISIONS D-OV-003/004). |
| Poly Haven / ambientCG CC0 assets | PENDING | Download is approved (CC0). Each asset is recorded in `ASSET_MANIFEST.json` with URL, checksum and license. |
| Terrain / tree extensions, Add Camera Rigs, Blender MCP, FLIP Fluids, Material Maker | OPTIONAL → expected REJECT | Native Geometry Nodes and bpy scripts first (§02.1). Each is evaluated only if a measured gap appears. |
| ComfyUI / Wan / LTX / Real-ESRGAN / RIFE | REJECT for masters | Concept or previz use only, on authorized compute. Never mislabelled as native. |
| Mediabunny + WebCodecs | OPTIONAL challenger (OV-03) | Native `<video>` (architecture A) is the default. |
