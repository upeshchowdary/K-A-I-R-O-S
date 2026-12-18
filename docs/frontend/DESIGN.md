# KAIROS Design System — "Living Earth, Precise Intelligence"

> **SUPERSEDED 2026-12-12** by the owner-requested redesign **"The Almanac"**: see `REDESIGN.md` (Bodoni Moda, Schibsted Grotesk and IBM Plex Mono; moss, cream and brass tokens in `frontend/styles/tokens.css`; controls in `styles/controls.css`; public pages in `styles/v2.css`). The rest of this file is history. Do not restore Fraunces or Manrope, or the old tokens.

This is the canonical visual system. The decision rationale is in `DESIGN_DECISIONS.md`. Tokens live in `frontend/styles/tokens.css`, with typed aliases in `frontend/lib/tokens.ts`. Do not use ad-hoc hex values in components.

## Art direction: selected candidate A, "Field Notebook" (FE-01, 2026-12-07)

Evidence: `artifacts/frontend/screens/fe01-candidates/` (A/B/C at 1440, D hybrid, A/D at 390).

| Candidate | Concept | Verdict |
|---|---|---|
| **A Field Notebook** | Warm ivory editorial band, Fraunces display + Manrope UI, hairline rules, plate as a "window" | **Selected.** Most original; text never sits over imagery; reads well at 390 and 1440; the logo sits naturally on ivory/white. |
| B Forest Cinema | Full-bleed plate under a deep-forest gradient scrim, Cormorant + Inter, white type | Rejected. The heavy dark scrim is a cliché. The Cormorant headline broke into 7 lines. A white CTA vanished on the white header (bug). The dark task card was strong; its emphasis idea is kept as the `brand-950` focal band for high-consequence items. |
| C Precise Instrument | White, heavy sans display, measurement grid | Rejected. It reads as generic SaaS, and text over the plate lacks contrast. |
| D Hybrid (A type on full-bleed plate) | Ink set directly on the dawn sky | Rejected. The headline crossed the palms and horizon, and it was illegible on mobile. The full-bleed moment is kept for scroll *after* the text has left (see the storyboard). |

**Resulting public pattern:**
- Desktop: an ivory editorial column (5 of 12 columns) beside a "plate window" (7 of 12). On scroll, the window clip-expands to full-bleed while the camera moves into the field.
- Mobile: plate on top (about 46vh), ivory text below.
- Chapters alternate between immersive full-bleed plates (no body text on them, only short captions on solid chips) and ivory or white editorial rests.
- The workspace is light canvas, white surfaces and hairline structure.

## Colour tokens (contrast-verified by `frontend/scripts/contrast.mjs`)
| Token | Hex | Use | Checked |
|---|---|---|---|
| brand-950 | #063822 | Deep forest text, focal band | 11.85 on warm-paper |
| brand-800 | #14532D | Primary CTA, active nav, links, focus ring | 9.11 white-on; 8.68 ring on canvas |
| brand-700 | #246344 | Secondary data ink | 7.14 on paper |
| leaf-500 | #619A43 | Illustration, selection fill, chart accent (non-text only) | 3.38 non-text |
| leaf-200 / leaf-50 | #DCEBCF / #F2F7EE | Bands, tinted surfaces | — |
| paper / canvas / warm-paper | #FFFFFF / #F8FAF6 / #F6F3E9 | Surfaces / workspace bg / public editorial | — |
| ink / ink-muted | #14251B / #506357 | Text / secondary text | ≥5.8 on all surfaces |
| control-border | #7A8F80 | Input and interactive boundaries (≥3:1) | 3.46 paper, 3.30 canvas |
| border | #D9E3D8 | Decorative separators only | — |
| gold | #B98926 | Ornament glints and non-text marks only (2.84 as text: **fails**) | 3.15 non-text |
| gold-ink | #7A5A12 | Gold-family *text* (eyebrows) | 5.73 warm, 6.37 paper |
| water / earth | #216B83 / #79563D | Weather/water and soil data | 6.01 / 6.54 |
| success / warning / danger / info | ink #14532D on #E6F2E4 · #85520A on #FFF4DC · #A52E35 on #FDECEC · #1D5C73 on #E5F1F5 | Status (always icon + label, never colour alone) | 7.89 / 5.99 / 6.04 / 6.44 |
| no-data | #8A948D, 45° hatch on #EEF1ED | Cloud, stale, unsupported map/chart areas | Pattern + label |

## Type
- **Display (public pages only):** Fraunces variable (OFL), opsz 144, SOFT 50, weights 380–460. Fluid `clamp(42px, 6vw, 88px)`, leading 1.02. Do not use it in the workspace except the Today greeting.
- **UI and body:** Manrope variable (OFL), 400–800.
- **Indic scripts:** Noto Sans Telugu and Noto Sans Devanagari (OFL), resolved by `:lang(te)` and `:lang(hi)`. Indic text has no letter-spacing, line-height ≥1.6, and is never truncated.
- **Numerals:** `font-variant-numeric: tabular-nums` for money, quantities, dates and tables.
- **Workspace scale:** H1 30 (26 on mobile), H2 22, H3 17, body 16, labels 14, metadata 13. Use at most 3 sizes per view.

## Layout, shape and depth
- 4px grid. Spacing scale: 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96 / 128.
- Content max width 1440, header max 1600. Workspace padding 32 / 24 / 16.
- Form width 560–720.
- Radii: 8 for inputs, 12 for controls, 16 for surfaces, 999 for pills (filters and status only).
- Depth comes from hairline borders and whitespace. Shadows only on popovers, menus and dialogs (`0 12px 32px -12px rgba(6,56,34,.28)`).
- No glassmorphism and no backdrop blur on scroll panels.

## Buttons and interaction
- One filled `brand-800` primary per task context. Secondary is outlined `brand-800`; tertiary is a text link.
- Height is 48px (44 for dense rows). Pressed state is `scale(.98)` over 120ms. Focus uses a 3px `brand-800` outline with 2px offset.
- Disabled buttons keep their label and show the reason (via `aria-describedby`).
- Use explicit verbs: "Check purchase", "Add expense", "Approve demo action".

## Signature motifs (original, used sparingly)
- **Contour line:** a single hand-drawn bund/contour stroke links chapters and becomes chart baselines.
- **Field-notebook rule:** hairline rules with a small gold diamond tick, echoing the logo's compass star.
- **Plate window:** imagery always sits in a deliberate frame or full-bleed chapter, never behind body text.
