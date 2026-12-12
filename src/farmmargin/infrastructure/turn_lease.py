"""PostgreSQL per-turn lease for the orchestrator (migration 031_turn_leases).

Implements `graph.orchestrator.TurnLease`. `acquire` is one atomic statement on the database
clock: it inserts the row, or takes it over only if the lease has expired; a live lease of another
holder yields no row, which is `None`. The token is random per acquire, so a worker that outlived
its lease cannot release (delete) a successor's lease: `release` deletes only the matching token.
A failure raises `TurnLeaseError` with a short code (the orchestrator then escalates and runs
nothing). The lifetime is capped by the table (15 minutes).
"""

from __future__ import annotations

import re
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from farmmargin.infrastructure.tenant_session import tenant_transaction

_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,254}$")
MAX_TTL_S = 15 * 60


class TurnLeaseError(RuntimeError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class DbTurnLease:
    def __init__(self, sessions: async_sessionmaker[AsyncSession], tenant: UUID) -> None:
        if not isinstance(tenant, UUID):
            raise TurnLeaseError("BAD_TENANT")
        self._sessions, self._tenant = sessions, tenant

    async def acquire(self, key: str, ttl_s: float) -> str | None:
        if not isinstance(key, str) or not _KEY.fullmatch(key):
            raise TurnLeaseError("BAD_KEY")
        if isinstance(ttl_s, bool) or not 0 < ttl_s <= MAX_TTL_S:
            raise TurnLeaseError("BAD_TTL")
        token = uuid4().hex
        try:
            async with tenant_transaction(self._sessions, self._tenant) as db:
                got = await db.scalar(
                    text("""INSERT INTO fm.turn_leases AS l(tenant_id,key,holder,expires_at)
                        VALUES (:t,:k,:h,clock_timestamp() + make_interval(secs => :ttl))
                        ON CONFLICT (tenant_id,key) DO UPDATE
                        SET holder = excluded.holder, acquired_at = clock_timestamp(),
                            expires_at = excluded.expires_at
                        WHERE l.expires_at <= clock_timestamp()
                        RETURNING holder"""),
                    {"t": self._tenant, "k": key, "h": token, "ttl": float(ttl_s)},
                )
        except DBAPIError:
            raise TurnLeaseError("DB_ERROR") from None
        return token if got == token else None

    async def release(self, key: str, token: str) -> None:
        if not isinstance(key, str) or not _KEY.fullmatch(key) or not isinstance(token, str):
            raise TurnLeaseError("BAD_KEY")
        try:
            async with tenant_transaction(self._sessions, self._tenant) as db:
                await db.execute(
                    text("DELETE FROM fm.turn_leases WHERE tenant_id=:t AND key=:k AND holder=:h"),
                    {"t": self._tenant, "k": key, "h": token},
                )
        except DBAPIError:
            raise TurnLeaseError("DB_ERROR") from None
