# M01 price outlook: model card

## 1. The rules, fixed before any result was seen (2026-12-24, 13:51 IST)

**What is forecast.** The modal price a mandi reports for one crop, variety and grade, in rupees per
quintal, 1, 3, 7 and 14 days after the outlook is made. It is a mandi price, not an offer to a farmer.

**What may be known.** An outlook made on day D uses reports dated D-1 or earlier (a day's prices count as
published at 09:00 India time the next day; the source gives no publication time for old rows). Nothing
older than 90 days is read.

**The outcome.** The price reported on the target day, or in the next report within 3 days after it. If the
mandi reported nothing in those days, there is no outcome: it is counted, not scored and not filled in.

**When an outlook is made at all.** Last report at most 7 days old, at least 5 reports in the last 28 days
and at least 10 in the last 90. Otherwise the answer is "Not enough recent reports".

**The test year.** The final 365 issue days whose 14-day outcome is in the data. The model is refitted at the
start of each month, only on outcomes already published by then. Every choice about features, trees and
training rows is made on the two years before the test year. The test year is scored once.

**The bar.** Three simple methods from the backend package: last reported price (LAST_OBSERVED), last
price on the same weekday (SEASONAL_NAIVE_7) and median of the last 28 days (ROLLING_MEDIAN_28). Error is
|forecast - outcome| as a share of the last reported price, on the same rows for both methods.

**Gates, per horizon, all crops together**

1. The model's error minus the best simple method's error has a 95% interval below zero (bootstrap over
   14-day blocks of issue days, 2,000 draws). "Best" is the simple method with the lowest error in the test year.
2. The low-to-high (P10 to P90) range holds 70% to 90% of outcomes.

**Gates, per crop inside a horizon that passed**

3. The model's error is not more than 5% above the best simple method for that crop.
4. The range holds at least 70% of that crop's outcomes. More than 90% is reported as "wider than needed" and
   does not fail, because a price that rarely changes is covered by any range.
5. At least 200 scored outcomes on at least 60 different issue days. With fewer, the crop is "not tested
   enough" and gets no outlook.

**The strict reading** (one failing crop fails the horizon for every crop) is reported next to this.

**When the model fails** a crop or horizon, the site shows the best simple method with a range taken from
that method's own past errors, labelled as such. That range must pass gates 4 and 5 too, or nothing is shown.

**Range calibration.** The model's low and high are widened or narrowed by constants measured on the year
before the test year only. The rolling version (constants updated each month from outcomes already published)
is reported beside it, because that is how the served model will work.

**Settled before the test year was scored.** (This note first carried the time 19:50 IST, which is after the test: the files show the comparison script at 19:32, the training rows at 19:42 and the first test result at 19:47.) Seven settings were compared on the two
years before the test year (2023-12 to 2025-12). They were within 0.3% of the price of each other. The chosen
one trains on rows from 2018 onwards: it had the lowest error at all three horizons compared (1, 7 and 14 days).
150 trees of 15 leaves per horizon and quantile. The gates above did not change.

## 2. Result in short

The model passes the pooled gates at all four horizons. **The gain is small: about 4% less error than "the price stays as last reported"**, and for paddy the simple rule is as good or better. The strict reading fails at every horizon, because some crops do worse; those crops get the simple method. What a farmer gets is mainly a range, not a clever prediction. **It cannot tell which way a price will go** (section 6), and the site never says "higher" or "lower".

These figures are from the corrected run after an independent check (section 8). It is the second scoring of the test year; the reason was a fault, not the result.

| Days ahead | Scored | No outcome | Model error | Best simple method | Difference, 95% interval | Range held (fixed) | Range held (refreshed) | Gates 1-2 | Strict |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 53,285 | 4,587 | 4.0% | 4.2% (last price) | -0.24 to -0.13 points | 85.2% | 85.5% | pass | fail |
| 3 | 52,759 | 5,113 | 4.9% | 5.1% (last price) | -0.31 to -0.16 points | 83.7% | 84.6% | pass | fail |
| 7 | 51,764 | 6,108 | 6.0% | 6.3% (last price) | -0.40 to -0.18 points | 81.4% | 82.7% | pass | fail |
| 14 | 50,124 | 7,748 | 7.5% | 7.8% (last price) | -0.48 to -0.15 points | 78.4% | 81.2% | pass | fail |

Error is the average distance from the later price, as a share of the last reported price.

**Failed crops** (error more than 5% above the simple method, or range below 70%):

- 1 day: cashew, chilli-green
- 3 days: cashew, coconut, green-gram
- 7 days: cashew, coconut, green-gram, papaya, red-gram, rice
- 14 days: cashew, coconut, green-gram, groundnut-seed, lemon, paddy, papaya, red-gram, rice

**Where the gain comes from (7 days).**

- Groundnut, lemon, tomato and turmeric give 58% of it. Ten mandi series of 517 give 43%; without them it is 2.7%, not 4.3%.
- Counting every mandi series once instead of every row: 4.4% (interval of the difference -0.33 to -0.14 points). Counting every crop once: 4.2%.
- The typical series gains nothing: the model is better in 44% of them and worse in 49%. The gain comes from the series where last prices are erratic.
- Many mandis move on the same day, so the interval was made again with longer blocks (28 days: -0.45 to -0.17; 42 days: -0.51 to -0.16) and by whole mandis (-0.44 to -0.11). All stay below zero.

**Read this with care.** Few mandis reported before July 2026, so most scored days are from July to December 2026: one monsoon and one harvest, not a full range of seasons. Which crops pass near the 5% line is partly chance: in the corrected run nine of the crop and horizon choices at 7 and 14 days changed sides although the pooled figures hardly moved.

**One rule was added after the first test, and it can only take outlooks away.** The site refreshes its range constants, while the gate used constants fixed before the test year. A range is served only if it held at least 70% both ways, and the page shows the lower of the two figures.

## 3. By crop

`served` is what the site uses. "vs simple" is the model's error divided by the best simple method's: below 1.00 the model is better. "held" is the figure the page shows. "Held when the price moved" leaves out the outcomes that were exactly the last price; the page shows it too when it is at least 10 points lower.

### 7 days

| Crop | Scored | Mandi series | Model error | vs simple | Unchanged | Served | Held | Held when the price moved | Average width |
|---|---|---|---|---|---|---|---|---|---|
| paddy | 12,478 | 170 | 1.3% | 1.01 | 71.9% | model | 86.7% | 53% | 4.0% |
| maize | 6,442 | 55 | 2.2% | 1.00 | 60.7% | model | 84.7% | 63% | 7.5% |
| groundnut | 3,850 | 30 | 4.6% | 0.91 | 40.8% | model | 83.4% | 72% | 16.2% |
| banana | 3,166 | 20 | 8.6% | 0.99 | 27.2% | model | 81.3% | 74% | 29.0% |
| chilli-dry | 3,098 | 17 | 4.8% | 0.96 | 31.8% | model | 74.7% | 64% | 14.6% |
| tomato | 3,045 | 17 | 25.1% | 0.98 | 10.8% | model | 75.7% | 73% | 75.8% |
| cotton | 2,544 | 26 | 1.8% | 0.98 | 40.9% | model | 76.0% | 63% | 6.3% |
| jaggery | 2,082 | 16 | 4.4% | 0.98 | 32.0% | model | 78.0% | 69% | 12.9% |
| bengal-gram | 1,926 | 25 | 2.1% | 0.97 | 43.5% | model | 77.5% | 65% | 7.3% |
| black-gram | 1,519 | 17 | 3.8% | 0.90 | 45.6% | model | 77.7% | 59% | 11.3% |
| red-gram | 1,439 | 17 | 4.3% | 0.95 | 30.6% | 28-day median | 80.0% | 74% | 20.1% |
| turmeric | 1,245 | 10 | 7.6% | 0.85 | 8.4% | model | 76.1% | 74% | 23.1% |
| lemon | 1,238 | 7 | 27.7% | 0.95 | 7.2% | model | 70.8% | 69% | 85.4% |
| mango | 755 | 21 | 11.9% | 0.95 | 43.7% | model | 85.4% | 75% | 49.0% |
| tamarind | 599 | 8 | 12.9% | 0.98 | 25.5% | model | 79.1% | 77% | 42.3% |
| cashew | 596 | 7 | 0.4% | 1.16 | 94.0% | last price | 98.0% | 67% | 25.8% |
| sweet-lime | 564 | 7 | 16.7% | 0.97 | 23.0% | model | 76.2% | 69% | 51.1% |
| jowar | 557 | 4 | 1.0% | 0.98 | 60.0% | model | 87.3% | 68% | 5.0% |
| lime | 522 | 4 | 25.3% | 0.99 | 11.7% | model | 72.0% | 68% | 80.0% |
| onion | 411 | 3 | 11.8% | 0.95 | 21.9% | model | 83.9% | 79% | 49.9% |
| rice | 362 | 4 | 1.6% | 1.08 | 56.1% | last price | 99.7% | 99% | 32.0% |
| brinjal | 348 | 1 | 25.7% | 0.99 | 17.8% | model | 84.5% | 81% | 96.0% |
| chilli-green | 340 | 1 | 15.5% | 0.95 | 26.5% | model | 81.5% | 75% | 55.0% |
| potato | 340 | 1 | 14.5% | 0.99 | 28.5% | model | 81.5% | 74% | 50.5% |
| bajra | 339 | 5 | 4.0% | 0.96 | 40.1% | model | 90.3% | 84% | 17.6% |
| coconut | 324 | 3 | 2.4% | 1.11 | 57.4% | last price | 97.5% | 94% | 30.9% |
| green-gram | 315 | 3 | 3.6% | 1.06 | 58.7% | last price | 92.1% | 81% | 30.5% |
| papaya | 311 | 4 | 1.4% | 1.13 | 81.4% | last price | 99.4% | 97% | 30.6% |
| ragi | 277 | 2 | 1.5% | 1.04 | 84.8% | last price | 97.1% | 81% | 31.6% |
| castor | 258 | 4 | 1.2% | 0.88 | 1.9% | model | 78.3% | 78% | 5.2% |
| groundnut-seed | 232 | 2 | 2.6% | 0.94 | 72.8% | model | 84.1% | 48% | 7.9% |
| sesame | 126 | 1 | 4.8% | 1.00 | 42.1% | nothing | - | - | - |
| sunflower | 116 | 5 | 13.8% | 0.86 | 0.0% | nothing | - | - | - |

### 14 days

| Crop | Scored | Mandi series | Model error | vs simple | Unchanged | Served | Held | Held when the price moved | Average width |
|---|---|---|---|---|---|---|---|---|---|
| paddy | 11,875 | 168 | 2.1% | 1.07 | 65.3% | last price | 79.7% | 42% | 4.3% |
| maize | 6,386 | 54 | 3.1% | 1.02 | 56.1% | model | 79.7% | 62% | 11.5% |
| groundnut | 3,795 | 30 | 5.5% | 0.96 | 37.3% | model | 82.6% | 72% | 20.3% |
| banana | 3,101 | 20 | 10.9% | 0.98 | 21.4% | model | 80.4% | 75% | 35.4% |
| chilli-dry | 3,026 | 17 | 6.0% | 0.97 | 22.8% | model | 74.9% | 68% | 19.3% |
| tomato | 3,000 | 17 | 27.8% | 0.94 | 11.6% | model | 75.7% | 72% | 82.4% |
| cotton | 2,492 | 26 | 2.4% | 1.03 | 35.1% | model | 70.9% | 59% | 8.9% |
| jaggery | 2,023 | 16 | 6.1% | 1.02 | 29.0% | model | 71.1% | 70% | 17.6% |
| bengal-gram | 1,907 | 25 | 3.2% | 0.96 | 32.0% | model | 71.6% | 66% | 10.7% |
| black-gram | 1,414 | 17 | 5.0% | 0.96 | 38.0% | model | 74.0% | 59% | 14.8% |
| red-gram | 1,404 | 17 | 4.8% | 0.94 | 25.1% | 28-day median | 79.3% | 73% | 22.0% |
| lemon | 1,210 | 7 | 36.5% | 0.97 | 5.8% | nothing | - | - | - |
| turmeric | 1,184 | 10 | 9.7% | 0.91 | 6.9% | model | 73.1% | 71% | 27.5% |
| mango | 638 | 17 | 13.2% | 0.98 | 45.0% | model | 85.6% | 85% | 69.6% |
| jowar | 557 | 4 | 1.4% | 0.96 | 49.2% | model | 85.5% | 71% | 8.0% |
| tamarind | 553 | 8 | 13.4% | 1.05 | 21.7% | model | 77.8% | 75% | 46.4% |
| sweet-lime | 549 | 7 | 20.3% | 0.99 | 18.4% | model | 76.3% | 71% | 62.9% |
| cashew | 548 | 6 | 0.4% | 1.37 | 95.6% | last price | 98.9% | 75% | 33.4% |
| lime | 511 | 3 | 33.0% | 0.97 | 8.0% | model | 72.0% | 70% | 103.1% |
| onion | 406 | 3 | 14.8% | 0.98 | 17.0% | model | 87.2% | 85% | 64.7% |
| brinjal | 349 | 1 | 31.6% | 0.98 | 10.9% | model | 81.4% | 79% | 115.4% |
| chilli-green | 343 | 1 | 17.2% | 0.96 | 21.0% | model | 84.3% | 80% | 62.2% |
| potato | 342 | 1 | 15.7% | 1.02 | 16.4% | model | 76.6% | 72% | 56.3% |
| rice | 340 | 3 | 2.9% | 1.23 | 39.1% | last price | 100.0% | 100% | 39.5% |
| coconut | 325 | 3 | 3.4% | 1.15 | 45.8% | last price | 100.0% | 100% | 37.2% |
| bajra | 320 | 5 | 4.0% | 0.88 | 36.2% | model | 90.0% | 84% | 19.4% |
| green-gram | 294 | 3 | 4.2% | 1.05 | 45.9% | last price | 94.9% | 91% | 37.8% |
| papaya | 292 | 4 | 2.3% | 1.29 | 73.3% | last price | 100.0% | 100% | 38.0% |
| ragi | 263 | 2 | 2.4% | 1.04 | 78.3% | model | 82.5% | 19% | 8.3% |
| castor | 231 | 4 | 1.2% | 0.94 | 1.7% | model | 93.9% | 94% | 7.7% |
| groundnut-seed | 218 | 2 | 4.0% | 1.11 | 69.3% | 28-day median | 92.2% | 75% | 40.4% |
| sesame | 126 | 1 | 5.9% | 1.02 | 34.9% | nothing | - | - | - |
| sunflower | 102 | 5 | 17.0% | 0.97 | 0.0% | nothing | - | - | - |

One- and three-day figures are in `artifacts/forecast/report.json` (git-ignored; made again by the retrain steps).

## 4. Data

- AGMARKNET / DMI via data.gov.in, resource 35985678-0d79-46b4-9ed6-6f13308a1d24, Government Open Data License - India. Credit: "AGMARKNET / DMI via data.gov.in". Pulled on 24 December 2026.
- Used for training and testing (`ap_prices.m01_training.parquet`): 1,567,485 rows after cleaning, 1,529,193 usable. Set aside and counted: 37,738 not in the order lowest, modal, highest (nearly all from 2002-2004 with zeros), 226 with two prices for one day, 328 that look like a typing or unit slip. That last mark is made with a mandi's later reports, so nobody has it on the day: training and testing keep those rows, as features and as outcomes (section 8).
- Check of completeness: day-by-day exports of 2015-07 to 2022-06, made earlier by another route, hold no row for the pulled labels that the pull lacks.
- Gap, now closed in the source table: three labels without a space before the bracket ("Black Gram(Urd Beans)(Whole)", "Green Gram(Moong)(Whole)", "Arhar(Tur/Red Gram)(Whole)") and "Ragi(Finger Millet)" were pulled after the training. The feed gave 2,446 rows for them; most were already held from the one-year export, and 280 are new to `ap_prices.parquet`. The site's price history has them. The model was not trained or tested on them, so these four crops have a few less outcomes in section 3 than the data now allows.
- The model trains on rows from 2018 on. Old mandi names are their own series. No old name is joined to a current mandi anywhere.
- A served series is mandi + crop + variety + grade from the approved table `data/reference/market_aliases/IN-AP.yaml`.

**Would joining old names help?** Measured offline by matching "X" to "X APMC" (25 series): 405 more outlook days (8%), all within the first weeks after the rename in late 2025, and no better accuracy. An outlook reads only 90 days, so today it would change nothing. No approval is needed for this feature.

## 5. How it works

- 25 figures per series and day (`scripts/prices/outlook_features.py`): recent prices against the last one, how often and how much it moves, how the crop moves across AP mandis, and the time of year. Plus the crop.
- LightGBM, three quantiles (10, 50, 90) for each of 1, 3, 7 and 14 days; the target is log(later price / last price). The three are sorted so low <= middle <= high, then the ends are moved by per-crop constants so that a tenth of the past year's outcomes lay beyond each.
- `frontend/data/forecast/model.json` (1 MB) is a flat copy run in TypeScript. A test compares it with LightGBM: same features to 2e-9, same rupees except 1 rupee where an end falls on a whole rupee.
- No outlook is made when the last price is 4 times above or below the mandi's own last three reports, 5 times off the crop's level across mandis that day, or outside every price of that crop in the data. This stops prices per kg and lost zeros. The same rule was applied in the test.
- The page rounds ranges outwards to ₹10 and always keeps the last price inside the range. It says "about the same" only when the whole 7-day range is within 5% of the last price, and otherwise "it could go up or down".
- `frontend/data/forecast/history.json` (0.25 MB) holds the last 100 days. If newer days could not be read, the page says so instead of saying that the mandi was silent. The running site reads newer days in the background through the daily reader, one at a time, newest first. No request waits for it.

## 6. Limits

- It knows nothing of weather, policy, MSP changes, festivals, arrivals or trade. The feed has no arrival quantities.
- Tomato, lemon, lime and brinjal move so much that their ranges are very wide. That is the truth about those prices.
- **No direction.** In the test year 220 of the 7-day ranges lay wholly above the last price; the price was then higher only 50% of the time. For 93 wholly below, it was lower 60% of the time. At 14 days a range above was right 27% of the time. "Likely to be higher" and "lower" were therefore taken out of the site. "About the same" was right (within 5%) 95% of the time at 7 days.
- Paddy often sits at one reported price for weeks. A narrow range there says that reports do not change, not that a trader will pay it. Over all crops 46% of 7-day outcomes were exactly the last price. When the price did move, served ranges held 70%, not 84%; for paddy 53%. The page says this wherever the gap is 10 points or more.
- "Held 76 of 100" is an average over a crop's mandis, not a promise for one mandi: in the worst tenth of mandi series 7-day ranges held 70% or less (14 days: 61%). Mandis miss together: on the worst day 60% held. A shock year would be worse.
- The test takes yesterday's reports as known at 09:00. When yesterday is missing for all mandis, the 7-day gain falls from 3.7% to 2.9% (same 8,858 random rows).
- Sesame and sunflower are not tested enough and get no outlook; lemon gets none for 14 days.
- No agronomist, economist or mandi officer has reviewed this.

## 7. Train again

```
python scripts/prices/pull_history.py                       # new prices (slow, cached)
../backend/.venv/Scripts/python scripts/prices/clean_history.py
<m01-venv>/python scripts/prices/outlook_rows.py
<m01-venv>/python scripts/prices/train_outlook.py test      # about 5 minutes; the gates
<m01-venv>/python scripts/prices/train_outlook.py export
PYTHONPATH=src ../backend/.venv/Scripts/python scripts/prices/build_snapshot.py
<m01-venv>/python scripts/prices/parity_fixture.py
cd frontend && pnpm exec vitest run tests/unit/forecast
```

The m01-venv needs lightgbm, numpy, polars and pyarrow. Train again every three months, or when the feed renames
labels. Before a deploy, `build_snapshot.py --newer` brings the snapshot up to yesterday with the daily reader.

## 8. Independent check (2026-12-24)

Another agent, not the builder, went through the code and worked the figures out again with its own scripts. No person has reviewed this.

**Right as claimed.** Features, last price and outcomes of 300 random test rows, made again from the price table with separate code: no difference. The errors and the 4.3% gain at 7 days came out the same.

**Faults found and put right**

| Fault | Effect |
|---|---|
| Series with fewer than 10 reports since 2018 were left out of the crop-wide figures. That count includes later reports, and the site itself does not leave them out. | 169 of 300 checked rows had another crop-wide figure, mostly the number of mandis. After the correction the gain is 4.3% at 7 days (as before) and 3.7% at 14 days (was 4.2%). Paddy at 14 days failed its gate and now uses the last price. |
| Typing slips were removed with the help of later reports. | 14 rows in the test year. The effect is inside the figures above. |
| "Likely to be higher" and "Likely to be lower" were not true often enough. | Taken out (section 6). |
| "Held 87 of 100" for paddy hid that most of those prices had not moved. | The page now gives the second figure. |
| A lemon price per kg, or a price ten times off, could pass the old limits. | New rule in section 5. |
| When the price service was down, the page said that the mandi had not reported. | It now says that the newest reports could not be read. |

Every choice in section 1 was kept. No gate was changed. The share "held" and the gates are worked out on the ranges before the last price is put inside them, so they are slightly too strict, never too kind.
