# Overview v3 — Storyboard (generated from SHOT_MANIFEST.json v0.1.0)

2016 frames @ 24 fps (84 s), shutter 180°. Camera poses are blocking proposals. Frame ranges are end-exclusive.

## 01 | The sky decides first | 00:00.00–00:08.00 | frames 0–191 | P1_overcast_rain

**Copy:** _Illustrative film — not a real farm_ · **Every season begins with conditions.** KAIROS brings farm observations, weather, market information and farm economics into decisions.

- **s01a** frames 0–99, 26 mm, amsl
  - start (420, 520, 400) hdg 225° pitch -5° → end (392, 492, 386) hdg 225° pitch -7°
  - slow forward dolly from behind ridgeNE granite edge (≈10 m/s); first frame is a held hero composition, sky top 55%, copy-safe negative space left. Focus: infinity.
- **s01b** frames 100–191, 28→35 mm, agl
  - start (95, 78, 28) hdg 225° pitch -20° → end (52, 33, 4.5) hdg 222° pitch -12°
  - descending approach toward heroTree canopy, ease-out (≈17 m/s mean); canopy fills frame by frame 134 (70%). Focus: heroTree canopy.
- Cut @100: occlusion, drifting low cloud wisp, fills frame frames 94–104. motivated altitude ellipsis; matched heading and luminance
- Out: occlusion, dark guava leaf edge crossing lens, velocity and direction
- Physics: cloud drift along shared wind (from NE); rain curtains at varied depth in mid-ground; no lightning/strobe; light attenuated through cloud
- CTA: Open demo → `/demo/start` (primary), Explore the story → `#ch02` · Features: —
- A11y: Aerial view over an illustrative granite-ridged valley as monsoon rain moves in toward an orchard.

## 02 | The first drop | 00:08.00–00:15.00 | frames 192–359 | P1_overcast_rain

**Copy:** **The smallest change can matter.** Rain, heat and dry spells change what the right next step is.

- **s02a** frames 192–227, 45 mm, agl
  - start (49.6, 29.4, 1.8) hdg 225° pitch -8° → end (48.9, 28.7, 1.72) hdg 225° pitch -10°
  - slow push toward a downward-angled leaf; the leaf passes the lens at ~frame 222. Focus: hero leaf, keyed.
- **s02b** frames 228–359, 100 mm, agl
  - start (48.06, 28.06, 1.64) hdg 225° pitch -6° → end (47.95, 27.95, 0.05) hdg 225° pitch -55°
  - macro: bead grows 228–292, neck thins, detaches frame 293 (60%); camera descends with the drop at ~0.12 m offset, never intersecting; time-ramped slow motion (≈4.8×) baked in render. Focus: hero drop, focus distance keyed 0.16–0.20 m, f/5.6 equiv.
- Cut @228: match-cut-occlusion, leaf passing lens. 45→100 mm change hidden behind leaf
- Out: match-on-action, drop impact centre + downward motion → splash crown
- Physics: drop 3 mm, IOR 1.333; unslowed fall from 1.6 m ≈ 0.57 s, rendered over 66 frames; refraction shows inverted canopy/sky; modest wind drift consistent with shared field
- CTA: See the weather view → `/app/farm/weather` · Features: F01
- A11y: Close-up of a raindrop forming on a guava leaf tip, then falling toward wet soil.

## 03 | Where water meets land | 00:15.00–00:22.00 | frames 360–527 | P2_clearing

**Copy:** **Understand the conditions behind growth.** A field observation, a coarse soil estimate and a satellite moisture proxy are different kinds of evidence. KAIROS keeps them apart.

- **s03a** frames 360–527, 35 mm, agl
  - start (40.1, 20.1, 0.06) hdg 230° pitch -12° → end (24, 7, 0.25) hdg 232° pitch 8°
  - low dolly 3–12 cm above furrow F-B3 following runoff downhill; glides through a gap between young tomato stems; slight rise with a stem at the end. Focus: water front, ~0.4 m ahead.
- Out: vertical-bridge, tomato stem rises into ch04 crane
- Physics: splash crown from ch02 impact, ripples damp and spread; runoff follows graded terrain, never uphill; wet soil darker and lower roughness, varied, no mirror coat; rain tapers (time ellipsis noted in a11y text)
- Overlays: evidence-kinds [440–520] dom-legend: observation / soil estimate / moisture proxy distinction
- CTA: See field observations → `/app/farm/fields/fld-canal` · Features: F01
- A11y: Ground-level view of rainwater running along a furrow toward young tomato plants as the rain clears.

## 04 | The living farm | 00:22.00–00:30.00 | frames 528–719 | P3_cleared

**Copy:** **See the farm as a living system.** Fields, crop stage, weather, soil and observations, each with its source and date.

- **s04a** frames 528–719, 30→32 mm, agl
  - start (24, 7, 0.25) hdg 232° pitch 8° → end (10, -8, 45) hdg 225° pitch -32°
  - rising crane through a real gap in the canopy, near leaves crossing frame, 0.25 m → 5 m by frame 620, continuous to 45 m; settles frames 690–720. Focus: hyperfocal.
- Out: continuous, crane continues into ch05
- Physics: anchored stem sway, height-weighted; layered gusts, unsynchronized leaf flutter; thin-leaf transmission; contact shadows
- Overlays: field-boundaries [690–720] projected-svg: camera matrices (export_camera_metadata.py) (Illustrative geography)
- CTA: Open My farm → `/app/farm` · Features: F01
- A11y: The camera rises from among tomato plants to reveal orchard, vegetable plots, channels and a storage shed.

## 05 | Evidence comes into focus | 00:30.00–00:37.00 | frames 720–887 | P3_cleared

**Copy:** **Evidence, not guesswork.** Vegetation and moisture indicators show source, date, resolution and quality. When a scene is cloudy or too old, KAIROS says so.

- **s05a** frames 720–887, 40 mm, agl
  - start (10, -8, 45) hdg 225° pitch -32° → end (-30, -30, 40) hdg 200° pitch -45°
  - crane to 100 m, tilt to near-nadir (-85°) by frame 810; HOLD 810–860 for map interaction; then descend along channelMain curve, tilting back to oblique. Focus: infinity.
- Out: follow-line, curved field boundary → connected irrigation channel
- Physics: stable nadir hold (no drift during interaction)
- Overlays: index-layer [810–860] toggle-svg: NDVI | NDMI | quality (valid/cloudy/stale/insufficient) (Separate demo map — film geography is illustrative)
- CTA: Open Maps → `/app/maps` · Features: F01, MAPS
- A11y: Top-down view of the illustrative farm; a separately labelled demo map shows vegetation and moisture indicators with their quality.

## 06 | One field, several possible futures | 00:37.00–00:45.00 | frames 888–1079 | P3_cleared

**Copy:** **Compare before committing.** Each option shows a margin range, the cash and water it needs, and what is assumed or missing.

- **s06a** frames 888–1079, 32 mm, agl
  - start (-30, -30, 40) hdg 200° pitch -45° → end (-47, 40, 24) hdg 180° pitch -38°
  - descend to ~12 m tracking channelBranch, then climb to reveal plotA | plotB split along the branch seam; HOLD 1010–1060. Focus: seam.
- Out: occlusion-match, foreground wooden fence post → shed doorway post
- Physics: both plots identical crop and starting state; no fabricated visual outcome
- Overlays: scenario-range [1010–1060] html-svg: two options: P10–P50–P90 margin range, cash/water need vs limit, infeasible flagged
- CTA: Compare plans → `/app/farm/scenarios` · Features: F02
- A11y: Two matching plots either side of an irrigation channel, used to illustrate comparing alternatives.

## 07 | Read what is on the label | 00:45.00–00:54.00 | frames 1080–1295 | P3_cleared

**Copy:** **Read the input before you buy it.** KAIROS drafts the fields from a label or receipt, flags what it is unsure about, and asks you to confirm. Reading text is not a safety check.

- **s07a** frames 1080–1295, 55→90 mm, agl, set: shed interior
  - start (115.2, -70.4, 1.5) hdg 90° pitch -10° → end (119.1, -70.6, 1.02) hdg 90° pitch -4°
  - pass through the doorway behind a post, slow dolly to a sealed generic bottle on the workbench; ≤20° macro orbit; square-on to label by 1230; HOLD 1230–1296. Focus: label front plane; no DOF falloff across the label.
- Out: match-cut-shape, label rectangle → table paper edge → comparison row
- Physics: bottle grounded with contact shadow; plastic vs paper roughness distinct; no handling, spray or dispensing
- Overlays: ocr-boxes [1230–1296] projected-svg: boxes on product name, pack field, one low-confidence row; 'Confirm extracted fields' (Demo OCR draft — local sample, no OCR engine runs)
- CTA: Check a purchase → `/app/inputs/check` · Features: F03
- A11y: Inside a farm shed, the camera settles on a sealed demo product label; a draft of the extracted fields is shown for confirmation.

## 08 | A price is not the whole cost | 00:54.00–01:01.00 | frames 1296–1463 | P3_cleared

**Copy:** **Check the need. Compare the true cost.** Compare delivered cost per kilogram, what you already have in stock and how long a quote is valid. Unknown identity or restrictions are flagged, not guessed.

- **s08a** frames 1296–1463, 45 mm, agl, set: shed interior → doorway
  - start (119.1, -70.6, 1.02) hdg 90° pitch -4° → end (116.4, -72.8, 1.6) hdg 120° pitch 0°
  - lateral track past two sealed sample packs and a receipt; paper edge aligns to the comparison sheet HOLD 1360–1430; turn to the doorway with exposure-matched exit (no white flash). Focus: receipt.
- Out: luminance-matched, doorway → exterior road
- Physics: exposure ramp baked, no auto-exposure flicker
- Overlays: delivered-cost [1360–1430] html-table: delivered ₹/kg, need vs stock, quote validity, warnings
- CTA: Compare quotes → `/app/inputs/quotes` · Features: F03, F05
- A11y: Two sealed sample packs and a receipt on a workbench, compared by delivered cost and need.

## 09 | The farm is part of a wider market | 01:01.00–01:09.00 | frames 1464–1655 | P3_cleared

**Copy:** **Timing matters beyond the field.** Observed mandi prices and a forecast range are shown separately, with source, date and unit. Regional supply pressure is a range; demand is unknown.

- **s09a** frames 1464–1655, 30 mm, agl
  - start (126, -74, 2) hdg 105° pitch -2° → end (300, -150, 120) hdg 110° pitch -24°
  - forward dolly 2 m above the gravel road past stacked empty crates (no vehicles, no people); rise to high oblique along the road toward the illustrative market area; HOLD 1620–1656. Focus: road.
- Out: match-cut-shape, road curve → chart baseline, continuing into ch10 crop row
- Overlays: market-chart [1620–1656] native-svg: observed modal price line vs forecast band; source/date/unit
- CTA: Explore markets → `/app/markets`, Supply outlook → `/app/markets/supply` · Features: F04, F08
- A11y: A gravel farm road winds from the shed toward a distant, illustrative market area.

## 10 | What a season is worth | 01:09.00–01:17.00 | frames 1656–1847 | P4_late_golden

**Copy:** _Later in the season — illustrative time-lapse_ · **See the outcome, not just the activity.** Recorded revenue and costs sit beside modelled estimates, never mixed. Gaps are shown as not recorded.

- **s10a** frames 1656–1847, 40 mm, agl
  - start (-40, -60, 1.1) hdg 315° pitch -4° → end (-10, -40, 18) hdg 250° pitch -6°
  - 'Later in the season' (labelled time-lapse): side track across mature staked tomatoes in plotB with harvested crates at the edge; HOLD 1700–1790 for chart; climb along the same terrain feature toward the horizon. Focus: row.
- Cut @1656: match-cut-shape, road curve → crop row. explicit time ellipsis, labelled
- Out: continuous, climb continues into ch11; same SW ridge silhouette
- Physics: golden low sun from WSW; no instant plant transformation; separate growth-stage assets
- Overlays: season-waterfall [1700–1790] native-svg: recorded revenue → costs by category → net; modelled range shown separately
- CTA: Explore Money → `/app/money` · Features: F07, F10
- A11y: Late-season golden light over mature tomato rows with harvested crates; an illustrative time-lapse.

## 11 | The right moment | 01:17.00–01:24.00 | frames 1848–2015 | P4_late_golden

**Copy:** **Make the next decision at the right moment.** Observe conditions. Compare options. Review actions. Understand outcomes.

- **s11a** frames 1848–2015, 26 mm, agl
  - start (-10, -40, 18) hdg 225° pitch -8° → end (120, 95, 140) hdg 225° pitch -12°
  - gentle backward climb revealing the familiar valley, reservoir and channel linking to ch01; decelerate to final still by frame 1980; hold to end. Focus: infinity.
- Out: end, final still → native footer
- Physics: no celebratory particles, no 3D logo in scenery
- CTA: Open demo → `/demo/start` (primary), Explore features → `/features` · Features: —
- A11y: The camera pulls back over the same valley in late golden light, the reservoir and channel visible.
