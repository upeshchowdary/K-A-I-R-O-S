"""Prepare an empty hosted PostgreSQL (Neon) for the backend: extensions, three limited roles, schema, migrations.

The provider's own address (its admin login) is read from a private file outside Git, never from the command line, and
nothing secret is printed. The address the API should use (the limited farmmargin_app role) is written to a second
private file, to be pasted into the host as DATABASE_URL. Safe to run again: it keeps the passwords it made.

  .venv/Scripts/python.exe scripts/provision_hosted_db.py
"""

import os
import secrets
import subprocess
import sys
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL, make_url

HOME = Path(os.environ.get("KAIROS_LOCAL_HOME", Path.home() / ".kairos-local"))
KEPT, FOR_HOST = HOME / "neon.txt", HOME / "render-database.txt"
ROLES = ("owner", "app", "ingest")


def read() -> dict[str, str]:
    pairs = (line.split("=", 1) for line in KEPT.read_text("utf-8").splitlines() if "=" in line)
    return {name.strip(): value.strip().strip("'\"") for name, value in pairs}


def address(admin: URL, role: str, password: str) -> str:
    # the direct endpoint: the pooled one does not keep session settings, which row-level security needs
    url = admin.set(username=f"farmmargin_{role}", password=password)
    return url.set(host=(url.host or "").replace("-pooler", "")).render_as_string(
        hide_password=False
    )


def main() -> int:
    kept = read()
    raw = kept.get("NEON_ADDRESS", "").removeprefix("psql ").strip("'\" ")
    if not raw.startswith(("postgresql://", "postgres://")):
        print(f"Paste the Neon connection address after NEON_ADDRESS= in {KEPT}")
        return 2
    admin = make_url(raw.replace("postgres://", "postgresql://", 1))
    admin = admin.set(
        drivername="postgresql+psycopg", host=(admin.host or "").replace("-pooler", "")
    )
    for role in ROLES:
        kept.setdefault(f"PASSWORD_{role.upper()}", secrets.token_urlsafe(32))
    KEPT.write_text("".join(f"{k}={v}\n" for k, v in kept.items()), "utf-8")

    engine = create_engine(admin, hide_parameters=True, connect_args={"connect_timeout": 15})
    with engine.begin() as c:
        for role in ROLES:
            name, password = f"farmmargin_{role}", kept[f"PASSWORD_{role.upper()}"]
            exists = c.scalar(text("SELECT 1 FROM pg_roles WHERE rolname=:r"), {"r": name})
            # token_urlsafe holds only letters, digits, - and _
            c.exec_driver_sql(
                f"{'ALTER' if exists else 'CREATE'} ROLE {name} LOGIN PASSWORD '{password}'"
            )
        c.exec_driver_sql("GRANT farmmargin_owner TO CURRENT_USER")
        c.exec_driver_sql("CREATE SCHEMA IF NOT EXISTS fm AUTHORIZATION farmmargin_owner")
        c.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS postgis")
        c.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS vector")
    engine.dispose()

    owner = make_url(address(admin, "owner", kept["PASSWORD_OWNER"]))
    env = os.environ | {
        "FARMMARGIN_MIGRATION_DATABASE_URL": owner.render_as_string(hide_password=False)
    }
    if subprocess.run(
        [sys.executable, "-m", "farmmargin.infrastructure.migrations"], env=env
    ).returncode:
        return 1

    app = make_url(address(admin, "app", kept["PASSWORD_APP"]))
    engine = create_engine(app, hide_parameters=True, connect_args={"connect_timeout": 15})
    with engine.connect() as c:
        tables = c.scalar(text("SELECT count(*) FROM pg_tables WHERE schemaname='fm'"))
        revision = (
            c.scalar(text("SELECT max(version_num) FROM fm.alembic_version"))
            if c.scalar(text("SELECT has_table_privilege('fm.alembic_version','SELECT')"))
            else "applied"
        )
        limited = c.scalar(
            text(
                "SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole"
                " FROM pg_roles WHERE rolname=current_user"
            )
        )
    engine.dispose()
    print(f"Ready: {tables} tables, revision {revision}, limited login: {limited}")
    plain = app.set(drivername="postgresql").render_as_string(hide_password=False)
    FOR_HOST.write_text(plain + "\n", "utf-8")
    print(f"The address for the host is in {FOR_HOST}")
    return 0 if limited else 1


if __name__ == "__main__":
    raise SystemExit(main())
