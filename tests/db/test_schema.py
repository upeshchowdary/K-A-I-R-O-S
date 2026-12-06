"""Exercise transactional migrations and RLS on an isolated PostgreSQL database."""

import os
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import DBAPIError

from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade

pytestmark = pytest.mark.db


def test_schema_isolation_and_replay() -> None:
    url = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Isolated PostgreSQL URL required")
    dsn = assert_safe_test_database_url(url).replace("postgresql://", "postgresql+psycopg://")
    engine = create_engine(dsn)
    try:
        with engine.connect() as conn, conn.begin() as sandbox:
            # All DDL, grants and synthetic data roll back together.
            conn.exec_driver_sql("CREATE ROLE farmmargin_app NOLOGIN NOSUPERUSER NOBYPASSRLS")
            conn.exec_driver_sql("CREATE ROLE farmmargin_ingest NOLOGIN NOSUPERUSER NOBYPASSRLS")
            conn.exec_driver_sql("CREATE ROLE farmmargin_owner NOLOGIN NOSUPERUSER NOBYPASSRLS")
            conn.exec_driver_sql("CREATE SCHEMA fm AUTHORIZATION farmmargin_owner")
            conn.exec_driver_sql("SET LOCAL ROLE farmmargin_owner")
            upgrade(conn)
            upgrade(conn)
            a, b, fa, fb = (uuid4() for _ in range(4))
            conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:a),(:b)"), dict(a=a, b=b))
            conn.exec_driver_sql("SET LOCAL ROLE farmmargin_app")
            assert conn.exec_driver_sql("SELECT id FROM fm.farms").all() == []
            for tenant, farm in ((a, fa), (b, fb)):
                conn.execute(
                    text("SELECT set_config('fm.tenant_id', :t, true)"), {"t": str(tenant)}
                )
                conn.execute(
                    text("INSERT INTO fm.farms(tenant_id,id,name) VALUES (:t,:f,'demo')"),
                    dict(t=tenant, f=farm),
                )
                assert conn.exec_driver_sql("SELECT id FROM fm.farms").scalars().all() == [farm]
            for statement, args in [
                ("INSERT INTO fm.farms(tenant_id,name) VALUES (:t,'bad')", dict(t=a)),
                (
                    "INSERT INTO fm.fields(tenant_id,farm_id,name) VALUES (:t,:f,'bad')",
                    dict(t=b, f=fa),
                ),
            ]:
                with pytest.raises(DBAPIError), conn.begin_nested():
                    conn.execute(text(statement), args)
            field = conn.execute(
                text(
                    "INSERT INTO fm.fields(tenant_id,farm_id,name) VALUES (:t,:f,'plot') RETURNING id"
                ),
                dict(t=b, f=fb),
            ).scalar_one()
            area = conn.execute(
                text("""INSERT INTO fm.field_geometry_versions
                (tenant_id,field_id,version,valid_from,shape) VALUES
                (:t,:f,1,now(),ST_Multi(ST_MakeEnvelope(80,16,80.001,16.001,4326))) RETURNING area_ha"""),
                dict(t=b, f=field),
            ).scalar_one()
            assert 1 < area < 1.3
            with pytest.raises(DBAPIError), conn.begin_nested():
                conn.execute(
                    text("""INSERT INTO fm.field_geometry_versions
                    (tenant_id,field_id,version,valid_from,shape) VALUES
                    (:t,:f,2,now(),ST_GeomFromText('MULTIPOLYGON EMPTY',4326))"""),
                    dict(t=b, f=field),
                )
            for table in ("ledger_entries", "farm_events", "audit_events"):
                assert not conn.scalar(
                    text(
                        "SELECT has_table_privilege(current_user,:tab,'UPDATE') OR has_table_privilege(current_user,:tab,'DELETE')"
                    ),
                    {"tab": "fm." + table},
                )
            for table in ("users", "memberships", "consents", "source_versions"):
                assert not conn.scalar(
                    text("SELECT has_table_privilege(current_user,:tab,'INSERT')"),
                    {"tab": "fm." + table},
                )
            sandbox.rollback()
        with engine.connect() as reused:
            assert (
                reused.exec_driver_sql(
                    "SELECT NULLIF(current_setting('fm.tenant_id',true),'')"
                ).scalar()
                is None
            )
            assert reused.exec_driver_sql("SELECT to_regnamespace('fm')").scalar() is None
    finally:
        engine.dispose()
