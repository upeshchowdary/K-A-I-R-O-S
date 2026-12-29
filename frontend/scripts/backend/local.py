"""Runs the KAIROS backend on this computer: its own small database, one farmer, three farms.

  <backend>/.venv/Scripts/python.exe scripts/backend/local.py up     start everything and serve on 127.0.0.1:8000
  ... local.py stop                                                  stop only the two containers this script made

Keys, passwords and ids live in ~/.kairos-local, outside every repository. Nothing here is for a public server.
"""

import json
import os
import secrets
import subprocess
import sys
import time
from pathlib import Path

# the backend branch is checked out beside the site: <project>/.worktrees/backend
BACKEND = Path(
    os.environ.get(
        "KAIROS_BACKEND_DIR", Path(__file__).resolve().parents[3] / ".worktrees" / "backend"
    )
)
HOME = Path.home() / ".kairos-local"
DB, CACHE, VOLUME = "kairos-local-db", "kairos-local-cache", "kairos-local-db"
DB_PORT, CACHE_PORT, API_PORT = 15440, 16440, 8000
IMAGE = "farmmargin/postgres16-postgis-pgvector:16.16-bookworm"
CACHE_IMAGE = "valkey/valkey:9.2.1-alpine3.24"
ISSUER, AUDIENCE, SUBJECT = "https://kairos.invalid/local", "kairos-local", "farmer"
FARMS = {
    "farm-kothapalli": "Kothapalli sample farm",
    "farm-gollapudi": "Gollapudi sample plot",
    "farm-empty": "My own farm",
}


def docker(*args: str, check: bool = True) -> str:
    done = subprocess.run(["docker", *args], capture_output=True, text=True)
    if check and done.returncode:
        raise SystemExit(f"docker {args[0]} failed: {done.stderr.strip()[:300]}")
    return done.stdout.strip()


def state() -> dict:
    HOME.mkdir(mode=0o700, exist_ok=True)
    file = HOME / "state.json"
    if file.exists():
        return json.loads(file.read_text("utf-8"))
    from cryptography.fernet import Fernet

    made = {k: secrets.token_urlsafe(24) for k in ("admin", "owner", "app", "ingest", "cache")}
    made["artifact"] = Fernet.generate_key().decode("ascii")
    file.write_text(json.dumps(made), "utf-8")
    return made


def keys() -> None:
    import jwt
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    pem = HOME / "signing.pem"
    if not pem.exists():
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem.write_bytes(
            key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
        )
    key = serialization.load_pem_private_key(pem.read_bytes(), None)
    public = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key())) | {"kid": "local"}
    (HOME / "jwks.json").write_text(json.dumps({"keys": [public]}), "utf-8")


def container(name: str, *run: str) -> None:
    if name in docker("ps", "--format", "{{.Names}}").split():
        return
    if name in docker("ps", "-a", "--format", "{{.Names}}").split():
        docker("start", name)
    else:
        docker("run", "-d", "--name", name, *run)


def url(user: str, password: str) -> str:
    return f"postgresql+psycopg://{user}:{password}@127.0.0.1:{DB_PORT}/kairos_local"


def provision(s: dict) -> dict:
    from sqlalchemy import create_engine, text

    engine = create_engine(
        url("postgres", s["admin"]), hide_parameters=True, connect_args={"connect_timeout": 3}
    )
    for _ in range(60):
        try:
            with engine.connect() as c:
                c.execute(text("SELECT 1"))
            break
        except Exception:
            time.sleep(1)
    else:
        raise SystemExit("The database did not start.")
    with engine.begin() as c:
        for role in ("owner", "app", "ingest"):
            if not c.scalar(
                text("SELECT 1 FROM pg_roles WHERE rolname=:r"), {"r": f"farmmargin_{role}"}
            ):
                # token_urlsafe holds only letters, digits, - and _
                c.execute(
                    text(
                        f"CREATE ROLE farmmargin_{role} LOGIN PASSWORD '{s[role]}' "
                        "NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS"
                    )
                )
        c.execute(text("CREATE SCHEMA IF NOT EXISTS fm AUTHORIZATION farmmargin_owner"))
        c.execute(text("REVOKE CREATE ON SCHEMA public FROM PUBLIC"))
        c.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
        c.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    env = os.environ | {"FARMMARGIN_MIGRATION_DATABASE_URL": url("farmmargin_owner", s["owner"])}
    done = subprocess.run([sys.executable, "scripts/task.py", "migrate"], cwd=BACKEND, env=env)
    if done.returncode:
        raise SystemExit("The database could not be brought up to date.")
    with engine.begin() as c:
        user = c.scalar(
            text("SELECT id FROM fm.users WHERE issuer=:i AND subject=:s"),
            {"i": ISSUER, "s": SUBJECT},
        )
        if user is None:
            tenant = c.scalar(
                text("INSERT INTO fm.tenants(id) VALUES (gen_random_uuid()) RETURNING id")
            )
            user = c.scalar(
                text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
                {"i": ISSUER, "s": SUBJECT},
            )
            c.execute(
                text(
                    "INSERT INTO fm.memberships(tenant_id,id,user_id,role) VALUES (:t,gen_random_uuid(),:u,'farmer')"
                ),
                {"t": tenant, "u": user},
            )
        tenant, member = c.execute(
            text("SELECT tenant_id,id FROM fm.memberships WHERE user_id=:u"), {"u": user}
        ).one()
        farms = {}
        for local, name in FARMS.items():
            farm = c.scalar(
                text("SELECT id FROM fm.farms WHERE tenant_id=:t AND name=:n"),
                {"t": tenant, "n": name},
            )
            if farm is None:
                farm = c.scalar(
                    text(
                        "INSERT INTO fm.farms(id,tenant_id,name) VALUES (gen_random_uuid(),:t,:n) RETURNING id"
                    ),
                    {"t": tenant, "n": name},
                )
                c.execute(
                    text(
                        "INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)"
                    ),
                    {"t": tenant, "f": farm, "m": member},
                )
            farms[local] = str(farm)
    engine.dispose()
    return {"tenant": str(tenant), "member": str(member), "farms": farms}


def up() -> None:
    s = state()
    keys()
    container(
        DB,
        "-p",
        f"127.0.0.1:{DB_PORT}:5432",
        "-v",
        f"{VOLUME}:/var/lib/postgresql/data",
        "--memory",
        "512m",
        "-e",
        f"POSTGRES_PASSWORD={s['admin']}",
        "-e",
        "POSTGRES_DB=kairos_local",
        IMAGE,
        "-c",
        "shared_buffers=64MB",
        "-c",
        "max_connections=40",
    )
    container(
        CACHE,
        "-p",
        f"127.0.0.1:{CACHE_PORT}:6379",
        "--memory",
        "64m",
        CACHE_IMAGE,
        "valkey-server",
        "--requirepass",
        s["cache"],
        "--save",
        "",
        "--appendonly",
        "no",
    )
    who = provision(s)
    # what the site's own server needs to speak for this farmer; read by frontend/app/api/farm/backend.ts
    (HOME / "site.json").write_text(
        json.dumps(
            {
                "api": f"http://127.0.0.1:{API_PORT}",
                "issuer": ISSUER,
                "audience": AUDIENCE,
                "subject": SUBJECT,
                "key": str(HOME / "signing.pem"),
                **who,
            }
        ),
        "utf-8",
    )
    os.environ.update(
        APP_ENV="local",
        FARMMARGIN_MODE="demo",
        OTEL_ENABLED="false",
        EXPOSE_LOCAL_DOCS="false",
        DATABASE_URL=url("farmmargin_app", s["app"]),
        VALKEY_URL=f"valkey://:{s['cache']}@127.0.0.1:{CACHE_PORT}/0",
        OIDC_ISSUER=ISSUER,
        OIDC_AUDIENCE=AUDIENCE,
        OIDC_JWKS_FILE=str(HOME / "jwks.json"),
        ARTIFACT_MASTER_KEY=s["artifact"],
    )
    os.chdir(BACKEND)
    sys.path.insert(0, str(BACKEND / "src"))
    import asyncio
    import selectors

    import uvicorn

    server = uvicorn.Server(
        uvicorn.Config(
            "farmmargin.main:create_app",
            factory=True,
            host="127.0.0.1",
            port=API_PORT,
            log_level="warning",
        )
    )
    print(f"KAIROS backend: http://127.0.0.1:{API_PORT}", flush=True)
    # async PostgreSQL on Windows needs the selector loop
    with asyncio.Runner(
        loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
    ) as runner:
        runner.run(server.serve())


if __name__ == "__main__":
    if sys.argv[1:] == ["stop"]:
        for name in (DB, CACHE):
            docker("stop", name, check=False)
        print("Stopped.")
    elif sys.argv[1:] == ["up"]:
        up()
    else:
        raise SystemExit(__doc__)
