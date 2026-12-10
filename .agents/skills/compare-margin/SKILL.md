---
name: compare-margin
description: "Use when a farmer asks about profit, cost, spend, cash in hand or how a season compares with a plan, and the answer needs exact paise totals, the accounting basis and assumptions, with actual kept apart from predicted."
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_outcomes_margin.py
    - tests/unit/test_cashflow.py
    - tests/unit/test_real_world_ledger.py
    - tests/unit/test_money_units.py
    - tests/unit/test_prediction_log.py
    - tests/unit/test_p08_context_builder.py
  tools:
    - get_margin
    - compare_margin
    - get_cashflow
    - get_prediction
    - get_model_support
    - get_confirmed_facts
---

# compare-margin (A03 Finance)

## Activation
Load for profit, loss, cost per acre, total spend, cash timeline, or "how did this season do versus plan". Do not load for choosing where to sell (`harvest-sell`), for what-if crop choices (`compare-scenarios`) or for buying decisions (`verify-input`).

## Inputs
- Season id, accounting basis (cash or economic) and as-of date.
- Ledger entries read through the finance tools; each has a source, a confirmation state and a settlement date.
- Optional predictions (price, yield) with support status and interval.

## Outputs
- Totals in integer paise, shown to the farmer in rupees with the exact amount; per-acre figures only if area is confirmed.
- Basis and as-of date stated; actual and predicted shown apart, never added together.
- Open items: unpaid credit bills, unreceived subsidy, unconfirmed or draft entries, missing cost lines.
- Each assumption in one line. No invented subsidy or cost.

## Allowed tools
- `get_margin`, `compare_margin`, `get_cashflow`, `get_confirmed_facts` (read only).
- `get_prediction`, `get_model_support` (read only; used only for labelled predictions).

## Steps
1. Ask for the basis if the question depends on it. Cash basis counts payments when paid; economic basis counts cost when incurred. A bill on credit paid in instalments counts the cost once.
2. Call `get_margin` for the season, basis and as-of date. Totals come from the service; you never add them yourself. Money is integer paise or Decimal, never float.
3. Quantities: 1 quintal = 100 kg; 1 acre = 0.40468564224 ha; 40 gunta or 100 cent = 1 acre. Per-acre only with confirmed area; if area is under review, withhold the per-acre figure.
4. Call `get_cashflow` for the dated timeline. A trader paying later in parts is cash received when received, with the balance still owed shown.
5. A subsidy counts only when received. A sanctioned but unreceived subsidy is shown separately, never in realised cash.
6. Unconfirmed OCR drafts, duplicates and drafts never post; say how many entries are waiting for confirmation and their paise total, if known.
7. For comparisons use `compare_margin` over named scenario ids. Predictions come from `get_prediction` only when `get_model_support` says supported; show interval and as-of date, and label it predicted.
8. Missing budget or cost is `not recorded`, not zero. A budget signal never blocks a farmer; it only warns.
9. State the answer first, then basis, then open items. Keep it to the farmer's local language and units; numbers and negations are not reworded.

## Invariants
- Exact paise and reversal conservation; the 35,000 INR synthetic margin: `tests/unit/test_outcomes_margin.py::test_f07_t01_spec_net_35000_exclusions_and_reversal`.
- Cash and economic basis kept apart, area withheld under review: `tests/unit/test_outcomes_margin.py::test_f07_t01_economic_basis_and_area_withheld_when_under_review`.
- An unconfirmed OCR draft never posts: `tests/unit/test_outcomes_margin.py::test_f07_t03_unconfirmed_ocr_draft_never_posts`.
- Credit bill counts cost once; subsidy only when received: `tests/unit/test_real_world_ledger.py::test_credit_bill_paid_in_instalments_counts_cost_once` and `::test_sanctioned_subsidy_counts_only_when_received`.
- Typo amounts are refused, not guessed: `tests/unit/test_real_world_ledger.py::test_typo_amounts_are_refused`.
- Budget not recorded is not zero: `tests/unit/test_cashflow.py::test_budget_not_recorded_is_not_zero`.
- Empty season is reported, not zero-filled: `tests/unit/test_cashflow.py::test_cashflow_empty_season_is_reported_not_zero_filled`.
- Money boundaries and reversal conserve paise: `tests/unit/test_money_units.py::test_reversal_conserves_paise`.
- Prediction misses are logged without rewriting the prediction: `tests/unit/test_prediction_log.py::test_f07_t04_outcome_outside_interval_is_logged_without_overwriting_the_prediction`.
- Financial answers never come from a semantic cache: `tests/unit/test_p08_context_builder.py::test_cache_key_separates_every_dimension_and_blocks_semantic_cache`. Protected money facts reach the model byte for byte: `::test_protected_facts_are_carried_byte_for_byte`.

## Abort and escalation
- Basis unknown and decisive, season not found, or stale ledger: ask or say it cannot be computed.
- Totals that do not reconcile, or a tool result outside tenant scope: stop, report a data problem, hand to human review.
- Float or unrounded money in an input: reject it. Never recompute a total with model arithmetic.

## Activation examples
Positive:
- "Ee season lo profit entha vachindi?" (profit, Telugu-romanised)
- "is saal kitna kharcha hua, udhaar wala bhi jodo" (spend with credit, Hindi-romanised)
- "net profit per acer for chilli, cash basis" (typo, basis named)
- "cheppina 1800 rate ki 25 quintal ammithe naku entha migulutundi" (spelled amounts, actual versus planned)

Negative:
- "which mandi pays more for my turmeric" (market choice, `harvest-sell`)
- "what if I plant maize instead of cotton" (what-if, `compare-scenarios`)
- "is this DAP bill price fair" (near collision: price check of an input, `verify-input`)
- "change my plot area to 3 acre" (`twin-update`)
