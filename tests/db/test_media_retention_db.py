"""P06 farm media retention against real PostgreSQL RLS and a real object store (synthetic images).

Everything runs on one connection inside an outer transaction that is rolled back (as in
`test_media_upload.py`); uploads run as `farmmargin_app`, the retention job as `farmmargin_owner`.
A second connection stands in for a concurrent upload holding an object's advisory lock.
"""

import asyncio
import hashlib
import json
import os
import selectors
import time
from datetime import timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import Connection, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool
from tests.db.test_media_upload import _consent, _encode, _field, _season

from farmmargin.application.media_retention import POLICY_VERSION, RetentionReport
from farmmargin.core.clock import SystemClock
from farmmargin.core.config import load_settings
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.media_retention import RetentionRoleRequired, run_media_retention
from farmmargin.infrastructure.media_store import object_lock_key
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.object_store import LocalContentStore, media_root
from farmmargin.intelligence.multimodal.image_gate import ImagePolicy, inspect_image
from farmmargin.main import create_app

pytestmark = pytest.mark.db
ISSUER = "https://demo.invalid"
DAY = timedelta(hours=24)
OLD = time.time() - 2 * 86400  # file time two days ago


def test_media_retention_erases_lapsed_and_refcounts_shared_objects(tmp_path: Path) -> None:
    with asyncio.Runner(
        loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())
    ) as r:
        r.run(_exercise(tmp_path))


async def _exercise(tmp_path: Path) -> None:
    raw = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Isolated PostgreSQL URL required")
    url = assert_safe_test_database_url(raw).replace("postgresql://", "postgresql+psycopg://")
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            outer = await conn.begin()
            try:
                await _scenario(conn, engine, url, tmp_path)
            finally:
                await outer.rollback()
    finally:
        await engine.dispose()


async def _scenario(conn: AsyncConnection, engine: AsyncEngine, url: str, tmp_path: Path) -> None:
    for sql in (
        "CREATE ROLE farmmargin_app NOLOGIN NOSUPERUSER NOBYPASSRLS",
        "CREATE ROLE farmmargin_owner NOLOGIN NOSUPERUSER NOBYPASSRLS",
        "CREATE ROLE farmmargin_ingest NOLOGIN NOSUPERUSER NOBYPASSRLS",
        "CREATE SCHEMA fm AUTHORIZATION farmmargin_owner",
        "SET LOCAL ROLE farmmargin_owner",
    ):
        await conn.exec_driver_sql(sql)

    def migrate(sync: Connection) -> None:
        upgrade(sync)

    await conn.run_sync(migrate)
    await conn.exec_driver_sql("RESET ROLE")  # fm.users is FORCE RLS: insert as the test login

    tenant, a_m, b_m, farm_a, farm_b = (uuid4() for _ in range(5))
    await conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": tenant})
    for subject, mid, farm in (("farmer-a", a_m, farm_a), ("farmer-b", b_m, farm_b)):
        uid = await conn.scalar(
            text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
            dict(i=ISSUER, s=subject),
        )
        await conn.execute(
            text(
                "INSERT INTO fm.memberships(tenant_id,id,user_id,role) VALUES (:t,:m,:u,'farmer')"
            ),
            dict(t=tenant, m=mid, u=uid),
        )
        await conn.execute(
            text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
            dict(f=farm, t=tenant),
        )
        await conn.execute(
            text("INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)"),
            dict(t=tenant, f=farm, m=mid),
        )
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwks = tmp_path / "keys.json"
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

    def headers(subject: str, mid: UUID) -> dict[str, str]:
        now = int(time.time())
        token = jwt.encode(
            dict(
                iss=ISSUER,
                aud="demo-api",
                sub=subject,
                iat=now,
                exp=now + 600,
                tenant_id=str(tenant),
                membership_id=str(mid),
            ),
            key,
            algorithm="RS256",
            headers={"typ": "at+jwt", "kid": "local"},
        )
        return {"Authorization": "Bearer " + token}

    store_root = tmp_path / "objects"
    settings = load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url=url,
        valkey_url=os.environ.get("FARMMARGIN_TEST_VALKEY_URL", "valkey://localhost:6380/0"),
        oidc_issuer=ISSUER,
        oidc_audience="demo-api",
        oidc_jwks_file=jwks,
        object_store_root=store_root,
        otel_enabled=False,
    )
    app = create_app(settings)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        app.state.identity_sessions = async_sessionmaker(
            bind=conn, join_transaction_mode="create_savepoint"
        )
        await _run(
            client,
            conn,
            engine,
            headers("farmer-a", a_m),
            headers("farmer-b", b_m),
            farm_a,
            farm_b,
            LocalContentStore(media_root(store_root)),
        )


async def _run(
    client: httpx.AsyncClient,
    conn: AsyncConnection,
    engine: AsyncEngine,
    a: dict[str, str],
    b: dict[str, str],
    farm_a: UUID,
    farm_b: UUID,
    store: LocalContentStore,
) -> None:
    season_a = await _season(client, a, farm_a)
    season_b = await _season(client, b, farm_b)
    photos_a = await _consent(client, a, farm_a, "farm_media", ["photos"])
    photos_b = await _consent(client, b, farm_b, "farm_media", ["photos"])
    sessions = async_sessionmaker(bind=conn, join_transaction_mode="create_savepoint")

    async def upload(hdr: dict[str, str], season: str, consent: str, data: bytes) -> Any:
        r = await client.post(
            f"/api/v1/seasons/{season}/media",
            params=dict(consent_id=consent, kind="CROP_PHOTO"),
            headers=hdr | {"Idempotency-Key": str(uuid4()), "Content-Type": "image/jpeg"},
            content=data,
        )
        assert r.status_code == 201, r.text
        return r.json()["media"]

    async def as_superuser(sql: str, args: dict[str, Any] | None = None) -> Any:
        await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
        try:
            result = await conn.execute(text(sql), args or {})
            return result.scalar() if result.returns_rows else None
        finally:
            await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    async def job(*, dry_run: bool = False) -> RetentionReport:
        await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
        await conn.exec_driver_sql("SET ROLE farmmargin_owner")
        try:
            return await run_media_retention(
                sessions,
                store,
                SystemClock(),
                job_run_id=uuid4(),
                grace=DAY,
                dry_run=dry_run,
                batch=1,  # one row/object per transaction: exercises paging
            )
        finally:
            await conn.exec_driver_sql("RESET ROLE")
            await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    def obj(sha: str) -> Path:
        return store.root / sha[:2] / sha

    # Farm A and farm B upload the same picture (one shared object); A also has its own picture.
    shared = _encode(_field(seed=21), quality=92)
    m_a = await upload(a, season_a, photos_a, shared)
    m_b = await upload(b, season_b, photos_b, shared)
    own = await upload(a, season_a, photos_a, _encode(_field(seed=22), quality=92))
    h_shared, h_own = m_a["image"]["stored_sha256"], own["image"]["stored_sha256"]
    assert m_b["image"]["stored_sha256"] == h_shared and h_own != h_shared

    # An orphan from a failed insert (old), one still inside the grace period, a crashed write.
    old_orphan = store.put(b"synthetic orphan, insert failed two days ago")
    young_orphan = store.put(b"synthetic orphan, upload still in flight")
    os.utime(obj(old_orphan), (OLD, OLD))
    partial = store.root / h_own[:2] / ".incoming-stale01"
    partial.write_bytes(b"synthetic partial write")
    os.utime(partial, (OLD, OLD))
    (store.root / "README").write_bytes(b"not in the layout")

    # The job refuses the app login.
    with pytest.raises(RetentionRoleRequired):
        await run_media_retention(
            sessions, store, SystemClock(), job_run_id=uuid4(), grace=DAY, dry_run=True
        )

    # Dry run: counts what a run would do, changes nothing.
    dry = await job(dry_run=True)
    assert dry.erasures.model_dump() == {"consent_revoked": 0, "consent_expired": 0}
    assert (dry.objects.kept_referenced, dry.objects.orphans_deleted) == (2, 1)
    assert (dry.objects.kept_young, dry.objects.partials_deleted, dry.objects.ignored) == (1, 1, 1)
    assert obj(old_orphan).exists() and partial.exists()
    assert await as_superuser("SELECT count(*) FROM fm.farm_media_erasures") == 0

    # Farmer A revokes: A's records are erased; A's own object goes; the shared one stays for B.
    assert (await client.post(f"/api/v1/consents/{photos_a}/revoke", headers=a)).status_code == 200
    predicted = await job(dry_run=True)
    assert predicted.erasures.consent_revoked == 2 and predicted.objects.released == 1
    first = await job()
    assert first.erasures.model_dump() == {"consent_revoked": 2, "consent_expired": 0}
    o = first.objects
    assert (o.released, o.kept_referenced, o.orphans_deleted, o.partials_deleted) == (1, 1, 1, 1)
    assert (o.kept_young, o.busy, o.refused, o.ignored) == (1, 0, 0, 1)
    assert not obj(h_own).exists() and obj(h_shared).exists()
    assert not obj(old_orphan).exists() and obj(young_orphan).exists() and not partial.exists()
    assert (store.root / "README").exists()
    assert (
        await as_superuser(
            """SELECT count(*) FROM fm.farm_media_erasures WHERE reason='CONSENT_REVOKED'
        AND policy_version=:p AND erased_at IS NOT NULL""",
            {"p": POLICY_VERSION},
        )
        == 2
    )
    # The media rows stay (non-content metadata and hashes); only the bytes are gone.
    assert await as_superuser("SELECT count(*) FROM fm.farm_media") == 3
    for m in (m_a, own):
        assert (await client.get(f"/api/v1/media/{m['media_id']}", headers=a)).status_code == 404
    assert (await client.get(f"/api/v1/media/{m_b['media_id']}", headers=b)).status_code == 200

    # A second run is a no-op (idempotent).
    again = await job()
    assert again.erasures.model_dump() == {"consent_revoked": 0, "consent_expired": 0}
    assert (again.objects.released, again.objects.kept_referenced) == (0, 1)

    # B's consent expires (time is moved by editing the consent as the test login).
    await as_superuser(
        "UPDATE fm.consents SET expires_at=created_at+interval '1 microsecond' WHERE id=:c",
        {"c": photos_b},
    )
    # A concurrent upload holding an object's lock makes the job skip that object this run.
    # This test runs inside one outer transaction, and transaction-level advisory locks this
    # connection ever took stay held until it ends, so each race uses bytes it never locked.
    contested = store.put(b"synthetic orphan, contested by an upload in flight")
    os.utime(obj(contested), (OLD, OLD))
    async with engine.connect() as other:
        await other.begin()
        await other.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"),
            {"k": object_lock_key(contested)},
        )
        held = await job()
        assert held.erasures.model_dump() == {"consent_revoked": 0, "consent_expired": 1}
        assert held.objects.busy == 1 and obj(contested).exists()
        assert held.objects.released == 1 and not obj(h_shared).exists()
        await other.rollback()
    swept = await job()
    assert swept.objects.busy == 0 and swept.objects.orphans_deleted == 1
    assert not obj(contested).exists()
    assert (
        await as_superuser(
            "SELECT count(*) FROM fm.farm_media_erasures WHERE reason='CONSENT_EXPIRED'"
        )
        == 1
    )

    # Re-upload after erasure: a new consent, a new record, and the bytes are written again.
    renewed = await _consent(client, a, farm_a, "farm_media", ["photos"])
    back = await upload(a, season_a, renewed, shared)
    assert back["media_id"] != m_a["media_id"] and back["image"]["stored_sha256"] == h_shared
    assert obj(h_shared).exists()
    assert (await job()).objects.kept_referenced == 1 and obj(h_shared).exists()

    # The upload waits for the object lock held by a running sweep, then writes the bytes.
    fresh = _encode(_field(seed=23), quality=92)
    h_fresh = hashlib.sha256(inspect_image(fresh, ImagePolicy()).stored).hexdigest()
    assert not obj(h_fresh).exists()
    app_pid = await conn.scalar(text("SELECT pg_backend_pid()"))
    renewed_b = await _consent(client, b, farm_b, "farm_media", ["photos"])
    async with engine.connect() as other:
        await other.begin()
        await other.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"),
            {"k": object_lock_key(h_fresh)},
        )
        pending = asyncio.create_task(upload(b, season_b, renewed_b, fresh))
        for _ in range(200):
            waiting = await other.scalar(
                text("""SELECT count(*) FROM pg_locks WHERE locktype='advisory'
                AND NOT granted AND pid=:pid"""),
                {"pid": app_pid},
            )
            if waiting:
                break
            await asyncio.sleep(0.05)
        assert waiting == 1 and not pending.done()
        assert not obj(h_fresh).exists()
        await other.rollback()
    written = await pending
    assert written["image"]["stored_sha256"] == h_fresh and obj(h_fresh).exists()

    # The erasure log is append-only, owner-only, and only accepts a real lapse with its reason.
    await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
    for statement in (
        "UPDATE fm.farm_media_erasures SET reason='CONSENT_EXPIRED' WHERE media_id=:m",
        "DELETE FROM fm.farm_media_erasures WHERE media_id=:m",
        "TRUNCATE fm.farm_media_erasures",
    ):
        with pytest.raises(DBAPIError, match="append-only"):
            async with conn.begin_nested():
                await conn.execute(text(statement), {"m": m_a["media_id"]})
    for media, reason, error in (
        (back["media_id"], "CONSENT_REVOKED", "still active"),  # live consent
        (m_b["media_id"], "CONSENT_REVOKED", "does not match"),
        (own["media_id"], "CONSENT_EXPIRED", "does not match"),
    ):
        with pytest.raises(DBAPIError, match=error):
            async with conn.begin_nested():
                await conn.execute(
                    text("""INSERT INTO fm.farm_media_erasures(tenant_id,media_id,reason,
                    job_run_id,policy_version) SELECT tenant_id,id,:r,gen_random_uuid(),:p
                    FROM fm.farm_media WHERE id=:m"""),
                    {"m": media, "r": reason, "p": POLICY_VERSION},
                )
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
    with pytest.raises(DBAPIError):
        async with conn.begin_nested():
            await conn.execute(text("SELECT count(*) FROM fm.farm_media_erasures"))
