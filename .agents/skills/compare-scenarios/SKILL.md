---
name: compare-scenarios
description: "Use when a farmer asks a what-if about crop, area, water, budget or timing and needs feasible options compared against the no-change baseline, with a distribution and sensitivity, or an honest refusal when the model is not supported."
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_f02_scenarios.py
    - tests/unit/test_f02_scenario_runs.py
    - tests/unit/test_crop_profiles.py
    - tests/unit/test_fao56.py
    - tests/unit/test_money_units.py
    - tests/unit/test_p08_mcp_facade.py
  tools:
    - compare_scenarios
    - get_job_result
    - get_farm_snapshot
    - get_forecast
    - get_model_support
    - get_cashflow
    - get_confirmed_facts
---

# compare-scenarios (A07 Simulation)

## Activation
Load for a "what if" or "which is better" about future choices: switch crop, add or drop an acre, change irrigation, spend more on inputs, plant earlier or later. Do not load for a plain profit report (`compare-margin`) or for where to sell a harvest already in hand (`harvest-sell`).

## Inputs
- Farm snapshot (area, soil, water source, current crop) at a stated revision.
- Constraints: water available, budget and cash timeline, labour, the farmer's own assumptions.
- Candidate scenario ids; the no-change option is always one of them.
- Weather forecast evidence with its issue date, crop profile support, and verified subsidy calendar (server-side only).

## Outputs
- A feasible baseline plus alternatives, each with expected cost, revenue and net in integer paise.
- A distribution: low, middle, high and a risk measure, with the seed or run id that reproduces it.
- Sensitivity: which input moves the ranking most (price, yield, rain).
- Infeasible options shown with the reason, never ranked. Unsupported options shown as unsupported.
- No result and a reason when the model is uncalibrated or evidence is missing.

## Allowed tools
- `compare_scenarios` (preview, mutates nothing), `get_job_result` (read, for a running job).
- `get_farm_snapshot`, `get_forecast`, `get_model_support`, `get_cashflow`, `get_confirmed_facts` (read only).

## Steps
1. Read the snapshot and check `get_model_support` for each crop and region. Unsupported crop, unapproved profile or unknown cultivar: that option is unsupported; say so and do not substitute averages.
2. Restate the constraints in the farmer's units, then convert once: 1 acre = 0.40468564224 ha; 40 gunta = 1 acre; 1 quintal = 100 kg. Money is integer paise; round once at the end.
3. Always include the no-change baseline. If the farmer gave water or budget limits, check them: an impossible water or budget case is rejected as infeasible with the number that fails.
4. Ask only for assumptions the server cannot supply (expected yield from own experience). A farmer-stated assumption is labelled as such and needs approval before it is used. Client-supplied evidence, subsidies or forecasts are not accepted.
5. Call `compare_scenarios` with typed ids and flat constraints. If it returns a job id, poll `get_job_result`; a timeout is reported as a timeout with no partial statistics.
6. Unknown is never zero. A missing yield, price or cost makes that option unknown. A subsidy that is not verified is not counted.
7. Present the baseline first, then each alternative: net range, chance of doing worse than baseline, and what would change the order. Never present a guarantee or a single number as certain.
8. Name what is not modelled (pests, price shocks outside the forecast, labour limits) in one line.

## Invariants
- Exact paise and cash timeline for the spec example: `tests/unit/test_f02_scenarios.py::test_f02_t01_spec_example_exact_paise_and_cash_timeline`.
- Acre to hectare exact, rounded once: `tests/unit/test_f02_scenarios.py::test_acre_to_hectare_is_exact_and_rounding_happens_once`.
- Infeasible shown but never ranked; baseline shown: `tests/unit/test_f02_scenarios.py::test_f02_t02_infeasible_options_shown_but_never_ranked`.
- Unknown is never zero; unverified subsidy not counted: `tests/unit/test_f02_scenarios.py::test_unknown_is_never_zero_and_unverified_subsidy_not_counted`.
- Unknown cultivar or missing yield never fabricated: `tests/unit/test_f02_scenarios.py::test_f02_t04_unknown_cultivar_and_missing_yield_never_fabricated`.
- Seeded replay is identical: `tests/unit/test_f02_scenarios.py::test_f02_t03_seeded_replay_identical_and_seed_matters`.
- Timeout is typed, no partial statistics: `tests/unit/test_f02_scenarios.py::test_f02_t04_timeout_is_typed_without_partial_statistics`.
- Client cannot state server evidence; a farmer assumption needs approval: `tests/unit/test_f02_scenario_runs.py::test_client_cannot_state_server_evidence` and `::test_farmer_assumption_needs_approval`.
- Unconnected forecast makes the option unsupported: `tests/unit/test_f02_scenario_runs.py::test_unconnected_forecast_source_makes_the_option_unsupported`.
- Unapproved profiles fail closed: `tests/unit/test_crop_profiles.py::test_missing_unapproved_and_cross_region_fail_closed`.
- Crop-water balance factors follow FAO-56: `tests/unit/test_fao56.py::test_crop_kc_stages_gdd_and_soil_water_balance`.
- Preview tools mutate nothing and a model cannot reach write tools: `tests/unit/test_p08_mcp_facade.py::test_write_tools_never_reach_a_model_even_when_enabled`.

## Abort and escalation
- Model not supported or not calibrated for this crop and region: abstain, say what is missing, suggest an extension officer.
- Constraints impossible (water, budget, season window): reject with the failing figure.
- Snapshot stale or conflicting: stop and ask the farmer to confirm through `twin-update`.
- A farmer asking to act on a scenario (buy seed, book labour) is an action request for `approve-action`; this skill does not place anything.

## Activation examples
Positive:
- "Cotton badulu mirchi veste profit entha untundi, 3 ekaralu?" (what-if crop swap, Telugu-romanised)
- "agar main 2 acre me makka laga du to paani kitna lagega aur nafa?" (Hindi-romanised, water and profit)
- "should i go paddy again or chane, water only 20k litre/day" (typo-free, water constraint)
- "20 guntha lo tomato veste loss risk entha" (local unit, risk)

Negative:
- "what is my profit so far" (`compare-margin`)
- "sell now or wait for rate" (`harvest-sell`)
- "mera total kharcha batao" (ledger, `compare-margin`)
- "how much rain tomorrow" (near collision: only a forecast, `field-weather`)
