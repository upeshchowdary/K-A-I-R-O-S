# Inside pages: money, inputs, eye, ask and call, compare, and the quiet pages

Reference research, 23-24 December 2026. Screenshots are in this folder.

**How to read the marks**
- **[M]** measured by the capture script in a real browser (exact pixels, colours, transitions)
- **[S]** seen by me in a screenshot; sizes given with [S] are worked out from the picture, about ±5%
- **[R]** read, not seen
- **[K]** general knowledge, not checked in this session
- **Proposal** = my design advice, not something a reference does

App Store and Play pictures are the makers' own marketing screens. They show true layouts, but not motion, and they are often enlarged or staged. The live, measured references are Mercury, Wise, GOV.UK, Duolingo web, ChatGPT and Perplexity (start screens only), Our World in Data and Linear's site.

---

## 0. What holds for every page

### 0.1 What makes 2026 products look alike (seen again and again)

| Pattern | Where I saw it | Verdict for us |
|---|---|---|
| Cream ground, serif with one word in *italic*, small monospaced capitals | Origin, Monarch, Wispr, Pi, partly Perplexity | This is the current "AI-made" uniform. Never |
| Soft blue, lilac or pink gradient cloud behind the screen | Copilot Money, ChatGPT store art, ProjectionLab, Superhuman | Never |
| A glowing ball for voice | ChatGPT, Apple's Siri page | Never. Use something from the farm |
| Sparkle icon for "AI" | Expensify, Origin, Plantix, Google, Superhuman | Never. Say what the thing does |
| Floating see-through pill for the tab bar | Monzo, Wise, Linear, Superhuman, Cash App | Never. In Cash App's own store picture the pill **covers the Buy button** (`sheet-cashapp.jpg`, last picture) |
| White rounded card for every group | Copilot, Origin, Plantix, PictureThis | Never. Use hairlines and space |
| Emoji as category icon | Copilot, Monarch | Never |

What is rare, and still looks expensive: a real photograph doing a job, one very large number, full sentences in plain words, hairline rows, one colour with a fixed meaning.

### 0.2 The real first screen is about 660 px tall, not 844

The script's phone (iPhone 14 Pro in a browser) reports a **393 x 660** visible area [M]. The browser's own bars take the rest. In every phone layout below, the answer and the main button must sit above **y = 660**. The 844 px layout is the installed or full-screen case.

### 0.3 Sizes (proposal, Archivo)

| Use | Phone | Desktop | Weight |
|---|---|---|---|
| The one figure of the page | 52/52 | 72/72 | 600, tracking -0.02em |
| Second figures | 28/32 | 32/36 | 600 |
| Page title or verdict sentence | 28/32 | 36/42 | 600 |
| Row title, body | 17/24 | 16/24 | 500 / 400 |
| Small facts | 15/20 | 14/20 | 400 |

- Nothing under 15 px on the phone. Mercury uses 12 px table heads [M]; that is fine at a desk and wrong in a field at noon.
- Touch targets 56 px tall for main buttons, 48 px for all others. Mercury's phone "Send money" is only **266 x 32** [M]; GOV.UK's radio is **44 x 44** [M].
- Rupees: Indian grouping (₹1,84,500), no paise, tabular figures, minus sign before ₹. Mercury, Monzo and Revolut all make the decimals smaller and quieter [S]; we do better by dropping them.
- Check before building: that our Archivo file has tabular figures and the ₹ sign. I did not check.

### 0.4 Colour with one meaning (proposal)

- Ink = normal. Money going out is ink, never red. Mercury does this: money in is green, money out is plain ink [S].
- Leaf green = money in, yes, fits.
- Turmeric = waiting, owed, not sure.
- Chilli red = a real loss, a "do not", a stop. Nothing else.
- Sheet blue = the one main action, and the surface where money and produce lie.
- Every colour also has a word or a sign, so it works in sun glare and for colour-blind users.

### 0.5 Motion (proposal, set beside what I measured)

| Moment | Measured in references | Ours |
|---|---|---|
| Press | - | 80 ms darker ground, no shrink |
| Hover | Mercury 160 ms ease-out [M]; Wise buttons 150 ms ease-in-out [M]; Linear 100 ms [M] | 140 ms ease-out |
| Row opens | Mercury summary height 150 ms [M] | 180 ms |
| Panel or sheet in | Wise fee panel: fading in at about 230 ms, settled by about 370 ms after the click [S, frames about 120 ms apart] | 280 ms in, 180 ms out, `cubic-bezier(.2,.8,.2,1)` |
| Number changes | Family moves the commas as digits are typed [R] | digits roll 240 ms, only the ones that changed |
| Next step in a form | Family: "Continue" turns into "Confirm" keeping the shared letters; tabs travel in the direction of the tab [R] | same idea, 200 ms |

Family's essay gives **no** durations [R], so anyone quoting "Family's timing" is guessing.
Reduced motion: every moment above becomes an instant change. The final state is always in the page first; motion only reveals it.

### 0.6 One object that ties the app together: the slip (proposal)

Farmers already trust a paper slip from the weighbridge and the shop. Make that the **only** raised thing in the app.
- White paper, 3 px corners, one torn edge, one soft contact shadow, lying on the page.
- Rule: *a slip on screen means something is about to be saved or was saved.* It is used for: add expense or sale, receipt confirm, assistant "save this?", action approval, scheme application.
- Same order every time: what, how much, when, who. Then **Change** on the left and **Save** on the right.
- After saving it slides into its row in the ledger (320 ms) and "Undo" stays for 10 seconds.
- This is one deliberate exception to "no cards". The owner should agree to it first.

---

## 1. Money

### (a) References

| Reference | Address | File |
|---|---|---|
| **Mercury** public demo, live [M][S] | demo.mercury.com | `mercury-demo.jpg`, `mercury-tx-detail-click.jpg`, `mercury-insights.jpg`, `mercury-insights-ph.jpg`, `mercury-tx-ph.jpg` |
| **Khatabook** [S] | App Store, India | `sheet-khata.jpg` |
| **Copilot Money** [S] | copilot.money, App Store | `copilot-site.jpg`, `sheet-copilot.jpg` |
| **Monarch** and **Origin** (money-flow drawing) [S] | App Store | `sheet-monarch.jpg`, `sheet-origin.jpg` |
| **Cash App** (typing an amount) [S] | App Store | `sheet-cashapp.jpg` |
| **Monzo** [S] | App Store UK | `sheet-monzo.jpg` |

### (b) Composition

- **Mercury Insights, desktop:** one big net figure, then money in and money out smaller **on the same baseline**, then plain sentences on the left third and the chart on the right two thirds. Nothing is boxed. This is the best money page I saw. [S]
- **Mercury Insights, phone:** net figure alone on its line, in and out side by side below, then the chart. [S]
- **Mercury ledger:** 50 px rows [M]; three totals sit above the list and answer "so what?" before the detail. Clicking a row opens a panel at the right, about 424 px wide (29% of the screen), while the row stays marked in the list [S].
- **Mercury ledger on the phone is a failure worth learning from:** the Amount column starts at **x = 529 on a 393 px screen** [M]. You see who, never how much.
- **Khatabook:** two fixed columns, "You gave" and "You got", with the running balance as a small tag on every entry. Two buttons fixed at the bottom, red "You gave" and green "You got", each about 44% of the width [S]. No form has to ask "expense or income?", because the button already said it.
- **Cash App:** the amount is the screen: figure about 90 px tall, own number pad, two equal buttons at the bottom [S].
- **Copilot:** spending line against a dotted "should be here" line, with one small flag saying "$268 under" [S].
- **Origin and Monarch:** ribbons show where money went. Clear on a wide screen. On Monarch's phone picture there are 15 or so labels at tiny size and it stops being readable [S].

### (c) Colour, type, numbers

- Mercury: white, near-black text, page title 28 px at weight 380, body 16 px at weight 360, one blue (82,102,235), pill buttons 32 px tall [M]. Green only for money in.
- Monzo: rows about 68 px tall, coming payments sit greyed at the top of the same list [S]. Good for part-payments due.

### (d) Motion

Mercury: tabs 160 ms ease-out, totals strip opens in 150 ms [M]. Loading shows grey bars at the exact place of each cell, so nothing jumps [S].

### (e) Our page

**Phone, 390 x 844**
1. 0-99: status bar and top bar (52 px). Crop and season as plain text: "Paddy, this season".
2. 112-232: "Profit so far", then the figure at 52 px. Below it, one line: "Sold ₹… - spent ₹…". If money is still owed: "₹… of this has not reached you", in turmeric.
3. 248-520: **the sheet**, full width, 272 px tall. See the idea below.
4. 536-592: two buttons, 171 x 56 each, 16 px margins, 16 px gap: **Money out** | **Money in**. They stay at the bottom of the screen when scrolling.
5. Then "Still to come": credit and part-payments. One row each: name, ₹ left of ₹ total, date, thin bar for the part paid.
6. Then "Day by day": one row per day, 56 px. Left: day and what. Right: amount. **Balance after that day** in small text under the amount, as Khatabook does. A day bar grows left (out) or right (in) from a middle line.
7. Then "Saved, and proved": only savings with a bill or a price behind them. Each row says what it is compared with.

**Add an entry:** tap "Money out" and a slip rises. Amount first (52 px, own number pad with 64 px keys), then three likely categories from this farmer's own history, then "Paid" / "Credit" / "Part". Date is today unless changed. Three taps for a normal entry.

**Desktop, 1440 x 900**
- Left 0-88 rail. Content 120-1392.
- Row 1 (y 96-216): profit figure 72 px on the left; sold, spent, owed at 32 px on the same baseline to the right.
- Row 2 (y 248-620): the sheet, 820 px wide, on the left; "Still to come" 420 px wide on the right, hairlines only.
- Row 3: ledger, full width, 52 px rows, columns: date, what, who, out, in, balance. The two amount columns are always visible. A click opens a 424 px panel on the right; the list does not move.

**The memorable idea: "Out of every ₹100 you sold".** One hundred real rendered grains lie on the blue sheet. Each grain is one rupee in a hundred. They sort themselves into labelled groups: labour 31, fertiliser 18, commission 6, **yours 27**. Tap a group: the others dim, the ledger filters to it, and the label shows the true amount. It continues the home page's money scene, nobody has to read a chart, and it can be explained to a neighbour.
- Fast: one small sprite picture with about 12 grain poses, 100 placed images, moved by transform only, 600 ms once. No 3D on the page. The sorted state is drawn first.
- Honest: round so the groups always add to 100. If there is a loss, the "yours" group is empty and the missing rupees show as outlined grains in chilli red.

### (f) Avoid

Ring charts, ribbon diagrams on the phone, red for ordinary spending, sideways-scrolling tables, "Welcome, Jane", a health score out of 100, percent badges with no "compared with what".

---

## 2. Inputs

### (a) References

| Reference | Address | File |
|---|---|---|
| **Wise** price and fee panel, live [M][S] | wise.com/gb/send-money | `wise-calc.jpg`, `wise-fees-burst.jpg`, `wise-calc-ph2-s0.6.jpg` |
| **Yuka** [S] | App Store | `sheet-yuka.jpg` |
| **Ramp** receipt camera and approvals [S] | App Store | `sheet-ramp.jpg` |
| **Expensify** and **Dext** (receipt to fields) [S] | App Store | `sheet-expensify.jpg`, `sheet-dext.jpg` |
| **Instacart** (choose by picture; steps on a line) [S] | App Store | `sheet-instacart.jpg` |
| **Stripe Checkout** demo (total worked out) [S] | checkout.stripe.dev | `stripe-demo2-burst.jpg` |

Google Flights: the results page never loaded for the capture browser, only the empty form (`gflights-ph2.jpg`). What I say about its results is [K].

### (b) Composition

- **Wise:** two very large numbers, then two quiet facts (when it arrives, total fee), then one full-width button of 494 x 48 [M]. The fee is a link that opens a breakdown with **two tabs: Breakdown and Comparison** [S]. A small lock tag says the price is guaranteed for 24 hours [S]. This is the model for a quote: *price, when, what is inside it, how long it holds.*
- **Yuka:** product picture, name, then one coloured dot with one word ("Bad", "Excellent"). Below, reasons in two groups, Negatives and Positives, about 72 px a row: picture, name, short reason, amount, dot [S]. Then the better alternative beside the bad one, with an arrow [S]. The verdict takes under a second to read.
- **Ramp camera:** the receipt fills the screen; three controls only [S].
- **Dext:** after the photo, the picture stays as a strip at the top and fields slide over it; each bill is "To review" or "Ready" [S].
- **Instacart:** "how ripe?" is answered by three photographs, not words [S].

### (c) Colour, type, numbers

Wise: page 18 px body, amounts 52 px [M], heavy face, dark green on white, one lime button. Prices are the largest thing on the page and everything else is 14-18 px. Yuka uses four dot colours, always with the word.

### (d) Motion

Wise buttons 150 ms, header links 350 ms with a strong curve [M]; fee panel settles by about 370 ms [S].

### (e) Our page

**Phone**
1. Title: "What you need before 20 January" (28 px). The date comes from the crop stage.
2. **Stock as real bags**, full width, one band per input, 96 px tall. Left: name and "Need 6, have 2". Right: six bags in a row; the ones in the store are photographs, the missing ones are thin outlines. People count bags. They do not read bars.
3. Main button at the bottom, 358 x 56: **Check a purchase**. Next to the title, a 56 px camera button: **Photo of a bill**.
4. Below: quotes, then group buying.

**Check a purchase - the answer screen**
1. 99-300: the answer as one sentence, 28 px, on a full-width flat colour band (green, turmeric or red ground at low strength, ink text). One of the seven answers, always worded as an instruction.
2. 316-372: "₹… for this field" against "₹… if you do what we say". Two figures, 28 px, same baseline.
3. Then reasons as Yuka does: "Against" first, "For" second, each row with the number behind it and its source.
4. Then the better choice: this → that, as two pictures with an arrow.
5. Bottom: **Do this** and **Buy anyway** (kept visible; a farmer may know something we do not, and the reason is worth recording).

**Quotes side by side:** rows per shop, not columns, on the phone. Sorted by *cost delivered to your field for the amount you need*. Each row: shop, big total, small line "₹ per kg - transport ₹ - holds until Friday". Cheapest has a bar of zero; the others show only the **extra** ("+₹340"). On desktop: three columns with a fixed first column, differences in ink, equal values in grey.

**Group buying:** one lorry or one pallet drawn as slots. Filled slots carry neighbours' names or initials, empty ones are outlines, and the price for each step is written on the slot that unlocks it ("at 40 bags: ₹… a bag"). Show the date it closes and what happens if it does not fill.

**Desktop**
Left 760 px: needs. Right 480 px: the check panel, always open, so a price can be tested while looking at stock. Receipt confirm uses the full width: photo 560 px on the left, lines on the right.

**The memorable idea: the bill reads itself out, line by line.** After the photo, each line of the farmer's own bill lifts out of the picture and becomes a row: **above, the strip of the real photo; below, what we read** ("Urea 45 kg, 2 bags, ₹…"). The farmer compares ink with text and taps the tick or the wrong number. Lines we are unsure about come first, in turmeric. The last row checks the sum: "Adds up to the total on the bill" or "₹40 does not match".
- Fast: it is one photo shown several times through a window (CSS), no extra pictures. 40 ms apart, 240 ms each.
- Honest: strips need line positions from the reader. If they are missing, show the full photo with a marker beside it. Do not fake strips.

### (f) Avoid

Progress bars for stock, "AI is reading your receipt" with sparkles, hiding the photo after reading, a score out of 100, stars for shops, red crosses over products by brand name (legal risk; say what is wrong for *this field*).

---

## 3. Eye

### (a) References

| Reference | Address | File |
|---|---|---|
| **Seek by iNaturalist** [S] | App Store | `sheet-seek.jpg` |
| **Merlin Bird ID**, Cornell Lab, the hidden gem [S] | App Store | `sheet-merlin.jpg` |
| **Halide** [S] | App Store | `sheet-halide.jpg` |
| **Google Lens** [S] | App Store, Google app | `sheet-google.jpg` |
| **PictureThis** [S] | App Store | `sheet-picturethis.jpg` |
| **Plantix**, the direct rival [S] | Google Play, India | `sheet-plantix.jpg` |

### (b) Composition

- **Seek:** full-screen camera. Near the top, a level name ("Species"), the current best name, and **seven dots that fill as it gets more certain** [S]. The seven match the ranks from kingdom to species [K]. It gives a useful broad answer early and never shows a percentage.
- **Merlin:** a live ranked list with a photograph for each suggestion; the current best row turns yellow [S]. When it lists birds, each has a **bar for the months of the year with "now" marked**: how likely is this here, today [S]. Its fallback is questions answered with pictures: "What size?", "What colours?", "3 of 5" [S].
- **Halide:** nothing covers the picture. All controls sit below it. Focus shows as a magnifier circle, and a ruler for distance [S].
- **Lens:** four corner marks, picture darkened outside them, answer sheet starts at about 60% of the height so the photo stays visible [S].
- **PictureThis:** a line down the middle of a leaf, sick on one side and healthy on the other [S].
- **Plantix:** names the disease **and a treatment chemical** in small floating boxes on top of the photo [S]. Their store picture suggests an antibiotic from one photo. That is exactly the trust problem we should beat.

### (c) Colour, type, numbers

Camera screens are black with white controls; the crop is the only colour. Halide uses one yellow for anything active. Shutter about 70 px.

### (d) Motion

Store pictures show none. Seek's dots fill live [K].

### (e) Our page

**Phone, camera**
1. Picture from the very top to y = 640, 390 wide. Nothing over the middle.
2. Top left close (48 px). Top centre one line that changes with what the camera sees: "Move closer", "Too dark", "Hold still", "Good". One instruction at a time.
3. 640-690: switch **Leaf | Bag or bottle**, two words, 48 px tall, underline moves in the direction tapped.
4. 700-790: gallery (48), shutter (76, white, 3 px ink ring), torch (48).

**Phone, result**
1. Photo stays, shrinks to 390 x 340 at the top (280 ms). It is the same picture; it never disappears.
2. **Certainty steps**, one line under the photo: Plant - Kind of problem - Disease. Filled up to where we are sure. Words, not percent.
3. Answer, 28 px: "This looks like rice blast." If it is not certain: "This is a fungus. We are not sure which one." with three photo choices, 171 px wide, "Which looks most like yours?"
4. "Is it likely now?" A 12-month bar with today marked, from real weather or season data only.
5. What to do, as steps. **First step today without spraying.** Spraying comes with the approved product type, the dose from the label data, and the days to wait before harvest. If we do not hold label data, say "show this to the officer" and offer the call.
6. Bottom: **Save to field 2** and **Ask about this**.

**Bag or bottle:** same frame; the answer is the purchase check from section 2.

**Desktop**
Drop a photo or use the webcam. Photo 720 px on the left, fixed; the answer scrolls on the right, 520 px.

**The memorable idea: your leaf against a proven leaf.** One line down the middle of the farmer's **own photo**. Drag it, and the other half becomes a confirmed photo of that disease, matched in size and angle, with "confirmed by …" and the place under it. Drag further and it becomes the next likely disease. The farmer becomes the judge. It is the strongest trust device in the whole app.
- Fast: two pictures and a clip, moved by one value. It works offline if the 15 most common pairs for the three crops are stored (about 40 KB each).
- Needs: a real, licensed, labelled photo set with sources. Without that, do not build it.
- Mark spots on the leaf **only** if the model truly returns places. Never draw decoration that looks like detection.

### (f) Avoid

"98% match", scanning lines sweeping over the photo, green corner glow, boxes floating over the leaf, naming a chemical first, badges and levels.

---

## 4. Ask and Call

### (a) References

| Reference | Address | File |
|---|---|---|
| **Ramp** mileage recorder, the best model for the call bar [S] | App Store | `sheet-ramp.jpg`, second row, middle |
| **Granola** phone call panel [S] | App Store | `sheet-granola.jpg`, second row, left |
| **ChatGPT** voice inside the thread [S], start screen [M] | App Store, chatgpt.com on phone | `sheet-chatgpt.jpg`, `chatgpt-ph.jpg` |
| **Wispr Flow** (listen, then ✕ or ✓) [S] | App Store | `sheet-wispr.jpg` |
| **Superhuman** (speak, draft appears, ✕ or ✓) [S] | App Store | `sheet-superhuman.jpg` |
| **Perplexity** (sources first; dotted voice line) [S] | App Store, site | `sheet-perplexity.jpg`, `perplexity.jpg` |
| **Claude** (a map inside the answer) [S] | App Store | `sheet-claude.jpg` |

Sesame: I saw only the welcome screen (`sesame.jpg`). Going on means accepting terms and giving the microphone, so I stopped.

### (b) Composition

- **Ramp:** while a trip is recorded, a black strip about 76 px tall sits **above** the app and the whole page moves down under it. Left: the live number ("21.4 miles"). Middle: a line growing. Right: one red stop button [S]. The page stays fully usable. Nothing is covered. This is how a call should live over any page.
- **Granola:** a dark panel about 177 px tall over the note: name, time, keypad, mute, speaker, pause, red hang-up [S]. Good set of controls, too tall for "over any page".
- **ChatGPT:** voice is no longer a separate screen. The thread stays, a ball about 70 px wide sits over the input, and the input keeps mute and close [S]. Lesson: **talking and reading are one place.** Start screen: input at y 298-346, 44 px buttons [M].
- **Wispr and Superhuman:** the same confirm pattern: ✕ on the left, wave in the middle, ✓ on the right [S].
- **Perplexity:** the question becomes the page title, then steps, sources, answer [S]. In voice mode, the words being spoken are bright and the ones already said fade [S].

### (c) Colour, type, numbers

User's words in a pale tint on the right; **the assistant's words have no bubble at all** (ChatGPT, Claude) [S]. That is why they read as pages, not as chat. Cards appear only for real objects.

### (d) Motion

ChatGPT's ball moves with the voice [K]. Perplexity's sound line is made of a dot grid in one flat colour, with no glow [S]. Family's "we fly instead of teleport" [R] is the rule for a slip becoming a row.

### (e) Our page

**Ask, phone**
1. The question as a heading, 20/26, weight 600, left. No bubbles at all.
2. The answer: first sentence is the answer, 17/24. Numbers in it are underlined with dots; tap to see where the number comes from (Mercury marks words in its insight text in the same way [S]).
3. A real object when there is one: the price row, the field map, the ledger rows. The same component as on its own page, never a small copy in a card.
4. "From: Guntur market, 23 December" as text. No footnote bubbles.
5. Input at the bottom: 358 x 56, 3 px corners. Camera on the left, microphone on the right (56 px, the largest target; many farmers will speak, not type). **Call** at the top right as a word, not an icon.

**Save?** The slip rises above the input: "Money out, ₹1,200, labour, today, field 2". Each value can be tapped and changed. **Change** left, **Save** right. For money, land or permissions, only a tap saves; a spoken "yes" is not enough, because a noisy field makes mistakes. The assistant reads the slip aloud.

**Call bar, any page, phone:** ink strip directly under the status bar, 56 px, page moves down by 56 px in 240 ms.
- Left 16: what is happening, in words: "Listening", "Checking prices", "Speaking". 15 px.
- Middle: the grain line (below).
- Right: mute 44, end 44 (chilli red, handset).
- Tap the strip: it opens to 200 px with the last two sentences. Pull it down: full Ask page, same conversation.
- The call goes on while moving between pages.

**Desktop:** the same strip across the top, 48 px, or Ask as a 400 px column at the right that pushes the page and does not cover it.

**The voice line is made of grains.** Forty grains lie in a row on the strip. They lift by the real loudness of the microphone, and settle when it is quiet. No ball, no glow, and it is ours. Canvas, 40 images, under 1 ms a frame.

**The memorable idea: it points while it talks.** When the assistant says "your labour cost is ₹18,400", that number **on the page behind the call** gets a hand-drawn turmeric underline at the moment it is spoken. If the number is on another page, the page goes there first. It feels like a person sitting beside you with a finger on your notebook.
- How: the assistant's tools already return ids; the page marks its values with the same ids; the speech stream gives the moment. The underline is one path, 300 ms, gone after 4 seconds.
- Honest: it only underlines values that came from the farm's own data. If timing is not available, underline at the start of the sentence.

### (f) Avoid

A ball, a full-screen dark voice room, sparkles, "Thinking…" with no information (Linear writes what it is doing: "I'm checking the project's current status" [S]), rows of thumbs and share icons under every answer, an assistant with a face.

---

## 5. Compare plans

### (a) References

| Reference | Address | File |
|---|---|---|
| **Apple Weather**, ten-day range bars [S] | App Store | `sheet-weather.jpg`, middle |
| **Guesstimate**, public model, hidden gem [S] | getguesstimate.com/models/314 | `guesstimate.jpg` |
| **Our World in Data** [M][S] | ourworldindata.org/grapher | `owid-unc.jpg`, `owid.jpg` |
| **Apple** iPhone compare [S] | apple.com/iphone/compare | `apple-compare-s1.jpg`, `apple-compare-ph-s1.jpg` |
| **ProjectionLab** public page [S] | projectionlab.com | `projlab-site-s1.jpg` |
| **Betterment** [S] | betterment.com/investing | `betterment-s1.jpg` |

Not reachable: the NYT rent-or-buy calculator (refused the capture browser), Google Flights results, ProjectionLab's sandbox (needs sign-up).

### (b) Composition

- **Apple Weather:** each day is one row about 47 px tall: low number, bar, high number. **All bars lie on one shared scale**, so a hot day is simply further right. A white dot marks now [S]. It is the clearest low-middle-high drawing in the world, and people already know it.
- **Guesstimate:** every number carries its range under it ("120, 90 to 160") and a tiny shape; arrows show which numbers feed the total [S]. Ugly but honest.
- **Our World in Data:** solid line for what was measured, **dotted line for what is projected**, and the scenario is named in the subtitle [S].
- **Apple compare:** three columns on desktop, only **two on the phone**. Each row starts with a huge value; missing things are a plain dash [S].

### (c) Colour, type, numbers

Apple compare: 17 px body [M], values very large, hairline per row. The colour comes only from the product pictures.

### (d) Motion

None seen beyond hover. That leaves room for us.

### (e) Our page

**Phone: plans are rows, not columns**
1. Title: "Three plans for field 2" (28 px).
2. One scale line across the full width with **₹0 marked by a vertical ink line running through all plans**. Loss is left of it, profit right. This line is the page.
3. Each plan, 132 px tall, full width, small crop photo 56 px at the left:
   - Name, 17 px, weight 600.
   - The **bad-year figure and the middle figure in the same size**, 28 px. The good-year figure is smaller. Farmers go under because of bad years, so do not hide it.
   - Bar on the shared scale: thin from low to high, thick mark at the middle, the part left of ₹0 in chilli red.
4. Then one sentence that decides: "Chilli earns more in a normal year. Paddy never loses money in the years we have."
5. Main button at the bottom: **Choose paddy** (named, not "Select").
6. Then the rows that differ (cash needed before harvest, work days, water, weeks to first money). Rows that are equal are folded away: "4 things are the same".

**Desktop**
Bars on the left, 800 px, on the shared scale, 120 px a plan. On the right, 440 px, the reasons for the plan being pointed at. The table of differences below, first column fixed.

**Live calculation:** three lines naming the real work with real counts: "Prices: 41 market days", "Weather: 12 seasons", "Your costs: 18 entries". Each ticks when the server says so. Bars appear as wide pale ranges when the first data arrives, and narrow as more arrives, **only if the server really sends partial results**. If not, show the three lines and then the bars. Never a made-up percentage.

**The memorable idea: pull the price.** Under the bars, one slider: "If chilli sells at ₹… a quintal". All three bars slide and change order while you drag, and the moment they cross a line appears: "**Above ₹…, chilli wins.**" Under the slider, every real market day of the last year is a grain at its price, so you see how often that price really happened.
- Fast: a sum in the browser, no server call. Bars move by transform.
- It answers the real question ("what must be true for this to be the right choice?") that no reference above answers.

### (f) Avoid

Three pricing-style cards with "Recommended" on the middle one, spider charts, a single figure with no range, stars, green and red ticks for things that are not good or bad.

---

## 6. The quiet pages

### (a) References

| Reference | Address | File |
|---|---|---|
| **GOV.UK** questions and verdict [M][S] | gov.uk/check-benefits-financial-support, gov.uk/check-uk-visa | `govuk-q2-click.jpg`, `govuk-verdict-click.jpg` |
| **Examine.com** evidence table [S] | examine.com/supplements/creatine | `examine-db-s3.jpg` |
| **Mercury Tasks** [S] | demo.mercury.com/tasks | `mercury-tasks.jpg` |
| **Ramp** request approval [S] | App Store | `sheet-ramp.jpg`, second row, right |
| **Linear** inbox, **Superhuman** remind list [S] | App Store | `sheet-linear.jpg`, `sheet-superhuman.jpg` |
| **Duolingo** first step [M][S] | duolingo.com/register | `duo-web2.jpg` |
| **Apple** privacy label [S] | apps.apple.com | `privacy-label-s1.jpg` |

Not reachable: myscheme.gov.in (refused), Conservation Evidence and the EEF toolkit (bot check on desktop, so I left them). The last two rate *practices* by cost, proof and effect [K] and are worth opening by hand.

### (b) What each one does well

- **GOV.UK question:** small grey line saying which task you are in, the question at 27 px bold, two radios of 44 x 44, one full-width button of 363 px [M]. One question per screen. **Verdict page:** the answer as a bold sentence, the next step, then **every answer you gave with "Change" under it** [S].
- **Examine:** three separate columns, never mixed: **Grade** (letter on a colour tile), **Effect** (arrows and words: "Small improvement", "No effect"), **Evidence** (8 studies, 224 people) [S]. Well-proven and *useless* can both be true, and the table shows it.
- **Mercury Tasks:** each task is a **full sentence** with who, what and how much, one line, date at the right, hairline [S]. No card, no badge.
- **Ramp approval:** amount, who, when, for what, why; then a full-width **Approve** and under it an equal-size **Request changes** [S].
- **Superhuman "Remind me":** each choice shows the real date it means: "in 2 days - Sat 8:00 AM" [S].
- **Linear inbox:** done items stay but go grey; swipe reveals one action [S].
- **Duolingo:** starts with a choice, not with an account. Two-column tiles of 163 x 217 [M].
- **Apple privacy label:** groups data by "linked to you" and "not linked to you" [S].

### (c) Colour, type, numbers

- GOV.UK: white ground, black text, one green button (15,122,82) used only for "go on". Phone question 27 px bold, desktop question 36 px, start page title 48 px [M]. Its plainness is why people trust it.
- Mercury Tasks: no colour at all on the list. The date is the only thing on the right [S].
- Examine: colour appears only on the grade tile, about 40 px square [S].
- Duolingo: 32 px bold question, 16 px corners, thick bottom edge on tiles [M][S]. Friendly, but too much like a toy for a money decision.

### (d) Motion

GOV.UK has none, and it does not suffer. Linear moves its row aside to show one coloured action [S]. No durations were visible for the others.

### (e) Our pages

**Schemes**
- Phone: list of schemes as sentences: "**You can get** PM-KISAN" / "**One thing missing** for …" / "**Not for you** …". In that order.
- One scheme: verdict sentence (28 px); amount and closing date; then the rules, 64 px a row. Left: the rule in plain words. Right: **your value** and yes / no / not known. "Not known" rows come first and have an "Add" button.
- Desktop: rules on the left (760 px), papers needed and the slip on the right (440 px).
- **Idea: the flip.** Under a failed or unknown rule, say what would turn it: "Add your passbook number and this becomes *yes*." When added, the row turns, and the verdict sentence at the top rewrites itself by its changed words only ("One thing missing" → "You can get this"). 240 ms.

**Knowledge**
- Row, 96 px: practice name; then three facts in fixed places: **Proof** (strong / some / weak, as a word), **Effect** ("about 8% less water"), **Tested** ("14 trials, nearest: Guntur").
- **Idea: trials as grains.** Each trial is one grain on a line from "worse" to "better". Fourteen grains bunched to the right looks like proof; four scattered ones look like doubt. No training needed. Only with real trial data.

**Actions**
- Phone: one sentence a row, 72 px, sorted by the last useful day: "**By Friday:** buy 4 bags of urea, ₹… at …". Tapping opens the slip.
- The slip: what, how much, by when, why (one line), what happens if you do nothing. **Approve** and **Change** the same size, **Not now** as text. "Not now" offers real dates, as Superhuman does.
- Approve: the slip gets a stamp with date and time (180 ms) and moves to "Done". Undo for 10 seconds, or until the order is really sent, and say which.
- Desktop: list 480 px, slip in the middle of the remaining space. Keys: arrows, Enter to approve, Z to undo.

**Settings, notifications, my data**
- Permissions as sentences: "**Ravi (field officer)** can see field 2 until **31 March**". Right: "End now".
- **Idea: a season line.** One line for the year, one bar per permission from start to end, today marked. One look tells who can still see the farm. Every permission must have an end date; "for ever" is not offered.
- Notifications: say when and how often ("Price alerts: at most one a day, 6-8 in the morning"), with the last real message shown as the example.
- My data: "Kept on this phone", "Kept on our server", "Shared with others", with counts. **Take a copy** and **Delete** in the same place, same size.

**Sign in and first farm**
- Step 1, before any account: choose the crop. **Three full-width photographs, paddy, tomato and chilli, stacked, each a third of the screen.** Tap one and it grows to fill the screen (400 ms), then becomes the ground of the next question.
- Step 2: village. "Use where I am" or type; three nearest names as rows.
- Step 3: land. A large figure with - and + (64 px), half-acre steps.
- Step 4: show something true at once: today's price for that crop at the nearest market. **Then** ask for the mobile number: "Keep this farm" (code by SMS, filled in automatically).
- One question a screen, progress as "2 of 4" in words, back always works, nothing lost if the network drops.
- **Idea:** the crop chosen in the first tap stays as the app's own ground photograph and colour. The farm is already *theirs* at second five.

### (f) Avoid

Eligibility as a percentage, "proof" as stars, a red dot on everything, switch lists with 20 lines, asking for phone and OTP before showing anything, confetti.

---

## 7. What I would build first

1. The **slip** and the **ledger row** (used by money, inputs, ask and actions).
2. The **shared-scale range bar** (used by compare, quotes, prices, trials).
3. The **call strip** that pushes the page down.
4. The **grain sprites** (money, voice line, price days, trials): one small picture file, four uses.

Four parts give all six page groups one voice, which is what a template never has.

## 8. Limits of this research

- Native apps were judged from store pictures, not used by hand. Their motion is not verified.
- Live and measured: Mercury, Wise, GOV.UK, Duolingo (first screen), ChatGPT and Perplexity (first screen), Our World in Data, Apple compare, Linear's site.
- Refused or blocked, and left alone: NYT, myScheme, Conservation Evidence, EEF toolkit, Merlin's and iNaturalist's sites, Lunch Money, ChatGPT on desktop.
- Not looked at: Stripe Dashboard, Flexport, Shop, Wealthfront, Causal, Pry, Ethena, FiveThirtyEight, TurboTax, Apple Wallet, Arc Search, Kino, Typeform. The Siri page was seen only as marketing (`siri-s1.jpg`).
- All rupee figures, dates and names in the proposals are examples, not data.
- I did not open the project's own files, so names of answers, rules and data fields must be matched to the real ones.
