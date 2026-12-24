# KAIROS inside pages (2026-12-24). This replaces INSIDE_DESIGN.md.

## What the owner said, in order
1. A rendered farm with a time dial: "complex, and even the complex is looking cheap". Use real pictures.
2. A clean white page with a photo and cards, then with charts: "too plain, not looking advanced at all, I will pay 60 dollars", "premium look is not visible and not feeling anything".
3. Wanted: simple to use, premium, professional, advanced effects, charts like a business page, worth $50,000. Study Instagram and underrated sites.

## The idea now: the farm fills the screen, the business floats over it on glass
- **A living picture.** One real aerial photograph, full screen, with clouds and their shadows drifting, wind in the paddy, light by the hour (dawn, day, dusk, night with lit houses), the chosen field glowing. `inside/live/scene.ts`, `shader.ts`, `place.ts`.
- **Real glass.** Panels marked `data-glass` are drawn in the same picture: they blur and bend the land at their rim, and their edge catches light from the pointer. Phones and browsers without WebGL use the browser's own blur.
- **Data gives off light.** Gold (`--gold`) is what is chosen, true now, or best. Mint is what is planned or good. White at low strength is everything else. No lime: every farm concept uses it.
- **One answer first.** Each pane opens with its answer in one line; the chart is the proof.
- Do not go back to white cards on a pale ground, rendered land, or outlines without glow.

## Parts
| File | What |
|---|---|
| `inside/live/Live.tsx` | Today: job and week left, profit and business right, the hour line below, fields on the land |
| `inside/live/Profit.tsx`, `Business.tsx` | glowing profit line; sell, prices, costs, week |
| `inside/live/Top.tsx` | the bar and the phone dock |
| `inside/board/data.ts`, `inside/today/data.ts` | all figures; connect the backend here |
| `inside/today/HourStrip.tsx` | the hour line: solid stretches are good for spraying (same rule as `lib/maps/agro.ts`), the ring is the job's hour |

## Photographs (Unsplash licence; photographers' names still to be added)
- `public/live/land-*`: images.unsplash.com/photo-1515259387710-51e175f9ec6d, aerial of paddy, palms and houses. A stand-in, not the farmer's land, and never the real map.
- `public/day/*`: unsplash.com/photos/UmxmpCjWlG0, used by the earlier version.

## Rules that stay
Words in `lib/i18n/inside*.ts`, plain and short. Samples say so. Missing is "Not recorded". Spray advice follows `lib/maps/agro.ts`. 4.5:1 contrast, 44 px targets, keyboard, reduced motion.

## Open
Phones have a bottom bar; the first specification allowed navigation at the top only. The owner has been asked.
Maps (`inside/maps`) works but is still in the white style of round 2.
