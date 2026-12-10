---
name: twin-update
description: "Use when a farmer reports or corrects a farm fact (area, crop, sowing date, soil test, water source, observation) and the runtime must normalize it, check conflicts and staleness, and prepare a draft for confirmation."
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_farm_twin.py
    - tests/unit/test_farm_restore.py
    - tests/unit/test_p08_agent_state.py
    - tests/unit/test_p08_context_builder.py
    - tests/unit/test_f09_conversation.py
    - tests/unit/test_real_world_ledger.py
  tools:
    - get_farm_snapshot
    - list_observations
    - get_confirmed_facts
    - preview_event
---

# twin-update (A01 Farm state)

## Activation
Load when the farmer states or corrects something about the farm: acreage, plot, crop, variety, sowing date, soil report, irrigation, an on-field observation. Load also for a read of the current farm state. Do not load for money entries (`compare-margin` reads the ledger) or for weather questions (`field-weather`).

## Inputs
- Farmer statement or a confirmed transcript, with the farm resolved from the server scope.
- Current snapshot id and revision, confirmed facts, and recent observations.
- Source and time of every fact (farmer, soil lab, station, satellite, extension officer).

## Outputs
- A normalized typed event preview: field, kind, value, unit, observed time, source, evidence.
- A list of conflicts, stale facts and missing fields, each stated plainly.
- A draft that the farmer confirms. The skill never writes; the application service writes after confirmation.

## Allowed tools
- `get_farm_snapshot`, `list_observations`, `get_confirmed_facts` (read only).
- `preview_event` (computes a proposal, changes nothing).

## Steps
1. Read the current snapshot and its revision. Read confirmed facts for the keys involved.
2. Normalize units before comparing. Area to hectares with 1 acre = 0.40468564224 ha; local units exact: 40 gunta = 1 acre, 100 cent = 1 acre. Quantity to kg with 1 quintal = 100 kg. Keep the farmer's words and unit beside the canonical value.
3. Refuse unclear values: "2 acres" vs "20 acres", a bag without kg weight, a date in the future, a negative number. Ask once, read the value back, and wait.
4. Classify the source. Order of trust follows the twin rules: lab soil sample over remote estimate; station weather is not a field measurement; a late-arriving event never overwrites a verified measurement.
5. Compare against the snapshot revision. A structural edit needs the expected revision; a mismatch means re-read and ask, not overwrite.
6. Duplicate event id or same content with the same idempotency key is one event, not two.
7. Call `preview_event` with typed, flat fields (no floats for money or area; strings for decimals). Show the farmer the resulting change in his words and units.
8. Mark stale facts (old soil test, old sowing estimate) and ask whether still true. Do not drop them silently.
9. Confirmation by the farmer is required before the service writes. Revoked consent means new events are refused and old ones stay as they were.

## Invariants
- Acre conversion, invalid polygon rejection, pinned season geometry: `tests/unit/test_farm_twin.py::test_f01_t02_acre_conversion_invalid_polygon_and_pinned_season_geometry`.
- Duplicate event is not counted twice, conflicts and reversal: `tests/unit/test_farm_twin.py::test_f01_t01_idempotency_conflict_concurrency_and_reversal`.
- Soil precedence and as-of exclusion: `tests/unit/test_farm_twin.py::test_f01_t03_soil_precedence_as_of_exclusion_and_replay_hash_parity`.
- Station weather is not a field measurement: `tests/unit/test_farm_twin.py::test_f01_station_weather_is_not_a_field_measurement`.
- Staleness, tenant isolation and consent revocation: `tests/unit/test_farm_twin.py::test_f01_t05_t06_staleness_tenant_isolation_sync_conflict_and_consent_revocation`.
- Structural edit needs the expected revision: `tests/unit/test_farm_twin.py::test_f01_structural_edit_requires_expected_revision`.
- Restore is exact and fails closed on gap or tamper: `tests/unit/test_farm_restore.py::test_restore_fails_closed_on_gap_reorder_or_tamper`.
- Conflicting verified facts escalate and keep the old value: `tests/unit/test_p08_agent_state.py::test_same_revision_different_value_escalates_and_keeps_the_old_value`.
- Missing or conflicting facts are never guessed: `tests/unit/test_p08_context_builder.py::test_missing_and_conflicting_facts_never_guessed`.
- Local land units are exact: `tests/unit/test_real_world_ledger.py::test_ap_land_units_are_exact`.
- A transcript is a candidate, confirmed before it commits: `tests/unit/test_f09_conversation.py::test_t02_fifteen_vs_fifty_must_be_confirmed_and_never_commits`.

## Abort and escalation
- Snapshot revision moved, facts conflict at the same revision, or farm scope is unclear: stop and escalate to human review with both values shown.
- Consent missing or revoked: no preview is offered for that data.
- Unsupported crop or unit: say it is unsupported; do not approximate.
- A fact would reach a remote model while personal: not allowed; keep it local.

## Activation examples
Positive:
- "Naaku 2 ekaralu undi, ippudu 3 ekaralu ayyindi" (area change, needs read-back)
- "nenu paddy 15 June ki vesanu" (sowing date, Telugu-romanised, needs year check)
- "soil test aaya hai, pH 6.8 hai" (new soil sample, source and date needed)
- "mera plot 40 guntha hai, mistake se 4 guntha likh diya" (typo correction, local unit)

Negative:
- "kal 5 quintal bech diya 1800 pe" (a sale entry for the ledger, not a farm state fact)
- "naale vaana vastunda?" (weather, goes to `field-weather`)
- "what happens to profit if I add one more acre of chilli" (near collision: `compare-scenarios` reads state but never edits it)
- "which scheme can I apply for" (eligibility, not a farm update)
