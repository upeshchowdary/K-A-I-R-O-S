# Workspace design: "Dye and Water" (2026-12-16, owner request)

Covers every page under `/app`, and the part of `/` after the film (since 2026-12-17). The film, the public header, `/features` and `/about` keep the Almanac look in `REDESIGN.md`.

## Why
The owner judged the inside pages a "regular", AI-looking website: cream ground, thin high-contrast serif, tiny mono capitals, hairlines and rows of identical pale cards. Do not bring any of those back here.

## Idea
- **Dye.** Krishna district is known for kalamkari, cloth printed with natural dyes. Each section is dyed one colour: indigo (Today), blue (Ask), paddy (My farm), lagoon (Maps), madder (Markets), brick (Inputs), plum (Money, Schemes, More). Turmeric is the one accent. Text is cool rice white.
- **Water.** Paddy fields flood plot by plot. Page changes do the same, buttons soak from the point of touch, and the Today photograph ripples.
- **Parcels, not cards.** Surfaces run edge to edge and meet on slanted bunds. Neighbouring parcels take partner dyes.
- **Type.** Anek Latin (Ek Type, OFL), using its width axis. Matching Telugu and Devanagari families exist for later.

## Where things are
| Part | File |
|---|---|
| Tokens and all workspace styling | `frontend/styles/dye.css` |
| Route to colour | `frontend/components/ws/dye.ts` |
| `data-ws` / `data-dye` on `<html>`, soak origin, flood | `frontend/components/ws/WsRuntime.tsx` |
| Moving cloth ground (WebGL) | `frontend/components/ws/ClothGround.tsx` |
| Rippling photo (WebGL) | `frontend/components/ws/WaterPhoto.tsx` |
| Overview below the film (scope `.ovd`; reuses the dye lots, tokens, buttons and labels above) | `frontend/styles/dye-overview.css`, `frontend/components/story/OverviewAfter.tsx`, `SiteFooter dyed` |
| Rolling digits | `frontend/components/ws/Roll.tsx` |
| Money river, farm plan | `frontend/components/data/RiverChart.tsx`, `FarmPlan.tsx` |

## Rules
- Every selector is scoped by `[data-ws]`, by `.ovd` (the overview below the film) or uses a class only these render. Never set `data-ws` on a public page. Never edit `tokens.css` to change the workspace.
- A new dye needs its hexes in `dye.css`, `dye.ts` and `scripts/contrast.mjs`; the script must pass.
- The flood runs on pointer clicks only. Keyboard navigation, Reduced and Off motion stay instant. Maps gets no moving ground.
- The first paint of any amount is the true figure; digits roll only when a value changes.
- No glow, particles, neon or decorative gradients.

## Repositories considered (2026-12-16)
Used: `barvian/number-flow` (MIT) and `EkType/Anek` (OFL). Not used: `react-bits`, `magicui`, `animate-ui`, `motion-primitives` (their stock effects are what makes sites look alike), `paper-design/shaders` and `ogl` (two small shaders did not justify a dependency).

## Farm chooser removed
`/demo/start` is gone. Open demo goes straight to `/app/today`, and old links redirect. "Add your own farm" in the workspace opens the blank farm on the add-field form.
