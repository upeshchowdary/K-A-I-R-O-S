---
name: cache-management
description: Implement disposable Valkey caches with versioned scoped keys, auth/consent rechecks, and graceful DB fallback.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# cache-management

## Purpose & Activation
Activate when configuring Valkey keys, TTLs, invalidation, or single-flight coalescing (`P02+`). Do **not** activate for PostgreSQL indexing (`database-optimization`) or prompt-prefix caching (`token-optimization`).

## Required Inputs
- `docs/MASTER_SPEC.md` §2.1, §11.2, §12.1

## Procedure
1. Namespace keys using `fm:{schema_version}:{tenant_or_public_scope}:{authz_scope_version}:{feature}:{canonical_input_hash}:{data_version}:{model_version}:{rule_version}:{locale}`.
2. Recheck actor authorization and current consent on every cache read; invalidate immediately on consent revocation or domain events.
3. Never use `stale-while-revalidate` for label rules, approvals, eligibility, or actionable prices.
4. Ensure Valkey outage degrades gracefully to DB read without blocking deterministic endpoints or leaking unauthorized data.

## Permitted Development Tools
- `valkey-py`, `pytest` (`db`/`integration` markers), outage simulation fixtures

## Output & Evidence Contract
- Cache hit/invalidation, cross-tenant isolation, and Valkey-down fallback test outputs (`E2E-12`, `E2E-13`).

## Invariants
- Valkey is strictly disposable; never store durable source-of-truth state only in Valkey (`MASTER_SPEC.md` §2.1).
- No cross-tenant semantic cache for financial or agronomy advice.

## Abort & Escalation
- Disable affected cache key path immediately if cross-tenant leakage or stale-as-fresh serving is detected.

## Activation Examples
- **Positive:** Adding versioned snapshot cache invalidation on `F01` events or testing Valkey outage fallback.
- **Negative:** Writing PostgreSQL `FOR UPDATE SKIP LOCKED` queries (`database-optimization`).
