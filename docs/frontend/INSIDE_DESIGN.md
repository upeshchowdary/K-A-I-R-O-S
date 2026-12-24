> Replaced by INSIDE.md on 2026-12-24. Kept for the placement research only.

# KAIROS inside pages: the design contract (2026-12-24)

Owner's words: built from scratch, no reference to the earlier inside pages; professional, premium, advanced; page transitions, backgrounds, 3D, motion, button effects, glass; never "vibe coded"; placement backed by research.
What each page must do is in `INSIDE_PAGES.md`. Why things sit where they sit is in `research-inside/` (E-numbers are rows in `placement-evidence.md`). `grain/app/today/` is the model page: read it before writing another.

## The idea: stage and sheet
- **Stage.** The top of a main page is a real picture *computed from the farm*: the field under this minute's sun, stalks as tall as today's prices, the season's money as a hundred grains. Never a stock picture, never decoration.
- **Sheet.** White paper under it. People read and work on paper: solid ground, hairlines, space. No cards, no boxes round things, no shadows on containers.
- **Glass** only for controls floating over a living picture (sky, map, camera) and the rail when it lies over a stage. Never on paper, never glass on glass. Recipe: `.glass` in `today.module.css`, with its dark version and both fallbacks.
- **The slip** (`Slip`) is the one raised object: a shop bill. It appears only when something will be saved or has been saved, and shows exact values.
- **The grain** marks where you are, where a figure came from, and counts money. It is never a bullet or an ornament.
- One idea per page that no other product has, tied to real data (listed below). Everything else is calm.

## Looks like AI: never do these
Rows of equal icon-label-number boxes; pills everywhere; rounded cards with soft shadows; gradients, glow, blobs, sparkles, neon; purple; dark green with lime; donuts, rings, gauges, scores out of 100; fade-up on scroll; counting up from zero; big greetings; emoji; small capitals or mono labels above headings; "Insights", "Overview", "Seamless", "Unlock"; centred everything; lucide icons (use `icons.tsx`); em dashes in text; three pricing cards with the middle one raised.

## Placement (evidence first)
| Thing | Phone (design at 390 x 844; a browser shows about 660 of it) | Computer (1440 x 900) |
|---|---|---|
| The answer | first thing, top left, one sentence or one figure, above y 420 | top left of the main column |
| Main button | the dock, always the same place: `<Main>` | in the content, left edge, under what it acts on: the same `<Main>` |
| Second buttons | at most two, outline, beside or under the answer | right of the main button |
| Ask and speak | dock, always | rail, always |
| Back | top left (the frame does it) | above the title (the frame does it) |
| Source and time | directly under the figure: `<Src>` | same |
| Filters | one row under the title: up to 3 `Chip`s, then "Filter" opening a `Sheet` | same, or a 320 right column |
| Lists | 5 to 7 rows, then "Show all 23"; the whole row is the target, 72 high | rows 56 to 72 |
| Destructive | last on the page, alone, `HoldBtn`, with Undo afterwards | same |
| Details | `Sheet` (rises from below) | `Sheet` (panel at the right); the list does not move |
| Forms | one column, label above, error under the field after leaving it; amounts read back in words | same, max 480 wide |
Task screens (forms, checks, camera, slips) call `useTask()`: the five tabs step away.
Text: 7:1 contrast for every word (`--ink`, `--ink-2`; coloured words use `--leaf-t`, `--clay-t`, `--tarp-t`, `--paddy-t`). Nothing under 14 px. Colour always comes with a word or a sign.

## Numbers
Tabular. Rupees with Indian grouping, integer paise in code. Hero figures 2.75 to 5.25rem, weight 560 to 600, width axis 75 to 108 %, tight tracking. Ranges are written in words and figures first ("₹18,000 to ₹52,000, most likely ₹34,000"), then drawn on one shared scale for everything being compared. Bad outcomes are never smaller than good ones. A figure never appears without `Src`. Missing is "Not recorded", never 0. Never invent a figure, a trend or a percentile: if the data does not hold it, say so.

## Motion
Tokens in `app.css`: `--snap` 279 ms (press, toggle, thumb), `--move` 473 ms (panels, values, morphs), `--settle` 637 ms (large surfaces), `--lively` 448 ms (one success tick). Enter with `--std`, leave with `--exit` in 120 to 200 ms.
Only transform, opacity, clip-path. A value changes by moving from its old place; nothing animates when a page opens except one thing on the stage. Nothing loops while people read. List to detail passes `transitionTypes={["deeper"]}` (Row and Btn `deeper` do it); a picture that is on both pages gets `<ViewTransition name="..." share="k-morph">`. Reduced motion: everything is in its final state at once.

## Parts (`grain/app/ui.tsx`, `Frame.tsx`): use them, do not make rivals
`Screen` (title, lead, stage, head, tone, aside), `Main`, `Btn` (main, line, quiet, danger; `state` busy/done; `why` it cannot be pressed), `HoldBtn`, `IconBtn`, `Seg`, `Toggle`, `Chip`/`Chips`, `Num`, `Src`, `Rows`/`Row`, `Head`, `Range`, `Field` + `inputClass`, `Stepper`, `Sheet`, `Slip`, `Sk`, `Note`, `Empty`, `Icon`; `useTask`, `useTalk`.
Data only through `grain/app/data.ts` (add hooks there only if you own it; otherwise make `<your folder>/data.ts` that builds on it). Words and dates through `words.ts`; the day through `now.tsx` (`useNow`, `useToday`), never `new Date()` in render and never `DEMO_NOW`. The sample farm's dates are moved so 6 December is today: use `useShift`/`moveDay` on any fixture date.
Text people see: plain English a farmer would say, present tense, verbs on buttons, sentence case, no jargon (say "greenness", not NDVI). Keep strings in the component, ready to move to Telugu later.
Assistant: if `lib/assistant/registry.ts` lists a target for your page, call `usePageControl(target, patch => ...)` with the same control names, so voice and chat can still drive it.

## Pages, each with its one idea
| Page | Stage | The one idea |
|---|---|---|
| Today | the field under the real sun and weather | drag the next 48 hours: light, cloud and rain follow, spray hours marked |
| My farm | the four fields from above, rendered | tap a field: the camera goes down to it and it becomes the field page |
| Field | the field in its present state | the season line under the picture: drag it to see each clear satellite pass; cloudy ones hatched |
| Jobs | none | a strip of days with a big date numeral; done jobs fold away |
| Weather | the live field and sky, taller | ten days on one shared temperature scale; two forecast models drawn against each other |
| Grow more | none | a twelve-month ribbon where the crop you point at slides into the free months |
| Maps | the map is the page | hold to see before |
| Markets | stalks as tall as today's prices | every yard on one rupee scale, best yard first |
| Harvest and sale | none | what is left in your hand, all choices on one scale |
| Money | a hundred real grains on the blue sheet | out of every ₹100 you sold: grains sort into labour, inputs, yours |
| Inputs | none | stock as countable bags: photographs for what you have, outlines for what is missing |
| Bills | the bill itself | each line lifts out of the bill and sits above what was read |
| Eye | the camera | certainty as steps, never a percentage; the photo never leaves the screen |
| Ask, Call | none; the call is a strip at the top of any page | the voice line is forty grains lifted by the real loudness |
| Compare plans | none | plans on one scale with ₹0 through all of them; pull the price and they reorder |
| Schemes | none | the flip: say what would turn a "no" into a "yes" |
| Knowledge | none | proof, effect and number of trials in three fixed places |
| Actions | the slip | a yes stamps the slip with the date and time |
| My data | none | permissions as bars on a season line, always with an end |
| Setup | three crops, full width | the crop you tap becomes the ground of the next question |

## Rendered pictures for these pages (`public/grain/app/`, made by `asset-pipeline/grain/`)
`grains.webp` 4 x 4 sprite of single paddy grains, transparent; `sheet-wide.avif`, `sheet-tall.avif` the blue drying sheet from straight above; `farm-wide.avif`, `farm-tall.avif` the four fields from above, outlines in `grain/app/farm/farm.generated.json`; `bag-urea.webp`, `bag-seed.webp`, `bottle.webp` transparent; `field/` the live-lit field (`FieldStage`); `dawn/` ripe paddy at first light.

## Checking a page
Phone 390 x 844 and 360 x 800, computer 1440 x 900 and 1100 x 800, day and night where there is a stage, 200 % text, reduced motion, keyboard only, empty farm (`farmId` "farm-empty"), loading and failed states. `tsc`, `eslint`, axe clean. No sideways scroll.
