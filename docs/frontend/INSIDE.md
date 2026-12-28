# The inside pages: how they look and why

Owner's decision, 24 December 2026: a **light, detailed business dashboard** (like Stripe, Power BI or Zoho), judged as strictly on the phone as on the computer. Rejected before it: a rendered farm with a time dial, sparse white cards ("too plain"), dark glass over a photo ("not professional"). Do not go back to any of these.

New code is in `frontend/inside/desk/`. Words: `lib/i18n/inside-desk.ts` and `inside-stage.ts`. All figures come from `inside/desk/data.ts`; connecting the backend changes only that file.

## Order: what a farmer needs, first things first
1. **Work and weather.** The next job and its reason, the farm, the hours until tomorrow evening, ten days ahead.
2. **Sell.** What is kept after costs, counted in 75 kg bags, with the government centre as one of the ways; today's yard prices against the government price.
3. **Money.** Five figures that steer one chart, and the way from sales to profit.
4. **Crop and stock.** Fields, four leaf signs, what the shed is short of, orders waiting for a yes.

Bookkeeping (the full list of entries) belongs on the Money page. Before adding a panel, name the question a farmer would ask that it answers.

## The look
- Ground `#eef2ef`, white panels, one deep green plate (`#113f2a`) with turmeric (`#ffcf5c`) for the chosen thing. Archivo, the overview's typeface.
- **Counted lines** are the page's own mark: every bar is made of lines that are each worth the same (a bag, ₹1,000, five days) and the panel says what one line is.
- **The farm in rows**: true field shapes, one plant for ten square metres, height by growth, colour by state, wind from the live reading. Plants are stamped from pictures cut once (`cutStamps`), so moving them costs little. Keep it that way.
- **What the farm is made of** (27 December 2026). The plants, palms, soil, mud and water are pictures of the overview's own 3D crop (`asset-pipeline/grain/stamps.py`, in `public/grain/farm`). Each field is a cut piece of land. One low sun stands at the upper left, so every shadow falls to the lower right. The palm field's name hangs below it, clear of the palms.
- Colours carry meaning: blue brings money in, amber takes it out, green is the crop or what is kept, dark gold is ripe.
- Phone: own layout, not a squeezed computer page. Bottom bar, sheets that slide up and can be pulled down, lists instead of tables, one large opening card for Money.

## The farmer's own fields (25 December 2026)
A field marked on Maps is a field everywhere: Today, My farm, the field list and the field page show it instead of the sample farm. Code: `frontend/inside/land/`.
- **One record.** `inside/maps/land.ts` keeps the outline, the size, the place name, the map's soil guess and what the farmer said grows there. `land/own.ts` turns it into a `Field`; `useFields()` hands it to every page. The first mark moves the site to "Your own farm" (`farm-empty`); Settings can bring the sample back.
- **How it is cut** (`cut.ts`). Neighbours stay together as they lie: the ground between them is narrower than the fields, at most 250 m. Everything else is a piece of its own. Pieces are packed in rows, north up, each with its scale bar. One scale while sizes are alike; a very small field is drawn larger than true beside a very large one. Names never cover each other: one without room becomes a dot.
- **What it is cut from** (`photo.ts`). Esri's photograph, or the Sentinel-2 greenness of the field's last clear day. The closest zoom is often an older photograph, so it is used only where its day is known and not older.
- **How it acts** (`LandView.tsx`, `engine.ts`). Pointing lifts a field; pressing opens it (Today, phone) or enlarges it with the length of each side (My farm). It draws only while something moves. Today shows three pieces, My farm all of them, with a filter by place.
- **Real figures.** Greenness for 90 days per field, weather for each place (land within 3 km shares one), village name, soil from a wide map (always said as a guess).
- **Never claimed.** A crop is "not told" until the farmer says it, not "resting". Money, stock and the sale plan are still samples, and Today says so.

## Speed (28 December 2026)
- The farm pages are made ahead and served from the shared cache (`revalidate = 60` in `app/(grain)/app/layout.tsx`). Do not read cookies or headers there. The page's clock is put right on the device; a page older than half an hour hides its content until that has happened.
- Links come from `@/inside/Link`: a page is fetched when a hand comes to its link. The five main pages are fetched once the page is at rest.
- The next page takes over at once and settles in a third of a second (`arrive` in `frame.module.css`). The browser's own page transition was tried and held a small laptop up for 200 to 550 ms, because it photographs the farm drawing.
- The farm is drawn at most sixty times a second and rests while the page scrolls. Its plants are cut in small pieces of work (`cutStamps`).
- The chat (`PanelTalk`) and the outlines of the districts (`lib/maps/district.ts`) load only when they are used.

## Facts that must stay true
- Government price for paddy 2026-27: ₹2,441 common, ₹2,461 Grade A (PIB release 2260617). No official list was found that puts BPT 5204 in Grade A, so the common price is used. The 17% water limit comes from reports on the 2025-26 season; check it again each season.
- The farm, its money and the yard prices are samples and say so. The weather is live.
