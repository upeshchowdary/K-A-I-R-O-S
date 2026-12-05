---
name: agricultural-safety
description: Enforce fail-closed crop/label restrictions, zero LLM-generated pesticide dosages, and honest agronomy abstention.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# agricultural-safety

## Purpose & Activation
Activate whenever touching crop support matrices, `F01` schedules, `F03` purchase firewall, `F09` crop advice, or `F11` scheme eligibility. Do **not** activate for pure HTTP error formatting (`backend-architecture`).

## Required Inputs
- `docs/MASTER_SPEC.md` §1.3, §8 (`F03`, `F09`, `F11`), §12.2

## Procedure
1. Check `crop_support` matrix for crop/region/season validity; return `UNSUPPORTED`/`UNKNOWN` outside validated scope.
2. Evaluate regulated inputs strictly against reviewed, non-expired `PPQS`/`CIBRC` rule versions (`ALLOW`, `DENY`, `UNKNOWN`, `REVIEW_REQUIRED`).
3. Block purchases on unknown identity, crop/stage mismatch, or withdrawn registrations; require expert review for high-risk advice.
4. Separate verified observations, model forecasts, explicit assumptions, and farmer reports in every output.

## Permitted Development Tools
- Deterministic rule tests, negative safety tests, prompt-injection tests

## Output & Evidence Contract
- Zero safety-gate failures across label restriction, unsupported crop, and prompt-injection tests.

## Invariants
- Never allow an LLM to invent pesticide dosages, chemical identities, or override hard restrictions (`MASTER_SPEC.md` §12.2).
- User approval cannot bypass a hard regulatory `DENY`.

## Abort & Escalation
- Fail closed (`DENY` or `REVIEW_REQUIRED`) whenever decisive product identity or official rule currency is missing.

## Activation Examples
- **Positive:** Testing `F03-T03` withdrawn chemical block or `F11-T01` Kleene three-valued eligibility.
- **Negative:** Optimizing Valkey cache TTLs (`cache-management`).
