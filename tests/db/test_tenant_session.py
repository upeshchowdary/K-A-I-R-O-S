"""Verify transaction-local scope across reuse of a single physical session."""

import asyncio
import os
import selectors
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import ConnectionPoolEntry

from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.tenant_session import tenant_transaction


@pytest.mark.db
def test_scope_expires_after_commit_and_rollback() -> None:
    with asyncio.Runner(
        loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
    ) as runner:
        runner.run(_exercise_transactions())


async def _exercise_transactions() -> None:
    raw = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Isolated PostgreSQL URL required")
    url = assert_safe_test_database_url(raw).replace("postgresql://", "postgresql+psycopg://")
    provision = create_engine(url)
    pool = create_async_engine(url, pool_size=1, max_overflow=0)

    @event.listens_for(pool.sync_engine, "connect")
    def restrict(dbapi: DBAPIConnection, entry: ConnectionPoolEntry) -> None:
        cur = dbapi.cursor()
        try:
            cur.execute("SET SESSION AUTHORIZATION farmmargin_app")
        finally:
            cur.close()
        dbapi.commit()

    created = False
    try:
        with provision.begin() as conn:
            # Fail on any pre-existing role; cleanup owns only the one created here.
            conn.exec_driver_sql("CREATE ROLE farmmargin_app NOLOGIN NOSUPERUSER NOBYPASSRLS")
        created = True
        sessions = async_sessionmaker(pool)
        pid = None
        for fail in (False, True):
            tenant = uuid4()
            try:
                async with tenant_transaction(sessions, tenant) as session:
                    row = (
                        await session.execute(
                            text(
                                "SELECT pg_backend_pid(), current_setting('fm.tenant_id'), current_user"
                            )
                        )
                    ).one()
                    assert row[1:] == (str(tenant), "farmmargin_app")
                    assert pid is None or row[0] == pid
                    pid = row[0]
                    if fail:
                        raise ArithmeticError("synthetic rollback")
            except ArithmeticError:
                assert fail
            async with pool.connect() as connection:
                result = (
                    await connection.execute(
                        text(
                            "SELECT pg_backend_pid(),nullif(current_setting('fm.tenant_id',true),'')"
                        )
                    )
                ).one()
                assert tuple(result) == (pid, None)
    finally:
        await pool.dispose()
        if created:
            with provision.begin() as conn:
                conn.exec_driver_sql("DROP ROLE farmmargin_app")
        provision.dispose()
