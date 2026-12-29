# KAIROS "One grain" (2026-12-23, owner request: new UI from scratch)

Built without reference to any earlier KAIROS design. Lives in `frontend/grain/` with its own root layout (`app/(grain)`).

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
| market, ledger, board, close | Selling day in a morning field, eighty grains, the questions beside the real app, ripe paddy at first light | | |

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
| `morning.py` | the field behind the price stalks, and the nearest row in front of them | `pack-morning.mjs` |
| `stamps.py` | plants, palms and ground for the farm on Today and My farm | `pack-stamps.mjs` |
| `scripts/board-shots.mjs` | photographs of the app pages for the question board | writes them itself |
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

## Changes of 27 December 2026
The owner asked for 3D where it is worth it, scroll parallax, cinematic light, no look of AI, and a check of order and colour.
- **Selling day.** The stalks stand in a rendered field at morning. The land behind is out of focus and passes slower than the page, the nearest row passes faster (CSS view timelines, off with reduced motion). It fits one screen. A dot marks the chosen price.
- **Question board.** The real app page stands beside the questions and changes with the one being read. Run `scripts/board-shots.mjs` again when an app page changes its look.
- **Short windows.** The opening and closing headlines shrink with the height of the window, so words, button and price plate never cover each other. The leaf picture moves up or down so the phone is never cut off.
- **Tomato.** Nearly dry. Many steep drops mirrored the dark around the fruit and read as black specks. Keep a few, small and flat (`_final_crops.py`).
- **Features and About.** Labels above headings, codes, the stat row, the wiggly line and the counters are gone. About's ten steps keep their numbers, because they are an order. The land model has one low sun, real cast shadows and banks of earth (`components/story/v2/DeltaTerrain.tsx`). The hill terraces, which are not in Andhra Pradesh, gave way to our own paddy pictures.
- **Wrong addresses.** `app/global-not-found.tsx` draws the 404 page; `/app` goes to `/app/today`. Do not use a catch-all route for the whole site (under `/app` there is one): the lint rule `no-html-link-for-pages` then fails across the site.
- The local Git tag `polish-start-2026-12-27` marks the state before this work.

## Changes of 28 December 2026: fast, and always a finished picture
The owner asked for speed, for butter-smooth scrolling and page changes, and that a scroll never ends half-way through a change or in a blur.
- **Clear stops.** Each scene names its finished moments in `data-rest` (parts of its own scroll). One turn of the wheel sends the page to the next one as a single movement whose speed never jumps (`lib/rest.ts`, the rule in `lib/resting.ts`). A finger or the keys do the same. The question board is `data-free`: it is read at any speed. When a scene's timing changes, look at its stops again.
- **The graphics chip.** The owner's Chrome runs on the laptop's built-in Intel chip. `lib/gl.ts` recognises such chips and every 3D scene starts with fewer grains, samples and pixels while it moves; a resting picture gets them all. Never resize a canvas during a scroll, and send textures to the chip in `Lens.warm`.
- **Films.** Moving frames are 1280 wide, resting ones 1920, and a canvas never holds more pixels than its picture (`filmRatio`).
- **Letters.** One 48 KB file with the rupee sign beside it (`asset-pipeline/font.py`) instead of 176 KB. Run it again if a new letter, width or weight is needed.
- **Pictures named in CSS** wait for `data-near` (`useNear`), because they have no lazy loading of their own.
- **Words.** The public pages load `lib/i18n/site.ts`, not the words of the whole app.
- The front menu holds only The delta, Features and About, by the owner's wish.
- **Weight (29 December).** Features and About read movement and text size from the browser (`components/layout/Prefs.tsx`), not from the farm's store, and Features fetches its 3D engine after its words. The names on the land model are ordinary words placed by the scene: drei's `Html` threw an error each time the page was left.
- **Found and shared (29 December).** `lib/site.ts` holds the address, the sharing picture (`public/brand/share.jpg`) and `open()`, which lets search engines list a page. Only the front page, Features, About and Privacy use it.

## Changes of 29 December 2026: smoother still
The owner asked for no lag, no sticky scroll and no rough change anywhere. The rules of the scroll are plain functions in `lib/resting.ts` with tests; `lib/rest.ts` only listens and moves.
- **No creeping in.** The glide tightens on its way (`glide`), so it arrives in about 0.7 to 1.3 seconds. The old one spent its last half second on a few pixels, which felt sticky.
- **Every push counts.** `pushes` tells a new push from the run-out of the last one. A push once three quarters of the way are done leads one moment further, a push the other way turns round at once. Never bring back a rule that swallows the wheel until the page has arrived.
- **Far places** (The delta in the menu, Home, End) go through the haze instead of winding through every scene.
- **One clock.** Movement reads `frameTime()`, never `performance.now()` or a share per frame: this laptop shows 240 pictures a second, others 60. Use `settle(ms, slow)` to ease.
- **The graphics chip is never given more than it can do.** `turnstile` lets a 3D scene draw only when its last picture is finished; an empty canvas is hidden; a grain in motion on a small chip wears a lighter mesh; a resting picture is refined in short steps.
- **Nothing is measured while the page moves.** Places of words are asked once and again only when the size changes.
- **First sight.** Scenes draw one unseen picture while the page rests, so shaders are ready before the scroll arrives.

## Phones, 29 December 2026 (evening)
The owner found the overview lagging now and then on a phone, and on a computer until the page had been loaded two or three times.
- **The browser moves the page, not the script.** On a touch screen each scene sets its finished moments down as places to rest on (`Stops` in `ui.tsx`, `.g-stop` in `base.css`), and the browser's own scroll snapping carries a throw to the next one. That movement goes on while the page is busy. A script that moves the page stands still with every hitch: do not bring it back for touch. `carry` in `lib/rest.ts` takes away the stops a slow pull has passed, or the page would spring back.
- **A new scene needs both** `data-rest` and `<Stops>`, from one constant. A section without stops is read freely.
- **One measure of the screen.** A phone has several heights (`svh`, `vh`, `innerHeight`), and the address bar changes them. Scenes measure with their pin (`pinOf`, `screens` in `lib/stage.ts`), or they rest beside their finished picture.
- **Nothing heavy on the page itself.** Pictures for textures, pixel values and the ledger's take (a second and more on a phone) are made in workers.
- **Films come one after another.** The first film of the page waits for nobody; another waits until the one before it is here or until it is looked at. The worker decodes ahead in the direction of the scroll. Out of sight, a film keeps one picture decoded.
- **A scene may break, the story may not.** Each scene has its own `catchError` in `Overview.tsx`. A phone that takes the graphics away is asked again, three times at most. Frames are fetched up to three times.
- `.github/workflows/site.yml` checks types, lint, unit tests, the build and the front pages in a browser on every push. It reports; it does not stop Vercel.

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
