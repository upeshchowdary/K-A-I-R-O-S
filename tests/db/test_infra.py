"""Isolated PostgreSQL (PostGIS + pgvector) and Valkey connectivity smoke tests.

These tests verify infrastructure and extension readiness ONLY — not domain schemas,
migrations, or tenant RLS policies (reserved for Codex P02).
"""

from __future__ import annotations

import psycopg
import pytest
import valkey

from farmmargin.infrastructure.db_guard import (
    assert_safe_test_database_url,
    assert_safe_test_valkey_url,
)


@pytest.mark.db
@pytest.mark.integration
def test_postgres_postgis_and_pgvector_probe(test_database_url: str | None) -> None:
    if not test_database_url:
        pytest.skip("BLOCKED_EXTERNAL: FARMMARGIN_TEST_DATABASE_URL is not configured")

    safe_url = assert_safe_test_database_url(test_database_url).replace(
        "postgresql+psycopg://", "postgresql://"
    )
    with psycopg.connect(safe_url, connect_timeout=5) as conn, conn.cursor() as cur:
        cur.execute("SELECT 1")
        assert cur.fetchone() == (1,)

        cur.execute(
            "SELECT extname, extversion FROM pg_extension "
            "WHERE extname IN ('postgis', 'vector') ORDER BY extname"
        )
        exts: dict[str, str] = {str(row[0]): str(row[1]) for row in cur.fetchall()}
        assert "postgis" in exts, "PostGIS extension missing from isolated test DB"
        assert "vector" in exts, "pgvector extension missing from isolated test DB"

        # Minimal spatial function check (synthetic unit square area)
        cur.execute("SELECT ST_Area(ST_GeomFromText('POLYGON((0 0, 1 0, 1 1, 0 1, 0 0))', 4326))")
        area_row = cur.fetchone()
        assert area_row is not None and area_row[0] == pytest.approx(1.0)

        # Minimal pgvector operator check
        cur.execute("SELECT '[1,0,0]'::vector <-> '[0,1,0]'::vector")
        dist_row = cur.fetchone()
        assert dist_row is not None and dist_row[0] == pytest.approx(1.4142135, rel=1e-4)


@pytest.mark.db
@pytest.mark.integration
def test_valkey_ping_and_ephemeral_roundtrip(test_valkey_url: str | None) -> None:
    if not test_valkey_url:
        pytest.skip("BLOCKED_EXTERNAL: FARMMARGIN_TEST_VALKEY_URL is not configured")

    safe_url = assert_safe_test_valkey_url(test_valkey_url)
    with valkey.Valkey.from_url(safe_url, socket_connect_timeout=5, socket_timeout=5) as client:
        assert client.ping() is True
        test_key = "fm:test:smoke_probe"
        client.set(test_key, "ok", ex=10)
        assert client.get(test_key) == b"ok"
        client.delete(test_key)


@pytest.mark.db
@pytest.mark.integration
def test_broken_db_connection_fails_cleanly() -> None:
    with pytest.raises(psycopg.OperationalError):
        psycopg.connect(
            "postgresql://invalid:invalid@127.0.0.1:59999/farmmargin_test",
            connect_timeout=1,
        )
