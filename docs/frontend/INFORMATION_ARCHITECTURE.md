# Information Architecture

The single source of truth is `frontend/lib/route-map.ts`, a typed map of 39 templates: 4 public/onboarding and 35 workspace. This document explains the structure; it does not duplicate the route list.

## Two experiences
- **Public story** (`/`, `/features`, `/about`, `/demo/start`): an editorial, cinematic site whose header has Overview / Features / About plus Open demo.
- **Farmer workspace** (`/app/*`): calm and light, with a shared top shell. Entering any route directly never forces the intro or onboarding.

## Global navigation (top only: no sidebar, drawer or bottom bar)
| Mode (content-aware, measured at runtime) | When | Structure |
|---|---|---|
| `inline` | The full nav fits beside the logo and utilities (typically ≥1280 px in English) | Logo · Today · My farm · Maps · Markets · Money · Inputs · Ask KAIROS · More · then Search, Language, Notifications, Profile |
| `tworow` | The full nav fits the viewport width but not beside the utilities (768–1279 px; Telugu at 1280 px) | Row 1: logo and utilities. Row 2: all 8 destinations plus More |
| `compact` | Neither fits (<768 px, or Telugu at 768 px) | Row 1: logo, Search, Language. Row 2: Today · Farm · Maps · More (≥48 px). Markets, Money, Inputs and Ask appear as Today quick actions and in the More "Quick destinations" group |

- **More** is a top-anchored, full-width disclosure (plain links, not an ARIA menubar).
  - Groups: Quick destinations (compact mode only), More features (Compare plans, Check purchase, Group buying, Supply outlook, Knowledge, Schemes, Actions) and Account & help (Notifications, Settings, Help, Back to overview), plus an "All features" link.
  - It closes on Escape (returning focus), an outside click or a route change.
- **Active state** comes from `matchRoute(pathname).def.group`.
  - Field, season, scenario, tasks and weather belong to Farm.
  - Harvest, supply and market detail belong to Markets.
  - Knowledge, schemes and actions belong to More.
  - In compact mode, any group not shown marks More as current, and the page title names the destination.

## Reachability from Today (≤2 selections, never relying on search)
| Feature | Desktop (inline) | Mobile (compact) |
|---|---|---|
| F01 My farm | Nav → My farm (1) | Nav → Farm (1) |
| Maps | Nav → Maps (1) | Nav → Maps (1) |
| F04 Markets | Nav → Markets (1) | Today quick action "Check mandi price" (1) |
| F07 Money | Nav → Money (1) | Today quick action "Add expense" (1), or More → Money (2) |
| F03 Check purchase | Nav → Inputs → Check purchase (2), or More → Check purchase (2) | Today quick action (1) |
| F09 Ask KAIROS | Nav → Ask (1) | Today quick action (1) |
| F02 Compare plans | More → Compare plans (2) | More → Compare plans (2) |
| F05 Group buying | More → Group buying (2) | More → Group buying (2) |
| F06 Knowledge | More → Knowledge (2) | More → Knowledge (2) |
| F08 Supply outlook | More → Supply outlook (2) | More → Supply outlook (2) |
| F10 Actions | More → Actions (2) | More → Actions (2) |
| F11 Schemes | More → Schemes (2) | More → Schemes (2) |

## Feature grouping (`/features`, More home)
- **Observe:** F01 My farm, F08 Supply outlook, F06 Knowledge, plus the Maps Explorer
- **Decide:** F02 Compare plans, F04 Markets, F03 Check purchase, F11 Schemes
- **Act:** F09 Ask KAIROS, F05 Group buying, F10 Actions
- **Verify:** F07 Money

## Search
The search dialog has a visible trigger, plus Ctrl/Cmd+K. It runs a local index over every route and More section, built from en, te and hi titles, intros, feature names and English keywords. All terms must match. Arrow keys and Enter work in the results. It is not the only path to anything.

## Validation status
- Internal heuristic review only.
- The tree and first-click tests with farmers are **not yet run** (planned; see RESEARCH R9).
- The internal simulated first-click log will be recorded in FE-06.
