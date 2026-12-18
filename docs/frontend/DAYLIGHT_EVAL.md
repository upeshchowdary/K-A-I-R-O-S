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
