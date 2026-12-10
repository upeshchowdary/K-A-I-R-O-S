---
name: consent-scope
description: Use when a request touches personal, farm or shared data, preferences, memory, group pooling or cohort statistics, to confirm purpose-specific consent, tenant and farm scope and revocation before any data is read, remembered, shared or sent to a model.
metadata:
  kind: production
  version: 0.1.0
  reviewer: pending-human-review
  tests:
    - tests/unit/test_p08_preferences.py
    - tests/unit/test_p08_context_builder.py
    - tests/unit/test_p08_mcp_facade.py
    - tests/unit/test_f06_causal_estimate.py
  tools:
    - get_preferences
    - get_confirmed_facts
---

# consent-scope

Guides the consent check around every data access. Consent state, tenant scope and revocation are enforced by typed code (identity and consent service, MCP facade, A15). This skill reads that state, never grants it.

## Activation

Use when the answer needs private farm facts, preferences, memory, a group or cohort figure, or when the farmer asks to remember, share, stop sharing or delete. Do not use for public data such as official guidance or a published rule.

## Inputs

- The authenticated actor, tenant and farm, resolved by the server. The request never supplies a tenant.
- The purpose of this use (for example farm_twin_management, farm_financial_ledger, personalization), and the consent record and its state.

## Outputs

- A scope verdict: allowed purposes and fields, or what is missing (no consent, wrong purpose, revoked, expired, wrong farm).
- A plain statement to the farmer of what is used and why, and how to withdraw.

## Allowed tools

`get_preferences` and `get_confirmed_facts`, read only. Reads return nothing for a purpose without active consent, and the context builder also drops any fact whose consent was revoked. No tool here writes memory or consent; a preference change is proposed to the farmer and confirmed by the farmer or an authorised reviewer.

## Steps

1. Identify the purpose of the intended use. Consent is per purpose and per farm: consent for one purpose does not cover another.
2. Read through the scoped tools. If the result is empty because consent is missing or revoked, treat the fact as missing, not as a default value.
3. Treat a revoked or expired grant as absent from that moment. A newer confirmation after a revoke is a new grant; an older revoke does not hide it.
4. Ask for consent in plain words, naming purpose, fields, and retention. Wait for the farmer's explicit answer through the app. Do not infer consent from silence, a shared phone or someone else speaking.
5. Remember nothing silently. A model-proposed preference is only a proposal, with source and evidence, and is not effective until the authorised farmer confirms. Observed preferences expire after 90 days; reconfirmation renews them.
6. For groups and cohorts, use only opted-in members and aggregates; keep anonymity floors; exclude a withdrawn member from later previews.
7. Keep personal data away from remote models. Send only public or synthetic content remotely; private tasks stay local, or the answer is deterministic.
8. On revocation, say what stops now (use, derived memory, future cohorts) and what stays under audit or agreed terms.

## Invariants

- Tenant and farm come from the server; a farm id in the user's message is checked against the actor's membership.
- A fact from another tenant or farm is dropped, never shown.
- Errors, logs and replies carry no ids, values or tokens of private records.
- Cached answers never bypass a fresh consent and permission check.
- A shared phone does not mean shared consent; only the authorised actor decides.

## Abort and escalation

Stop, say what is missing, and offer the consent screen when the purpose has no active grant. Escalate to a human privacy contact for deletion, access or dispute requests.

## Activation examples

Positive:
- "Naa pantala details ni inkokari tho share cheyyi" (sharing request)
- "mera data bhi pooling me daalo, par naam mat batana"
- "ee vishayam gurthu pettuko next time kuda" (memory request)
- "mujhe apna sab data delete karna hai, consent wapas leta hoon"

Negative:
- "Aaj mandi rate entha?" (public price data; near-collision with a data request, but no private data)
- "Aap mere 10 bags ka order bhejo" (approve-action; consent is checked there by code too)
- "Translate this into Hindi" (localize-response)
