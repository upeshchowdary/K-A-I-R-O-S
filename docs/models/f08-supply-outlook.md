# F08 supply outlook: method, test and limits

## Fixed before computing (written 2026-12-24 19:32 IST)

At this time only yearly totals, value counts and coverage of the arrivals had been looked at (the unit check). No month
pattern, price dip or hit rate had been computed. Any later change is listed at the end under "Changes after this".

**Question.** When a farmer harvests in a given month, is that a month when mandis usually fill up with that crop, and
have prices usually been lower then? It is not a forecast of demand, and not a promise about price. Demand is always
`DEMAND_UNKNOWN`.

**Crop year** (starts before the main harvest, from the harvest calendars, not from the data): paddy, cotton, black gram,
green gram and maize October; groundnut and onion September; dry chilli and red gram November; turmeric, Bengal gram, tomato and banana
January; mango February.

### Arrivals: which numbers count

1. Month cells of 10 or less are filler and count as nothing reported.
2. A mandi's crop year counts if it is complete (its last month is over), has 4 or more months with a figure and a total of 500
   or more.
3. A crop year is dropped if its total differs more than 4 times from the crop years on BOTH sides, or from the one side
   that exists by more than 4 times when the other is missing. A lasting change of scale (tonnes to quintals) is kept: shares do not
   depend on scale.
4. A mandi is used for a crop only with 5 or more counted years. Shares only; mandis are never added up. The crop's share for a year is
   the plain average of the mandis' shares.
5. 2008 to 2011 stay in if they pass the rules above.

### Test A: do arrivals crowd into the same months?

- For each held-out crop year: from all OTHER years, take the shortest run of months (going round the year) that
  holds at least half of the arrivals. If it is longer than 4 months, the rule stays silent for that year.
- Right if, in the held-out year, those months hold at least 1.5 times an even share (months / 12 x 1.5).
- Base rate: how often a run of the same length placed at any of the 12 starts would have been right.
- **Pass:** 5 or more years tested, right in 75% or more, and at least 25 points above the base rate.

### Test B: are prices usually lower in the rush?

- Rush months: from test A (using the other years only). If A fails or stays silent, the official main harvest months: paddy Nov-Dec, cotton Jan-Mar,
  maize Mar-Apr, groundnut Oct-Nov, dry chilli Jan-Mar, turmeric Jan-Mar, Bengal, black and green gram Feb-Mar, red gram Dec-Jan,
  onion Oct-Nov, mango Apr-Jun. Tomato and banana have none.
- One series = one mandi name, variety and grade exactly as written. Month price = median of its daily modal prices, 3 or more
  report days. Names are never joined.
- For a rush centred in a year, a series counts if it has half or more of the rush months and 2 or more months on EACH side within the
  12 months centred on the rush. Dip = average price in the rush / average of the other months, where the before and after sides weigh the same (so a
  steady rise over the years cancels out).
- The year's dip is the median over series, with 3 or more series. A year "dropped" if the dip is 3% or more.
- Leave one year out: the rule says "prices are usually lower in these months" if, in the other years, 60% or more dropped and
  the median dip is 3% or more. Right if the held-out year dropped too.
- Base rate: share of drops over runs of the same length at all 12 starts, all years.
- **Pass:** the rule spoke in 8 or more years, right in 70% or more, at least 15 points above the base rate. False alarms = the rest.
- 2020 and 2021 are kept and also reported without them.

### Test C: does a bigger crop at the mandi go with a lower price?

- Same mandi, next year against this year: change in rush arrivals (log) against change in rush price (log), scale steady (within 3 times).
- Pass: 10 or more pairs, rank correlation -0.4 or lower, one-sided p 0.05 or lower. If it fails, the page must not say that more arrivals
  this year will mean a lower price.

### This year so far

- Same mandi, crop year to the last COMPLETE month, against the middle value of 3 or more earlier counted years for the same months, only
  if the last 3 counted years' totals are within 3 times of each other. 1.25 times or more = running heavier, 0.75 or less = running lighter. A
  mandi with no figure this year is not a fall. It is shown as a fact so far, never as a forecast.

### Classes

| Class | When |
|---|---|
| HIGH_PRESSURE | Test A passed and the harvest month is a rush month |
| LOW_PRESSURE | Test A passed and the harvest month usually holds less than half an even share |
| NORMAL_RANGE | Test A passed, any other month |
| INSUFFICIENT_EVIDENCE | Test A did not pass |

The price sentence is separate: "prices were usually lower" only if test B passed. Otherwise "Not enough proof".

## Changes after this

1. 24 Dec 2026, between 19:32 and 19:40, before any price result. "This year so far" got stricter, for safety, after a test with invented
   numbers showed a hole: last year must be a counted year, and a ratio beyond 3 times is refused (more likely a change of unit).
2. 24 Dec 2026, between 19:32 and 19:40, after seeing the arrivals results but no price result (the first full run began at 19:40:38). "This year so far" is shown only when the months
   so far usually hold 15% or more of that mandi's year. Before this, dry chilli rested on November alone, a quiet month, and gave
   Guntur 0.6 and Kurnool 2.33. This touches no test result (tests A, B and C are as first written).
3. 24 Dec 2026, about 19:46, after the first full result. A second look at test B leaves out price series with fewer than 3 different
   prices in the 12 months, because the middle dip for cotton, maize and groundnut was exactly 1.000 (mandis repeating one typed price).
   It was decided after seeing results, so it can never turn a fail into a pass. It is reported below only.

4. 24 Dec 2026, about 20:35, by a second AI agent that checked this work, after all results were known. No threshold moved.
   - **Lost months were read as months without crop.** Almost no mandi has a figure for April and May 2013 or April to June 2018, for any crop: the
     site lost them. A month counts as lost when under a quarter of the usual number of mandis (middle of the 12 months before and after) hold any crop
     at all. A crop year holding one is not a complete year (rule 2) and is left out of tests A and C. Found from who reported, never from how much.
   - "This year so far" now compares only with earlier years that have every one of the same months. Kurnool sent no onion or groundnut for September and October
     2024; read as nothing, that made this season's onion look 67% above usual. It is 16% above, which counts as about usual.
   - Test C needs a figure in each busy month. This lifts maize to a pass (-0.48 on 17 pairs), but it came after the results, so it may only end a pass, never
     make one: maize stays a fail.
   - A district's own mandi now outweighs the average. If the harvest month is a rush month but that mandi gets less than an even share then, or the other way
     round (1.5 times an even share or more outside the rush), the class is INSUFFICIENT_EVIDENCE and the page shows that mandi's own months.

The time in "Fixed before computing" is the first agent's own note. The files were not in git yet, so nothing outside this document proves it.

## Results

Final run 24 December 2026, about 20:35 IST, all 14 crops, on the price table of 20:09 (`python scripts/supply/build_outlook.py`). Last complete month: November 2026.
The first run's test A result is in the last column where it differs.

| Crop | Mandis used | A: busy months, right / tried (random) | Busy months | B: rule spoke, right (any months) | Years with a fall of 3% or more | C: pairs, link | First run, A |
|---|---|---|---|---|---|---|---|
| Dry chilli | 3 | 15 / 15 (31%) **pass** | Feb to Apr | never spoke (40%) | 10 of 18 | 16, -0.07 | 17 / 17, Jan to Mar |
| Bengal gram | 2 | 14 / 15 (27%) **pass** | Feb to Mar | never spoke (28%) | 9 of 19 | 12, -0.16 | 13 / 16 |
| Red gram | 1 | 13 / 13 (27%) **pass** | Jan to Feb | 5, right 0 (30%) fail | 7 of 12 | 8, -0.33 | 15 / 15 |
| Paddy | 16 | 8 / 11 (22%) fail | - | never spoke (5%) | 0 of 22 | 36, 0.03 | 10 / 13, pass |
| Cotton | 2 | 7 / 12 (27%) fail | - | never spoke (21%) | 0 of 11 | 14, 0.05 | 8 / 14 |
| Maize | 4 | 4 / 10 (24%) fail | - | never spoke (6%) | 2 of 16 | 17, -0.48 | silent |
| Groundnut | 4 | no run of 4 months or less | - | never spoke (16%) | 4 of 17 | 17, -0.07 |  |
| Turmeric | 2 | 7 / 12 (19%) fail | - | never spoke (40%) | 5 of 16 | 9, 0.2 | 0 / 1 |
| Black gram | 0 | none usable | - | 14, right 9 (38%) fail | 9 of 14 | 0 |  |
| Green gram | 0 | none usable | - | never spoke (28%) | 2 of 13 | 0 |  |
| Tomato | 9 | no run of 4 months or less | - | no single season | - | 0 |  |
| Onion | 1 | 10 / 15 (24%) fail | - | never spoke (54%) | 5 of 15 | 9, 0.05 | 12 / 17 |
| Banana | 3 | 0 / 1 (33%) too few | - | no single season | - | 0 |  |
| Mango | 0 | none usable | - | too few prices | - | 2 |  |

What this says:

- **When the crop comes is steady** at the mandis with a record, for three crops: dry chilli (Kurnool, Guntur, Hindupur), Bengal gram (Kurnool; Banaganapalli does
  not follow it) and red gram (Kurnool alone). This is a record of a few mandis, not of Andhra Pradesh.
- **Paddy no longer passes.** It was right in 10 of 13 years, one year above the bar. Without the years with lost months it is 8 of 11 (73% where 75% is asked). With the
  held-out year also hidden from the choice of mandis it is 10 of 14 (71%). Filling the lost months with their usual share keeps 10 of 13, so the answer hangs on
  how they are treated: not enough proof. The paddy pattern was also that of the north coast (most of the mandis). Ramachandrapuram in Konaseema gets
  63% of its paddy in May and June.
- **January and April are nearly level for dry chilli** (14% and 15%), so the run of three months can start in January or February. The page says "nearly" for
  a month just outside it.
- **"Prices fall at harvest" did not pass for any crop.** The nearest is black gram, right in 9 of 14 years where 70% was asked.
- **"More crop at the mandi, lower price" did not pass for any crop** as first written. Maize came closest (see change 4).
- With the held-out year hidden from everything (its own arrivals choose neither mandis nor dropped years), dry chilli is right in 17 of 18, Bengal gram 14 of 17
  and red gram 18 of 18 years: these three hold.

So `HIGH_PRESSURE` here means "these mandis are usually full of this crop then". It does not mean a price fall.

## Limits

- A share says when the crop comes, not how much is too much. Demand is never estimated.
- Few mandis: red gram rests on Kurnool, dry chilli mainly on Guntur and Kurnool. Paddy rests on 2008 to 2016 for most mandis. Paddy bought by government centres is, we believe, not in the figures.
- Months, not weeks: the arrivals report is monthly.
- Compares each mandi with itself. No state total and no tonnes are shown, because units differ (docs/reviews/F08-sources-2026-12.md).
- Test A has at most 15 years, and years next to each other are not fully independent.
- A cyclone, an export stop or a pest year can break any of this.
- "This season so far" on the final run: Duggirala turmeric 1.81 times the usual January to November, Kurnool onion 1.16 (about usual). Tomato, banana and
  groundnut now have too few complete earlier years or too large a jump to be compared. Whether one mandi's rise is more crop or better reporting cannot be told apart.
- A single mandi that sent nothing for a month in the season cannot be told from one that got nothing. Only months lost by the whole site are caught.
- Late figures: November was read on 24 December. How much a month still grows after that is not known, so "less than usual" carries that caution.
- This season's signs are one newspaper report of official sowing (9 September 2026) and same-mandi arrivals to the last full month.
- No market expert has checked the method or the results.

## Run again

`python scripts/supply/pull_arrivals.py` (a few minutes a crop when only new months are missing), then `python scripts/supply/build_outlook.py`.
Tests: `tests/unit/test_supply_outlook.py`, `frontend/tests/unit/supply.test.ts`, `frontend/tests/unit/supply-route.test.ts`.
