---
name: harvest-sell
description: "Use when a farmer asks where, when or whether to sell or hold a harvest, or to compare mandi prices, and the answer must rank net proceeds after transport, fees and spoilage, separating a real quote from a forecast."
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_f04_sale_options.py
    - tests/unit/test_f04_sale_options_api.py
    - tests/unit/test_m01_forecast.py
    - tests/unit/test_money_units.py
    - tests/unit/test_p08_preferences.py
    - tests/unit/test_p08_context_builder.py
  tools:
    - get_mandi_prices
    - forecast_price
    - get_harvest_options
    - get_model_support
    - get_preferences
    - get_confirmed_facts
---

# harvest-sell (A05 Market)

## Activation
Load when the farmer compares markets or asks to sell now versus wait: "which mandi", "sell today or hold", "is the rate good". Do not load for season profit (`compare-margin`), crop choice before sowing (`compare-scenarios`) or pooled buying (`aggregate-rfq`).

## Inputs
- Crop, variety and grade as the farmer states and as the mandi records them; quantity in kg or quintal.
- Candidate markets (the farmer's preferred mandis from preferences or named in the message).
- Farmer-stated logistics: transport, loading, commission, market fee, storage; and spoilage or storage loss if known.
- Latest safe sale date or cash deadline if the farmer gave one.

## Outputs
- Sell-now options ranked by net proceeds in integer paise, with price, quantity in kg, and each cost line.
- Wait options shown separately with a P10 / P50 / P90 net range and the days, ranked only when evidence supports it.
- A clear label: "reported price at market M on date D" versus "forecast".
- Missing or incomparable evidence listed by market and reason; nothing is filled in.

## Allowed tools
- `get_mandi_prices`, `forecast_price`, `get_harvest_options`, `get_model_support` (read only).
- `get_preferences`, `get_confirmed_facts` (read only, for markets, units and produce).

## Steps
1. Confirm quantity and unit. 1 quintal = 100 kg. A bag with no verified weight cannot be converted: ask for kg. Price per quintal is divided by 100 per kg; rounding happens once, on the total.
2. Pull reported prices with `get_mandi_prices` for the same crop, variety and grade. Different grade or variety is not comparable: list it as not comparable.
3. If a market has no reported price or arrivals for the date, it is missing evidence, not zero price. A stale series returns the last observation labelled as last observed.
4. Net per option = gross price times quantity after spoilage, minus transport, loading, commission, market fee. Spoilage and storage loss reduce mass before price is applied. Unknown spoilage or storage cost makes a wait option `UNKNOWN`, not zero.
5. Use `get_harvest_options` for the decision's stored options and `forecast_price` only for a wait. Check `get_model_support` first; unsupported or sparse series gives unknown with the reason. A forecast for another grade is not used.
6. Rank sell-now options by net, not by headline price. A wait option is ranked only when its P10 net beats the best actual option and it is before the maturity or cash deadline. Otherwise show it unranked with the reason.
7. Exclude evidence dated after the decision time. Never label a forecast as an actual quote.
8. Write the answer: top option, its net in rupees, what would change the ranking, and what is unknown. No guarantee language, no "will be".

## Invariants
- Net proceeds decide the ranking; highest gross loses when costs outweigh it: `tests/unit/test_f04_sale_options.py::test_t01_net_proceeds_rank_a_over_b`.
- Quintal and kg units are exact, rounding once: `tests/unit/test_f04_sale_options.py::test_t01_quintal_units_exact`.
- Spoilage reduces mass before price: `tests/unit/test_f04_sale_options.py::test_t02_spoilage_reduces_mass_before_price`.
- Unknown spoilage or storage abstains, not zero: `tests/unit/test_f04_sale_options.py::test_t02_unknown_spoilage_or_storage_abstains_not_zero`.
- Wait is ranked only when P10 beats the best actual: `tests/unit/test_f04_sale_options.py::test_wait_not_ranked_unless_p10_beats_best_actual`.
- Missing arrivals flagged, not imputed; grade mismatch not comparable: `tests/unit/test_f04_sale_options.py::test_t03_missing_arrivals_flagged_not_imputed` and `::test_t03_grade_or_variety_mismatch_not_comparable`.
- Evidence after decision time is excluded; stale returns last observation: `tests/unit/test_f04_sale_options.py::test_t03_evidence_after_decision_time_excluded` and `::test_stale_price_returns_last_observation_not_current`.
- A client cannot inject a price or forecast: `tests/unit/test_f04_sale_options_api.py::test_client_cannot_inject_evidence`.
- The baseline is never labelled a champion: `tests/unit/test_f04_sale_options_api.py::test_serving_status_never_labels_baseline_a_champion`.
- A forecast uses only data published before its issue time: `tests/unit/test_m01_forecast.py::test_nothing_published_after_the_issue_time_changes_a_forecast`.
- Support and horizon limits abstain: `tests/unit/test_m01_forecast.py::test_support_abstention_and_horizons`.

## Abort and escalation
- No usable reported price anywhere, an unsupported series, or an unconfirmed quantity: say there is not enough evidence and what would help (market name, grade, kg).
- Evidence from another tenant, expired result or oversize tool output: stop and hand to human review.
- A farmer asks to commit to a buyer or send a message: that is an action; hand over to `approve-action`. This skill never contacts anyone.

## Activation examples
Positive:
- "Pasupu ekkada ammite better, Duggirala ya Nizamabad ya?" (turmeric, two mandis, Telugu-romanised)
- "tamatar abhi bechun ya 1 hafta ruk jaun, 30 quintal hai" (sell or wait, Hindi-romanised, quintal)
- "chilli rate 20k vachindi, transport charge kalipite ela untundi" (rate versus net)
- "should i hold my maize 15 quintal until next week? mandi rate falling" (typo-free English, hold)

Negative:
- "what was my total profit this season" (`compare-margin`)
- "kaun sa crop lagaun agle saal" (crop choice, `compare-scenarios`)
- "which of the 3 fertilizer quotes is cheapest" (near collision: inputs side, `verify-input`)
- "call the trader and tell him I will sell" (action, `approve-action`)
