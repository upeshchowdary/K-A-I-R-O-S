# Daylight workspace: evaluation against top-tier product UI (2026-12-18)

The owner asked for every page inside `/app` to be evaluated against the best-designed product interfaces, improved, then evaluated again until it ranks with them. This file holds the benchmark set, the rubric, the scores of each round and the plan. `DAYLIGHT.md` stays canonical for the design system.

## Benchmarks (product UI, not marketing sites)
| Product | What it sets the bar for |
|---|---|
| Linear | one-row app chrome, keyboard-first, calm density, sub-views as tabs |
| Stripe Dashboard | tables, money formatting, filters as quiet controls, never an empty page |
| Mercury | money that feels calm: KPIs first, one restrained chart, no decoration |
| Vercel | farm/team switcher as a breadcrumb popover, section tabs under the title |
| Apple Weather | hourly strip as one chart, daily ranges as bars on a shared scale |
| Things 3 | tasks: round checks, due dates as quiet text, satisfying completion |
| Ramp | approvals inbox, status trails |
| Airbnb | photo-led cards, warmth without colour noise |
| Notion / Raycast | custom selects and menus, never the browser's native controls |

Trend sources (vendor blogs, treated as a shortlist, not a ranking): saasframe.io, 925studios.co, browserlondon.com (2026 dashboards).

## Rubric (0–10 each; a benchmark scores 9–10)
1. Chrome and wayfinding: one header, section tabs, the current place is always clear.
2. Hierarchy: one primary per screen; KPIs before detail.
3. Controls craft: no native selects or date pickers; pill system consistent.
4. Data visualisation: honest, readable, restrained colour, labelled directly.
5. States: loading, empty and error never leave a blank page.
6. Layout and density: no dead half-screens, nothing overlapping.
7. Motion: short, motivated, interruptible; nothing decorative loops.
8. Responsive: the phone layout is designed, not squeezed.

## Round 0 findings (screens at 1440 × 900, all 38 routes)
Shared (every page):
- Two header rows: the nav, then a context row with three text links (farm name, "Add your own farm", "Switch farm or season", "System & vault"). Benchmarks use one row with a switcher.
- The floating "Ask KAIROS" pill covers content at the right edge on every page (field list, table dates, cards), even though the header already links to Ask.
- Native `<select>` and `<input type="date">` on Farm, Money, Markets, Ledger, Fields, Tasks, Add entry, Settings, Schemes.
- Section sub-pages are reached through a row of quiet text links under the title, or only through More. There are no section tabs.

Pages:
| Page | Score | Main gaps |
|---|---|---|
| Today | 7.5 | strong; the hero fades in for about 1 s from a white veil |
| Money | 6.5 | KPIs sit below the chart; the river's brown pipes with moving white dashes read as a toy |
| Farm | 7 | native season select; quiet link row |
| Markets, Harvest, Supply | 4 | when the live report fails the whole page is an empty box |
| Market detail | 7.5 | good chart |
| Inputs | 7 | coverage bars good; FAB covers the dates |
| Actions | 7.5 | good two-pane inbox |
| Ledger | 7.5 | underlined descriptions add noise; native filter selects |
| Cash flow, Profit | 7.5 | good charts |
| Tasks | 6.5 | a native date input on every row |
| Weather | 5 | "Next 48 hours" is a raw number dump; forecast tiles are plain |
| Maps | 6.5 | the map does not fill the screen |
| Knowledge, Schemes, Help, Settings, System | 6–6.5 | plain lists; native selects |

Shared score: 6. Workspace average about 6.7.

## Plan
Round 1, shell (multiplies across all pages):
1. One header row. A farm and season switcher popover sits next to the logo and holds "Add your own farm", the season list, and System and vault. The context row is removed.
2. Section tabs: `PageHeader` draws a tab bar for the section from `route-map.ts` (Farm, Money, Markets, Inputs), with a sliding indicator. The quiet link rows go.
3. The floating Ask button shows only below 1024 px, where the header has no Ask link.
4. A custom `Select` (Radix Select) replaces every native select. Task due dates become quiet text with a date popover.

Round 2, pages: Markets never empty (sample board with a clear banner when the live report fails); Weather hourly chart and daily range bars; Money KPIs first and a calmer river; Maps full height; quieter table links.

Round 3: the phone pass (390 × 844), motion audit, axe, then re-score. Repeat until every page scores at least 8.5 and the shell scores 9.

## Rounds 1–3 done (2026-12-18, commits 7e7fa1d, 7c71fa2, 4201e3c and the phone-table commit)
- Shell: one header row; farm and season switcher; section tabs (hover previews their underline); header Ask toggles a drawer that hangs under it; avatar opens an account menu; the floating Ask button is phone-only.
- Weather: live sky hero, day ranges on one shared scale (colour carries temperature), one 48-hour chart with an hour readout.
- Money: key figures first; the river without moving dashes. Markets: a calm status row and the sample mandi board when the live report is down. Tasks: due dates as quiet chips. Help: numbered principles and destination rows. Settings: one column.
- Details: one press scale (0.96) on one curve, balanced headings, pretty body text, tabular figures, antialiased text, 40 px hit areas, photo hairlines, quiet links in tables, row hover.
- Phones: tables keep rows on one line and scroll with the first column pinned; header actions wrap instead of clipping; switcher shows farm over season.
- Tests: unit 297/297. Assistant e2e 10/12 on the first run; the 2 failures wait on live-model replies and pass on rerun, while a different live-model test failed once, so they are flaky and do not touch the changed UI.

| Page | Round 0 | Round 3 |
|---|---|---|
| Shell | 6 | 9 |
| Today | 7.5 | 8.5 |
| Money | 6.5 | 8.5 |
| Weather | 5 | 9 |
| Markets | 4 | 8 |
| Tasks | 6.5 | 8 |
| Ledger | 7.5 | 8.5 |
| Help | 5 | 8.5 |
| Settings | 6.5 | 8 |
| Farm, Inputs, Actions | 7–7.5 | 8 |
| Knowledge, Schemes | 6.5 | 7.5 |
| System, Maps | 6–6.5 | 7 |

Next round: Knowledge and Schemes (evidence strength as a visual scale, eligibility as a checklist), System (status-page polish), Maps (full-height canvas, floating panel), the field, scenario and action detail pages, and the phone filter toolbars (pills that scroll sideways).

## Round 4 (2026-12-18, b074aeb)
- Knowledge: an evidence ladder (trial → adjusted estimate → association → farmer reports) with counts is the filter; rows lead with title and summary, strength on the right. 6.5 → 8.5.
- Schemes: one card per scheme with a rule track (a segment per rule: pass green, fail red, unknown hatched) and the rules listed with check, cross or question marks; type filter as pills. 6.5 → 8.5.
- Phones: filters two to a row with labels above; Knowledge search never clips; scheme status under the title.
- Maps reviewed and left as is (7.5): satellite canvas, floating controls and the reading panel already work.

Next round: System as a status page (grouped checks, one summary line), the field, scenario and action detail pages, and a 100% crop check of the Today hero photo and the sky card on a 4K screen.

## Round 5 (2026-12-18)
Owner asked for "a little" background effect and a push to top-10 level.
- Ground: a sky band that follows the sun at the farm, plus real delta contours and print grain (see DAYLIGHT.md, Ground). Checked at dawn, day and night with a mocked clock: warm paper at dawn, cool at night, never louder than the content.
- System: a real status page. One summary banner with the facts strip (mode, API address, last checked), three service cards, each with a state bar, and eleven capability tiles with a count ("0 of 11 on the API"). The capability table and the "Open module →" buttons are gone. 7 → 8.5.
- Field detail: the field first. A full-height map with floating tools; beside it the area, a crop-stage track (nursery → harvest, current stage marked, day count), NDVI with a sparkline, and the next task as a link; details as a property grid. 7.5 → 8.5.
- Action detail: a terms sheet. The total to approve sits top-right, and the terms are grouped into Order (with a dashed total line), Conditions and Record; the origin is a quiet link beside the status; history is a dot stepper. On phones, labels sit above values. Fixes the ₹ total running into "Recipient". 8 → 8.5.
- Plan comparison: each option card draws cash, water and labour need against your limits: the bar runs to 140 % of the limit, a tick marks the limit, and over the limit turns kumkum and says "Over your limit". Select buttons align to the card bottom; the chosen card gets a paddy ring; the stray "₹" axis label is gone. 8 → 8.5.
- 4K check (1920 × 1080 at 2×): the Today hero loads the 2560 px photo (downscaled, not upscaled); the type and the sky card are crisp. The soft background in the photo is the lens bokeh in the original.
- Tests: unit 297/297; maps e2e 8/8 (one mobile test failed once, then passed on rerun and in a full rerun); assistant e2e desktop 6/6; typecheck and lint clean.

| Page | Round 4 | Round 5 |
|---|---|---|
| Shell (with ground) | 9 | 9 |
| System | 7 | 8.5 |
| Field detail | 8 | 8.5 |
| Action detail | 8 | 8.5 |
| Plan comparison | 8 | 8.5 |

Next round: view transitions from list to detail (React `ViewTransition`, Next `experimental.viewTransition`); Farm, Inputs and Tasks from 8 to 8.5; an axe pass on the new pages.

## Round 6 (2026-12-18)
Owner feedback: "the looks and design of the pages are as it is". Round 5 had changed only the ground and four inner pages, so this round makes the change visible on every page.
- Every page: a raised mark tile with the section's icon beside the title (Linear and Notion page icons). Surfaces are raised paper (layered soft shadow, no outline) over the ground, and lift on hover. Table cells share one centre line and row names never break. Table buttons are compact, and disclosures get a turning chevron.
- Today and Money: figure rows become three raised cards. Quick actions get icon tiles. "Coming up" is a raised list with date tiles.
- Fields: a listing grid. Each field is a card with its own outline thumbnail (zooms slightly on hover), quality, crop and stage, areas and NDVI; the table is gone.
- Tasks: a two-week day strip (today in ink, dots for open tasks, red when overdue; tap to jump). Day headings say "Tomorrow" or the weekday, with an open count. Each day is a raised list; there is a "High priority" tag and the "Why this task" disclosure has a chevron.
- Inputs: one card per product, leading with the amount still to buy in amber, a 12 px coverage bar and a two-by-two figure grid. Recent checks become a document list with kind icons and states (possible duplicate, needs a look, read cleanly).
- Markets: report date, status and filters sit in one raised panel; the source line moves to the foot.
- View transitions (React `ViewTransition`): the old page fades out (160 ms) when you switch sections, and a field's card thumbnail morphs into the field page's map. Off when motion is reduced or off.
- Tests: unit 297/297; lint and typecheck clean; assistant e2e desktop 6/6; maps e2e desktop 3/4. The failing test signs in through the local Postgres on :5434, which is not running (`ECONNREFUSED`); it is backend infrastructure, untouched.

| Page | Round 5 | Round 6 |
|---|---|---|
| Shell (mast, surfaces, transitions) | 9 | 9.5 |
| Today | 8.5 | 9 |
| Fields | 8 | 9 |
| Tasks | 8 | 9 |
| Inputs | 8 | 9 |
| Markets | 8 | 8.5 |
| Money | 8.5 | 8.5 |

Next round: Money sub-pages (cash flow, profit breakdown, outcomes), Harvest and Supply, Check purchase, Quotes, Groups and Documents with the same card language; an axe pass.

## Round 7: Today deep pass (2026-12-18)
Owner asked for the Today page to match the top 10 sites in design, effects and background, using the taste and impeccable skills. Benchmarks for a "today" surface: Apple Weather (sun path, sky as data), Mercury and Stripe (scrubbable figures), Linear (one status line under the title), Things (the day ahead), Arc (a briefing tone).

| Gap before | Change |
|---|---|
| Greeting and hero title at the same display size, two competing primaries | Greeting smaller; a three-chip brief carries the day's summary |
| Trend lines ended short of their end dot (bug) | Fixed; charts wipe in on view and can be scrubbed |
| Dead space in Money and Field cards | Receipts meter, money in/out, NDVI scale and NDVI trend |
| Forecast range and bid as text only | One range bar with last price and bid marked |
| Sky card had empty space below the hours | Sun path with sunrise/sunset; the focal arrival moment |
| Coming up: empty left column, past-looking dates | Rail of cards with relative days; data note to the foot |
| Ground contours flat | Sun-lit relief: hill-shade plus Tanaka contours |

Score: Today 9 → 9.5; ground 9 → 9.5. Tests: unit 297/297, typecheck and lint clean, `live.spec` 5/6. The failing mobile check is "/app/farm/weather scrolls sideways": the overflow is the header's inline nav (`.kn-inline`, right edge 890 px at 390 px wide), which this round did not touch; /app/today passes. Next: fix that header overflow; run the same deep pass on Money.
