# Overview v3 — Feature truth matrix

Film geography is **illustrative** (tomato/orchard valley, world.json). Product previews use the **actual demo fixtures**, which are AP paddy (`lib/demo/*`). Previews keep their own fixture labels and are never re-labelled as the filmed crop. Every overlay states its kind: illustrative, demo fixture or modelled.

| Feature | Chapter | What the page shows (actual fixture / route) | What it must NOT claim | Overlay kind |
|---|---|---|---|---|
| F01 digital twin, weather | ch01–ch02 | Weather is a concept only. The CTA goes to `/app/farm/weather` (WEATHER, WARNINGS fixtures). | That the film rain is a forecast or a measurement | None (copy only) |
| F01 observations | ch03 | Three evidence kinds kept separate: field observation (`OBSERVATIONS`), coarse soil estimate (`SOIL`), moisture proxy (`INDICES` NDMI) | Root health, groundwater depth, nutrient diagnosis | DOM legend |
| F01 farm | ch04 | Field boundary and crop-stage markers projected on the film (illustrative), plus the `FIELDS`/`SEASONS` names in a separate preview. Route `/app/farm`. | Health score; that filmed plots are the fixture fields | Projected SVG, labelled "Illustrative geography" |
| F01 + Maps | ch05 | A separately labelled demo map using `geo.FIELD_GEOMETRY` + `INDICES` (NDVI/NDMI, quality valid/cloudy/stale/insufficient, resolution, date). One toggle. Route `/app/maps`. | Live satellite scanning, crop diagnosis, registration of the film to fixture geometry | Toggle SVG |
| F02 compare plans | ch06 | `SCENARIOS[scn-dsr-vs-transplant]`, two options: P10/P50/P90 margin, cash and water need against limits, infeasible flagged, assumptions and missing data. Route `/app/farm/scenarios`. | That water alone predicts yield; that the two filmed plots had different outcomes | HTML/SVG range |
| F03 purchase check / OCR | ch07 | `SAMPLE_DOCS` fields with confidence (one low-confidence row) and "Confirm extracted fields". The label art is a fictional vector marked "DEMO SAMPLE — NOT FOR AGRICULTURAL USE". Route `/app/inputs/check`. | That an OCR engine ran; product safety/suitability verdicts; dose or mixing; registration numbers | Projected SVG boxes |
| F03 quotes | ch08 | `QUOTES` delivered ₹/kg (`deliveredPerKg`), `INVENTORY` need vs stock, quote validity, warnings. Route `/app/inputs/quotes`. | Product recommendation from the scan; any submission | HTML table |
| F05 group buying | ch08 (secondary text link only) | Link to `/app/inputs/groups`, opt-in and preview only | Commitment or allocation from the overview | None |
| F04 markets | ch09 | `priceSeries('mkt-guntur')` observed modal price vs `forecast()` band; source, date and unit. Route `/app/markets`. | Bids mixed with observations; live mandi data | Native SVG |
| F08 supply | ch09 (secondary) | `SUPPLY_REGIONS` pressure range with demand unknown. Route `/app/markets/supply`. | Demand certainty | Text + link |
| F07 money / outcomes | ch10 | `margin(LEDGER_SEED,'ssn-kharif-2026','actual')` recorded revenue/costs/net, with the modelled attribution range shown separately. Route `/app/money`. | That the filmed harvest was measured; count-up animation; profit promise | Native SVG waterfall |
| F10 actions | ch10 (optional link) | Link to `/app/actions` (preview workflow) | Execution or dispatch | None |
| F06 knowledge, F09 Ask, F11 schemes | Features page + the "Everything in KAIROS" index | Existing pages, unchanged | Forced film beats | — |

**Rule:** no number appears in the overview unless it is read through `lib/data` from these fixtures. The overview performs no state change, approval, purchase, OCR upload or network request.
