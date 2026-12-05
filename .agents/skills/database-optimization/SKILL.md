---
name: database-optimization
description: Design tenant-safe PostgreSQL/PostGIS/pgvector queries, keyset pagination, short transactions, and reviewed migrations.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# database-optimization

## Purpose & Activation
Activate when writing SQL queries, indexes, Alembic migrations, or RLS policies (`P02+`). For Valkey keys/TTLs, use `cache-management`; for general Python CPU profiling, use `performance-profiling`.

## Required Inputs
- `docs/MASTER_SPEC.md` §2.3, §5.1, §11.2

## Procedure
1. Keep transactions short; never hold a DB transaction open over an external HTTP/LLM call.
2. Select only needed columns, eliminate N+1 queries, and use keyset pagination instead of deep offsets.
3. Enforce tenant RLS filters before returning vector/FTS/spatial rows; apply PostGIS GIST bbox filters first.
4. Test migrations forward and backward against real PostgreSQL/PostGIS/pgvector (never SQLite).

## Permitted Development Tools
- PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)`, `psycopg`, `pytest` (`db` marker)

## Output & Evidence Contract
- Query plan/index verification and real Postgres integration + RLS isolation tests.

## Invariants
- PostgreSQL is the sole transactional source of truth (`MASTER_SPEC.md` §2.1).
- Never use SQLite as a substitute for PostGIS, pgvector, or RLS verification.

## Abort & Escalation
- Abort migration if backward compatibility or tenant RLS isolation fails on sanitized staging test.

## Activation Examples
- **Positive:** Tuning a pgvector + FTS hybrid query or adding composite tenant foreign keys in `P02`.
- **Negative:** Designing Valkey invalidation keys (`cache-management`) or Python Flamegraphs (`performance-profiling`).
