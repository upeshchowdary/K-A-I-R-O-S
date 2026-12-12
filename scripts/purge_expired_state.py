"""Purge expired agent state for every tenant: checkpoints, spent approval keys, old preferences.

    uv run python -m scripts.purge_expired_state

Run from a timer; repeated or overlapping runs are safe. Needs DATABASE_URL (the restricted
application login, which does the purging inside each tenant's scope) and
FARMMARGIN_MIGRATION_DATABASE_URL (the schema owner, used ONLY to list tenant ids). Output is one
JSON object of counts and error codes; never an id, key, payload or secret.
Exit 0 done, 2 not configured, 1 something failed (the rest was still purged).
"""

import asyncio
import json
import os
import selectors
import sys
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from farmmargin.application.state_retention import RetentionPassReport, run_pass


def _dotenv() -> dict[str, str]:
    path = Path(".env")
    out: dict[str, str] = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            key, sep, value = line.partition("=")
            if sep and not key.lstrip().startswith("#"):
                out[key.strip()] = value.strip().strip("'\"")
    return out


def _engine(name: str, environ: Mapping[str, str]) -> AsyncEngine | None:
    value = environ.get(name) or _dotenv().get(name)
    if not value:
        return None
    url = make_url(value)
    if url.get_backend_name() != "postgresql":
        return None
    return create_async_engine(
        url.set(drivername="postgresql+psycopg"),
        hide_parameters=True,
        connect_args={"connect_timeout": 5},
    )


async def run(app: AsyncEngine, owner: AsyncEngine) -> RetentionPassReport:
    async with owner.connect() as conn:
        tenants = [UUID(str(t)) for t in (await conn.scalars(text("SELECT id FROM fm.tenants")))]
    return await run_pass(async_sessionmaker(app), tenants, datetime.now(UTC))


def main() -> int:
    app = _engine("DATABASE_URL", os.environ)
    owner = _engine("FARMMARGIN_MIGRATION_DATABASE_URL", os.environ)
    if app is None or owner is None:
        print(json.dumps({"error": "DATABASE_URL and FARMMARGIN_MIGRATION_DATABASE_URL required"}))
        return 2

    async def go() -> RetentionPassReport:
        try:
            return await run(app, owner)
        finally:
            await app.dispose()
            await owner.dispose()

    try:
        with asyncio.Runner(
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
        ) as runner:
            report = runner.run(go())
    except (SQLAlchemyError, OSError, ValueError):
        print(json.dumps({"error": "RETENTION_FAILED"}))
        return 1
    print(json.dumps(report.model_dump(mode="json"), sort_keys=True))
    return 1 if report.failures else 0


if __name__ == "__main__":
    sys.exit(main())
