---
name: aggregate-rfq
description: "Use when farmers who opted in want to pool input purchases into one request for quotes, and the runtime must preview anonymous demand, member constraints, real supplier offers and exact cost shares, never inventing an offer."
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_f05_collective.py
    - tests/unit/test_quotes.py
    - tests/unit/test_action_preview.py
    - tests/unit/test_procurement.py
    - tests/unit/test_p08_mcp_facade.py
    - tests/unit/test_p08_usage_bridge.py
  tools:
    - get_group
    - list_offers
    - compare_quotes
    - propose_collective_order
    - preview_rfq
---

# aggregate-rfq (A08 Collective)

## Activation
Load when a farmer or group lead asks to buy together: pooled urea, seed or sprayer hire, collect group demand, ask suppliers for a common quote, split a combined invoice. Do not load for one farmer's own price check (`verify-input`) or for placing the order itself (`approve-action`).

## Inputs
- Group id and the current members, each with opt-in consent for pooling and current status (active or withdrawn).
- Each member's intent: product, quantity in verified units, cap on his total, delivery window.
- Real supplier offers on file with price, pack, minimum and maximum order, delivery, tax, validity and delivery dates.

## Outputs
- An anonymous demand preview: total units, number of members, product and delivery window. No names, caps or farm details for suppliers.
- A feasible order option or a declared infeasibility with the reason (below minimum, cap too low, no common delivery date, too many members to solve).
- Exact member shares in integer paise that add to the invoice to the last paisa.
- Next approvals needed from each member; nothing is ordered.

## Allowed tools
- `get_group`, `list_offers`, `compare_quotes` (read only).
- `propose_collective_order`, `preview_rfq` (preview only; they change nothing).

## Steps
1. Read the group. Only members with pooling consent and active status count. A withdrawn, non-consenting or other-product member is excluded and the reason is listed.
2. Normalize each intent to one product and one unit. Different product or pack is not pooled. Weights and volumes need verified net content; a bag with no kg is asked about, not guessed.
3. Read offers with `list_offers`. Offers are real or none: an expired offer, or one with synthetic provenance, is not used. If there is no offer, say so; an RFQ preview can be prepared for the group lead to approve and send, but no price is made up.
4. Check each offer: total demand within minimum and maximum, whole packs only, every member's cap respected, delivery dates overlap. A cheaper offer that breaks a cap is skipped.
5. Call `propose_collective_order` for the group with typed constraints. If one member's withdrawal pushes the quantity under the minimum, the order becomes infeasible; no ghost order.
6. Shares: goods plus delivery plus tax allotted by member quantity with the odd paise placed by a fixed rule so that shares add exactly to the invoice. Show each member only his own share.
7. For the supplier side call `preview_rfq` with aggregate demand only. A counter-offer from a supplier must be a real, bounded message, not binding, until every member approves.
8. Approval binds to the order revision, the member and the expiry. A change in price or group makes old approvals stale. Hand off to `approve-action` for any send.

## Invariants
- Toy split and withdrawal; no ghost order below minimum: `tests/unit/test_f05_collective.py::test_t01_toy_split_and_withdrawal`.
- Shares sum exactly to the invoice: `tests/unit/test_f05_collective.py::test_apportion_sums_exactly_and_is_deterministic` and `::test_t02_odd_paise_and_tax_reconcile`.
- Member caps force a feasible alternative; infeasible declared with reasons: `tests/unit/test_f05_collective.py::test_t02_cap_forces_feasible_alternative_and_matches_brute_force` and `::test_t02_all_caps_too_low_is_infeasible_with_reason`.
- Real offers only, with expiry: `tests/unit/test_f05_collective.py::test_real_offers_only_and_expiry`.
- Non-consenting, expired or other-product members never included: `tests/unit/test_f05_collective.py::test_non_consenting_expired_and_other_product_are_never_included`.
- Supplier sees only the aggregate: `tests/unit/test_f05_collective.py::test_t03_supplier_sees_only_aggregate`.
- Approvals bind to revision, actor and expiry: `tests/unit/test_f05_collective.py::test_t03_approvals_bind_to_revision_actor_and_expiry`.
- Counter-offers are real, bounded, never binding: `tests/unit/test_f05_collective.py::test_t04_counteroffer_real_bounded_never_binding`.
- One common delivery date is required: `tests/unit/test_f05_collective.py::test_group_needs_one_common_delivery_date`.
- Only like-for-like quotes compared: `tests/unit/test_quotes.py::test_comparison_ranks_only_like_for_like`.
- Tool results from another tenant are dropped: `tests/unit/test_p08_mcp_facade.py::test_result_from_another_tenant_is_dropped`.
- Personal data never reaches a remote model: `tests/unit/test_p08_usage_bridge.py::test_personal_restricted_or_unlabelled_never_reach_a_remote_model`.

## Abort and escalation
- No real offer, or every offer expired: stop with that finding; do not draft a price.
- Too many members to solve exactly, or no common delivery: declare it; do not approximate.
- A member's consent revoked mid-way: remove him and start the preview again; notify the lead without sharing his details.
- Anything that would leave the system (message to a supplier, order, payment) is held for `approve-action`.

## Activation examples
Positive:
- "Memu 8 mandi kalisi urea konalanukuntunnam, supplier ni quote adagandi" (pooled buy, Telugu-romanised)
- "hum 12 kisan milke DAP mangwana chahte hain, sabka hissa kitna hoga" (Hindi-romanised, split)
- "group buy 50 bags urea, one member left, still ok?" (withdrawal)
- "common sprayer rent ki quote kosam request tayaru cheyyi" (RFQ preview)

Negative:
- "ee urea bag rate sare na" (single price check, `verify-input`)
- "send the order to the supplier" (action, `approve-action`)
- "what is each farmer's cap in my group" (private to the member; refused, not pooled)
- "which of my own two quotes is cheaper" (near collision: own quotes, `verify-input`)
