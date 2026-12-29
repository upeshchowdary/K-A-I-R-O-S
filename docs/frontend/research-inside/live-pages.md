# Inside pages built on live data: reference research

Today, My farm, Maps, Markets. Research done 23-24 December 2026.

## How to read the evidence

- **[SAW]** I opened it and looked at the pixels. Numbers after it are measured from the live page (CSS boxes).
- **[SAW, listing]** I looked at the app's own App Store screenshots. Sizes are my estimates, scaled from the image to a 390 px wide phone. Listings are marketing images: no motion can be seen in them, and shipped screens may differ.
- **[READ]** from an article or search result, not seen.
- **[PROPOSED]** my design decision. Durations and tints here are starting values to tune by eye.

All images are in this folder. `sheet-*.jpg` = App Store screens stacked, `side-*.jpg` = phone captures side by side, `*-burst.jpg` = transition frames.

**Not seen.** Blocked by bot checks: Flightradar24, Ventusky, Coinbase, Perplexity Finance, Google Finance, Trading Economics, Napanta (mandi prices), Bank of England fan charts, AllTrails web (its App Store screens were seen). Copernicus/EO Browser asked for a login or a reCAPTCHA consent, so I stopped. TradingView's seasonal chart is behind a sign-up. Not opened at all: FT, Bloomberg, Koyfin, Public, Google Earth web, Google Home, Cropwise, Cropin, Taranis, FarmLogs. So there is no first-hand FT/Bloomberg range graphic here; Google Flights, Metaculus and Sencrop fill that role.

**One slip.** On one OneSoil capture I clicked "Accept" on the cookie banner instead of ignoring it. It was a throwaway browser profile, closed straight after, and I redid the capture without accepting.

---

## Decisions that hold for all four pages [PROPOSED]

1. **One sentence, one number, one picture above the fold.** Every strong screen I saw does this (Rivian, Oura, Apple Weather, Google Flights). The farm tools that look cheap show five equal boxes (FieldView, Deere).
2. **No boxes.** Regions are separated by space and 1 px hairlines. 3 px corners only on images, buttons and inputs. Nothing floats except map controls, and those are solid white, not glass. Blur is also slow on low-cost phones.
3. **Numbers are the graphic.** Hero figure 72-96 px on phone, 112-144 px on desktop, unit at about 40% of the size on the same baseline. Yr does 40 px figure + 16 px unit; Kalshi sets all odds in a condensed cut of its own font. Archivo is a variable font with a width axis, so use a narrower width (about 75-85) for figures and normal width for text: one family, two voices. Check that the font file we ship includes the width axis and tabular figures.
4. **Colour only means something.** Ink on white/haze. Tarpaulin blue = the one thing you can press. Data colours appear only in data, and always with a word or arrow as well, because red/green alone fails colour-blind users.
5. **Smallest text 14 px on phone; reading text 16-17 px.** Phones are read in full sun. Zoom Earth and FieldView go to 10-11 px; do not copy that.
6. **Every number says when it is from** ("Yard price, 24 Dec, 11:40"). Missing data is shown as a hatched gap, never smoothed over. Rivian hatches the part of the battery it will not fill, which is the right visual language.
7. **Motion values.** Press 90-100 ms. Colour 120 ms. Digits roll 200 ms. Sheets 260 ms with `cubic-bezier(.2,0,0,1)` (Airbnb's measured curve). Page to page 320 ms. Nothing loops. Reduced motion = instant swap.
8. Layouts assume a 56 px top bar and 64 px bottom bar on phone, 64 px header on desktop. Check everything at 360x800 too.

### Motion I actually measured or caught

| Where | What | Time |
|---|---|---|
| Robinhood | Price digits roll like a counter while you move along the chart (`mo-robin-burst.jpg`) | still rolling at 193 ms, settled by 285 ms |
| Robinhood | Line left of the pointer fades to a paler green, right stays full (`mk-robinhood-hover.jpg`) | follows the pointer |
| Robinhood | A changed digit flashes orange, then returns to black (`mk-robinhood-p.jpg`) | seen in one frame |
| Kalshi | Button colour | 83 ms `cubic-bezier(.4,0,.2,1)` |
| Airbnb | Press transform 0.1-0.25 s, shadow 0.2 s | `cubic-bezier(.2,0,0,1)` |
| Airbnb | Gallery opening: old page faded out by 238 ms, new content in by about 610 ms (`mo-airbnb-burst.jpg`) | passes through an empty white screen |
| Zoom Earth | Layer menu fades in (`mo-zoom-burst.jpg`) | complete before 231 ms |
| Zoom Earth | Main menu height; round layer button grows with a small overshoot | 0.2 s ease-out; 0.275 s `cubic-bezier(.28,1.65,.7,1)` |
| Windy | Whole colour field swaps when a layer is chosen (`mo-windy-burst.jpg`) | done by 458 ms |

---

# 1. Today

### (a) References

| Reference | File | Seen how |
|---|---|---|
| Rivian app, apps.apple.com/us/app/id1570215232 | `sheet-rivian.jpg` | [SAW, listing] |
| Tide Guide, id1406371071 (hidden gem; Apple's 2026 list names it a Visuals and Graphics winner [READ]) | `sheet-tideguide.jpg` | [SAW, listing] |
| Apple Weather, id1069513131 | `sheet-appleweather.jpg` | [SAW, listing] |
| Oura, id1043837948 | `sheet-oura.jpg` | [SAW, listing] |
| Sencrop (hidden gem: spray window per field), id1447941336 | `sheet-sencrop.jpg` | [SAW, listing] |
| Yr.no for Guntur | `td-yr-p.jpg`, `td-yrgraph.jpg` | [SAW] |
| Merry Sky, merrysky.net (hidden gem) | `td-merrysky.jpg` | [SAW] |
| Also seen: Tesla, Things, Structured, Flighty, Hello Weather, Mercury, (Not Boring) Weather, Sunlitt, Whoop, Gentler Streak, Copilot Money | `sheet-*.jpg`, `app-*-shelf1.jpg` | [SAW, listing] |

### (b) Composition

- **Rivian:** white screen, no boxes in the first view. Figure at about y 140-210, truck at y 283-558 filling 78% of the width, three round 87 px buttons at y 578-668. Figure, object, action. This is the closest match to our white-ground, real-object home page.
- **Oura:** the best order of ideas. Score (y about 380), two-word verdict (y 490), three lines of reason, one button at y about 634 (75% down). Number, verdict, why, act.
- **Apple Weather:** place at y 141, temperature about 73 px tall, and the first module only starts at y 359. The top 43% is one fact and the sky.
- **Tide Guide:** the day is one curve running off both screen edges, with a red "now" dot. High and low points are labelled on the curve itself, so there is no axis.
- **Sencrop:** each field gets "Next optimal window: 14h" and a red/yellow/green strip from 00h to 23h. Right idea, weak finish (boxes, tiny strip).
- **Merry Sky:** a day strip where the condition is written inside the band ("Partly Cloudy"), hours beneath. No legend to decode.
- **Things:** jobs grouped under a big date numeral (10, 11) and a hairline. No boxes.
- **Flighty:** Apple's article [READ] says the team modelled it on airport boards, one line per flight. Press reports 15 states that change what is shown as the trip moves on [READ]. Today should work the same way: morning, spraying time, after sale.

### (c) Colour, type, numbers

- Yr [SAW, measured, 390 wide]: page `#EEF5FF`-like pale blue, figure 40 px weight 500, tracking -1.2 px, tabular; temperature dark red `rgb(178,16,2)`, rain blue `rgb(23,103,206)`, wind black. Body 16 px, small 13 px. Colour carries the quantity's identity.
- Rivian: near-black on white, very light large figure, blue/green/orange only as state.
- Apple's daily bars all sit on **one shared scale**, so you compare days without reading. Reused for Markets below.

### (d) Motion

Only the live sites could be checked: digit roll and pointer-follow from Robinhood (table above) are the model for our readouts. Native app motion was not seen.

### (e) Our layout [PROPOSED]

**Phone, 390x844**

| y | Height | Content |
|---|---|---|
| 0-56 | 56 | Village and date, one line, 15 px. Ask/voice at right |
| 56-196 | 140 | **The job**, 36/40 px weight 600, max 3 lines: "Spray the chilli before 9:30." |
| 196-272 | 76 | **Why**, 17/25 px: "Wind is 6 km/h now and reaches 19 by 11. No rain till Friday." |
| 284-336 | 52 | Primary button 220x52, 3 px corners: "Start spraying". Beside it a plain text "Later", 44 px target |
| 360-600 | 240 | **The day line**, edge to edge |
| 600-660 | 60 | Four readouts for the chosen hour: temperature, wind, rain, humidity. 24 px figures |
| 684-780 | 96 | Season money begins and is cut by the fold, so people scroll |

Below the fold, in order: season money (spent, sold, and what is left as one level bar, 200 px), starred prices (3 rows x 64), field health (each field's true shape in one row, 160 px), coming jobs (big date numerals and hairlines, 60 px rows), quick actions as four plain labelled buttons. The page changes by state: no job due means the headline becomes the next date, not an empty box.

**Desktop, 1440x900**

- y 64-400: job at x 64, 760 wide, 64/66 px; why 20/30; button 56 high. At x 1000-1376, today's temperature at 128 px with the one-line condition.
- y 400-700: day line across the full 1440.
- y 700 on: three open columns split by hairlines (season money, starred prices, field health), 420 px each. Jobs below.

**Memorable idea: drag the day.** The day line is a control, not a picture. The sun is a small hard-edged disc on its true height curve for the farm's latitude and date. The sky behind it is a flat tint from the real sun height and cloud cover (no glow). The spray window is a clear block with its times written inside. Drag a thumb from 5 am to 8 pm: the sun moves, the tint shifts, the four figures roll, and the block says "Good", "Too windy" or "Rain soon". Let go on another good hour and the headline offers "Move spraying to 5:15 pm". It feels alive because everything answers one finger. It is light: about 16 hourly points, one SVG path, no network calls while dragging, no WebGL.

### (f) Avoid

- Three rings or a made-up "farm score 87" (Whoop). A score hides the reason a farmer needs.
- Boxes of equal size with an icon, a label and a number each. That grid is the clearest "AI dashboard" sign.
- Weather gradients in orange and purple (Mercury, Hello Weather listings), 3D cartoon weather, emoji suns.
- "Good morning, Ramesh" as the biggest text. It spends the best space on nothing.

---

# 2. My farm

### (a) References

| Reference | File | Seen how |
|---|---|---|
| OneSoil Scouting, id1458134040 | `sheet-onesoil.jpg` | [SAW, listing] |
| AllTrails, id405075943 | `sheet-alltrails.jpg` | [SAW, listing] |
| Airbnb listing in Vijayawada, airbnb.co.in/rooms/41619871 | `mf-airbnb.jpg`, `side-mf-phones.jpg` | [SAW] |
| Komoot route page | `mf-komoot.jpg`, `mf-komoot-2.jpg`, `side-mf-phones.jpg` | [SAW] |
| Tesla energy screen, id582007913 | `sheet-tesla.jpg` | [SAW, listing] |
| Gentler Streak, id1576857102 | `sheet-gentler.jpg` | [SAW, listing] |
| What the industry looks like: FieldView, John Deere, xarvio | `sheet-fieldview.jpg`, `sheet-deere.jpg`, `sheet-xarvio.jpg` | [SAW, listing] |

### (b) Composition

- **OneSoil field page:** field picture about 355 px high, then a "History" strip: small cut-outs of the *same field shape*, each with date, value and change since last time ("Sep 10, 0.41, +0.04"). The chosen one has a thin black outline. Best farm-specific pattern I found. Its weakness: raw index numbers mean nothing to most farmers.
- **AllTrails:** photo fills 45% of the screen, then name, then four facts in a 2x2 with about 30 px figures, two actions fixed at the bottom (y about 770). Its "Tour" screen is a full-screen real photo with the height profile as the scrubber: move along the line, the photo changes.
- **Airbnb phone** [measured]: photo y 73-333, name 22 px, then **three facts in one row split by thin lines**, main button 342x48 fixed at y 780. **Desktop:** content 1120 wide at x 153; photo 560x476 plus four at 272 wide; sticky action column on the right from x 899.
- **Komoot desktop** [measured]: 48 px title, action column 460 wide at x 956, sticky section tabs. Facts in one line: time, distance, climb.
- **Tesla energy:** figures pinned to the real object with hairline leaders. No legend, no boxes.
- **Gentler Streak:** your line drawn inside a green band of what is normal for you. Inside the band means fine. Readable without understanding the unit.

### (c) Colour, type, numbers

- Airbnb: white, ink `rgb(34,34,34)`, secondary `rgb(108,108,108)`, headings weight 500 not 700. Calm comes from the weight.
- OneSoil, FieldView, xarvio and Deere all use red-yellow-green fills at full strength. That is the look to beat: it shouts, it hides the ground, and it fails colour-blind users.

### (d) Motion

Airbnb's photo gallery fades through an empty white screen (frame at 238 ms). Ours should not: the field picture itself should grow from the list row into the page.

### (e) Our layout [PROPOSED]

**Phone, fields list**

- y 56-356 (300 px): satellite picture of the whole farm, edge to edge, white 2 px outlines, field names on the ground.
- Then one row per field, 96 px: the field's true outline at left, **all drawn to one scale** so the big field looks big; name 20 px; "Chilli, day 74"; health in a word ("On track", "Behind in one corner"); next job at right. Hairline between rows.
- Last row: "Add a field".

**Phone, field detail**

| y | Height | Content |
|---|---|---|
| 0-420 | 420 | Field from above, edge to edge (50% of the screen). Back and share as 44 px solid white squares |
| 420-516 | 96 | **Season line** directly under the picture, joined to it: growth against a pale band of what is normal, one tick per clear satellite pass |
| 516-600 | 84 | Name 30 px and the verdict, 17 px: "Growing as expected, except the east corner." |
| 600-672 | 72 | Three facts, thin dividers: acres, crop day, days to harvest |
| 708-780 | 72 | Fixed bar: "Add a job" (primary), "Take a photo" |

Below: coming jobs, season timeline by stage, weather for this field, what to plant next, records.

**Desktop:** picture and season line at x 0-920, y 64-900, sticky. Right column x 968-1376 (408 wide) scrolls: verdict, facts, jobs, weather, planting. Primary action stays at the top of that column. The list view uses the same split with rows at right, and hovering a row outlines its field.

**Memorable idea: the field in its real squares.** The free satellite sees the ground in 10x10 m squares. One acre is about 40 of them. Instead of blurring them into a smooth heat map, draw them crisp over the picture, as honest pieces of his land. Drag along the season line and each square changes from bare earth through young green to deep green to straw. Cloudy passes show those squares hatched. Tap one: "This corner has been behind since 12 November" and "Walk me there". A 2.4 acre field is about 97 squares; 25 passes is about 2,400 small numbers, so a whole season arrives in a few kilobytes and plays with no loading. It also echoes the eighty grains on the home page.

Honesty limits to build in: squares on the edge mix with the neighbour's crop, so draw them paler and leave them out of the verdict. Below about half an acre (about 20 squares), say the satellite view is rough. In the rainy season there may be weeks without a clear pass; show the gap.

Use one scale from straw to deep green, not red-yellow-green. Mark a weak patch with an ink outline and words.

### (f) Avoid

- "NDVI 0.41" as a headline. Say it in words; keep the number one tap deeper.
- Dashboard of report boxes with "View more" links (FieldView), dense bordered tables on phone (Deere).
- Showing 5 cm detail the satellite does not have, or sharpening the picture with AI.
- Three icon-in-a-circle feature boxes (`mf-eosda-1.jpg`), the stock agritech template.

---

# 3. Maps

### (a) References

| Reference | File | Seen how |
|---|---|---|
| Zoom Earth | `map-zoom-live-point.jpg`, `side-zoom-phones.jpg` | [SAW] |
| Apple Maps on the web, over Guntur district farmland | `map-apple.jpg`, `map-applephone.jpg` | [SAW] |
| Windy | `map-windy-detail.jpg`, `map-windy-p.jpg` | [SAW] |
| NASA Worldview | `map-worldview.jpg` | [SAW] |
| Felt (Sentinel-2 crop map) | `map-felt-click.jpg` | [SAW] |
| Esri Wayback (hidden gem) | `map-wayback.jpg` | [SAW] |
| Also: OneSoil public map, Google Earth Engine Timelapse, Planet Stories | `map-onesoil.jpg`, `map-timelapse.jpg`, `map-planetstory.jpg` | [SAW] |

### (b) Composition

- **Apple Maps phone** [measured]: nothing on the map except one 44x88 stack at x 336, y 20 (map type, my location) and a bottom sheet from about y 720. The map owns 85% of the screen. The bar to match.
- **Zoom Earth phone** [measured at 390x844]: round 40 px controls at right, a 52 px layer button at (332, 700), a timeline docked at the bottom (play 54x60 at y 764). Tap the ground and a small forecast table drops in at the top, day rows 34 px apart. The time line and the point card never cover each other.
- **Zoom Earth desktop** [measured]: layers at left (174 wide from x 6, y 66), time control centred at the bottom (228 wide), tools down the right edge in 40 px buttons, point card about 300x280 at top right.
- **Worldview desktop** [measured]: full-width time bar about 61 px high; blue ticks mark days that have pictures. Layer list 286 wide, and far too dense.
- **Windy:** touch the map and a flag on a thin pole gives value and direction at that exact spot. Clearest point reading of all. The rest is crowded: about 11 layer names, two button rows, a model picker and an advert.
- **Wayback:** "Only versions with local changes". It removes dates where nothing changed at this place. We should do the same with cloudy passes.

### (c) Colour and type

- Apple's imagery is slightly dark and quiet, so white controls and outlines stand out. Do the same with map filters: a little less saturation and brightness.
- Zoom Earth panels are `rgba(27,35,44,.7)` with 24 px blur. It looks good but it is glass. Ours: solid white, 3 px corners, one soft shadow only where a control sits on the picture.
- Zoom Earth prints the value beside each place name (22 degrees under Guntur). That is better than a legend.

### (d) Motion

- Windy swaps the whole colour field in under half a second and keeps the map still. Zoom Earth menus fade in under 231 ms. Moving wind dashes are the only constant motion on either site, and they carry data.

### (e) Our layout [PROPOSED]

**Phone, 390x844:** the map fills everything between the bars.

- Top left: search, 48 high, 278 wide, solid white. Top right: one 44x88 stack for layers and my location.
- Bottom, y 692-780: time bar, 88 high, solid white. Play at left, the date at 20 px, and one tick per clear picture; cloudy dates are faint hatched ticks.
- Tap the ground: a sheet of 180 px rises above the time bar with one 40 px figure, one sentence and two actions ("Save as my field", "See history"). The marker stays in the visible part of the map; move the map if needed.
- Layers open as a 300 px sheet: four large pictures of *this* place in each layer (Photo, Crop health, Water, Rain), not a list of names. Maximum four; the rest under "More".

**Desktop, 1440x900:** one 360 px panel at left, solid white, y 64-900 (OneSoil's public map uses the same 360). It shows layers, and turns into the point reading when you click. Never two panels. Time bar from x 360 to 1440, 72 high. Tools: one 44 px column at right.

**Memorable idea: hold to see before.** One button in the time bar, "Hold: 9 Dec". Press and the same ground becomes the earlier picture; let go and it is today again. Astronomers find moving objects this way: flicking between two pictures in exact register makes any change jump out. After you let go, only the parcels that changed keep an outline and a figure: "greener", "cut", "flooded". It is quick because both pictures are already loaded and only one layer's opacity changes (about 120 ms). It works with one thumb and needs no slider, no split screen and no second map. Give it a tap-to-switch version for people who cannot hold.

### (f) Avoid

- Rainbow scales with a legend in the corner. Put values on the ground.
- Split-screen sliders on phones; the handle fights with dragging the map.
- Floating glass panels on every edge, neon outlines, a spinning globe on load.
- A pop-up explaining the page before it can be used (OneSoil), "database" labels such as SYMB_CLASS (Felt).
- Dates with no usable picture. Hide or hatch them.

---

# 4. Markets

### (a) References

| Reference | File | Seen how |
|---|---|---|
| Google Flights price insight, from Google's own blog | `mk-gblog-2.jpg` | [SAW, still image] |
| Robinhood, robinhood.com/us/en/stocks/AAPL | `mk-robinhood-hover.jpg`, `mk-robinhood-p.jpg`, `mo-robin-burst.jpg` | [SAW] |
| Hopper, id904052407 | `sheet-hopper.jpg` | [SAW, listing] |
| Metaculus (hidden gem for likely ranges) | `mk-metaculus-p.jpg` | [SAW] |
| Kalshi, temperature market | `mk-kalshi2.jpg`, `side-mk-phones.jpg` | [SAW] |
| Polymarket | `mk-polymarket.jpg` | [SAW] |
| TradingView, rice futures | `mk-tv3.jpg` | [SAW] |
| Apple Stocks, Groww, Zerodha Kite, Sencrop water chart | `sheet-applestocks.jpg`, `mk-groww.jpg`, `sheet-kite.jpg`, `sheet-sencrop.jpg` | [SAW] |

### (b) Composition

- **Google Flights** solves our exact problem. A sentence ("Prices are currently high"), then a three-part bar with the current price as a marker with its own label, then the usual range in words. The word comes first and the chart is evidence.
- **Hopper:** "**Wait** for a better price", how much it could save, then one button: "Watch". The action when the answer is "wait" is a price alert. We need that too.
- **Robinhood phone** [measured]: name and price stacked at y 88-168, 32 px; chart about y 260-455; period buttons 28 px high at y 499; main button 366x44 fixed at y 776. **Desktop:** chart about 1040 wide from x 24, order panel 330 wide at x 1085, sticky. A dotted line runs across at the previous close, so up or down is read by position.
- **Kalshi:** rows of outcome ranges, 65 px apart on desktop, big figure at right, unlikely ones greyed to 20% black. **Polymarket:** lines end in a label with name and value, so no legend.
- **Metaculus phone:** estimate in one line, with a small hill-shaped curve under it. Smallest honest picture of a range I found.
- **TradingView:** the crop itself is the logo (three rice grains), then name, then price with its unit and "End-of-day data" badge. Good freshness labelling.
- **Apple Stocks:** name, small line, price. Three columns, nothing else.

### (c) Colour, type, numbers

- Robinhood 32 px weight 500, Groww 24 px, TradingView 36 px weight 600. All keep figures plain and put the change in colour only. We can go far bigger because we have one price that matters, not a portfolio.
- Kalshi's condensed figures let "77%" be heavy without being wide. Same trick with Archivo's width axis.

### (d) Motion

Digits roll in under 285 ms as you move along the line; the part of the line on one side of your finger pales. Loading a new period on Robinhood shows a grey mountain shape for over half a second; keep the old line on screen instead, then redraw.

### (e) Our layout [PROPOSED]

**Phone, daily prices**

| y | Height | Content |
|---|---|---|
| 56-104 | 48 | Paddy, Tomato, Chilli as plain text tabs with a 2 px underline |
| 104-128 | 24 | "Best near you, Guntur yard, 24 Dec" 14 px |
| 128-224 | 96 | The price, 84 px narrow Archivo, "per quintal" beside it at 17 px |
| 224-280 | 56 | One sentence: "Rs 310 above your usual yard, 22 km further." |
| 296-780 | 72 each | Market rows |

**Each market row uses Apple Weather's daily bar**: name and distance at left, then a line from today's lowest to highest price with a tick at the most common price, **all rows on one shared rupee scale**, then the common price at 22 px. You see the best yard and the riskiest yard without reading a digit. Star at far right.

**Phone, one market:** verdict sentence (30 px) at y 104; then price and change; chart y 260-560 edge to edge. The past is a solid 2 px ink line, today's price a dotted level line across everything, the future a widening band in two tints with its end values written on it. Period buttons 44 px high. Fixed button: "Sell now or wait".

**Desktop:** chart 960x440 at x 64. Right column, sticky, x 1064-1376 (312 wide), is **"Your lot"** where a broker would put the order form: quintals, money today, likely money later, "Tell me when it reaches", "Record a sale". Other yards as rows beneath the chart.

**Supply by region:** ranked district rows, not a coloured map: arrivals today as a bar against a tick at the usual level, "38% more than usual". Link to Maps for the picture.

**Memorable idea: twenty bags.** On "Sell now or wait" the farmer enters his quintals. Today's money is a level line, certain and solid. Twenty gunny bags stand on the chart at the money he might get on a later day; bags above the line take the crop's colour, bags below go grey. "On 14 January, 13 of 20 bags pay more than today." Drag the day and the bags restack within about 400 ms. Switch on storage cost and weight loss and the whole stack sinks: "now 9 of 20". A chance becomes something you count, in his own trade's unit. Twenty small shapes and transforms only, so it is cheap to run.

Evidence [READ]: research on bus arrivals found counted dots helped people decide better than a plain time (that study used 50 dots, against a text and no-uncertainty control), and an earlier paper recommended low-count dots. A 2021 study was mixed on whether dots beat other charts for decisions. So this is well founded, not proven for farmers; test it with a few.

**Condition:** needs real forecast steps (many percentiles) or real past seasons to count. If the backend only gives a low and a high, do **not** draw twenty bags, because that would invent the shape between them. Use the Google Flights bar, or count past seasons instead: "In 7 of the last 10 years, January paid more than December."

### (f) Avoid

- Candlesticks, volume bars, dark trading-terminal look. This is a farmer choosing a day, not a day trader.
- "SELL" in capitals or a confident arrow. Say what is known, how sure, and what waiting costs.
- A single predicted price without its range.
- Prices without date, yard and unit. Yard prices are daily; never fake a "live" pulse.
- Green and red as the only sign of up and down; use a plus/minus and an arrow.
- Yes/No betting styling. Kalshi's rows are useful, its mood is not.

---

## The 8 images to look at first

1. `sheet-rivian.jpg`: white ground, one object, one figure
2. `sheet-tideguide.jpg`: the day as one curve
3. `sheet-appleweather.jpg`: one fact, then bars on a shared scale
4. `sheet-onesoil.jpg`: history as cut-outs of the same field
5. `sheet-alltrails.jpg`: real picture driven by a line (second row, first screen)
6. `side-zoom-phones.jpg`: phone map, time bar and point card together
7. `mk-gblog-2.jpg`: sentence, bar, usual range
8. `mk-robinhood-hover.jpg`: digits rolling, line paling, level line

## Sources read, not seen as product

- Apple, Behind the Design: Flighty: https://developer.apple.com/news/?id=970ncww4
- Apple Design Awards 2026: https://apple.com/ca/newsroom/2026/06/apple-reveals-winners-of-the-2026-apple-design-awards
- Flighty states: https://techcrunch.com/2022/09/08/flightys-app-will-bring-flight-tracking-and-more-to-your-ios-16-lock-screen/amp/
- Dots and bus decisions: https://idl.uw.edu/papers/uncertainty-bus
- Kay et al., When (ish) is My Bus: https://vis.mit.edu/classes/6.859/readings/pdfs/Kay-WhenishIsMyBus.pdf
- Kale et al., mixed result: https://arxiv.org/abs/2007.14516v3
- meteoblue spraying window (red unsuitable, yellow less suitable, green suitable, 6-hour blocks): https://content.meteoblue.com/en/private-customers/website-help/agriculture/spraying-windows/
- WMO on Indian farmers and forecasts: https://wmo.int/resources/meteoworld/meteoworld-october-2026/how-indian-farmers-use-weather-forecasts-plan-weeks-ahead
