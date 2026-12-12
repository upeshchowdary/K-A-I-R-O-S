"""Scheduled retention for agent state: expired checkpoints, spent approval keys, old preferences.

One pass visits every tenant (listed by the caller from the owner login, which is the only login
that may see all tenants) and purges inside that tenant's own restricted transaction, through the
same functions the application uses. So every rule lives where it already is: the database decides
what is expired by its own clock, and nothing here can reach a live row.

- checkpoints: `checkpoint_store.purge_expired` (rows past `expires_at`, replay heads past 24 h);
- approval keys: `fm.purge_approval_consumed`, batch-limited, only keys past their retention;
- turn journal: rows past their 24 h life (the table's trigger refuses any other delete), and
  expired turn leases;
- preferences: `preference_store.purge_expired` per farm, tombstone first, fold unchanged.

One tenant or farm failing is counted by code and the pass goes on; the exit status of the caller
says whether anything failed. The report carries counts and error codes only: never a tenant or
farm id, key, payload or message. Safe to repeat or overlap: each purge is idempotent and the
preference purge serializes per farm.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from farmmargin.infrastructure import checkpoint_store, preference_store
from farmmargin.infrastructure.tenant_session import tenant_transaction

NONCE_BATCH = 10_000


class RetentionPassReport(BaseModel):
    model_config = ConfigDict(frozen=True)
    tenants: int
    farms: int
    checkpoints_deleted: int
    journal_rows_deleted: int
    approval_keys_deleted: int
    preference_events_deleted: int
    failures: dict[str, int]


async def _tenant_state(db: AsyncSession, tenant: UUID, now: datetime) -> tuple[int, int, int]:
    checkpoints = await checkpoint_store.purge_expired(db, tenant, now)
    keys = await db.scalar(text("SELECT fm.purge_approval_consumed(:n)"), {"n": NONCE_BATCH})
    if not isinstance(keys, int) or isinstance(keys, bool):
        raise ValueError("BAD_ANSWER")
    journal = await db.execute(
        text("DELETE FROM fm.turn_journal WHERE tenant_id=:t AND expires_at <= clock_timestamp()"),
        {"t": tenant},
    )
    await db.execute(
        text("DELETE FROM fm.turn_leases WHERE tenant_id=:t AND expires_at <= clock_timestamp()"),
        {"t": tenant},
    )
    return checkpoints, keys, int(journal.rowcount)  # type: ignore[attr-defined]


async def run_pass(
    app_sessions: async_sessionmaker[AsyncSession], tenants: Sequence[UUID], now: datetime
) -> RetentionPassReport:
    """`now` is only an upper bound: the database clock decides, so a fast clock deletes nothing."""
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    failures: Counter[str] = Counter()
    farms = checkpoints = keys = prefs = journal = 0
    for tenant in dict.fromkeys(tenants):
        try:
            async with tenant_transaction(app_sessions, tenant) as db:
                c, k, j = await _tenant_state(db, tenant, now)
            checkpoints += c
            keys += k
            journal += j
        except Exception as e:  # one tenant never stops the pass; only a code is kept
            failures[_code(e, "TENANT_PURGE_FAILED")] += 1
        try:
            async with tenant_transaction(app_sessions, tenant) as db:
                farm_ids = list(await db.scalars(text("SELECT id FROM fm.farms ORDER BY id")))
        except Exception as e:
            failures[_code(e, "FARM_LIST_FAILED")] += 1
            continue
        for farm in farm_ids:
            farms += 1
            try:
                async with tenant_transaction(app_sessions, tenant) as db:
                    prefs += await preference_store.purge_expired(db, tenant, farm)
            except Exception as e:
                failures[_code(e, "FARM_PURGE_FAILED")] += 1
    return RetentionPassReport(
        tenants=len(set(tenants)),
        farms=farms,
        checkpoints_deleted=checkpoints,
        journal_rows_deleted=journal,
        approval_keys_deleted=keys,
        preference_events_deleted=prefs,
        failures=dict(failures),
    )


def _code(e: Exception, default: str) -> str:
    code = getattr(e, "code", None)
    return code if isinstance(code, str) and code.isidentifier() else default
