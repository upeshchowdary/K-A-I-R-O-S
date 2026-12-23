# KAIROS "One grain" (2026-12-23, owner request: new UI from scratch)

Built without reference to any earlier KAIROS design. Lives in `frontend/grain/` with its own root layout (`app/(grain)`).
The previous site sits untouched in `app/(current)`.

## Idea
The overview asks one question a farmer really asks: **what is one grain of paddy worth?** The page is one continuous
move: a single grain on a blue drying tarpaulin, the heap, advice winnowed from facts, the real delta from satellite, one
plant's season, the day of sale, and what was kept. It ends back on the grain.

Why it can only be this product: the palette, the materials and every number come from a paddy drying yard in the delta.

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
| `--tarp` | `#1558b0` | the drying sheet: brand ground, primary button on light |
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

Gotchas: `python` is a broken stub that hangs, use the bpy Python with `</dev/null`; dev server `node node_modules/next/dist/bin/next dev --port 3400`; batches in `yard.py` share fixed grain identities, keep it that way.
