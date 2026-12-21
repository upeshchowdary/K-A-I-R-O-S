# KAIROS design: "Daylight" (2026-12-17, owner request)

Replaces "Dye and Water" (`WORKSPACE_DESIGN.md`) and "The Almanac" (`REDESIGN.md`) for every page. Branch `feat/kairos-white`, worktree `.worktrees/white`, served on port 3300.

## Owner brief
Pure white background. Few colours, never a rainbow; colour is allowed where it improves the design. One button shape. Effects where they earn their place. It must read as a top-ranked, professional, premium site, never as a template or as AI-made.

## System
- **Ground and structure.** White `#ffffff`, ink `#0b0c0b`, stone greys (tints of ink only).
- **Brand.** Paddy `#0d7a42`: selection, focus, crop, "good", money kept. Forest `#08341f` is the one deep panel a page may have (home close, features evidence, About "what it is not", workspace `.focal`).
- **Meaning colours.** Use only for their meaning, never as decoration:
  - water `#1f6fb2`: rain, irrigation, info;
  - amber `#c7820a`: attention, warnings, planned;
  - kumkum `#d4381b`: alerts, losses, money out.
- **Type.** Host Grotesk (OFL), one family. Display at 560 weight with tight tracking. Figures are tabular. There are no serifs and no mono capitals.
- **Shape.** Every control is a pill: buttons, chips, segmented tabs, header links. Containers have one soft corner (18 or 22 px). Photographs sit square inside their container.
- **Depth.** Hairlines before shadows. A shadow appears only on things that float: dialogs, the assistant button, the map controls.

## Files
| Part | File |
|---|---|
| Tokens | `frontend/styles/tokens.css` (contrast: `scripts/contrast.mjs`) |
| Shared controls, workspace shell and pages | `frontend/styles/daylight.css` (loaded after `controls.css` / `shell.css`) |
| Public pages, film intro | `frontend/styles/v2.css`, `components/depth-engine/story-preview.module.css` |
| Home intro | `components/story/HomeIntro.tsx` |
| White plaster relief (features) | `components/story/v2/DeltaTerrain.tsx` and `DeltaStage.tsx`. Baked sky visibility comes from `scripts/build-relief-ao.mjs` → `public/story/v2/delta-ao.webp` |
| DEM contours (home close) | `scripts/build-contours.mjs` → `components/story/v2/contours.generated.ts` |

## Signature moments
1. **Home.** A white first screen with a live Vijayawada reading. The film waits below as a framed window and opens to full bleed as you scroll (`--open` on the stage, set by ScrollTrigger). The page closes on a forest panel whose contour lines are drawn from the real DEM.
2. **Features.** The Krishna delta is cut as a white plaster block. It has walls, a contact shadow and baked occlusion. Four pinned steps follow:
   - the bare relief, with contours on the hills;
   - the Sentinel-2 pass of 10 Dec 2026 laid on by a sweep with a green scan line;
   - the same pass read as NDVI in brand green;
   - the place labels.
3. **Workspace.**
   - A sliding green-tinted pill marks the current section.
   - Page changes are instant (about 80–160 ms, measured), with one short rise-in.
   - Money's river shows costs leaving in one warm family while what is kept runs on in green.
   - Skeletons stand in where live data is loading.

## Pass 3 (2026-12-17)
- **Home.** Shorter intro (the film window fills the lower half of the first screen). "Inside the demo" shows the Money and Today screens over the terraces photo; they settle on scroll. The season list shows a cursor-following preview of each workspace screen. The footer wordmark is cut from the Sentinel-2 pass. Product shots come from `scripts/capture-product.mjs` (sample data only, never the live map).
- **Workspace.**
  - Page headers are app-scale (title about 30–42 px). The marketing-size title stays on the public pages.
  - Tabs have a sliding white pill.
  - Cash flow is a step chart on a true time axis: green above zero, red below, with in/out markers.
  - Plan ranges are drawn in brand green; blocked plans in stone.
  - The farm plan and field map share one survey style: flat crop tones with planting rows, the canal in water blue, white label tags.
  - Markets explains a slow or failed live report and offers the sample mandi.
  - Settings uses two columns.
- **Film.**
  - Later chapters wait for a pause in scrolling before their GPU uploads, one texture at a time.
  - Past the DPR floor, the pipeline lightens: fewer DoF samples and rain streaks, one sky sample.
  - Slow frames fell from 12.9% to 8.6% (three A/B rounds on this laptop). The opening sky shot is still the heaviest moment on integrated GPUs.

## Workspace redesign (2026-12-17/18)
- **Today.**
  - The live weather card sits in a computed sky (`lib/sky.ts`): the sun's elevation at the reading's time and place sets the colour, and rain greys it. Streaks fall only while rain is measured.
  - Every sky stop keeps white text at AA, enforced by `tests/unit/sky.test.ts`. This is the one sanctioned gradient, because it carries data.
  - A next-12-hours strip shows temperature as a line and rain chance as bars.
  - The money and market cards carry `TrendSpark` lines: the season margin path, and 14 days of price followed by the forecast band.
- **Tasks.** Grouped by due day. A round check draws its tick and the row slides out (motion `AnimatePresence`).
- **Actions.** A two-pane inbox with a preview of the exact terms and the status trail.
- **System.** A status-page layout.
- **Inputs.** A coverage bar per product: on hand (green), committed (water), still needed (amber).
- **Ask.** A centred suggestion grid and a composer with a focus ring.
- **Shared.**
  - Filter groups use `PillGroup`, a sliding white pill like Tabs.
  - `RouteProgress` shows a thin green line when a page change takes more than 150 ms.
- **Imagery.** No rendered or generated images inside the workspace: real data and real photos only, by choice.
- **Ground (2026-12-18, `components/ws/WsGround.tsx`).** A 640 px band behind the top of every workspace page (hidden on Maps). Each layer has a source:
  - Sky: tinted by the sun's altitude at the farm right now: night blue-grey, blue hour, warm at sunrise and sunset, pale blue by day. A soft light sits at the sun's azimuth (east left, west right). Re-checked every 5 minutes.
  - Land: contours of the real Krishna delta (Copernicus DEM, `public/story/v2/delta-height.png`). Each section shows its own part of the delta, with levels at even quantiles and every fifth line heavier, like a survey sheet. Strokes are 5–11 % ink, masked to fade before the content. With full motion they drift at a third of the scroll speed.
  - Grain: a 7 % print texture, masked to the band.
  - The header is clear glass over the sky at the top of the page and turns frosted white once you scroll.

## Rules
- Never bring back: cream grounds, serif display, mono capitals, dye-per-section colour, slanted parcels, cloth textures, or a blocking page-change animation.
- No glow, particles, neon or decorative gradients. Decoration needs a source, for example contours from the DEM.
- Entrance motion rises but never starts part-faded (text below the fold must keep full contrast).
- Every effect has a Reduced and an Off state. Pinned scenes become plain stacked sections without full motion.

## Measured (production build, headed Chromium, this laptop, 2026-12-17)
| Page | Slow frames before → after | Worst pause before → after | Other |
|---|---|---|---|
| `/` | 16.2% → 9.6% | 221 → 117 ms | LCP 1.65 → 1.12 s |
| `/features` | 5.7% → 0.6% | 96 → 25 ms | |
| `/app/today` | | | CLS 0.095 → 0 |
| Workspace page change | | | about 1,000 → 80–160 ms |

axe found no serious or critical issues after the grey text tones were darkened. Remaining work on the film is render cost (DOF and rain on integrated GPUs).

## Today, deep pass (2026-12-18)
Benchmarked against Apple Weather, Mercury, Stripe, Linear, Things and Arc (see DAYLIGHT_EVAL.md, round 7). Checked with the installed taste and impeccable skills (craft floor, animate).
- **Masthead.** Greeting and date on one baseline (no label above the heading), then a one-line brief of three chips: open tasks (amber when one is high priority), the next 12 hours from the live reading (water when rain is likely), and the market's direction over the last 14 reports (paddy up, kumkum down). Each chip opens its page.
- **Hero.** A crop-stage track (nursery → harvest, "Tillering, day 34") on the photograph. The photograph drifts slower than the scroll (CSS scroll-driven, compositor only, full motion only).
- **Sky card.** The sun's path today: sunrise to sunset as an arc, travelled part solid, the sun at the reading's time (`sunTimes` in `lib/sky.ts`). **Focal moment:** on arrival the sun travels its path from sunrise to now, once (1.5 s, full motion only).
- **Cards.** Trends can be scrubbed (pointer, touch drag, arrow keys, Home/End, Escape): the headline rolls to the value at that date and the caption names the date; a negative margin turns kumkum. Money adds a receipts meter (one segment per entry) and money in/out; Market adds the 7-day forecast range as one bar with the last price and the bid marked; Field adds NDVI on its 0–1 scale (the gradient is the scale's legend) and the field's NDVI over its passes.
- **Coming up.** A rail of the next days (Things-like), relative to the sample date ("In 2 days"); the sample-data note moved to the page foot.
- **Arrival.** Cards below the fold rise 28 px as they enter (never faded), and their charts and bars wipe in. Hover: the hovered element stays put and its surface moves.
- **Ground (all workspace pages).** The DEM relief is now lit by the sun where it stands at the farm: a soft hill-shade plus Tanaka illuminated contours (light on slopes facing the sun, ink on those turned away). The light swings east to west through the day and fades to a faint relief at night; redrawn every 5 minutes.
- **Fix.** Trend lines stopped short of their end dot (`pathLength` dashes with `non-scaling-stroke`); the line now draws whole and the chart wipes in with a clip.
- **Ground, round 8 (owner: "a little more visible, with some little motion").** Contours and hill-shade about 1.5× stronger, softer fade, a slightly deeper day sky. Motion (full motion only, transform-only): the relief pans 28 px over 56 s; it shifts up to 16 px against the mouse pointer (depth); every 12 s a warm band of sunlight runs along the sun-facing ridges, away from the sun's side (masked by a lines-only canvas drawn with the contours; off at night).
- **Ground, round 9 (owner: the background showed only at the top).** The ground is now a fixed layer behind the whole page (100lvh): the relief stays visible behind the cards while scrolling, rising slightly (4 % of the scroll) like a far layer. The sky keeps a faint tint to the bottom (the white lines of the lit relief need a ground to show on); cards stay pure white and read as paper on it.
- **Smooth scrolling, round 10 (owner: scrolling felt sticky and laggy).** Measured with wheel scrolling on /app/today (Intel UHD, 1440×900 at 1.5×, `frontend/scripts/.fps.tmp.mjs`, untracked): slow frames 2.8 % with a 567 ms stall → about 1 % with no stall over 70–130 ms, the same as with the ground switched off (the rest is noise; the laptop was short of memory). Causes and fixes: the glint moved a band under a full-screen CSS mask (now a window and its lines move in opposite directions: two compositor transforms); a live two-gradient mask over the ground (the fade is now baked into the canvas); a blend mode on the grain (plain opacity); the scroll rise ran in JavaScript (now a CSS scroll timeline); the canvas is capped at 1.5× pixels; the glint and the pan pause while the page scrolls; the clip-path wipes on Today's charts and bars painted on the main thread mid-scroll (dropped; the receipts meter grows by transform, cards still rise).

## Money and Maps, deep pass (2026-12-18)
- **Money.** The three equal number cards became one statement card (Mercury: the balance first, its parts beside it). Left: the actual net margin, scrubbable along the season (pointer, touch or keys; kumkum when negative). Right: revenue − costs = net, one bar in the river's own colours with the kept part in green, and two record meters (cost categories recorded, receipts verified). The river sits on a white card, its basis switch is a sliding `PillGroup`, and pointing at a channel reads "Labour: ₹10,000, 12.5 % of revenue". Financing rows get kind tiles (money in, money out, pending subsidy).
- **Maps panel.** No label above the place name (it is screen-reader text now). The live reading sits in its own sky (the same sourced sky as Today, from the sun's height over the chosen spot at the reading's time). The spray rule became a 48-hour strip: night shaded, hours that pass the rule in light green, the first window in green (`sprayOkHours` in `lib/maps/agro.ts`, shared with `findSprayWindow`). The week uses the Weather page's shared-scale day ranges, with heat days listed under it.
- **Markets (live report).** The day's spread of the farm's crop (or the filtered crop) comes before the table: a dot histogram, one column per price band across the report's mandis, the median as a dashed line, lowest/median/highest under it. The table has one price format (Indian grouping, paise only when present); the modal leads, and min–max became a range track with the modal marked ("₹2,920" once when min equals max). Watching is a star toggle (amber when on). 30 rows at a time with "Show 30 more" (filters reset it).
- **Fix.** On phones /app/farm/weather scrolled sideways: the stacked `.wx-two` grid used a `1fr` track, so the model table's minimum width widened it (now `minmax(0, 1fr)`). The hidden header probe is also clipped to the viewport.
- **Maps fit and page change (owner: gaps, headings jumping, no background on Maps).** The old page used to fade over the new one for 160 ms, so the Today greeting showed over the map; now the old page is gone in 120 ms and the new one fades in after it. The shared page entrance rises 10 px without a fade, and the map never moves. The ground shows on Maps. The map and panel fill the screen exactly (14 px above and below, no page scroll; the 96 px bottom padding is for phones only), and the panel's last 36 px fade to show that it scrolls.
- **Golden light, owner 2026-12-18.** Ground 25 % stronger; the sunlight glint runs every 7 s at every hour (it used to rest at night). Fixed: a global `canvas { max-width: 100% }` squeezed the glint's lines canvas into its 511 px window, so the gold lines were compressed and misplaced (`.wg-lines { max-width: none }`).
- **Render build (`frontend/scripts/render-build.sh`).** Installs uv's managed Python 3.12 inside the checkout (clearing Render's `UV_*` presets) so /api/markets can run `scripts/market_report.py`, refreshes `public/regional/` with the CDSE keys from the service environment (the build continues if it fails), then builds the site.

## Round 11 (2026-12-18): smooth film online, phone shell

**Overview film, deployed.** The owner found the overview "sticky" online. A Chrome trace showed the browser's GPU
thread held for seconds: the scene worker read pixels back from GPU-held bitmaps, later chapters were forced to load
mid-scroll, and blur sat over the live canvas. Rules now: the worker decodes its grids and guides from file bytes on
its own CPU; later chapters load, upload and compile only while the reader is still (the poster stands in); the
film's frame-sized targets are released off screen; no `backdrop-filter` over any live canvas (film, map); `public/`
plates are cached a day. Measure with `scripts/.ovfps.tmp.mjs` / `.ovbisect.tmp.mjs` (untracked).

**Phones (< 768 px, header `data-mode="compact"`).** One solid header bar (no see-through text); the four section
tabs are a bar at the foot of the screen with the active tab marked on its top edge; More opens as a sheet above it;
the Ask button and the page end clear the bar. Markets reports become two-line rows; financing rows keep their text
full width; the 48 h chart scrolls at true size; map credits start folded; the ground's contour window stays inside
the heightmap on tall screens (it used to streak).

## Maps rebuilt as "Atlas" (2026-12-21, owner: "cheap UI, the map inside does not work, 3D wrong, make it a separate project")
- The Maps page is now its own module, `frontend/features/atlas/` (README there is canonical): one MapLibre style with Esri imagery and an OpenFreeMap vector map (views switch layer visibility, never `setStyle`), vector names that stay upright in 3D, Copernicus GLO-30 relief (Mapterhorn) with sky, fog, a globe and 3D buildings, idempotent per-overlay effects, and live location (watchPosition, filtered fixes, follow and compass modes, true-metre accuracy).
- Full-bleed map under the header; floating white pills; a camera rail with a compass that turns and tilts every frame; a pass strip that lists only passes suited to the layer; a bottom sheet on phones. `components/maps/LiveMap.tsx` was removed; the data panels are reused.
- Search: Photon suggestions while typing (Nominatim forbids autocomplete), Nominatim with AP preferred on Enter.
