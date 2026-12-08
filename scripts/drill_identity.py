"""Synthetic HTTP-to-PostgreSQL identity/consent acceptance drill."""

import asyncio
import json
import os
import secrets
import selectors
import subprocess
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID, uuid4

import httpx
import jwt
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL

from farmmargin.core.config import load_settings
from farmmargin.core.identity import Claims
from farmmargin.infrastructure import jobs
from farmmargin.infrastructure.consent import permits_processing
from farmmargin.infrastructure.member_scope import bind_member
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.tenant_session import tenant_transaction
from farmmargin.main import create_app
from scripts.artifact_acceptance import exercise_artifacts
from scripts.drill_schema_restore import IMAGE, docker
from scripts.farm_ledger_acceptance import exercise_farm_ledger
from scripts.input_plan_acceptance import exercise_input_plans
from scripts.job_acceptance import exercise_jobs
from scripts.price_pool_acceptance import exercise_price_pool
from scripts.purchase_check_acceptance import exercise_purchase_checks
from scripts.quote_acceptance import exercise_quotes
from scripts.reference_acceptance import exercise_reference_review
from scripts.scheme_acceptance import exercise_schemes


async def exercise(url: URL) -> None:
    engine = create_engine(url, hide_parameters=True)
    issuer = "https://demo.invalid"
    tenant, member, farm, foreign, operator, rev_a, rev_b, self_rev = (uuid4() for _ in range(8))
    app_password = secrets.token_hex(32)
    with engine.begin() as c:
        for sql in (
            "CREATE EXTENSION postgis",
            "CREATE EXTENSION vector",
            "CREATE ROLE farmmargin_owner",
            "CREATE ROLE farmmargin_app LOGIN PASSWORD '" + app_password + "'",
            "CREATE ROLE farmmargin_ingest",
            "CREATE SCHEMA fm AUTHORIZATION farmmargin_owner",
            "SET LOCAL ROLE farmmargin_owner",
        ):
            c.exec_driver_sql(sql)
        upgrade(c)
        c.exec_driver_sql("RESET ROLE")
        c.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": tenant})
        for subject, mid, role in (
            ("demo-user", member, "farmer"),
            ("other", foreign, "farmer"),
            ("operator", operator, "operator"),
            ("reviewer-a", rev_a, "agronomist_reviewer"),
            ("reviewer-b", rev_b, "agronomist_reviewer"),
        ):
            uid = c.scalar(
                text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
                dict(i=issuer, s=subject),
            )
            c.execute(
                text("INSERT INTO fm.memberships(tenant_id,id,user_id,role) VALUES (:t,:m,:u,:r)"),
                dict(t=tenant, m=mid, u=uid, r=role),
            )
        c.execute(  # the farmer also holds a reviewer role: still one person for four-eyes
            text("""INSERT INTO fm.memberships(tenant_id,id,user_id,role) SELECT :t,:m,user_id,
            'agronomist_reviewer' FROM fm.memberships WHERE id=:owner"""),
            dict(t=tenant, m=self_rev, owner=member),
        )
        c.execute(
            text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'demo')"),
            dict(f=farm, t=tenant),
        )
        c.execute(
            text("INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)"),
            dict(t=tenant, f=farm, m=member),
        )
    seed_env = os.environ | {
        "APP_ENV": "test",
        "FARMMARGIN_MODE": "demo",
        "FARMMARGIN_DEMO_SEED_DATABASE_URL": url.render_as_string(hide_password=False),
    }
    for _ in range(2):
        subprocess.run(
            [sys.executable, "scripts/task.py", "seed-demo"],
            env=seed_env,
            check=True,
            capture_output=True,
        )
    assert (
        subprocess.run(
            [sys.executable, "scripts/task.py", "seed-demo"],
            env=seed_env | {"FARMMARGIN_MODE": "pilot"},
            capture_output=True,
        ).returncode
        == 2
    )
    with engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM fm.farms WHERE name='Synthetic demonstration farm'")
            )
            == 1
        )
    engine.dispose()
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    def headers(subject: str, mid: UUID, tid: UUID = tenant) -> dict[str, str]:
        now = int(time.time())
        token = jwt.encode(
            dict(
                iss=issuer,
                aud="demo-api",
                sub=subject,
                iat=now,
                exp=now + 180,
                tenant_id=str(tid),
                membership_id=str(mid),
            ),
            key,
            algorithm="RS256",
            headers={"typ": "at+jwt", "kid": "local"},
        )
        return {"Authorization": "Bearer " + token}

    with TemporaryDirectory() as tmp:
        jwks = Path(tmp) / "keys.json"
        jwks.write_text(
            json.dumps(
                {
                    "keys": [
                        json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
                        | {"kid": "local"}
                    ]
                }
            )
        )
        settings = load_settings(
            _env_file=None,
            app_env="test",
            mode="demo",
            database_url=url.set(username="farmmargin_app", password=app_password).render_as_string(
                hide_password=False
            ),
            valkey_url=os.environ.get("FARMMARGIN_TEST_VALKEY_URL", "valkey://localhost:6380/0"),
            oidc_issuer=issuer,
            oidc_audience="demo-api",
            oidc_jwks_file=jwks,
            artifact_master_key=Fernet.generate_key().decode("ascii"),
            otel_enabled=False,
        )
        app = create_app(settings)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as client,
        ):
            owner = headers("demo-user", member)
            assert (await client.get("/api/v1/me")).status_code == 401
            assert (await client.get("/api/v1/me", headers=owner)).json()["role"] == "farmer"
            for hdr in (headers("other", member), headers("demo-user", member, uuid4())):
                assert (await client.get("/api/v1/me", headers=hdr)).status_code == 403
            body = dict(
                farm_id=str(farm),
                purpose="margin_analysis",
                fields=["sales"],
                version=1,
                expires_at=(datetime.now(UTC) + timedelta(hours=1)).isoformat(),
            )
            for hdr in (headers("other", foreign), headers("operator", operator)):
                assert (
                    await client.post("/api/v1/consents", headers=hdr, json=body)
                ).status_code == 403
            granted = await client.post("/api/v1/consents", headers=owner, json=body)
            assert granted.status_code == 201, granted.text
            cid = UUID(granted.json()["id"])

            async def permit(field: str, target: UUID = cid) -> bool:
                async with tenant_transaction(app.state.identity_sessions, tenant) as session:
                    await session.execute(
                        text(
                            "SELECT set_config('fm.issuer',:i,true),set_config('fm.subject','demo-user',true),set_config('fm.member_id',:m,true)"
                        ),
                        dict(i=issuer, m=str(member)),
                    )
                    return await permits_processing(
                        session,
                        consent_id=target,
                        farm_id=farm,
                        purpose="margin_analysis",
                        fields=[field],
                        version=1,
                    )

            assert await permit("sales")
            assert not await permit("expenses")
            actor = Claims(issuer, "demo-user", tenant, member)
            pending = await exercise_jobs(
                app, client, engine, owner, headers("other", foreign), actor, cid
            )
            artifact_urls = await exercise_artifacts(
                client, engine, owner, headers("other", foreign), cid
            )
            season, records = await exercise_farm_ledger(
                client, engine, owner, headers("other", foreign), farm
            )
            await exercise_reference_review(
                client,
                engine,
                headers("operator", operator),
                headers("reviewer-a", rev_a),
                headers("reviewer-b", rev_b),
                owner,
                tenant,
            )
            await exercise_purchase_checks(
                client,
                engine,
                owner,
                headers("other", foreign),
                headers("operator", operator),
                farm,
                season,
                records,
            )
            await exercise_input_plans(
                client,
                engine,
                owner,
                headers("other", foreign),
                headers("operator", operator),
                headers("reviewer-a", rev_a),
                headers("demo-user", self_rev),
                farm,
                season,
                records,
            )
            await exercise_quotes(
                client,
                engine,
                owner,
                headers("other", foreign),
                headers("operator", operator),
                farm,
                season,
            )
            await exercise_price_pool(client, engine, headers, issuer, tenant, owner, farm, season)
            await exercise_schemes(
                client,
                engine,
                owner,
                headers("other", foreign),
                headers("operator", operator),
                headers("reviewer-a", rev_a),
                farm,
            )
            path = f"/api/v1/consents/{cid}/revoke"
            assert (await client.post(path, headers=headers("other", foreign))).status_code == 404
            first = await client.post(path, headers=owner)
            assert first.status_code == 200 and first.json()["revoked_at"]
            assert (await client.post(path, headers=owner)).json() == first.json()
            for url_path in artifact_urls:
                assert (await client.get(url_path, headers=owner)).status_code == 404
            with engine.connect() as c:
                assert c.scalar(text("SELECT count(*) FROM fm.artifact_content")) == 0
            assert not await permit("sales")
            async with tenant_transaction(app.state.identity_sessions, tenant) as session:
                assert await bind_member(session, actor) == "farmer"
                assert await jobs.claim(session, "revoked") is None
            assert (await client.get(f"/api/v1/jobs/{pending}", headers=owner)).json()[
                "status"
            ] == "FAILED"
            assert (
                await client.post(
                    "/api/v1/consents",
                    headers=owner,
                    json=body | {"expires_at": datetime.now(UTC).isoformat()},
                )
            ).status_code == 422

            with engine.begin() as c:
                expired = c.scalar(
                    text("""INSERT INTO fm.consents(tenant_id,membership_id,actor_membership_id,farm_id,purpose,fields,version,created_at,expires_at)
                    VALUES (:t,:m,:m,:f,'margin_analysis',ARRAY['sales'],1,now()-interval '2 days',now()-interval '1 day') RETURNING id"""),
                    dict(t=tenant, m=member, f=farm),
                )
                assert c.execute(
                    text(
                        "SELECT kind,count(*) FROM fm.audit_events WHERE kind LIKE 'CONSENT_%' GROUP BY kind ORDER BY kind"
                    )
                ).all() == [
                    ("CONSENT_GRANTED", 23),
                    ("CONSENT_REVOKED", 6),
                ]  # granted: drill, ledger 2, purchase, quotes 2, price pool 16, schemes;
            # revoked: drill, ledger, plans, quotes, price pool, schemes
            assert isinstance(expired, UUID) and not await permit("sales", expired)
            engine.dispose()


def main() -> None:
    name = "fm-identity-" + uuid4().hex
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
        docker("exec", name, "createdb", "-U", "postgres", "farmmargin_test")
        port = int(docker("port", name, "5432/tcp").rsplit(":", 1)[1])
        with asyncio.Runner(
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
        ) as runner:
            runner.run(
                exercise(
                    URL.create(
                        "postgresql+psycopg",
                        username="postgres",
                        password=password,
                        host="127.0.0.1",
                        port=port,
                        database="farmmargin_test",
                    )
                )
            )
        print(
            "Verified signed identity, membership, owner-only grants, live field authorization, idempotent revocation and the farm ledger e2e."
        )
    finally:
        docker("stop", name)


if __name__ == "__main__":
    main()
