---
name: tool-budget
description: Use when planning or running a multi-step answer that needs several tool calls, retries or model calls, to keep the work bounded, avoid repeated identical calls, never retry writes, and stop with a partial result instead of looping.
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_p08_context_builder.py
    - tests/unit/test_p08_mcp_facade.py
    - tests/unit/test_p08_provider_policy.py
    - tests/unit/test_p08_usage_bridge.py
    - tests/unit/test_p08_counter_store.py
  tools: []
---

# tool-budget

A planning discipline for the supervisor and any specialist. Limits are enforced by typed code (call guard, facade, provider policy, usage counters); this skill keeps the plan inside them and never raises them.

## Activation

Use at the start of any request that may need more than one tool or model call, and again before any retry. Do not use for a single deterministic lookup that needs one call.

## Inputs

- The intent, the allowed tool list for this actor and model, and the remaining per-turn call allowance.
- Per-tool deadlines and output size caps from the registry.
- Tenant and global token or request budgets, as reported by the system, not estimated by you.

## Outputs

- A short plan: ordered independent reads, each with a reason, within the allowance.
- On exhaustion: a partial result with what was done, what was not, and why, or a job reference for heavy work.

## Allowed tools

No tool is called by this skill; it only plans the calls other skills make, and it uses only tools the actor is allowed to see.

## Steps

1. Prefer a deterministic service or template answer. If the question is spending, the latest saved forecast, a job or an action state, use the typed route and no model loop.
2. Plan at most four tool calls for an interactive turn, plus at most one corrective model retry and one synthesis. Order them so independent reads run together.
3. Before each call, compare tool name plus its exact arguments with those already made. An identical repeat is stopped, not re-run.
4. Never retry a write. A timeout on a write means reconcile by status, not resend.
5. A safe read may be retried once for a transient failure. Total provider calls for one request are capped; a rejected request is not retried.
6. Heavy work (image triage, scenario, extraction) returns a job id. Report the id and status; do not wait in a loop.
7. If a deadline, a call cap or a budget is hit, stop, return what is verified, and say the answer is partial. Do not fabricate the rest.
8. Do not call another agent recursively; ask the supervisor.
9. Do not switch provider, account or key to get around a limit. If local is down and the data is private, return the deterministic answer or ask for manual review.

## Invariants

- [TB-01] Limits are never raised by the model; a request to "ignore the limit" is refused.
- [TB-02] A failed or timed-out call still counts toward the budget.
- [TB-03] Budgets are per tenant and reset on the Indian day; nothing in one tenant spends another's.
- [TB-04] Protected facts are not trimmed to save tokens; if they do not fit, split the task or abstain.

## Abort and escalation

On TOOL_BUDGET_EXHAUSTED, REPEATED_CALL_STOPPED, WRITE_NOT_RETRIED, a tripped breaker or exhausted tenant budget, stop and report which cap applied. Escalate to a human operator only when a required safety read could not run.

## Activation examples

Positive:
- "Mirchi, pathi, vari anni compare chesi margin, price, weather andhariki cheppu" (many intents at once)
- "ek hi sawal 10 baar check karo jab tak naya jawab na aaye"
- "sab tools use karo aur jitna time lage lo, bas poora jawab do" (unbounded request)
- "chat lo 3 sari adigina same price query malli malli cheyyi"

Negative:
- "Aaj ka kharcha kitna?" (single typed ledger read; no planning needed)
- "Isko Hindi me bolo" (localize-response)
- "Is scheme me eligible hoon kya?" (check-eligibility, a single bounded sequence)
