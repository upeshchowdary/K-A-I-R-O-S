---
name: async-programming
description: Keep FastAPI/HTTPX/psycopg async paths non-blocking with bounded deadlines, lifespan pools, and zero event-loop starvation.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# async-programming

## Purpose & Activation
Activate when writing FastAPI endpoints, lifespan hooks, async DB/Valkey/HTTPX clients, or SSE handlers. Do **not** activate for Celery worker sync CPU kernels (`performance-profiling`).

## Required Inputs
- `docs/MASTER_SPEC.md` §2.1, §11.2

## Procedure
1. Initialize/close shared HTTPX/DB/Valkey pools inside FastAPI `lifespan`, never at module import time.
2. Enforce explicit connect/read/total timeouts and deadlines on every external or dependency probe.
3. Keep CPU work, sync SDK calls, and heavy file parsing off the event loop (dedicated worker queues or bounded executors).
4. Cancel or clean up pending tasks cleanly on shutdown/client disconnect without leaking handles.

## Permitted Development Tools
- `pytest-asyncio`, `httpx` ASGI transport, `mypy`, `ruff`

## Output & Evidence Contract
- Async lifecycle, timeout failure, and cancellation tests passing cleanly.

## Invariants
- Never use blocking `requests` or heavy synchronous loops inside `async def` handlers (`MASTER_SPEC.md` §11.2).
- Never run unawaited coroutines or background fire-and-forget tasks without lifecycle tracking.

## Abort & Escalation
- Escalate to worker enqueue (`HTTP 202`) if operation exceeds interactive request latency budget.

## Activation Examples
- **Positive:** Implementing bounded-timeout DB/Valkey readiness probes in `AG08` lifespan.
- **Negative:** Tuning PostgreSQL `EXPLAIN` plans (`database-optimization`).
