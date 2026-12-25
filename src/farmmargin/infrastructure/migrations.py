"""Run reviewed revisions on an explicitly supplied migration-owner connection."""

import os
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError


def upgrade(connection: Connection) -> None:
    if connection.dialect.name != "postgresql":
        raise ValueError("PostgreSQL migration connection required")
    if not connection.scalar(
        text("""
        SELECT current_user = 'farmmargin_owner'
          AND n.nspowner = owner.oid
          AND NOT owner.rolsuper AND NOT owner.rolbypassrls
          AND NOT app.rolsuper AND NOT app.rolbypassrls
          AND NOT app.rolcreaterole AND NOT app.rolcreatedb
          AND NOT pg_has_role(app.oid, owner.oid, 'MEMBER')
          AND NOT has_schema_privilege(app.oid, n.oid, 'CREATE')
          AND NOT ing.rolsuper AND NOT ing.rolbypassrls
          AND NOT ing.rolcreaterole AND NOT ing.rolcreatedb
          AND NOT pg_has_role(ing.oid, owner.oid, 'MEMBER')
          AND NOT pg_has_role(ing.oid, app.oid, 'MEMBER')
          AND NOT pg_has_role(app.oid, ing.oid, 'MEMBER')
          AND NOT has_schema_privilege(ing.oid, n.oid, 'CREATE')
        FROM pg_namespace n, pg_roles owner, pg_roles app, pg_roles ing
        WHERE n.nspname='fm' AND owner.rolname=current_user AND app.rolname='farmmargin_app'
          AND ing.rolname='farmmargin_ingest'
    """)
    ):
        raise ValueError("Migration owner, application role or schema privileges invalid")
    connection.execute(text("SELECT pg_advisory_xact_lock(714225809)"))
    connection.exec_driver_sql(
        "SELECT public.ST_SRID(public.ST_MakePoint(0,0)), '[1]'::public.vector"
    )
    cfg = Config()
    cfg.set_main_option("script_location", str(Path(__file__).with_name("alembic")))
    cfg.attributes["connection"] = connection
    command.upgrade(cfg, "head")


def main() -> int:
    raw = os.getenv("FARMMARGIN_MIGRATION_DATABASE_URL")
    if not raw:
        print("Set FARMMARGIN_MIGRATION_DATABASE_URL to the provisioned migration owner.")
        return 2
    try:
        url = make_url(raw)
        if url.get_backend_name() != "postgresql":
            raise ValueError("PostgreSQL required")
        engine = create_engine(url.set(drivername="postgresql+psycopg"), hide_parameters=True)
        try:
            with engine.begin() as connection:
                upgrade(connection)
        finally:
            engine.dispose()
    except (SQLAlchemyError, ValueError, RuntimeError):
        print("Migration failed. Check owner privileges, extensions and revision state.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
