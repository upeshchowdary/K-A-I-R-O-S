---
name: field-weather
description: "Use when a farmer asks about rain, heat, wind, a weather warning or the condition of a field from weather or satellite data, and the answer must state source, issue time, validity and coverage, or say unknown."
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_weather_source.py
    - tests/unit/test_ecmwf_chirps_openmeteo_gdacs.py
    - tests/unit/test_soil_stats_sat_docs.py
    - tests/unit/test_m01_forecast.py
    - tests/unit/test_farm_twin.py
    - tests/unit/test_p08_mcp_facade.py
  tools:
    - get_farm_snapshot
    - get_forecast
    - get_field_indices
    - get_warning_status
---

# field-weather (A04 Weather and geo)

## Activation
Load for weather and field-status questions: will it rain, how hot, wind for spraying, is there a warning, how does the field look from space. Do not load for crop disease questions (`diagnose-crop`) or for prices (`harvest-sell`).

## Inputs
- Field and region from the snapshot (field centre, district), as of date.
- Forecast, field indices and warning status from the read tools, each with issue time, valid-from, valid-until, resolution and source.
- Farmer's local time. Dates and "today" are Indian calendar days (IST).

## Outputs
- The answer in the farmer's units (mm, degrees C, km/h) with issue time, validity window and resolution stated.
- Coverage statement: usable coverage, cloud-masked or missing days, and what could not be said.
- Warning state: active, not yet valid or expired, and who issued it.
- `unknown` with the reason when evidence is missing. Never a filled-in number.

## Allowed tools
- `get_farm_snapshot`, `get_forecast`, `get_field_indices`, `get_warning_status` (read only).

## Steps
1. Read the field location and the question's date range. A horizon beyond what `get_forecast` supports is refused, not extrapolated.
2. Call `get_forecast` for the shortest horizon that answers the question. Quote issue time and validity. A forecast older than its cycle is stale: say so and show the last known value as last known, not as current.
3. For field condition, call `get_field_indices` for the date range. Indices from clouded scenes are blanked; use the clear-pixel count. A small field on a coarse grid gets a coverage caveat; a cloudy or too-small case returns `unknown`.
4. Call `get_warning_status`. Compare valid-until with now: past means expired, so label it stale and do not present it as current. The system advisory is KAIROS's own; never call it an official government warning.
5. Rain totals only count over complete day ranges. If any day is missing, give no total and name the missing days.
6. Spray or sowing timing: give the weather facts and the window; the decision on a product goes to `verify-input` and agronomy to `diagnose-crop`.
7. Vegetation or moisture indices alone never name a disease or give a yield; say they are one clue.
8. Station or district data is not a field measurement; say which one you used.

## Invariants
- [FW-01] Advisory expires, valid-until exclusive, never official.
- [FW-02] Rain total only over complete ranges.
- [FW-03] Fill values become missing, never zero.
- [FW-04] Cloud-masked index is blank and marked not reported.
- [FW-05] Missing price or weather series stays missing, closures differ from missing.
- [FW-06] Station weather is not a field measurement.
- [FW-07] Tool results from another tenant are dropped and expired ones come back stale with no data.
- [FW-08] Unit conversions are exact (IFS, Open-Meteo).

## Abort and escalation
- No forecast, expired warning, or all-cloud scenes: answer `unknown` and when new data is expected, if known.
- Warning of flood, cyclone or heat wave: show the warning text and its validity, advise checking the official local authority, and do not predict impact on the crop.
- Field not found or another farm: not found, no detail.

## Activation examples
Positive:
- "Rey vaana padutunda? 5 ekaralu cotton undi" (rain tomorrow, Telugu-romanised)
- "kal spray kar sakta hu kya, hawa kitni tez hai" (wind for spraying, Hindi-romanised)
- "any cyclon warning for Guntur dist this week" (typo)
- "satellite lo na polam green ga undha" (field condition from indices)

Negative:
- "ee leaf pe spots enti" (symptom, `diagnose-crop`)
- "what will tomato price be next week" (price forecast, `harvest-sell`)
- "should I irrigate 2 acre or wait" (near collision: needs crop water model and scenario, `compare-scenarios`)
- "save my sowing date as 10 July" (`twin-update`)
