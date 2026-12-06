from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


@asynccontextmanager
async def tenant_transaction(
    sessions: async_sessionmaker[AsyncSession], authorized_tenant: UUID
) -> AsyncIterator[AsyncSession]:
    """Call only after membership resolution. Scope expires on commit or rollback."""
    if not isinstance(authorized_tenant, UUID):
        raise ValueError("Resolved tenant UUID required")
    async with sessions.begin() as session:
        restricted = await session.scalar(
            text("""
            SELECT current_user = 'farmmargin_app' AND session_user = current_user
               AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
               AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = pg_roles.oid)
            FROM pg_roles WHERE rolname=current_user
        """)
        )
        if restricted is not True:
            raise PermissionError("Restricted farmmargin_app login required")
        await session.execute(
            text("SELECT set_config('fm.tenant_id', :tenant, true)"),
            {"tenant": str(authorized_tenant)},
        )
        yield session
