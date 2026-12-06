"""Run one authenticated demo scheduling or dispatch cycle."""

import asyncio
import os
import selectors
import sys
from datetime import UTC, datetime
from typing import Literal
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from farmmargin.core.config import load_settings
from farmmargin.core.errors import AppError
from farmmargin.core.identity import LocalVerifier
from farmmargin.infrastructure import jobs
from farmmargin.infrastructure.member_scope import bind_member
from farmmargin.infrastructure.tenant_session import tenant_transaction


async def cycle(mode: Literal["worker", "scheduler"]) -> None:
    settings = load_settings()
    if not (
        settings.mode == "demo"
        and settings.app_env in {"test", "local"}
        and settings.oidc_issuer
        and settings.oidc_audience
        and settings.oidc_jwks_file
    ):
        raise ValueError("Local identity required")
    verifier = LocalVerifier(settings.oidc_issuer, settings.oidc_audience, settings.oidc_jwks_file)
    token = os.environ["FARMMARGIN_JOB_ACCESS_TOKEN"]
    engine = create_async_engine(
        make_url(settings.database_url.get_secret_value()).set(drivername="postgresql+psycopg"),
        hide_parameters=True,
        connect_args={"connect_timeout": 3},
    )
    sessions = async_sessionmaker(engine)
    trace = uuid4().hex
    try:
        claims = await asyncio.to_thread(verifier.verify, token)
        async with tenant_transaction(sessions, claims.tenant) as db:
            if await bind_member(db, claims) != "farmer":
                raise PermissionError("Farmer membership required")
            if mode == "scheduler":
                consent = UUID(os.environ["FARMMARGIN_SCHEDULE_CONSENT_ID"])
                slot = datetime.now(UTC).strftime("%Y-%m-%dT%H")
                key = uuid5(
                    NAMESPACE_URL, f"fm:consent-review:{claims.membership}:{consent}:{slot}"
                )
                if await db.scalar(
                    text("SELECT pg_try_advisory_xact_lock(hashtextextended(:key,0))"),
                    {"key": str(key)},
                ):
                    await jobs.enqueue(db, claims.tenant, claims.membership, consent, key, trace)
                return
            claimed = await jobs.claim(db, trace)
        if claimed:
            claims = await asyncio.to_thread(verifier.verify, token)
            async with tenant_transaction(sessions, claims.tenant) as db:
                if await bind_member(db, claims) != "farmer":
                    raise PermissionError("Farmer membership required")
                await jobs.finish(db, *claimed, trace)
    finally:
        await engine.dispose()


def main() -> int:
    if sys.argv[1:] not in (["worker"], ["scheduler"]):
        return 2
    try:
        with asyncio.Runner(
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
        ) as runner:
            runner.run(cycle("worker" if sys.argv[1] == "worker" else "scheduler"))
    except (ValueError, PermissionError, KeyError, OSError, AppError, SQLAlchemyError):
        print("Local job cycle unavailable. Check authorized scope and service configuration.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
