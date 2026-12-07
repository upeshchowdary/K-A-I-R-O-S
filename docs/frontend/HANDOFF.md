# Frontend Handoff — live status

## Overview v3 (active, 2026-12-07)
The authority is `KAIROS_Overview_Cinematic_Master_Prompt_v3 (1).md` (Overview route only). The docs are in `docs/frontend/overview/`.
| Phase | Status | Evidence |
|---|---|---|
| OV-00 Audit & boundaries | DONE | BASELINE.md, DECISIONS.md (D-OV-001…008), TOOLS_LOCK.md, `tests/unit/protected-routes.test.ts`, `scripts/trace-overview.mjs`, captures in `artifacts/frontend/overview/baseline/` |
| OV-01 Research & art direction | NEXT | — |
| OV-02…OV-07 | BLOCKED for rendering | Needs authorized GPU compute (D-OV-003/004) and the Blender LTS zip (D-OV-005). Non-render work can proceed. |

The FE-05 overview below stays live until OV-05 replaces it. The FE phase table below is historical: FE-03 to FE-05 were committed (29d50d2, 78795fc, 5459b6d).

_Last updated: 2026-12-07 (Claude Code). Update at every phase checkpoint._

## Phase status
| Phase | Status | Evidence |
|---|---|---|
| FE-00 Inspect & decide | DONE | DESIGN_DECISIONS.md (D-001…D-006, stack), SKILL_RESOURCE_REGISTRY.md, MASTER_PROMPT_V2.1_PATCH.md, REQUIREMENTS_DIGEST.md |
| FE-01 IA & art direction | DONE (internal; no farmer validation) | INFORMATION_ARCHITECTURE.md, DESIGN.md (candidate A), RESEARCH.md, fe01-candidates screenshots |
| FE-02 Tokens, shell, Today, More, settings, onboarding | DONE | `pnpm typecheck`/`lint`/`test` clean (11 unit tests). Nav fit verified for en/te/hi × 360–1440 px (0 overlaps, 0 clips). Screens in `artifacts/frontend/screens/fe02/` |
| FE-03 F01 + Maps, F07, F04, F03 | NEXT | — |
| FE-04 F02, F08, F05, F06, F11, F09, F10 | TODO | — |
| FE-05 Cinematic overview, Features, About | IN PROGRESS (assets) | The Blender world script and native 4K master batch are running (`artifacts/frontend/renders/masters/render_times.txt`) |
| FE-06 Polish & a11y audit | TODO | — |
| FE-07 Perf, e2e, final report | TODO | — |

## Implemented routes so far
- `/app/today`
- `/app/more/{home,notifications,settings,help}`
- `/demo/start`

All other routes in `lib/route-map.ts` are not built yet, so they currently 404. They are tracked here, not stubbed.

## Next task (precise)
FE-03, in this order:
1. Farm (`/app/farm`, fields list/detail with 4 tabs, season detail, tasks, weather).
2. Maps Explorer `/app/maps` (MapLibre with a local style and SVG fallback).
3. Money (overview, ledger with reversal and CSV, new entry, cash flow, attribution, outcomes).
4. Markets (overview, detail chart, harvest, supply).
5. Inputs check and documents.

## Known limitations / notes
- The te/hi dictionaries currently cover the nav and fixture narratives only. The full translation pass is planned after FE-04, once all strings exist; native-speaker review is pending.
- Render batch gotcha: background bash loops are not stopped by `taskkill` on blender.exe. Stop them by task ID or `Stop-Process` on `render_masters.sh` bash PIDs.
