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

## The latest picture on Maps (29 December 2026)
Maps opens on **Photo**, the sharp one (0.3 m, months old, its day written out); the owner chose this on 29 December because the latest picture is soft when seen close. **Latest** is one tap away: the newest Sentinel-2 pass (10 m), with its exact day at the lens and in the strip. It loads unseen behind the photo.
- **The rule** (`lib/maps/latest.ts`): the newest pass with less than 25% cloud over that place wins; if it had more, the next one, back to 60 days. Cloud is counted over squares of about 5 km, so one place can show a newer day than its neighbour. When a newer pass was left out, the strip says which day was too cloudy.
- **The day comes from the picture itself.** The server sends a second tile (`latest_days`) with the day in its colours; the two are shown together or not at all. Never write a day that was not read from there.
- Today's pass arrives before Google's cloud score: until then the satellite's own cloud map decides.
- Satellite pictures are drawn for the south of India only (`SOUTH` in `latest.ts`); elsewhere the page says so, never "no clear picture".
- Squares come from the browser's own store when they were fetched in the last half hour (`getLocal(…, "default")`), and a square that failed is asked for once more.
- Further out than zoom 7 it is not drawn, and the page says to come closer. Greenness and Water load only when somebody opens them, and rest again when they are left: the free allowance of the satellite service is small (owner, 29 December 2026). Squares that left the screen are cancelled.

## Google's 3D world on Maps (29 December 2026)
The **3D** button opens Google's photorealistic 3D through Cesium ion (`CESIUM_ION_TOKEN`). Compared that day over four places in Andhra Pradesh, Google's picture was sharper than Esri's in all four; hills are real, but most buildings are flat. Bing through ion was blank in Anantapur, so it is not used.
- **It lies under the map** (`features/atlas/world/World.ts`). The flat map keeps the fingers, marks and field outlines, its photograph steps aside, and the world copies its camera in the same frame (`camera.ts`). Nothing else on the page had to learn about it.
- **No field is marked on it.** Google forbids tracing on its pictures and using them for image analysis: while corners are tapped, the Esri photograph comes back. Never cut a field's picture out of it or keep its tiles.
- **It has no day**, and the strip says so. That is why it is the 3D view and not the Photo.
- On Photo the lens steps aside, because it would show less than the ground around it. The other views still work through the lens.
- Without a token, or when ion or Google does not answer, 3D is the photograph on the hills as before.
- **Counted:** the first press of 3D on a visit is one of the account's openings (free plan: 1,000 a month). Never open it unasked.
- The marks of Google and Cesium ion and the owners' names must stay visible in 3D.
- **It opens light, then loads fully** (`first` in `World.ts`): 39 questions to Google before the first picture instead of 264. Staying light afterwards leaves holes of up to the whole picture in a quick move.
- The height under the middle is measured once more after the last change, and not believed when it lies more than 150 m from the map's own heights: a coarse piece of the globe once put the eye almost on the roofs.
- Do not fade the map's own layers while the land is raised: MapLibre keeps the half-faded painting. The world fades above them instead.

## Marking a field on Maps (29 December 2026)
- Land is measured on the earth's true shape (`landArea`), as PostGIS does. turf's round ball gives 0.35% too much here.
- With the whole state in view, marking does not dive to a place by itself: it asks for the village, or goes to where the phone is, and taps come closer until corners can be told apart (zoom 13.5).
- Undo takes back the last change, also a moved corner. A tap while reshaping goes into the nearest edge. The map stops following the phone while corners are tapped.
- Soil and wells: an answer that came back empty is asked for again after two minutes, a full one is kept for six hours. Wells of all near districts are asked at once, for at most 12 seconds.

## Speed (28 December 2026)
- The farm pages are made ahead and served from the shared cache (`revalidate = 60` in `app/(grain)/app/layout.tsx`). Do not read cookies or headers there. The page's clock is put right on the device; a page older than half an hour hides its content until that has happened.
- Links come from `@/inside/Link`: a page is fetched when a hand comes to its link. The five main pages are fetched once the page is at rest.
- The next page takes over at once and settles in a third of a second (`arrive` in `frame.module.css`). The browser's own page transition was tried and held a small laptop up for 200 to 550 ms, because it photographs the farm drawing.
- The farm is drawn at most sixty times a second and rests while the page scrolls. Its plants are cut in small pieces of work (`cutStamps`).
- The words of the farm pages are `lib/i18n/pages.ts`; do not import `en.ts` in a page, it is for the server. What understands a voice call, the search (`desk/Finder.tsx`) and the count on the bell come after the page.
- An address under `/app` that nothing answers, and a page that breaks, stay inside the farm's frame (`app/(grain)/app/not-found.tsx`, `error.tsx`).
- The chat (`PanelTalk`) and the outlines of the districts (`lib/maps/district.ts`) load only when they are used.

## The guide for new people (29 December 2026)
- Owner's wish: a small tutorial of Today, My farm, Eye, Call and Ask, for new users only. `inside/help/Tour.tsx`, words in `lib/i18n/inside-tour.ts`.
- It lights up the real buttons, found by their `data-tour` mark. A button that is not there is left out, so Call shows only where calls work.
- New is: an account opened for the first time, or the first press of "Try the demo" in a browser never used for KAIROS. `kairos-tour` is `new` until the guide was finished or skipped, then `seen`, on every device of the account. Older accounts have neither and never see it.
- It never covers a menu or a sheet, and waits for the next visit if somebody is already busy.

## Facts that must stay true
- Government price for paddy 2026-27: ₹2,441 common, ₹2,461 Grade A (PIB release 2260617). No official list was found that puts BPT 5204 in Grade A, so the common price is used. The 17% water limit comes from reports on the 2025-26 season; check it again each season.
- The farm, its money and the yard prices are samples and say so. The weather is live.
