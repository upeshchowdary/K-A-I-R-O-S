"""Farm media retention job (P06): erase images whose consent lapsed, sweep unreferenced bytes.

    uv run python -m scripts.media_retention [--dry-run] [--grace-hours 24] [--batch 500]

Needs FARMMARGIN_MIGRATION_DATABASE_URL (the schema owner login: the job reads media, consents and
erasures of every tenant) and OBJECT_STORE_ROOT (the app's object store; images live under
`media/`). Run it from a timer; repeated or overlapping runs are safe. `--dry-run` records and
deletes nothing and takes no lock. Output is one JSON object of counts: never a media id, hash,
file name, farm, tenant, URL or secret. Exit 0 done, 2 not configured, 1 failed.
"""

import argparse
import asyncio
import json
import selectors
import sys
from collections.abc import Sequence
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from farmmargin.application.media_retention import (
    DEFAULT_GRACE,
    MAX_GRACE,
    MIN_GRACE,
    RetentionReport,
)
from farmmargin.core.clock import SystemClock
from farmmargin.core.config import Settings
from farmmargin.infrastructure.media_retention import (
    MAX_BATCH,
    RetentionRoleRequired,
    run_media_retention,
)
from farmmargin.infrastructure.object_store import (
    LocalContentStore,
    UnsafeObjectPath,
    media_root,
)


class RetentionSettings(BaseSettings):
    """Only what the job needs; the app's own database URL is not used (it cannot see erasures)."""

    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore", hide_input_in_errors=True
    )
    migration_database_url: SecretStr | None = Field(
        default=None, validation_alias="FARMMARGIN_MIGRATION_DATABASE_URL"
    )
    object_store_root: Path = Field(
        default=Settings.model_fields["object_store_root"].default,
        validation_alias="OBJECT_STORE_ROOT",
    )


def _hours(value: str) -> int:
    hours = int(value)
    if not MIN_GRACE <= timedelta(hours=hours) <= MAX_GRACE:
        raise argparse.ArgumentTypeError("grace must be 1 to 720 hours")
    return hours


def _batch(value: str) -> int:
    size = int(value)
    if not 1 <= size <= MAX_BATCH:
        raise argparse.ArgumentTypeError(f"batch must be 1 to {MAX_BATCH}")
    return size


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="scripts.media_retention",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--dry-run", action="store_true", help="count only; change nothing")
    parser.add_argument(
        "--grace-hours",
        type=_hours,
        default=int(DEFAULT_GRACE.total_seconds() // 3600),
        help="keep unreferenced files younger than this (by file time); default 24",
    )
    parser.add_argument("--batch", type=_batch, default=500, help="rows/objects per transaction")
    return parser.parse_args(argv)


async def run(settings: RetentionSettings, args: argparse.Namespace) -> RetentionReport:
    if settings.migration_database_url is None:
        raise ValueError("FARMMARGIN_MIGRATION_DATABASE_URL is not configured")
    url = make_url(settings.migration_database_url.get_secret_value())
    if url.get_backend_name() != "postgresql":
        raise ValueError("PostgreSQL required")
    engine = create_async_engine(
        url.set(drivername="postgresql+psycopg"),
        hide_parameters=True,
        connect_args={"connect_timeout": 5},
    )
    try:
        return await run_media_retention(
            async_sessionmaker(engine),
            LocalContentStore(media_root(settings.object_store_root)),
            SystemClock(),
            job_run_id=uuid4(),
            grace=timedelta(hours=args.grace_hours),
            dry_run=args.dry_run,
            batch=args.batch,
        )
    finally:
        await engine.dispose()


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        settings = RetentionSettings()
    except ValueError:
        print(json.dumps({"error": "INVALID_SETTINGS"}))
        return 2
    if settings.migration_database_url is None:
        print(json.dumps({"error": "FARMMARGIN_MIGRATION_DATABASE_URL is not configured"}))
        return 2
    try:
        with asyncio.Runner(
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
        ) as runner:
            report = runner.run(run(settings, args))
    except RetentionRoleRequired:
        print(json.dumps({"error": "RETENTION_ROLE_REQUIRED"}))
        return 2
    except UnsafeObjectPath:
        print(json.dumps({"error": "UNSAFE_MEDIA_ROOT"}))
        return 1
    except (SQLAlchemyError, OSError, ValueError):
        print(json.dumps({"error": "RETENTION_FAILED"}))
        return 1
    print(json.dumps(report.model_dump(mode="json"), sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
