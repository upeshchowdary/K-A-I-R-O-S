"""Provision stable synthetic identity and farm records in explicitly named local demo databases."""

import os
from uuid import NAMESPACE_URL, UUID, uuid5

from sqlalchemy import Connection, create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError


def fixture_id(name: str) -> UUID:
    return uuid5(NAMESPACE_URL, "urn:farmmargin:synthetic:v1:" + name)


def seed(conn: Connection) -> None:
    dbname = conn.scalar(text("SELECT current_database()"))
    if dbname not in {"farmmargin_demo", "farmmargin_test"}:
        raise ValueError("Dedicated local demo database required")
    args = dict(
        t=fixture_id("tenant"), u=fixture_id("user"), m=fixture_id("member"), f=fixture_id("farm")
    )
    conn.execute(text("SELECT pg_advisory_xact_lock(714225810)"))
    for insert, verify in (
        ("INSERT INTO fm.tenants(id) VALUES (:t)", "SELECT 1 FROM fm.tenants WHERE id=:t"),
        (
            "INSERT INTO fm.users(id,issuer,subject) VALUES (:u,'https://demo.invalid','synthetic-farmer')",
            "SELECT 1 FROM fm.users WHERE id=:u AND issuer='https://demo.invalid' AND subject='synthetic-farmer'",
        ),
        (
            "INSERT INTO fm.memberships(id,tenant_id,user_id,role) VALUES (:m,:t,:u,'farmer')",
            "SELECT 1 FROM fm.memberships WHERE id=:m AND tenant_id=:t AND user_id=:u AND role='farmer'",
        ),
        (
            "INSERT INTO fm.farms(tenant_id,id,name) VALUES (:t,:f,'Synthetic demonstration farm')",
            "SELECT 1 FROM fm.farms WHERE tenant_id=:t AND id=:f AND name='Synthetic demonstration farm'",
        ),
        (
            "INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)",
            "SELECT 1 FROM fm.farm_owners WHERE tenant_id=:t AND farm_id=:f AND membership_id=:m",
        ),
    ):
        conn.execute(text(insert + " ON CONFLICT DO NOTHING"), args)
        if not conn.scalar(text(verify), args):
            raise ValueError("Synthetic fixture conflicts with existing records")


def main() -> int:
    if os.getenv("FARMMARGIN_MODE") != "demo" or os.getenv("APP_ENV") not in {"local", "test"}:
        print("Explicit local/test demo environment required.")
        return 2
    try:
        url = make_url(os.environ["FARMMARGIN_DEMO_SEED_DATABASE_URL"])
        if (
            url.get_backend_name() != "postgresql"
            or url.host not in {"127.0.0.1", "::1", "localhost", "db-test"}
            or url.database not in {"farmmargin_demo", "farmmargin_test"}
            or url.query
        ):
            raise ValueError("Isolated database required")
        engine = create_engine(
            url.set(drivername="postgresql+psycopg"),
            hide_parameters=True,
            connect_args={"connect_timeout": 3},
        )
        try:
            with engine.begin() as conn:
                seed(conn)
        finally:
            engine.dispose()
    except (KeyError, ValueError, SQLAlchemyError):
        print(
            "Seed refused or failed. Check isolated target, migration revision and provisioning role."
        )
        return 1
    print("Synthetic farm fixture verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
