# KAIROS Overview — Production Plan v1 (2026-12-08)

**Status:** APPROVED 2026-12-08 (D-OV-019). It supersedes `DIRECTION.md`, which is kept for history.

**Authority order:**
1. Owner instructions in chat.
2. This plan, once approved.
3. The brief `KAIROS_Overview_Cinematic_Master_Prompt_v3 (1).md`.
4. Older docs.

Every brief rule not changed here stays in force. Brief sections are cited as [§n].

**What it delivers:** an 84 s, 24 fps, 2,016-frame, native-UHD photoreal nature film that the visitor scrubs by scrolling, with real product moments in native HTML. It feels like one continuous morning-to-harvest walk through one farm.

---

## 0. Read first: what changed today and what the owner decides

### 0.1 Kaggle cannot be used for this film (verified 2026-12-08)
The live Kaggle Acceptable Use Policy (https://www.kaggle.com/aup, rendered headlessly on 2026-12-08) says:
> "You agree not to … use the Services: … to abuse resources offered as part of the Services, including using such resources to engage in: … activity unrelated to ML data science"

The Terms (https://www.kaggle.com/terms) add: "You will not share your account or password with anyone."

What this means:
- Rendering a Blender film is not ML or data science. It breaks the AUP even on one account. Friends' accounts or keys break it twice over (it is also account sharing).
- **D-OV-003a is withdrawn.** It had only checked the personal-use clause. This becomes D-OV-003b.

Owner actions:
1. Cancel and delete the stuck kernel `kairos-ov-env-smoke`.
2. Revoke the Kaggle API token in Kaggle → Settings, because it was pasted in chat.

### 0.2 Owner decisions (defaults in bold)
| # | Decision | Options |
|---|---|---|
| 1 | Story, shots and copy (§2–§5) | **Approve** / change notes |
| 2 | Compute route (§10) — **DECIDED 2026-12-08: route A (D-OV-011b)** | B: free-first plus one small paid burst (≈ US$40–70 total on a rented RTX 4090) for final frames, ≈ 6 weeks** · A: free only (local 2 h/day + Modal's $30/month free credit + Lightning's free hours), ≈ 3 months · C: local only, ≈ 6 months |
| 3 | Accounts (owner creates them; Claude never handles passwords or cards) | Modal (Starter, free credit) · Lightning AI (free) · RunPod or Vast.ai (route B only) |
| 4 | Reference photos (optional, very valuable) | 15–25 of your own phone photos of a real AP farm: guava/mango trees, tomato rows with stakes, furrows after rain, a farm shed inside, granite rocks, a gravel farm road with crates, a sunset over fields. They are used only to match the look, never shown in the film. |
| 5 | Extras | Ambient sound after an explicit tap: **yes, at OV-06** · Distant egrets in ch04: **yes, static or slow** · Build FLIP Fluids from its GPL/MIT source: **only if the Mantaflow splash fails its gate** (the brief requires your permission) |
| 6 | Language | **English only** for Overview copy and the in-film label. The Telugu line is removed from the label. With te/hi selected, Overview copy blocks render in English with `lang="en"`. The app's own te/hi strings are untouched. |

---

## 1. The film in one paragraph
Dawn, at the edge of a farm in an illustrative Andhra valley. We stand on a low granite outcrop as a southwest-monsoon storm walks across the fields toward us. The first drops darken the rock at our feet. We step into a guava tree. One drop swells on a leaf tip, lets go and falls into a puddle at the head of a furrow. We follow that water along the ground past young tomato plants, then rise with a stake into a crane that reveals the whole farm, and on up until the fields become evidence on a map. We come down to the channel where two plans split, walk into the shed to read a label in a slit of sunlight, step out onto the road to the market, and cut on the road's curve to the same tomato row months later, heavy with fruit, in golden light. We end on the outcrop where we began, in the same frame, now calm and golden.

**Theme:** *chronos* is the season's clock; *kairos* is the right moment. Water keeps time through the film, and KAIROS helps you choose the moment.

---

## 2. Story architecture

### 2.1 Three acts and the emotional curve
| Act | Chapters | Feeling | Camera energy | What the viewer learns |
|---|---|---|---|---|
| I The sky | 01–03 | anticipation, then wonder, then grounding | slow, then intimate slow motion, then ground level | Conditions change; small signals matter; evidence has kinds |
| II The farm and the evidence | 04–08 | awe, then clarity, deliberation, care, realism | rising reveal, still, symmetric, then a walk and a push | See the system; evidence not guesswork; compare plans; read before buying; true cost |
| III The market and the moment | 09–11 | expansion, then reward, then resolution | forward and rise, slow lateral, then a backward drift to stillness | Timing; honest outcomes; decide at the right moment |

### 2.2 Light and time (one world, four phases)
| Phase | Chapters | Story time | Sun (az°, el°) | Sky source (Poly Haven CC0; final pick at G1) |
|---|---|---|---|---|
| P1 storm dawn | 01–02 | kharif monsoon onset, ~06:15 | 68, 6–8, behind-left of a southwest-facing camera; the storm front is lit warm against a dark base | `kloofendal_overcast_puresky`*, `overcast_soil_puresky`*, `kloofendal_misty_morning_puresky` |
| P2 easing | 03 | rain thinning | 72, 15 | `kloofendal_48d_partly_cloudy_puresky`*, `kloofendal_38d_partly_cloudy_puresky` |
| P3 cleared morning | 04–09 | ~09:30 | 80, 45 | `kloofendal_43d_clear_puresky`, `qwantani_mid_morning_puresky`, `hilly_terrain_01_puresky` |
| P4 late-season golden | 10–11 | harvest, ~17:30 | 250, 6–8, side-backlight from screen right | `qwantani_sunset_puresky`*, `belfast_sunset_puresky`, `qwantani_late_afternoon_puresky` |

\* Already fetched.

Rules:
- Each HDRI is rotated so its sun matches the phase azimuth. A sun lamp (0.53°) is calibrated to it.
- Skies are photographed and the land is ours. The kharif monsoon matches the `ssn-kharif-2026` fixture.
- **D-OV-015:** the world wind changes from NE to SW (from-bearing 225°) for P1–P2.

### 2.3 Through-lines (the "single thread")
1. **The water line.** It runs rain streak → leaf midrib → drop → furrow → channel → field boundary → label edge → road → chart baseline → harvest row. Every transition hands this line forward.
2. **Screen direction.** Water and progress move screen-left to screen-right, which is the English reading direction. Only ch11 reverses: a backward drift that closes the story.
3. **Bookend.** ch01 frame 0 and ch11's last frame are the *same* pose and composition, storm against golden. ch01 ends by pushing *into* guava leaves; ch11 begins by pulling *back out* of them.
4. **Rephotography.** Pose R in the tomato row is seen young in ch04 (P3, f≈560) and mature in ch10 (P4, f1656), labelled "Later in the season".
5. **Presence without people.** Footprints in wet soil (ch03/ch06), rubber slippers at the shed door (ch07) and stacked crates (ch09/ch10) show the farm is lived in, with no humans shown [§00].

### 2.4 Geography changes (world.json v0.3)
- **Pose B (bookend):** eye level, 1.62 m, on a low granite outcrop 5–9 m above the farm plane at the guava block's west edge. Within ≤10 m of travel the camera must reach a guava canopy (the occluder at the ch01→ch02 cut).
- **View:** heading ≈225° (southwest), pitch ≈−5°.
  - Granite and grass foreground fill the bottom 20–30%.
  - The orchard edge is a leading line on the left.
  - Tomato plots and the channel form the midground, with the reservoir glint at ≈650–850 m.
  - Far hills sit in rain (P1) or golden haze (P4). Sky is 40–50%.
- **Moves:**
  - `heroTor` leaves ch01. It stays as a distant ridge landmark.
  - `heroTree` moves to the occluding guava at the orchard edge. Furrow F-B3's head lies under its canopy.
  - The shed gets an east loading opening toward the road (the road leaves east). Its bench sits along the east wall under eave gaps.
- **Additions:**
  - Palmyra palms (*Borassus flabellifer*) as mid and far silhouettes along bunds and the reservoir. They are the single strongest "Andhra" cue.
  - A borewell outlet at the channel head (optional detail).

---

## 3. Visual grammar and camera rules
| Height | Meaning | Lens (FF) | Motion | Shake |
|---|---|---|---|---|
| Eye level 1.5–1.7 m | experience | 32–45 mm | walk ≤0.8 m/s, eased; lateral glides | Camera Shakify CC0 "walk/breathing" data at 0.2–0.4× amplitude |
| Ground / kneel 5–40 cm | attention | 35–65 mm | dolly ≤0.15 m/s; rack focus | none or breathing only |
| Rising 4–110 m | evidence (KAIROS shows more than the eye) | 28–40 mm | crane on arc-length splines, quintic ease, jerk-limited | none |

**Always:**
- Physical lens, focus keyed to subject distance, 180° shutter.
- Horizon level to ±0.3°.
- Foreground, midground and background layers in every eye-level frame.
- A leading line (furrow, channel, row, road).
- Negative space designed for the DOM copy.
- Subject inside the centred 9:16 safe zone.

**Never:**
- Dutch or roll moves, fisheye, focal changes inside a shot (only behind hidden cuts [§03]).
- Whip pans, fast orbits, 150 m drone flybys of the valley (the realism weak point).
- Fades to black, CA, glitch, speed ramps except the motivated drop slow motion.

**Hidden-cut vocabulary:**
- Leaf occlusion (01→02, 10→11).
- Match on action (drop impact 02→03).
- Vertical bridge (stake 03→04).
- Reflection (channel water 05→06).
- Wooden post wipe (06→07, 07 doorway).
- Exposure adaptation (08→09).
- Shape match on road and row with the labelled time ellipsis (09→10).

**Creative angles chosen** (each realistic and cheap at 4K):
- An ant's-eye dolly along a furrow.
- A downward look into the channel's sky reflection that tilts up into a one-point symmetrical bund view (the "two futures" frame).
- A threshold frame from the dark shed to the bright doorway.
- A backlit golden row with rim light.
- A near-nadir view that turns fields into graphic evidence.
- Shooting through foreground grass and leaves.

---

## 4. Shot plan (2,016 frames, chapter ranges unchanged; SHOT_MANIFEST v0.2 is re-blocked from this)
Cost class = estimated 4K cost on the laptop RTX 4070 before optimization: **A** macro/ground 5–13 min · **B** eye-level vegetation 12–22 min · **C** aerial 8–15 min · **D** interior 3–6 min. These are replaced by G3 measurements.

### ch01 · The sky decides first · f0–191 (8 s) · P1 · class B
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 01A | 0–23 | Pose B, 32 mm, f/8, focus 25 m, locked | **Poster frame (LCP still).** The storm wall stands over the far plots. Rain curtains hang under the base; warm dawn light catches the storm front; wind runs through the foreground grass. |
| 01B | 24–167 | push 1.2 m forward, 0.25 m down (a human "step"), shake at 0.25× | Gust front: grass leans, shrubs shiver. Rain crosses the plots, then the orchard edge. **First drops darken the granite at our feet** (spots bloom over f100–160). |
| 01C | 168–191 | pan left 12°, push 0.6 m into guava foliage | Leaves bounce under the drops; a dark leaf fills the frame by f188. **Cut.** |

Overlay: H1 + subhead + Open demo, always visible; copy sits in the upper-left sky. Mobile 9:16: the crop centres on the outcrop and storm.

Realism keys:
- Scanned granite (namaqualand set) and grasses, wet-spot mask, true displacement near the camera.
- Volumetric rain curtains only at 300–1500 m; far hills hidden by rain.
- Photographed storm sky plus a bounded scud layer for visible motion.

### ch02 · The first drop · f192–359 (7 s) · P1 · class A
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 02A | 192–203 | the leaf clears the lens; 60 mm, ~24 cm from the leaf tip, f/11 | Composition of `ch02_branch_v10` (owner-approved feel): branch, neighbouring leaves and orchard readable behind. |
| 02B | 204–275 | 2 cm slow push; focus on the drop | A thin water film runs down the midrib and feeds the drop at the tip; backlit rain streaks against the dark orchard. |
| 02C | 276–299 | — | Time ramp 1× → 8× slow motion as the neck thins (motivated, baked [§04]). |
| 02D | 300–359 | boom down 0.45 m following the drop, focus tracking | Pinch-off at f≈300, then a **satellite droplet** and **leaf-tip recoil** (damped). The drop wobbles (l=2 mode) as it falls 0.5 m (≈0.33 s real ≈ 63 frames at 8×). The puddle rises into frame; impact lands on the boundary. |

Overlay: one line at right, minimal. Mobile: the drop stays at the upper third, centred.

### ch03 · Where water meets land · f360–527 (7 s) · P1→P2 · class A
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 03A | 360–407 | 12 cm high, 35 mm, f/8, focus 0.6 m, locked, then easing into a dolly | Crown splash and Worthington jet (8× → 1× by f400); capillary ring ripples. |
| 03B | 408–503 | dolly 1.0 m downhill along furrow F-B3, 5–10 cm clearance past stems | Water trickles around clods and pebbles past staked tomato seedlings. Wet and dry soil meet at a front; fallen guava leaves; footprints. Rain eases and the light lifts (P1→P2). |
| 03C | 504–527 | meets a tomato stake and begins to rise | Vertical bridge into ch04. |

Overlay: an evidence-kinds legend (Field observation · Soil estimate · Moisture proxy) bottom-left over dark soil.

### ch04 · The living farm · f528–719 (8 s) · P3 · class C
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 04A | 528–575 | rise along the stake 0.25 → 1.1 m, 30 mm, f/8 | Leaves pass the lens. **Pose R reached at f≈560**: rephotography reference, young plants. |
| 04B | 576–695 | crane 1.1 → 40 m; yaw 225° → 160°; pitch +2° → −35° | **Cloud shadows sweep across the fields.** Canopies wave; plots, channel, bunds, orchard blocks and the shed's tin roof stack in depth; 2–3 distant egrets (optional). |
| 04C | 696–719 | settle | Field boundaries and stage markers appear (projected SVG from the exported camera). |

### ch05 · Evidence comes into focus · f720–887 (7 s) · P3 · class C
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 05A | 720–791 | 40 → 100 m; pitch −35° → −80°; 35 mm | Fields resolve into a graphic pattern. |
| 05B | 792–851 | **hold (loop)**, near-nadir | Field lines lift off the footage into the separately labelled demo map (one NDVI/NDMI toggle, legend, quality, date). The periodic cloud-shadow texture makes the hold loop seamlessly. |
| 05C | 852–887 | drift along a curved boundary to the channel; descend | The channel's sky reflection fills the frame by f884. **Cut.** |

### ch06 · Several possible futures · f888–1079 (8 s) · P3 · class B
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 06A | 888–935 | eye 1.5 m on the bund at the channel fork, 32 mm, f/8; tilt −60° → −8° | From the reflection up into a **one-point symmetric view**: the branch channel is the seam, plot A to the right and plot B to the left (same crop, same stage). |
| 06B | 936–1019 | slow push 1 m | Water glints; footprints on the bund. |
| 06C | 1020–1055 | **hold (loop)** | Plan A / Plan B comparison overlay (P10/P50/P90; cash and water vs limits). |
| 06D | 1056–1079 | pan left toward the shed; a gate post wipes | **Cut.** |

### ch07 · Read what is on the label · f1080–1295 (9 s) · P3 · class D
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 07A | 1080–1127 | eye level, 35 mm walk 2.5 m to the west doorway | Slippers at the door; cool shade inside. |
| 07B | 1128–1151 | doorway post occlusion | Hidden cut; the focal change happens here. |
| 07C | 1152–1235 | 85 mm; dolly 1.0 → 0.62 m plus a 10–15° orbit to square-on; f/8 → f/16 | **Sun slits from the east eave gap; dust motes drift in the beams**; a passing cloud dims and returns them (real time). Sealed jar (fictional English-only label), kraft packet, scale. |
| 07D | 1236–1295 | **hold (sharp still at rest)** | OCR boxes from `label_boxes.json` + camera matrices; draft fields with a low-confidence flag; "Confirm extracted fields". |

### ch08 · A price is not the whole cost · f1296–1463 (7 s) · P3 · class D
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 08A | 1296–1367 | 45 mm lateral glide along the bench | Two sealed sample packs and a receipt; the receipt edge aligns with the DOM comparison sheet at f1350. |
| 08B | 1368–1415 | near-hold | Delivered cost table readable. |
| 08C | 1416–1463 | turn to the bright east loading opening; step out | **Eye-like exposure adaptation** (ramp with a slight overshoot, no white flash). |

### ch09 · A wider market · f1464–1655 (8 s) · P3 · class C
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 09A | 1464–1535 | 1.6 m, 30 mm forward dolly along the gravel road | Stacked empty crates (Poly Haven plastic and wooden crate scans); ruts; roadside grass. |
| 09B | 1536–1607 | crane to ~25 m following the road curve; pitch −20° | Morning haze; a distant unpopulated market town as silhouettes. |
| 09C | 1608–1655 | **hold (loop)** | Price chart; its baseline is the projected road curve. Last frame: the road curve, used for the shape match. |

### ch10 · What a season is worth · f1656–1847 (8 s) · P4 · class B
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 10A | 1656–1679 | **Pose R**, 45 mm, f/5.6 | The road curve becomes the harvest row (shape match). Caption **"Later in the season"**. Mature plants with red and green fruit, some yellowing leaves, filled crates at the row end. |
| 10B | 1680–1775 | lateral track 1.8 m | Backlit rim light, golden haze, guava trees with fruit behind. |
| 10C | 1776–1811 | **hold (loop)** | Recorded vs modelled waterfall. |
| 10D | 1812–1847 | rise along the row into the orchard-edge canopy | Leaf occlusion. **Cut.** |

### ch11 · The right moment · f1848–2015 (7 s) · P4 · class B
| Shot | Frames | Camera | Action / FX |
|---|---|---|---|
| 11A | 1848–1871 | pull back out of the guava leaves | Mirror of ch01C. |
| 11B | 1872–1967 | drift back 1.5 m and up 0.3 m, decelerating | The golden valley returns: long shadows, reservoir glow, palm silhouettes, calm grass. |
| 11C | 1968–2015 | **still = Pose B, the frame-0 composition, golden** | Final copy and CTAs; end poster. |

**Boundary rule:** every cut gets a 12–24-frame strip on both sides [§04], checked for velocity, luminance and direction.

---

## 5. Copy deck (English only; the headlines alone tell the story)
**Headline thread:**
1. From cloud to crop to choice.
2. It starts with one drop.
3. Where water goes, the season follows.
4. See the whole farm at once.
5. Evidence, not guesswork.
6. Try the season before you live it.
7. Read before you buy.
8. The lowest price is not the lowest cost.
9. The market keeps its own time.
10. A season, honestly counted.
11. Make the next decision at the right moment.

| Ch | Kicker | Headline | Support (≤ 30 words) | Proof / interaction | CTA (route) |
|---|---|---|---|---|---|
| 01 | 01 · The sky decides first | **From cloud to crop to choice.** (H1) | KAIROS brings weather, field evidence, market prices and farm accounts together, so each decision starts from something you can check. | none | **Open demo** (existing demo route) · Watch the story (#ch02) |
| 02 | 02 · The first drop | **It starts with one drop.** | Conditions change in small steps. KAIROS helps you notice the ones that matter. | none | — |
| 03 | 03 · Where water meets land | **Where water goes, the season follows.** | KAIROS keeps three kinds of evidence apart: what was seen in the field, what is estimated for the soil, and what satellites suggest about moisture. | 3-kind legend | See field evidence → `/app/farm` |
| 04 | 04 · The living farm | **See the whole farm at once.** | Fields, crops, water and growth stages in one view, so no decision is made in isolation. | projected boundaries (labelled *Illustrative geography*) | Open My Farm → `/app/farm` |
| 05 | 05 · Evidence comes into focus | **Evidence, not guesswork.** | Vegetation and moisture layers with source, date and quality, and an honest "unknown" when clouds hide the ground. | NDVI/NDMI toggle on the demo map | Open Maps → `/app/maps` |
| 06 | 06 · Several possible futures | **Try the season before you live it.** | Two plans side by side: the likely range of margin, and the cash and water each one needs, with uncertainty shown, not hidden. | A/B P10–P90 ranges vs limits | Compare plans → `/app/farm/scenarios` |
| 07 | 07 · Read what is on the label | **Read before you buy.** | KAIROS turns a label photo into a draft you confirm, field by field. A reading is never an approval. | OCR boxes + draft fields, *Demo sample* | Check an input → `/app/inputs/check` |
| 08 | 08 · A price is not the whole cost | **The lowest price is not the lowest cost.** | Delivered cost per kilo, what you actually need, and how long each quote holds, compared before you spend. | delivered-cost table | Compare quotes → `/app/inputs/quotes` (text link: group offers → `/app/inputs/groups`) |
| 09 | 09 · A wider market | **The market keeps its own time.** | Observed mandi prices and forecast ranges, kept clearly apart, so you can judge when to sell. | observed vs forecast chart | Explore markets → `/app/markets` (text link: supply outlook) |
| 10 | 10 · What a season is worth | **A season, honestly counted.** | Recorded costs and revenue beside what the plan modelled, so the next season starts from what really happened. | recorded vs modelled waterfall | Open Money → `/app/money` |
| 11 | 11 · The right moment | **Make the next decision at the right moment.** | Observe conditions. Compare options. Review actions. Understand outcomes. | none | **Open demo** · Explore features → `/features` |

Footer line: "*Kairos* (Greek): the opportune moment. Film imagery is illustrative; product previews use demo data."

**Copy rules:**
- Headlines ≤ 8 words.
- No superlatives, promises, profit claims or fake numbers.
- Every number comes from `lib/data` fixtures [§10].
- The truth matrix in `FEATURE_TRUTH_MATRIX.md` stays binding.

---

## 6. Realism recipe ("nature itself, as the eye sees it")
1. **Light is photographed.** CC0 pure-sky HDRIs (16–24k) light the scene and appear as the visible sky.
   - Camera rays see a full-resolution crop of the visible sky window (Light Path "Is Camera Ray"). Lighting uses an 8k copy (VRAM).
   - A sun lamp of 0.53° is matched in strength to the HDRI.
2. **Distance is governed by weather and light.** We do not model detail the eye cannot see.
   - P1 rain hides the far hills.
   - P4 backlight turns ridges into layered silhouettes in haze.
   - P3 aerials pitch down so the horizon sits high and hazy.
   - Far terrain gets macro colour variation, a canopy speckle at the correct angular frequency, palm silhouettes and correct aerial perspective. It gets no fake field patterns at the horizon.
3. **Scans dominate the near field.** Granite boulders, rocks, stones, grasses, weeds, shrubs, dry branches, roots, stumps, crates and jerrycans come from Poly Haven CC0.
   - To fetch: `namaqualand_boulder_04/06`, `namaqualand_rocks_01`, `namaqualand_stones_01`, `rock_moss_set_02`, `nettle_plant`, `shrub_sorrel_01`, `dry_branches_medium_01`, `root_cluster_01/02`, `tree_stump_01/02`, `dead_tree_trunk`, `plastic_crate_01..03`, `wooden_crate_01/02`, `metal_jerrycan`, `plastic_jerrycan`, `wicker_basket_01/02`, `compost_bags`, `wooden_ladder`, `wooden_bucket_01`, `metal_toolbox`.
4. **Procedural only where species truth requires it:**
   - Guava (v10 leaf shader: venation, areoles, wet beads) and mango.
   - **Tomato (new):** compound serrated leaflets, hairy stems, flowers, green to red fruit, stakes and twine, in three stages.
   - **Palmyra palm (new):** fan crown and dry skirt.
5. **Ground.**
   - Scanned soil textures with true displacement within 3 m and bump beyond.
   - A litter scatter (leaves, twigs, pebbles).
   - A wetness mask that darkens and smooths with variation, never a uniform gloss [§05.2].
   - Puddles that reflect the sky.
6. **Imperfection.** Torn and yellowing leaves, dust on the jar shoulder, rust on the shed sheet, irregular missing plants, rows that are not perfectly straight.
7. **Camera truth.**
   - Physical DOF and motion blur.
   - Exposure in EV.
   - AgX with one look per phase, applied once in post from linear EXR.
   - Natural vignette and subtle bloom only on true highlights. No CA, no fake grain.
8. **Everything breathes.** One shared wind field moves grass, leaves, rain, scud and dust. Rocks are the only still things.
9. **Calibration.**
   - A virtual ColorChecker is rendered per phase for white balance (calibration renders only).
   - Owner reference photos are used for a side-by-side look match.
   - Every hero still is reviewed at phone size and at 100% crop.

---

## 7. Motion and physics recipes (how each is made, checked and what it costs)
| Effect | Method | Check | Cost note |
|---|---|---|---|
| Wind | GN group `KW_Wind`: SW→NE advected gust noise, per-instance phase, height-weighted bend, high-frequency leaf flutter; a **periodic mode** (4D noise on a circle) for loop holds | No synchronized sway, no rubber leaves, continuous across cuts | Cheap (deformation); motion blur on |
| Rain | Streak geometry with length = v·shutter, in depth layers, slanted by the wind field; near-field splash crowns (2–3 frames) and puddle rings | Perspective is correct per lens; no snow look; backlit against dark backgrounds | Separate render layer, so density is tunable in comp without re-rendering the plate |
| Rain curtains / scud (P1) | Bounded volumes at 300–1500 m with height falloff, lit by sun and sky | No box edges; no grey wash | Volume step tuned at G2 |
| Hero drop | Scripted mesh through each phase: growth fed by the midrib film, sag, Plateau–Rayleigh neck, pinch-off, satellite droplet, l=2 oscillation (~43 Hz real → ~5 Hz at 8×) damped, drag fall; leaf recoil via shape key | Reads as water (IOR 1.333) with refraction of the orchard; trajectory matches the ch03 impact | Tiny; DOF is the cost |
| Splash | Mantaflow FLIP domain 6×6×4 cm baked once on the local CPU at ≥256³ (test the surface-tension setting); fallback is an authored crown + jet + droplets | A crown forms, droplets settle, ripples damp | Bake once; never on GPU workers |
| Ripples | Analytic capillary-gravity ring packets (ω² = gk + σk³/ρ), damped, as displacement on a dense puddle mesh | Rings spread and fade; reflections distort correctly | Cheap |
| Runoff | Curve ribbon following the furrow bed, flow-normal texture advected along U, thickness variation, a few bubbles | Flows downhill around clods; wet front advances | Cheap |
| Cloud shadows | Shadow-only plane at 1.5–2 km with tiling noise alpha, moving with the wind; integer-tile period for loops | Soft edges; speed matches the wind | Nearly free |
| Light shafts + dust | Bounded volume in the shed + instanced specks (Brownian drift); sun through the eave gaps | Beams visible, not foggy; label stays crisp | Moderate (interior only) |
| Camera | Splines resampled by arc length; quintic speed profiles; look-at spline; DOF focus object; Camera Shakify CC0 data for eye-level shots; periodic micro-drift in holds | Collision probes; velocity matched across cuts | Free |
| Exposure adaptation | EV keyframes lag the scene luminance by ~0.6 s with a slight overshoot | No white flash | Free |

**Physics checklist per shot** [§05.3]: direction, scale, motion continuity, collisions, optics, cache integrity, plausibility, story relevance. Approximations are documented; nothing claims scientific simulation.

---

## 8. The page (how the story is shown)
- **Stage.** One pinned full-bleed stage (100svh) inside the film container. Chapter sections are native DOM laid over planned negative space. Header 64–72 px. Native scroll; Lenis removed [§02.2].
- **Scroll mapping.** Each chapter gets a vh budget: atmosphere 110–130vh, data chapters 150–180vh, about 1,600vh in total. A monotone piecewise map turns scroll into frames, with holds taking 35–45% of a data chapter's scroll. One GSAP ScrollTrigger drives it, with `scrub: true` and no extra smoothing lag [§09].
- **Living holds** (Motion = Full). When scroll rests for ≥400 ms inside a hold, its frames play as a seamless loop. They are rendered periodic, so there is no extra render cost. Scrolling continues from the displayed phase; leaving the zone fast-forwards to the hold's end frame within ≤150 ms (no jump).
- **Sharp at rest** (ch07 label hold, ch01 poster, ch11 end). A 4K AVIF of the exact frame cross-fades over the video when idle and is removed on scroll. Motion hides compression; stillness gets the crisp still.
- **Overlays.** Projected SVG comes from Blender camera matrices exported per frame (field boundaries, OCR boxes, road baseline). Overlays hide while a seek is pending [§09]. Data comes only through `lib/data`.
- **Mobile.** A 9:16 art-directed crop path (`mobileCrop[{f,cx}]`) is stored per shot in SHOT_MANIFEST and cut from the 4K master (1215 px wide → 1080×1920). Copy reflows into the safe area. The default is lightweight; the immersive mode is opt-in.
- **Controls.** A slim 01/11 progress indicator, chapter picker, Play/Pause (a player mode, not scroll hijacking), Motion Full/Reduced/Off, quality Auto/Light/High, "Read without motion" and skip-story links [§08–§09].
- **Delivery ladder.** Per-chapter segments (11 per tier), closed GOP 12, keyframe at each chapter start.

  | Tier | Resolution | Codecs | Approx. size |
  |---|---|---|---|
  | 4K | 2160p, 10-bit | AV1 + HEVC | ≈ 80–120 MB in total, opt-in/auto on large fast screens |
  | 1440p | 1440p | AV1/HEVC | ≈ 45 MB |
  | 1080p | 1080p | AV1/HEVC/H.264 | ≈ 30 MB |
  | Mobile | 1080×1920 | AV1/HEVC/H.264 | ≈ 30 MB |

  CRF is chosen per tier by a VMAF search (target ≥95 at 4K, ≥93 elsewhere). Only the poster and the first segment load initially.
- **Media engine.** An A/B test on the same pilot [§07]: A is HTMLVideoElement seeks; B is Mediabunny + WebCodecs into a canvas with a small LRU of decoded frames. A wins unless B proves better seek p50/p95 and reverse behaviour on target devices.
- **Fallbacks.** Reduced or Off motion gives chapter key stills plus full content. No codec, no data or decode failure gives posters, and every link still works.
- **Sound** (optional, OV-06). CC0 ambience (rain, wind, birds) only after an explicit tap, with its own mute.

---

## 9. Quality gates (nothing advances without evidence)
| Gate | When | Pass criteria | Compute |
|---|---|---|---|
| **G0 Block** | per shot, in the animatic | Camera path, timing, collisions, safe zones and boundaries OK at 1×, 2× and reverse in the **real page** (scroll prototype using the animatic) | Workbench/EEVEE, local, ~1–2 h total |
| **G1 Hero still** | per chapter | 4K frames at 0/50/100% with 6 labelled 100% crops (FG/MG/BG/subject); passes the realism rubric (phone-size "photo?", no plastic, tiling or floaters, contact shadows, coherent light, scale cues); owner sign-off for 01/02/04/07/10/11 | ~2–3 laptop-h per chapter |
| **G2 Motion test** | per risky effect | 48–96 frames (1080p or a 4K crop); no flicker at 100% (temporal check of static regions); physics checklist | 1–3 h each |
| **G3 Cost** | per shot, on the target GPU | p50/p95 4K frame time, VRAM, failure rate → budget projection; stop if over budget | small |
| **G4 Pilot** | once | 10–15 s at 4K (f160–420: storm push → drop → splash) played in the page with the media engine A/B; no flicker; seek p50 <100 ms and p95 <250 ms on desktop [§11] | ~30–40 laptop-h equivalent |
| **G5 Shot final** | per shot | Frame count, dims, NaN/black/firefly scan, checksums, contact sheet at 0/25/50/75/100%, boundary strips, full-speed review | — |
| **G6 Film** | once | Global frame manifest, encode ladder hits VMAF targets, no banding (10-bit), browser review | CPU |
| **G7 Release** | OV-07 | Brief §11 gates + reviewer scores ≥4 in each category; P0/P1 fixed | CPU |

**Sampling rule.** Each shot's noise threshold and max samples come from comparison against a 4×-sample reference using NVIDIA FLIP plus a 100% crop review plus the temporal check. The cheapest setting that is visually indistinguishable wins.

---

## 10. Render compute plan

### 10.1 Providers (checked 2026-12-08)
| Provider | Free? | Rendering allowed? | Use |
|---|---|---|---|
| Local RTX 4070 Laptop 8 GB | yes | yes | ≤2 h/day (owner cap). Lookdev crops, motion tests, encode checks. Auto-logged. |
| **Modal (Starter)** | $30/month free credit | No ML-only clause found. Its terms list crypto mining, DoS and P2P as prohibited purposes. **Re-check at sign-up.** | Pilots, motion tests and some finals. L40S (48 GB) at ≈$1.95/h ≈ 15 h/month ≈ 40–45 laptop-hours. |
| Lightning AI (free plan) | ≈50 GPU h, cut in Nov 2026; exact terms unclear | Not verified; **check at sign-up** | Optional extra throughput (interruptible, 4 h restarts) |
| RunPod / Vast.ai | paid: RTX 4090 ≈ $0.20–0.44/h, 5090 ≈ $0.40–0.80/h | yes (general compute) | **Route B final burst.** A 4090 ≈ 3× the laptop with 24 GB VRAM, so no OOM compromises. Prefer RunPod Secure Cloud or verified hosts. |
| Kaggle | — | **No** (AUP: "activity unrelated to ML data science") | not used |
| Colab free | T4, interactive only | runtime ends when interaction stops; multi-account banned | rejected (too little and too fragile) |
| SheepIt (free farm) | yes | yes, but frames are visible to volunteers; 2 GB projects; ~20 min per frame on the reference machine forces tiling of 4K frames (denoise seams risk) | rejected for masters |
| GCP / Azure / AWS trials | credits | GPUs blocked or unclear on trials; card required | rejected |
| Paperspace free (M4000) | yes | — | rejected (too slow) |

### 10.2 Budget (laptop-hours; replaced by G3 data)
**Measured** (laptop 4070, Blender 5.2.5, 4K): ch02 full scene 760 s; ch02 tight macro 291 s; ch07 label 171 s; ch01 eye 720p/96 spp 109 s (≈22 min at 4K).

| Item | Laptop-h |
|---|---|
| Lookdev stills + crops | 25 |
| Motion tests | 25 |
| Pilot | 35 |
| Finals (2,016 frames; target average ≤ 6.5 min/frame after §10.4 savings) | 220 |
| Retries (15%) | 35 |
| **Total** | **≈ 340** |

| Route | Calendar | Cost |
|---|---|---|
| A (free only, ≈115–125 laptop-h/month) | ≈ 3 months | $0 |
| **B (recommended):** local + Modal for gates (≈4 weeks), then finals on one or two 4090 pods (≈75–85 h) | ≈ 6 weeks total | ≈ US$40–70 |
| C (local only) | ≈ 6 months | $0 |

### 10.3 Runner (provider-neutral, resumable) [§06]
- `cinema/scripts/render_worker.py`:
  - Inputs: `--shot --frames --device OPTIX|CUDA --preset --out --budget-min --resume`.
  - Renders with persistent data; writes linear EXR (half, DWAA) plus a JSON sidecar per frame (time, device, samples, peak VRAM, sha256); writes atomically.
  - Skips verified frames and stops cleanly at its time budget.
  - Prints one JSON line per frame.
- `verify_frames.py` (count, dims, NaN/black/firefly scan, checksums) and `make_contact_sheets.py`.
- **Bundles:** a per-shot `.blend` with relative CC0 textures. No logo, app code or secrets.
- **Modal:** `cinema/cloud/modal_app.py`.
  - Image: debian-slim, Python 3.13, `bpy==5.2.5`, the same build as local.
  - A Volume holds bundles and frames; `render_chunk()` runs on L40S.
  - A cost estimate is printed before any run, and nothing runs without `--confirm`.
- **RunPod/Vast:** the same container image, run over SSH in tmux; `rsync` frames back; verify; then destroy the pod.
- **Local:** the same worker with `--budget-min`, which appends to a GPU-usage log that enforces the 2 h/day cap.

### 10.4 Saving GPU hours with zero quality loss
**Tier 1: identical pixels (always on)**
1. **Gates before frames** (animatic in the page → stills → motion tests → pilot). Re-rendering is the biggest waste, typically 2–3× of naive production.
2. **Persistent data** in one process per chunk: no re-sync, BVH or texture upload per frame.
3. **Resumable, verified chunks.** Nothing is rendered twice; only missing or corrupt frames are re-rendered.
4. **Static-camera layer split** for locked holds. The static background is rendered once at full quality; the moving foreground per frame with holdout and shadow catcher. FLIP-verified on test frames.
5. **Region (border) renders** where only part of a locked frame changes (drop, label dust), composited onto a clean plate.
6. **Per-shot culling.** Frustum plus margin and unseen geometry removed. Same pixels, less VRAM and BVH.
7. **Measured device choice** per shot (OptiX vs CUDA) and OIDN on the GPU.
8. **Caches baked once** (GN, splash). Procedural shading is baked to textures where texel density ≥ pixel density.
9. **Look in post.** Grade, bloom and vignette are applied from EXR, so colour never forces a re-render. Rain is a separate layer.
10. **Faster hardware per dollar** (4090 ≈ 3× the laptop): fewer hours, the same image, more VRAM.

**Tier 2: invisible by measurement** (adopted only if FLIP + 100% crop + temporal check pass vs a 4× reference)
- Adaptive threshold and min/max samples per shot.
- Bounce limits, indirect clamp, filter-glossy and caustics settings.
- Texture size limits by projected texel need.
- LOD distances.
- OIDN prefilter and quality mode.
- Volume step size.

**Tier 3: rejected** (visible loss or not native 4K)
- Rendering below 4K and upscaling (Real-ESRGAN).
- Frame interpolation (RIFE).
- Generative video.
- Removing DOF, motion blur or visible volumes.
- Very low spp with heavy denoise.

---

## 11. Tools, skills and repos (pin-to-pin)
| Area | Tool (version / licence) | Exactly how it is used | Decision |
|---|---|---|---|
| 3D | Blender 5.2.5 LTS `bpy` wheel (GPL) | All scene build and render, locally and on cloud workers (same wheel) | ADOPT |
| 3D | Cycles OptiX/CUDA + OIDN 2 GPU | Final renders; device chosen per shot | ADOPT |
| 3D | Geometry Nodes + simulation zones | Wind, scatter, LOD and culling, rain, dust | ADOPT |
| 3D | Mantaflow (built in) | One bounded splash cache | ADOPT |
| 3D | FLIP Fluids source (GPL addon / MIT engine; some royalty-free assets) | Only if the Mantaflow splash fails G2, and only with owner permission to build | OPTIONAL |
| 3D | Camera Shakify (code GPL-3; **shake data CC0**) | Vendor only the CC0 data into `cinema/lib/shake/` with attribution; apply via our own script (no add-on install) | ADOPT (data) |
| Assets | Poly Haven API (CC0): HDRI families (Kloofendal, Qwantani, Belfast), scans, textures | `fetch_assets.py`, md5/sha256-verified, logged in ASSET_MANIFEST | ADOPT |
| Assets | ambientCG (CC0) | Extra soil, gravel and wet materials if Poly Haven lacks them | OPTIONAL |
| QA | NVIDIA FLIP (`NVlabs/flip`; verify licence at install) | Sampling decisions and regression between versions | ADOPT |
| Post | OpenImageIO + OCIO (Blender's AgX config) | EXR → display once, stitching layers, contact sheets | ADOPT |
| Encode | FFmpeg 9.0.2 local (libsvtav1, libx265, libx264, libvmaf, xpsnr confirmed present) | Ladder encodes; our own `crf_search.py` (bisection on VMAF) instead of installing ab-av1 | ADOPT |
| Cloud | Modal CLI/SDK; RunPod/Vast CLI or web (route B) | §10.3 | ADOPT after owner sign-up |
| Web | Next 16.5, React 19.3, GSAP 3.15.1 + ScrollTrigger (+SplitText only if needed) + @gsap/react | Single scroll coordinator, overlays, matchMedia, reduced motion | ADOPT (existing) |
| Web | Mediabunny (MPL-2.0) + WebCodecs | Media engine challenger B (worker, LRU frames, close VideoFrames) | OPTIONAL (benchmark) |
| Web | Lenis, R3F/three in the Overview | Remove from the Overview (keep deps only if other pages import them) | REMOVE |
| Test | Playwright 1.65 + axe-core; `scripts/trace-overview.mjs` | e2e, a11y, seek and frame traces | ADOPT |
| Test | Chrome DevTools MCP (official, Apache-2.0) | Performance traces with insight summaries; install only with owner OK | OPTIONAL |
| Skills | `ui-ux-pro-max` → `frontend-design` → `design-taste-frontend` → `impeccable` | OV-01: hierarchy research, 3 compositions per hero/product beat, anti-slop pass, critique; choose one | ADOPT |
| Skills | `dataviz` | ch06 range plot, ch09 observed-vs-forecast band, ch10 waterfall (forms, colour, a11y) | ADOPT |
| Skills | `gsap-scrolltrigger`, `gsap-timeline`, `gsap-react`, `gsap-performance`, `animation-performance`, `react-best-practices` | OV-03 media engine and coordinator | ADOPT |
| Skills | `animate`, `emil-design-eng`, `make-interfaces-feel-better`, `design-engineer` | OV-05 overlay reveals, controls, micro-interactions (UI only, never the film) | ADOPT |
| Skills | `a11y-review`, `web-design-guidelines`, `improve-animations` (UI audit), `impeccable` audit | OV-06 polish | ADOPT |
| Skills | `graphify-setup` | One-time offline map of `frontend/` to cut code-reading tokens | ADOPT |
| Rejected | Kaggle; SheepIt; ComfyUI/Wan/LTX for masters; Real-ESRGAN/RIFE; Blender MCPs; terrain/tree extensions; Flamenco (only needed with 3+ concurrent workers) | Reasons in §10.1 and RESEARCH.md | REJECT |

---

## 12. Schedule and milestones (shown for route B. **Route A was chosen**: M0–M4 are unchanged, and M5 runs ≈8–10 weeks shot by shot on local + Modal free credit)
| Milestone | Work | Gate | GPU |
|---|---|---|---|
| **M0** (days 1–3) | Owner decisions; cleanup (§14); world v0.3; SHOT_MANIFEST v0.2 re-block + tests; English label | tests green | none |
| **M1** (days 3–7) | Clay animatic, 2,016 frames at 960×540, with camera metadata export; **scroll prototype in the real page using the animatic** (OV-03 early); copy in place | G0 | local ~2 h |
| **M2** (week 2–3) | New assets (tomato ×3 stages, palmyra, bookend set, shed east opening, road crates); 11 hero stills at 4K + crops; owner realism sign-off | G1 | local 2 h/day + Modal |
| **M3** (week 3–4) | Motion tests: wind, rain, drop, splash, runoff, crane, walk, shafts, adaptation, loop holds; G3 cost on L40S and 4090 | G2, G3 | Modal + local |
| **M4** (week 4) | Pilot f160–420 at 4K; media engine A/B; review | G4 | Modal or 4090 |
| **M5** (week 5) | Final frames shot by shot, verified, archived | G5 | 4090 burst (2 pods ≈ 2–4 days) |
| **M6** (week 5–6) | Grade, assemble, encode ladder; OV-05 integration; OV-06 polish; OV-07 QA | G6, G7 | CPU |

---

## 13. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Mid and far landscape still reads as CG | Low vantage; weather and backlight hide distance; photographed skies; palm silhouettes; cloud shadows; G1 owner sign-off on ch01/04/11 **before** any motion |
| Tomato and palm assets look procedural | Specimen turntables at 4K first; reference photos; leaf shader from v10 |
| Drop pinch-off or splash looks fake | G2 tests early; authored fallback; FLIP Fluids only with permission |
| 8 GB VRAM OOM locally | Crops locally; full frames on 24–48 GB cloud GPUs; culling |
| Cost overrun | G3 projections; per-shot budget caps; stop and re-plan; never silent quality cuts |
| Temporal flicker | Temporal checks at G2/G4; higher min samples where needed; fixed seeds per layer |
| 4K scrub jank | Per-chapter segments, GOP 12, engine A/B, quality tiers, honest limits [§11] |
| Provider terms change | Re-check ToS at sign-up and before each burst; logged in DECISIONS |
| Scope creep | Egrets, sound and palms near camera are first to cut |
| Context and token cost | §15 rules; `/compact` at each milestone |

---

## 14. Previous work: keep, rework, remove (cutting waste is approved by the owner)
**Committed** on `feat/kairos-frontend`:

| Commit | Contents |
|---|---|
| `2569bba` FE-00–02 | Foundation, shell, Today, More, onboarding |
| `29d50d2` FE-03 | Farm, maps, money, markets, inputs, `lib/data` adapter |
| `78795fc` FE-04 | Scenarios, group buying, knowledge, Ask, schemes, actions |
| `5459b6d` FE-05 | Overview (**rejected**), Features, About |
| `b2471df` OV-00 | Baseline, decisions, tools lock, protected-routes test, trace script |

**Uncommitted** (OV-01/02):
- docs in `docs/frontend/overview/`
- `frontend/asset-pipeline/cinema/**`
- `frontend/tests/unit/shot-manifest.test.ts`

| Item | Decision |
|---|---|
| Workspace routes, `lib/data`, fixtures, PublicHeader, logo, StoryFooter, FeatureIndex, Features/About, tests, `trace-overview.mjs` | **KEEP** (protected, see BASELINE §6) |
| `cinema/lib/kw_blend.py`, `kw_scans.py`, `kw_veg.py` (+ v10 leaf shader), `scripts/build_macro_leaf.py`, `build_shed_set.py`, label pipeline, `fetch_assets.py`, `render_still.py`, `specimen.py`, `make_storyboard.mjs` | **KEEP** |
| `build_world.py` | **REWORK**: keep the heightfield, plots, channel, road and water; finals drop the procedural sky, cloud plane and rain shaft; add the far-field shading of §6.2 |
| `build_vegetation.py` | **REWORK** into per-shot culling and LOD |
| `build_opening_eye.py` | **REWORK** into `build_bookend.py` (Pose B) |
| `config/world.json` | **REWORK** to v0.3 (§2.4, wind SW) |
| `SHOT_MANIFEST.json`, `STORYBOARD.md`, `STORY_BIBLE.md`, `DIRECTION.md` | **REWORK** or supersede from this plan |
| `cinema/kaggle/` (env_smoke) | **DONE 2026-12-08** (removed) |
| FE-05 overview code: `components/story/{StoryWorld,Plate,assets.generated,worldState,useStoryTier}.ts(x)`, the Lenis and R3F use in the Overview, `public/story/*` (15 MB), the rejected parts of `Chapters.tsx` | **REMOVE at OV-05** (D-OV-008 keeps FE-05 live until the new Overview replaces it) |
| `asset-pipeline/{blender,story}` (FE-05 scripts) | **DONE 2026-12-08** (no runtime imports; still in git history) |
| `artifacts/frontend/renders/` (FE-05 masters, 271 MB), old lookdev versions | **DONE 2026-12-08** (Recycle Bin, D-OV-018). Keep `ch02_branch_v10_4k.png`, `ch02_macro_v2_4k.png`, `ch07_label_v3_4k.png` and `ch01_eye_v1.png` as references. |
| `~/kairos-tools` ComfyUI + SDXL, Blender 5.3 portable | **DONE 2026-12-08** (Recycle Bin, D-OV-018) |

---

## 15. Token-saving operating rules (no effect on quality)
1. At session start read only `HANDOFF.md`, the relevant section of this plan and the last 5 DECISIONS. The brief is read only by section reference.
2. One CLI per stage (`ov.py build|render|verify|sheet|encode`). Each prints one JSON line; full logs go to `artifacts/`.
3. Review images as **one** labelled contact sheet (≤2048 px) of 100% crops, not many full frames.
4. Long renders run in the background and notify on completion. No polling loops.
5. Run `graphify-setup` once for `frontend/` and use it for code navigation.
6. Batch independent tool calls. No subagents except `web-fetch` for documentation.
7. Update HANDOFF, then `/compact`, at every milestone.
8. Optionally switch to a cheaper model for mechanical render babysitting, and back to the strongest model for lookdev, critique and copy.
