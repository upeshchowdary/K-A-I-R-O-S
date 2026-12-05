"""Safety guards preventing test suites from targeting non-test or SQLite databases."""

from __future__ import annotations

from urllib.parse import urlparse

ALLOWED_PG_SCHEMES = frozenset({"postgresql", "postgresql+psycopg", "postgresql+psycopg_async"})
ALLOWED_VALKEY_SCHEMES = frozenset({"valkey", "valkeys"})
ALLOWED_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1", "db-test", "cache-test"})


class UnsafeTestTargetError(ValueError):
    """Raised when a test target URL violates isolation or database-engine rules."""


def assert_safe_test_database_url(url: str) -> str:
    """Validate that a test database URL targets an isolated local PostgreSQL test DB."""
    if not url or not url.strip():
        raise UnsafeTestTargetError("Test database URL is empty")
    parsed = urlparse(url.strip())
    if parsed.scheme == "sqlite" or parsed.scheme.startswith("sqlite+"):
        raise UnsafeTestTargetError(
            "SQLite is forbidden as a substitute for PostgreSQL/PostGIS/pgvector tests"
        )
    if parsed.scheme not in ALLOWED_PG_SCHEMES:
        raise UnsafeTestTargetError(
            f"Unsupported test DB scheme {parsed.scheme!r}; expected PostgreSQL"
        )
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_LOCAL_HOSTS:
        raise UnsafeTestTargetError(
            f"Test DB host {host!r} is not an allowed isolated local/test host"
        )
    db_name = parsed.path.lstrip("/")
    if not db_name or not (db_name == "farmmargin_test" or db_name.endswith("_test")):
        raise UnsafeTestTargetError(
            f"Refusing non-test database name {db_name!r}; must equal 'farmmargin_test' or end with '_test'"
        )
    return url.strip()


def assert_safe_test_valkey_url(url: str) -> str:
    """Validate that a test cache URL targets an isolated local Valkey instance."""
    if not url or not url.strip():
        raise UnsafeTestTargetError("Test Valkey URL is empty")
    parsed = urlparse(url.strip())
    if parsed.scheme not in ALLOWED_VALKEY_SCHEMES:
        raise UnsafeTestTargetError(
            f"Unsupported cache scheme {parsed.scheme!r}; expected valkey:// or valkeys://"
        )
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_LOCAL_HOSTS:
        raise UnsafeTestTargetError(
            f"Test Valkey host {host!r} is not an allowed isolated local/test host"
        )
    return url.strip()
