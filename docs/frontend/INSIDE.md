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
- **The farm in rows**: true field shapes, one plant for ten square metres, height by growth, colour by state, wind from the live reading. Plants are stamped from pictures drawn once (`cutStamps`), so it runs at 60 frames a second. Keep it that way.
- Colours carry meaning: blue brings money in, amber takes it out, green is the crop or what is kept, dark gold is ripe.
- Phone: own layout, not a squeezed computer page. Bottom bar, sheets that slide up and can be pulled down, lists instead of tables, one large opening card for Money.

## Facts that must stay true
- Government price for paddy 2026-27: ₹2,441 common, ₹2,461 Grade A (PIB release 2260617). No official list was found that puts BPT 5204 in Grade A, so the common price is used. The 17% water limit comes from reports on the 2025-26 season; check it again each season.
- The farm, its money and the yard prices are samples and say so. The weather is live.
