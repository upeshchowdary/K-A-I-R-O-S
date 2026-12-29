# KAIROS inside pages: architecture and wiring (2026-12-23)

Made from the code of `feat/kairos-white` (c048be3), `feat/farmmargin-backend`, `feat/farmmargin-p08` and `feat/farmmargin-pesticide`: a graphify graph of all four (20,918 nodes),
every control parsed out of the pages, and the API description printed by the backend itself. The owner decides the look of each page; this file fixes what each page must do.
Routes stay as they are, so the assistant, voice calls and tests keep working.

13 main pages, 28 subpages, 296 distinct buttons (39 new, 11 on sample data only), plus 2 screens before the app.
Backend: 80 operations; 62 for farmers, 18 for reviewers and system checks. The site calls 5 of the 62 today.

Button marks: **bold** = main button, `+` = new, `~` = works on sample data only.

## Findings
- **Almost nothing inside the app talks to the real backend.** Of 62 addresses made for farmers, the site calls 5, all from the System page. Weather, mandi prices, Maps, Eye and Ask are live through the site's own server.
- **There are three separate stores of farm data.** The browser's sample farm, the map's own accounts and fields, and the backend. A field you draw on the map never reaches My farm.
- **The backend cannot list or create a farm.** Only a seed script makes one. It also has no list of quotes, checks, slips or permissions.
- **Two buttons on the System page send the wrong shape.** Grant consent and Run consent review would be refused by the backend.
- **Some buttons lead to the wrong place.** On Harvest, choosing the farm-gate bid opens an unrelated input order. View ledger from a season opens the whole ledger.
- **Approve has nothing behind it.** The backend can prepare, cancel or expire a slip, nothing more.
- **The language cannot be changed by hand.** Only the assistant can switch it. There is no button.
- **The sample farm is stuck on 6 December.** Its jobs treat that day as today, beside live weather for the real date. Its dates should follow the calendar.
- **The money form is too small.** It has 7 kinds of cost. The backend understands 16 costs and 5 kinds of income, credit, part payments and refunds.

## Today: What should I do today, and why?
Ground: The real sky over the farm right now: sun height, cloud and rain from the live weather, over rendered paddy. Movement: Light follows the hour. When a job is done, it folds away and the next one comes forward. Still missing: A place on the server to keep jobs; starred mandi prices should use the live report, not the sample.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Today | `/app/today` | Weather live, the rest sample | Next job and its reason, live weather and spray window, season money, starred mandis, field health, coming jobs | **Done**; +Later; Why this job; Open field; Add expense; Add sale; Take a photo; Check a purchase; Open weather; Open money; Open a mandi; Open map; All jobs | GET farm snapshot; GET season schedule; GET season margin; site: weather, markets |

## My farm: How are my fields doing?
Ground: Your own fields from above, on the real satellite photo. Movement: Tap a field and the camera drops to it; its outline becomes the header of the field page. Still missing: Server addresses to list and create farms (today only a seed script can), and to store jobs.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Farm home | `/app/farm` | Sample | Fields on a map, stage of each crop, seasons on a timeline | **Open a field**; Add field; Add note; Switch farm; Open season; Open map | GET farm snapshot; PUT farm place |
| Fields | `/app/farm/fields` | Sample | All fields as a list or a map | **Open field**; Add field; Search; Filter by stage; List or map; Clear filters | GET farm snapshot; POST event: field boundary |
| Field | `/app/farm/fields/:id` | Sample | Four tabs: Overview, Crop health, Soil and water, Notes | **Add note**; Edit boundary; Crop health or water in leaves; Pick a date; Last clear picture; Open next job; Open season; Compare plans; +See the field as recorded on a date; +Add a crop photo | GET observations; GET confirmed facts; POST event: observation; POST media: crop photo; site: satellite readings |
| Season | `/app/farm/seasons/:id` | Sample | Three tabs: Calendar, What was done, Notes | **Add what I did**; +Start a season; +Close the season; Edit sowing date and notes; See this season's money; See stock; Compare plans | GET season schedule; POST event: season started / closed |
| Jobs | `/app/farm/tasks` | Sample | A strip of days, then the day's jobs with the reason for each | **Done / not done**; Add job; Move to another day; Why this job; Today / Coming / Done; Pick a day; Open field | none yet |
| Weather | `/app/farm/weather` | Live | Now, 48 hours, 7 days, warnings, two forecast models compared, past 7 days | **Refresh**; Pick a day; Choose another place; Open warning report; Open field | site: weather |
| Grow more | `/app/farm/grow` | Real rules and live weather, sample fields | What to plant next, what to grow alongside, a 12-month plan, money per acre, ideas from abroad | **Pick a field**; Change a field fact; Check two crops together; How to do it; Why it was left out; Open the source; Compare with my costs | site: crop rules, climate and official cost tables |

## Maps: What does the land look like?
Ground: The map is the whole page. Nothing decorative on top. Movement: Panels slide in from the side on a computer and up from the bottom on a phone; dates cross-fade on the map. Still missing: Save a boundary into the farm record. Today it goes to a separate map database.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Map | `/app/maps` | Live | Satellite, crop health and road views in 2D or 3D, with panels for fields, layers, dates and any point you tap | **Mark a field**; Search a village; Jump to a district; Satellite / crop health / road; Layers; Layer strength; Names on or off; My location; 2D or 3D; Hill height; North up; Zoom; Full screen; Measure; Older / newer picture; Compare two dates; Tap a point for weather, soil, water, air; Copy location; Draw a box; Undo; Redo; Save field; Cancel; Reshape; Edit details; Make default; Delete field; Show or hide panel | site: 15 map routes, fields (2); POST event: field boundary |

## Markets: Where and when should I sell?
Ground: A price field: a row of paddy stalks where each stalk's height is one mandi's price. Movement: Stalks bend and settle to new heights when you change the crop or the date; tap one and it opens that mandi. Still missing: Price history inside the backend (sale options depend on it) and a forecast model that passes its tests.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Prices | `/app/markets` | Live | Government mandi prices for any of the last 36 days | **Open a mandi**; Date; Refresh; District; Crop; Variety; Grade; Mandi; Only my mandis; Star a mandi; Estimate my sale; Show more; ~Sample forecast view | site: markets |
| Mandi | `/app/markets/:id` | Prices live, forecast sample | One mandi's history, likely range ahead, nearby supply | **Compare sale options**; Star; 14 or 35 days; ~7 or 14 days ahead; Chart or table; Open supply outlook | site: markets |
| Harvest and sale | `/app/markets/harvest` | Prices live, options sample | Sell now or wait, at which mandi, after transport, loss, storage and fees | **Choose this option**; Change my costs; Put costs back; +Add a waiting option; See the proof; +Record this sale; Open cash flow | POST sale options; GET evidence |
| Supply outlook | `/app/markets/supply` | Reports live, outlook sample | How much may arrive by area and week. Never says demand it does not know | **Pick an area**; Crop; Week; Map or table; +Share what I will sow; +See what my district is sowing; Open mandis | POST sowing plan; GET district sowing |

## Money: Is this season making money?
Ground: The blue drying sheet from the overview with the season's grains on it: money kept, money spent. Movement: Grains slide from one side to the other when an entry is added; the total rolls to its new value. Still missing: Planned and committed money (the backend keeps only real money and one budget per season) and an address for verified savings.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Money home | `/app/money` | Sample | Profit so far, where the sale money went, loans kept apart from income | **Add expense**; Add sale; Scan a bill; Season; ~Actual / planned / committed; Chart or table; Open ledger | GET season margin; GET farm snapshot (money) |
| Add entry | `/app/money/entries/new` | Sample | One short form, then a check screen before it is saved | **Check, then save**; Expense or sale; Type of cost (16) or income (5); +Paid or on credit; +Take off commission and hamali; Attach the bill; Save draft; Edit; Discard draft; This is a separate entry | POST event: expense / sale; POST media: receipt |
| Ledger | `/app/money/ledger` | Sample | Every entry, its proof, and what is still owed | **Open an entry**; Add entry; Search; Type; Sort; +Pay this bill; +Money received; +Refund; Correct a mistake; See the bill; Download | GET farm snapshot (money); POST event: payment / refund / correction |
| Cash flow | `/app/money/cashflow` | Sample | Money in and out by day, lowest point, what traders still owe | **See the lowest day** (new); ~If the sale is late; Show assumptions; Chart or table; Harvest and sale options | GET season cashflow |
| Verified savings | `/app/money/outcomes` | Sample | What was really saved, only where a true comparable price exists. Joins today's two pages, Attribution and Outcomes | **See the proof**; Compare with; ~Record a result; Correct draft; Open the entry; Download | rules exist in the backend, no address yet |

## Inputs: Do I need this, is it safe, is the price fair?
Ground: Sacks standing on the shop floor, each filled to the stock you have against what the season needs. Movement: The sack fills or empties as you count; in a check, four seals close one after another: product, rules, need, price. Still missing: Lists of my quotes and past checks; a real supplier partner before anything can be ordered.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Stock and need | `/app/inputs` | Sample | What you have, what the season still needs, last checks | **Check a purchase**; Scan a bill or label; +Count my stock; +See the season's input plan; Open a past check | GET input plan; POST stock count |
| Check a purchase | `/app/inputs/check` | Sample | Photo or typing, confirm, then one clear answer out of seven | **Check it**; Use a photo; Type it myself; Continue; Back; Save draft; +Cash or credit; +What am I treating?; Compare quotes; Take to the shop; Check another | POST purchase check; GET purchase check |
| Bills and labels | `/app/inputs/documents` | Sample | The photo beside each line that was read from it | **Take or choose a photo**; +Correct; +Fix; +Not on the bill; Send to ledger; Check this purchase; See possible duplicate; Reject | POST media; POST / GET read draft; POST confirmations; GET pesticide info |
| Quotes | `/app/inputs/quotes` | Sample | Shops side by side for the same quantity and payment terms | **Add a quote** (new); +Compare; +Is this price fair?; Quantity I need; Only comparable ones; See terms; Select; Take to the shop | POST / GET quote; POST compare; GET comparison; POST / GET price review |
| Group buying | `/app/inputs/groups` | Sample | Groups in your district. Numbers stay hidden until five farmers join | **Say what I need**; Open a group; Turn on sharing | POST intent; GET groups |
| Group | `/app/inputs/groups/:id` | Sample | My share, offers, how the cost is split | **Approve these exact terms** (new); Change my quantity; Leave the group; ~Rejoin; See offers; How the cost is split | POST withdraw; GET offers; POST allocation preview; POST quote-request preview; POST approval |

## Eye: What is wrong with this leaf? What is this pack?
Ground: The camera fills the screen. Movement: A soft line passes over the photo only while it is being read; the answer rises over the photo, never on another page. Still missing: The reading service has a small free daily limit; crop photos can be kept in the farm record once the farmer allows it.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Eye | `/app/eye` | Live | Crop and problem with what to do, or the product and its registered uses | **Take photo**; Choose photo; Capture; Close camera; New photo; Try a sample photo; It is a leaf / pesticide / fertiliser; Open the government list; +Add to my field notes; +Check this purchase | site: eye; GET pesticide info; POST media |

## Ask KAIROS: Can I just say it?
Ground: A calm, empty page. No robot, no glowing ball. Movement: While you speak, a thin line of grain moves with your voice; cards for prices, jobs and entries appear inside the talk. Still missing: Choose one brain: the site's assistant (Groq) works today, the backend has a second one that is switched off.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Ask | `/app/ask, and a panel on every page` | Live | Chat with answers from the app's data. Nothing is saved until you press Confirm | **Send**; Stop; Attach photo; Confirm; Cancel; Confirm all; Read aloud; Try again; New chat; Open an old chat; Delete a chat; Remember this; Forget | site: assistant (16 tools); POST agent turn |
| Call | `a bar over any page` | Live | Talk in Telugu or English while the page changes behind it | **Call**; End call; Mute; Telugu / English | site: 4 voice routes |

## Compare plans: Which way of farming this season is safer?
Ground: Two or three strips of the same field, side by side, one per plan. Movement: The strips grow through the season together; the likely profit opens as a band, wide when unsure. Still missing: Costs and yields must come from the farmer or a reviewed table; the backend refuses to invent them.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| My plans | `/app/farm/scenarios` | Sample | Saved comparisons and which are out of date | **New comparison**; Open; Copy as new; All / current / old | GET plan run |
| New comparison | `/app/farm/scenarios/new` | Sample | Four steps: today's way, other ways, limits and costs, review | **Compare**; Continue; Back; Pick fields; Pick other ways; Remove a way; Money and water limits; More assumptions; Save draft; Cancel | POST plan run |
| Result | `/app/farm/scenarios/:id` | Sample | Low, middle and high profit for each plan, limits it breaks, what is missing | **Choose this plan**; +Stop the calculation; Change assumptions; Chart or table; Download | GET plan run; GET job events (live progress); POST job cancel |

## Schemes: Which government help may I get?
Ground: A clean official sheet. Movement: Each rule ticks, crosses or stays open, one line at a time, as you answer. Still missing: No real scheme rule has been reviewed and published yet, so every scheme shown is a sample.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Schemes | `/app/schemes` | Sample | Schemes with how many rules you already meet | **Check one**; Type of help; Edit my facts | GET schemes |
| Scheme | `/app/schemes/:id` | Sample | Rule by rule: yes, no, or need to know | **Check my answers**; Yes / No / Not sure; Tick papers I have; Save my papers list; Open the official site | POST eligibility check; GET eligibility check |

## Knowledge: Does this practice really work?
Ground: One large real photograph of the practice. Movement: Four steps of proof; the photo sharpens as the proof gets stronger. Still missing: Open documents are collected but none is reviewed, and there is no address for them; today's articles are samples.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Practices | `/app/knowledge` | Sample | Practices with how strong the proof is | **Open one**; Search; Strength of proof | none yet |
| Practice | `/app/knowledge/:id` | Sample | What to do, the proof, its limits, when not to use it | **Ask about this**; Save; Open related | GET evidence |

## Actions: What is waiting for my yes?
Ground: The slip itself, as a shop bill, large and readable. Movement: A yes presses a stamp onto the slip; a no slides it off the page. Still missing: The backend can only prepare, cancel or expire a slip. It never orders or pays, so Approve and the later steps are sample only until a supplier partner exists.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| Inbox | `/app/actions` | Sample | To review, in progress, done | **Review next**; To review / in progress / done; Open | no list address yet |
| Slip | `/app/actions/:id` | Sample | Exact product, price, shop, terms and what is not checked | **Take to the shop**; Cancel; ~I agree to these terms; ~Approve; ~Reject; ~Next step (sample); ~Accept a changed term; Open where it came from | POST slip preview; GET slip; POST cancel |

## More: Everything else
Ground: Plain, quiet, fast. Movement: Only the shared movements. Still missing: A list of what I have allowed, and a real notifications feed.

| Screen | Address | Data now | Shows | Buttons | Wired to |
|---|---|---|---|---|---|
| All features | `/app/more/home` | A menu | Every page, grouped as Observe, Decide, Act, Verify | **Open a page** | none needed |
| Notifications | `/app/more/notifications` | Sample | What changed and where to go | **Open**; Mark as read; Mark all as read; All / unread | none yet |
| Settings | `/app/more/settings` | Saved on this device | Farm, reading, units, motion | **Farm**; Season; Text size; Motion; Picture quality; +Language; +Area and weight units; +Quiet hours; +My mandis; Clear sample data | GET / POST / DELETE preferences (5) |
| My data | `/app/more/data` | New | Eight things you can allow, each with an end date, and who to contact | **Allow** (new); +Stop sharing; +See what is shared; +Delete my preferences; +Privacy contact | POST consent; POST consent revoke; GET privacy contact |
| Help | `/app/more/help` | Text | How it works, where to find things, what to do in a poisoning emergency | **Ask KAIROS**; Open a page; +Emergency steps | GET emergency messages |

## Before the app
- **Sign in** (`/start`): Sign in; Create account; Try the sample farm. Today it is hidden inside the Maps side panel.
- **Set up my farm** (`/start/farm`): Use my location; Draw the field; Type the size instead; Add the season; Allow or not now; Finish. New. Every real number needs a farm, a season and the farmer's permission first.

## On every page
Main menu; Search (Ctrl K); Ask; Call; Notifications; Switch farm or season; Account; Back; Tap any number to see its source.

## Movements
- **Page to page.** Morning haze passes across, a third of a second.
- **List to detail.** The thing you tapped grows into its own page and shrinks back.
- **Tabs.** Content slides the way you moved.
- **Steps in a form.** Next slides in, Back slides out, typed values stay.
- **Panels.** From the side on a computer, from the bottom on a phone, closed by a swipe.
- **Numbers.** Digits roll to the new value, never count up from zero.
- **Answers.** A result settles once, in the order you should read it.
- **Reduced motion.** All of the above become one quick fade.

## States every screen must have
- **Loading.** The page's shape, no spinner over the whole screen.
- **Empty.** What to do first, with one button.
- **Sample.** Marked on every sample number.
- **Signed out.** Keep looking, sign in to save.
- **Permission needed.** Which data, why, until when.
- **No connection.** Last good reading with its time.
- **Out of date.** When it expired and how to refresh.
- **Not enough proof.** What is missing, never a guess.
- **Hidden for privacy.** Fewer than five farmers, so no total is shown.
- **Something failed.** Plain reason and Try again.

## The seven answers of Check a purchase
- Passes the checks (`PASS_CHECKS`)
- Do not use: not allowed (`BLOCKED_RESTRICTION`)
- Product not recognised (`UNKNOWN_IDENTITY`)
- Not enough proof (`INSUFFICIENT_EVIDENCE`)
- Look again (`REVIEW_REQUIRED`)
- Price looks wrong (`PRICE_ALERT`)
- May be bought already (`POTENTIALLY_DUPLICATE`)

## One door to the server
The browser talks only to the site. The site's server holds the session cookie, signs a short-lived RS256 `at+jwt` token (the backend's `LocalVerifier` already accepts one from a public key file) and forwards to FastAPI.
One account replaces the three stores. `lib/data` keeps its hooks and gains a connected adapter beside the sample one; pages do not change. Money is integer paise; writes carry an `Idempotency-Key`; most reads need a `consent_id`.
To add in the backend: list and create farms; lists of consents, quotes, checks, slips and eligibility checks; jobs (tasks); price history; notifications; knowledge; verified savings; a true `/capabilities` (it answers UNAVAILABLE for every feature, by type).

## Build order
1. **Base**: Bring in the newest 39 commits (Grow more, voice calls, Eye fixes), new app frame, shared buttons, haze transition, one door to the server
2. **Today**: 1 screen
3. **My farm**: 7 screens
4. **Money**: 5 screens
5. **Markets**: 4 screens
6. **Inputs**: 6 screens
7. **Eye**: 1 screen
8. **Ask KAIROS**: 2 screens
9. **Maps**: 1 large screen
10. **Compare plans**: 3 screens
11. **Schemes, Knowledge, Actions**: 6 screens
12. **More, sign in, farm setup**: 7 screens

## Only the owner can do
- **Merge the largest backend branch.** Group buying, field notes, district sowing and the backend's assistant live there. It waits for two decisions from you: the secret-scan ignore file and keeping the observations permission.
- **Name a privacy contact.** Shown on My data.
- **Approve the emergency messages.** Until then Help says they are not ready.
