"""Upgrade populated rev 002 and restore its backup in a disposable local PostgreSQL container."""

import os
import secrets
import subprocess
import time
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL
from sqlalchemy.exc import IntegrityError

from farmmargin.infrastructure.migrations import upgrade

IMAGE = "farmmargin/postgres-audit-check:local"


def docker(*args: str, env: dict[str, str] | None = None) -> str:
    return subprocess.run(
        ["docker", *args], env=env, capture_output=True, text=True, check=True
    ).stdout.strip()


def main() -> None:
    name = "fm-restore-" + uuid4().hex
    password = secrets.token_hex(24)
    docker(
        "run",
        "--rm",
        "-d",
        "--name",
        name,
        "--pull",
        "never",
        "-p",
        "127.0.0.1::5432",
        "-e",
        "POSTGRES_PASSWORD",
        IMAGE,
        env=os.environ | {"POSTGRES_PASSWORD": password},
    )
    try:
        for _ in range(60):
            if (
                subprocess.run(
                    ["docker", "exec", name, "pg_isready", "-h", "127.0.0.1"], capture_output=True
                ).returncode
                == 0
            ):
                break
            time.sleep(1)
        else:
            raise RuntimeError("Fresh PostgreSQL container failed to start")
        port = int(docker("port", name, "5432/tcp").rsplit(":", 1)[1])
        docker("exec", name, "createdb", "-U", "postgres", "source_test")
        docker("exec", name, "createdb", "-U", "postgres", "restore_test")
        base = URL.create(
            "postgresql+psycopg",
            username="postgres",
            password=password,
            host="127.0.0.1",
            port=port,
        )
        source = create_engine(base.set(database="source_test"), hide_parameters=True)
        restored = create_engine(base.set(database="restore_test"), hide_parameters=True)
        tenant, other, farm, actor, outsider = (uuid4() for _ in range(5))
        params = dict(t=tenant, b=other, f=farm, m=actor, x=outsider)
        with source.begin() as c:
            for sql in (
                "CREATE EXTENSION postgis",
                "CREATE EXTENSION vector",
                "CREATE ROLE farmmargin_owner",
                "CREATE ROLE farmmargin_app",
                "CREATE ROLE farmmargin_ingest",
                "CREATE SCHEMA fm AUTHORIZATION farmmargin_owner",
                "SET LOCAL ROLE farmmargin_owner",
            ):
                c.exec_driver_sql(sql)
            cfg = Config()
            cfg.set_main_option(
                "script_location",
                str(Path(__file__).resolve().parents[1] / "src/farmmargin/infrastructure/alembic"),
            )
            cfg.attributes["connection"] = c
            command.upgrade(cfg, "002_domain_records")
            c.exec_driver_sql("RESET ROLE")
            c.execute(text("INSERT INTO fm.tenants(id) VALUES (:t),(:b)"), params)
            c.execute(
                text("INSERT INTO fm.farms(tenant_id,id,name) VALUES (:t,:f,'synthetic plot')"),
                params,
            )
            for t, m in ((tenant, actor), (other, outsider)):
                uid = c.scalar(
                    text("INSERT INTO fm.users(issuer,subject) VALUES ('demo',:sub) RETURNING id"),
                    {"sub": str(m)},
                )
                c.execute(
                    text(
                        "INSERT INTO fm.memberships(tenant_id,id,user_id,role) VALUES (:t,:m,:u,'farmer')"
                    ),
                    dict(t=t, m=m, u=uid),
                )
        docker(
            "exec",
            name,
            "pg_dump",
            "-U",
            "postgres",
            "-Fc",
            "-f",
            "/tmp/before.dump",
            "source_test",
        )
        with source.begin() as c:
            c.exec_driver_sql("SET LOCAL ROLE farmmargin_owner")
            upgrade(c)
            upgraded_revision = c.scalar(text("SELECT version_num FROM fm.alembic_version"))
            assert upgraded_revision == ScriptDirectory.from_config(cfg).get_current_head()
            c.exec_driver_sql("RESET ROLE")
            assert c.scalar(text("SELECT count(*) FROM fm.farm_owners")) == 0
            insert = text(
                "INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)"
            )
            try:
                with c.begin_nested():
                    c.execute(insert, params | {"m": outsider})
            except IntegrityError as exc:
                assert getattr(exc.orig, "sqlstate", None) == "23503"
            else:
                raise AssertionError("Cross-tenant owner accepted")
            c.execute(insert, params)
            assert (
                c.scalar(text("SELECT name FROM fm.farms WHERE id=:f"), params) == "synthetic plot"
            )
            assert not c.scalar(
                text("SELECT has_table_privilege('farmmargin_app','fm.farm_owners','INSERT')")
            )
        docker(
            "exec",
            name,
            "pg_restore",
            "-U",
            "postgres",
            "--exit-on-error",
            "--single-transaction",
            "-d",
            "restore_test",
            "/tmp/before.dump",
        )
        with restored.begin() as c:
            assert (
                c.scalar(text("SELECT version_num FROM fm.alembic_version")) == "002_domain_records"
            )
            assert c.scalar(text("SELECT to_regclass('fm.farm_owners')")) is None
            assert c.scalar(text("SELECT count(*) FROM fm.memberships")) == 2
            assert (
                c.scalar(
                    text("SELECT ST_SRID(ST_MakePoint(0,0)) + ('[1]'::vector <-> '[2]'::vector)")
                )
                == 1
            )
            c.exec_driver_sql("SET LOCAL ROLE farmmargin_app")
            assert c.scalar(text("SELECT count(*) FROM fm.farms")) == 0
            c.execute(text("SELECT set_config('fm.tenant_id',:scope,true)"), {"scope": str(tenant)})
            assert (
                c.scalar(text("SELECT name FROM fm.farms WHERE id=:f"), params) == "synthetic plot"
            )
        source.dispose()
        restored.dispose()
        print(
            f"Populated 002 -> {upgraded_revision} upgrade, owner isolation, backup restore, restricted read and extension smoke passed."
        )
    finally:
        docker("stop", name)


if __name__ == "__main__":
    main()
