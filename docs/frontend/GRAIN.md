# KAIROS "One grain" (2026-12-23, owner request: new UI from scratch)

Built without reference to any earlier KAIROS design. Lives in `frontend/grain/` with its own root layout (`app/(grain)`).
The previous site sits untouched in `app/(current)`.

## Idea
The overview asks what a farmer really asks of a crop: **what is it worth?** Three crops, each with its own question, its own
ground and its own light, then the page shows how KAIROS answers. It ends on ripe paddy at first light: the right moment, which is what
the name means.

## The story, scene by scene (owner's review of 2026-12-23 applied)
| Scene | What happens | Scroll (screens) | Joined to the next by |
|---|---|---|---|
| film | One grain of paddy lands on a dark blue sheet; the lens pulls back through falling grain to a heap still being poured | 1.6 | grain thrown at the lens |
| crops: tomato | Clean skin, the whole fruit on a harvest of tomatoes sinking into dark red, then up and into its green star. Real 2023 prices: ₹168 and ₹3 a kg | 1.6 | the green of the sepal |
| crops: chilli | Out of that green, along the fruit on a banana leaf; it reddens from the shoulder down | 1.6 | haze blown in from the left |
| winnow | Hearsay blows away, facts with a source stay | 2.5 | its sky opens straight on the clouds |
| delta | Real Sentinel-2 flight; point at any field | 2.4 | the mist closes |
| leaf | Out of the mist onto the crop; a phone over it reads one healthy and one sick leaf, then follows the hand | 2.6 | plain scroll |
| market, ledger, board, close | Selling day, eighty grains, the questions, ripe paddy at first light | | |

The three crops get the same screen time on purpose; the clock is `grain/sections/crops/story.ts`. The season plant was replaced
by the leaf at the owner's request. No scene may rest on an empty sky.

Looks: every rendered scene is one low warm key light from the upper left, a thin cool rim from the right, almost no sky.
The owner called the first fruit "AI made": it was wet all over, with fuzzy grey sepals and bumpy skin. Checked against real photographs,
a perfect fruit is satin, almost dry (a few drops under 2 mm), its sepals thin, bright green and curling; a chilli is smooth and taut with
one long clean highlight. Keep it so. Reds stay deep: light them low, or the view transform turns them pink. Rice blast is a spindle: ash grey centre, brown rim, yellow halo.
What the phone reads is not guessed from colour: `look-*.png` is rendered from the lesion pattern itself (`tests/unit/grain-look.test.ts`).

## Making the pictures (`frontend/asset-pipeline/grain`; raw renders in `~/kairos-tools/grain-renders`)
| Script | Makes | Packed by |
|---|---|---|
| `pour.py` | paddy film, 17 landing frames `i7-i23` + 64 | `pack-pour.mjs pour` |
| `crops.py tomato\|chilli` | the two crop films | `pack-crops.mjs` |
| `dawn.py` | the closing shot, 24 frames | `pack-pour.mjs dawn` |
| `canopy.py` (`--mask`) | the fall to the crop, the plate, the reading map | `pack-pour.mjs leaf`, sharp, `pack-look.mjs` |
| `phone.py` | the phone's body, screen cut out | sharp |
| `tarp.py` | the ledger's sheet, the winnowing heap | `pack-plates.mjs` |
| `stalk.py` | the price field | `stalk_web.mjs` |
Upright screens (`UPRIGHT` in `grain/lib/stage.ts`) use the portrait renders, all others the landscape ones.

## What the study of 12 award sites taught (frames captured and measured, 2026-12-23)
- One object is held while the world around it changes (Oryzo). One light and one hue per scene (Igloo, Montfort).
- Scenes join through a material or weather, never a cut to black: bark, fog, cloud. Ours: **grain** and **haze**.
- One claim per screen; the picture stops moving while people read (Apple). Story screens here: 40 words at most.
- Endings return to the opening image (Igloo).
- What dates or cheapens a site: glowing node networks, dark green gradients, exploded products on black, glass panels,
  card grids, stat strips, numbered steps, small capitals above every heading, fade-in on everything.

## System
| Token | Value | Use |
|---|---|---|
| `--tarp` | `#1558b0` | the drying sheet by day: primary button, links; the rendered sheets are the same blue at evening |
| `--tarp-deep` | `#0b356f` | text and hovers on haze, pressed |
| `--haze` | `#dfe8ec` | morning haze: the joint between scenes, light ground |
| `--sheet` | `#ffffff` | reading ground |
| `--ink` | `#0c1a26` | text |
| `--ink-2` | `#465663` | second text (AA on sheet and haze) |
| `--line` | `rgb(12 26 38 / .16)` | hairlines |
| `--paddy` | `#d99a2b` | grain marks only, never a button or a heading |
| `--leaf` | `#1d6b34` | money kept, healthy crop (the logo's green) |
| `--clay` | `#b4431f` | loss, warning |

Type: Archivo (OFL), one family, using its width axis: display 112 % wide at weight 560, tracking -0.035em; text 100 %.
Figures tabular. No serif, no mono, no all-capitals. Sizes: display clamp(2.75rem, 6.6vw, 7rem), title clamp(2rem, 4vw, 4rem),
lead clamp(1.125rem, 1.35vw, 1.375rem), body 1.0625rem.
Shape: 3 px corners on controls (a cut sheet, not a pill). No cards, no shadows on containers, no glass, no gradients, no glow.
Grid: 12 columns, `--edge` page margin on both sides, nothing centred by default.

## Rules every scene keeps
1. Only true things. Figures come from `grain/lib/facts.ts` with a status: Live, Sample, Estimate or Not recorded.
2. Copy is plain, says one thing, and has no caption under a picture.
3. Motion is driven by scroll through `useStage`; pins are CSS `position: sticky`, never ScrollTrigger pins. Native scroll direction.
4. Only `transform` and `opacity` animate in the DOM. Canvases stop rendering when off screen.
5. Reduced motion: the scene shows its finished state as an ordinary section. Nothing is hidden.
6. Phones get their own framing (390 x 844), not a scaled desktop. Pixel ratio capped at 1.5 (phones 2 for DOM, 1.5 canvas).
7. Text on a moving picture keeps AA contrast because the picture is composed for it, not because of a dark overlay.

## Speed (measured 2026-12-23 in Chrome and Edge windows, Intel UHD, fresh profiles)
Median frame 4 ms, 99 % under 38 ms, longest about 160 ms on a first visit. The headless test browser shows single stalls of 1-6 s near the leaf
that real browsers do not have: judge speed in a visible window. Heavy start-up runs through `grain/lib/prepare.ts` while the reader rests;
WebGL contexts are opened with `grain/lib/gl.ts`; large pictures are decoded in `frames.worker.ts`.

## Restore point `grain-v2` (2026-12-23, night)
The three crops, poured paddy, the leaf under the phone, the dawn ending. Return to it like `grain-v1` below, with that name instead.

## Restore point `grain-v1` (2026-12-23 evening)
The owner asked for this state to be kept before further changes. To return to it: `git restore --source=grain-v1 --staged --worktree -- frontend docs/frontend/GRAIN.md` on `feat/kairos-grain`, then commit. The branch `grain-v1-backup` points at the same commit. Never move or delete either one.

| Scene | State at `grain-v1` |
|---|---|
| film | Done, desktop 9.8 MB and phone 5.3 MB, true grain counts for each |
| winnow | Done; joined to the film; the rumour about rain follows the live forecast. Known: the status line of the third fact is half hidden by the heap |
| delta | Done. Touch and real phones not tested |
| season | Layout done, still on preview frames; the final 96 frames were rendering to `~/kairos-tools/grain-renders/plant` (then `plant_web.mjs`) |
| market | Done with rendered stalks |
| ledger, board | Done |
| close | Needs `evening-wide.webp` and `evening-tall.webp` (tests in `grain-renders/eve`, then `pack-plates.mjs`) |

axe: no violations in any scene, with and without motion. Not done: the whole page end to end, e2e tests that expect the old home page, production build.

Gotchas: `python` is a broken stub that hangs, use the bpy Python with `</dev/null`; dev server `node node_modules/next/dist/bin/next dev --port 3500`; batches in `yard.py` share fixed grain identities, keep it that way.
