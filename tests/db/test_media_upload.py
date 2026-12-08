"""P06-T01 farm image upload over HTTP against real PostgreSQL RLS (synthetic images only).

Everything runs on one connection inside an outer transaction that is rolled back: roles, schema,
migrations, synthetic tenant/farmers/farms and every API request (each request is a savepoint, as
`farmmargin_app`). Stored objects go to a temporary directory.
"""

import asyncio
import hashlib
import io
import json
import os
import random
import selectors
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from PIL import Image, ImageDraw, ImageFilter
from sqlalchemy import Connection, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from farmmargin.core.config import load_settings
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.main import create_app

pytestmark = pytest.mark.db
ISSUER = "https://demo.invalid"


def test_media_upload_owner_only_idempotent_and_consent_bound(tmp_path: Path) -> None:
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
                await _scenario(conn, url, tmp_path)
            finally:
                await outer.rollback()
    finally:
        await engine.dispose()


def _field(size: tuple[int, int] = (1600, 1200), seed: int = 0) -> Image.Image:
    """Seeded synthetic texture with crop rows: the same seed gives the same pixels."""
    texture = random.Random(seed).randbytes(size[0] * size[1])
    noise = Image.frombytes("L", size, texture).point(lambda v: 64 + v // 2)
    img = Image.merge(
        "RGB", [noise.point(lambda v: v // 2 + 40), noise, noise.point(lambda v: v // 3)]
    )
    draw = ImageDraw.Draw(img)
    for x in range(seed, size[0], 40):
        draw.line([(x, 0), (x, size[1])], fill=(30, 90, 20), width=3)
    return img


def _encode(img: Image.Image, fmt: str = "JPEG", **options: Any) -> bytes:
    out = io.BytesIO()
    img.save(out, fmt, **options)
    return out.getvalue()


def _gps() -> bytes:
    exif = Image.Exif()
    exif[0x010F] = "SynthGpsTestDevice"
    exif[0x8825] = {1: "N", 2: (16.0, 18.0, 30.0), 3: "E", 4: (80.0, 26.0, 15.0)}
    return exif.tobytes()


async def _scenario(conn: AsyncConnection, url: str, tmp_path: Path) -> None:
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
    await conn.exec_driver_sql("RESET ROLE")

    tenant, owner_m, other_m, operator_m, farm, other_farm = (uuid4() for _ in range(6))
    await conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": tenant})
    for subject, mid, role in (
        ("farmer-a", owner_m, "farmer"),
        ("farmer-b", other_m, "farmer"),
        ("operator", operator_m, "operator"),
    ):
        uid = await conn.scalar(
            text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
            dict(i=ISSUER, s=subject),
        )
        await conn.execute(
            text("INSERT INTO fm.memberships(tenant_id,id,user_id,role) VALUES (:t,:m,:u,:r)"),
            dict(t=tenant, m=mid, u=uid, r=role),
        )
    for f, m in ((farm, owner_m), (other_farm, other_m)):
        await conn.execute(
            text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'synthetic')"),
            dict(f=f, t=tenant),
        )
        await conn.execute(
            text("INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id) VALUES (:t,:f,:m)"),
            dict(t=tenant, f=f, m=m),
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
                exp=now + 300,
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
        # Every request runs in a savepoint of the outer transaction, as farmmargin_app.
        app.state.identity_sessions = async_sessionmaker(
            bind=conn, join_transaction_mode="create_savepoint"
        )
        a, b, op = (
            headers("farmer-a", owner_m),
            headers("farmer-b", other_m),
            headers("operator", operator_m),
        )
        await _run(client, conn, a, b, op, farm, other_farm, store_root / "media")


async def _consent(
    client: httpx.AsyncClient, hdr: dict[str, str], farm: UUID, purpose: str, fields: list[str]
) -> str:
    r = await client.post(
        "/api/v1/consents",
        headers=hdr,
        json=dict(
            farm_id=str(farm),
            purpose=purpose,
            fields=fields,
            version=1,
            expires_at=(datetime.now(UTC) + timedelta(hours=1)).isoformat(),
        ),
    )
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def _season(client: httpx.AsyncClient, hdr: dict[str, str], farm: UUID) -> str:
    consent = await _consent(
        client, hdr, farm, "margin_analysis", ["area", "crop", "expenses", "sales"]
    )
    field, season = str(uuid4()), str(uuid4())
    for revision, kind, payload in (
        (0, "FIELD_GEOMETRY_VERSIONED", dict(field_id=field, manual_area="2", manual_unit="acre")),
        (
            1,
            "SEASON_STARTED",
            dict(
                season_id=season,
                field_id=field,
                crop_id="paddy-common",
                region_id="IN-AP",
                season="KHARIF",
                sowing_date="2025-07-01",
                geometry_version=1,
                planned_budget_paise=5_000_000,
            ),
        ),
    ):
        r = await client.post(
            f"/api/v1/farms/{farm}/events",
            headers=hdr | {"Idempotency-Key": str(uuid4())},
            json=dict(
                consent_id=consent,
                kind=kind,
                effective_at="2025-07-01T06:00:00+00:00",
                payload=payload,
                expected_revision=revision,
            ),
        )
        assert r.status_code == 201, r.text
    return season


async def _run(
    client: httpx.AsyncClient,
    conn: AsyncConnection,
    a: dict[str, str],
    b: dict[str, str],
    op: dict[str, str],
    farm: UUID,
    other_farm: UUID,
    media_root: Path,
) -> None:
    season = await _season(client, a, farm)
    other_season = await _season(client, b, other_farm)
    photos = await _consent(client, a, farm, "farm_media", ["photos"])
    other_photos = await _consent(client, b, other_farm, "farm_media", ["photos"])
    records = await _consent(client, a, farm, "farm_records", ["area", "crop"])

    async def upload(
        data: bytes,
        *,
        hdr: dict[str, str] = a,
        target: str = season,
        consent: str = photos,
        kind: str = "CROP_PHOTO",
        key: Any = None,
        content_type: str = "image/jpeg",
        extra: dict[str, str] | None = None,
    ) -> httpx.Response:
        return await client.post(
            f"/api/v1/seasons/{target}/media",
            params=dict(consent_id=consent, kind=kind),
            headers=hdr
            | {"Idempotency-Key": str(key or uuid4()), "Content-Type": content_type}
            | (extra or {}),
            content=data,
        )

    def objects() -> list[Path]:
        return (
            sorted(p for p in media_root.rglob("*") if p.is_file()) if media_root.exists() else []
        )

    async def rows() -> int:
        await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
        try:
            return int(await conn.scalar(text("SELECT count(*) FROM fm.farm_media")) or 0)
        finally:
            await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    picture = _field()
    photo = _encode(picture, quality=92, exif=_gps())
    assert (await upload(photo, hdr={})).status_code == 401

    # Accepted: only the metadata-free re-encoding is stored, under its own hash.
    key = uuid4()
    first = await upload(photo, key=key)
    assert first.status_code == 201, first.text
    body = first.json()
    media = body["media"]
    assert body["status"] == "ACCEPTED" and body["duplicate"] is False
    assert media["farm_id"] == str(farm) and media["season_id"] == season
    assert media["original_retained"] is False and media["image"]["source_format"] == "JPEG"
    assert {"EXIF", "GPS"} <= set(media["image"]["metadata_removed"])
    assert media["image"]["original_sha256"] == hashlib.sha256(photo).hexdigest()
    stored_sha = media["image"]["stored_sha256"]
    assert objects() == [media_root / stored_sha[:2] / stored_sha]
    kept = objects()[0].read_bytes()
    assert hashlib.sha256(kept).hexdigest() == stored_sha
    assert b"Exif\x00\x00" not in kept and b"SynthGpsTestDevice" not in kept
    assert str(media_root) not in first.text and "SynthGpsTestDevice" not in first.text

    # Idempotency: replay returns the record; another request under the same key is refused.
    replay = await upload(photo, key=key)
    assert replay.status_code == 200 and replay.json() == body
    other = await upload(_encode(_field(seed=7), quality=92), key=key)
    assert other.status_code == 409 and other.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    assert (await upload(photo, key=key, kind="RECEIPT")).status_code == 409

    # Exact duplicates per farm (same bytes, or same picture with other metadata): the first record.
    again = await upload(photo)
    assert again.status_code == 200 and again.json()["duplicate"] is True
    assert again.json()["media"]["media_id"] == media["media_id"]
    retagged = await upload(_encode(picture, quality=92, comment=b"resent from chat"))
    assert retagged.status_code == 200 and retagged.json()["media"]["media_id"] == media["media_id"]
    assert await rows() == 1 and len(objects()) == 1

    # The bytes decide the format: a PNG sent as image/jpeg is a PNG; lies and junk are refused.
    png = await upload(_encode(_field(seed=3), "PNG"), kind="PRODUCT_LABEL")
    assert png.status_code == 201 and png.json()["media"]["image"]["source_format"] == "PNG"
    html = await upload(b"<!doctype html><script>alert(1)</script>")
    assert html.status_code == 415 and html.json()["error"]["code"] == "UNSUPPORTED_MEDIA_TYPE"
    assert (await upload(photo, content_type="text/html")).status_code == 415
    named = await upload(photo, extra={"Content-Disposition": 'attachment; filename="../x.jpg"'})
    assert named.status_code == 422 and named.json()["error"]["code"] == "INVALID_METADATA"
    jpeg = _encode(_field(seed=5), quality=92)
    cut = await upload(jpeg[: len(jpeg) // 2])
    assert cut.status_code == 422 and cut.json()["error"]["code"] == "CORRUPT_IMAGE"
    bomb = await upload(_encode(Image.new("L", (5000, 4001), 128), "PNG"), content_type="image/png")
    assert bomb.status_code == 422 and bomb.json()["error"]["code"] == "IMAGE_DIMENSIONS_EXCEEDED"
    huge = await upload(b"\xff\xd8\xff" + bytes(10 * 1024 * 1024 - 2))
    assert huge.status_code == 413 and huge.json()["error"]["code"] == "TOO_LARGE"

    # Quality: a blurry photo is a RETAKE with reasons; nothing is stored.
    blurry = await upload(_encode(_field(seed=9).filter(ImageFilter.GaussianBlur(4)), quality=92))
    assert blurry.status_code == 200, blurry.text
    assert blurry.json()["status"] == "RETAKE" and blurry.json()["media"] is None
    assert "BLURRY" in blurry.json()["quality"]["reasons"]
    assert await rows() == 2 and len(objects()) == 2

    # Owner only: another farmer, another farm's season or consent, other roles.
    path = f"/api/v1/media/{media['media_id']}"
    got = await client.get(path, headers=a)
    assert got.status_code == 200 and got.json()["media"] == media
    assert (await client.get(path, headers=b)).status_code == 404
    assert (await client.get(path, headers=op)).status_code == 403
    assert (await upload(photo, hdr=b, consent=other_photos)).status_code == 404
    assert (await upload(photo, target=other_season)).status_code == 404
    foreign = await upload(photo, consent=other_photos)
    assert foreign.status_code == 403 and foreign.json()["error"]["code"] == "CONSENT_REQUIRED"
    wrong_purpose = await upload(photo, consent=records)
    assert wrong_purpose.status_code == 403
    assert (await upload(photo, hdr=op)).status_code == 403
    no_key = await client.post(
        f"/api/v1/seasons/{season}/media",
        params=dict(consent_id=photos, kind="CROP_PHOTO"),
        headers=a | {"Content-Type": "image/jpeg"},
        content=photo,
    )
    assert no_key.status_code == 422
    bad_kind = await upload(photo, kind="SELFIE")
    assert bad_kind.status_code == 422

    # Revoked consent: no new upload, and stored records are hidden.
    assert (await client.post(f"/api/v1/consents/{photos}/revoke", headers=a)).status_code == 200
    revoked = await upload(_encode(_field(seed=11), quality=92))
    assert revoked.status_code == 403 and revoked.json()["error"]["code"] == "CONSENT_REQUIRED"
    assert (await client.get(path, headers=a)).status_code == 404
    renewed = await _consent(client, a, farm, "farm_media", ["photos"])
    fresh = await upload(photo, consent=renewed)  # a new consent: a new record, not the hidden one
    assert fresh.status_code == 201 and fresh.json()["media"]["media_id"] != media["media_id"]
    assert fresh.json()["media"]["image"]["stored_sha256"] == stored_sha and len(objects()) == 2

    # The table is append-only and only ever holds accepted images.
    await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
    for statement in (
        "UPDATE fm.farm_media SET kind='RECEIPT' WHERE id=:m",
        "DELETE FROM fm.farm_media WHERE id=:m",
        "TRUNCATE fm.farm_media",
        """INSERT INTO fm.farm_media(tenant_id,id,farm_id,season_id,consent_id,kind,original_sha256,
        stored_sha256,stored_bytes,record,record_sha256,request_sha256,idempotency_key,
        actor_membership_id,created_at) SELECT tenant_id,gen_random_uuid(),farm_id,season_id,
        consent_id,kind,original_sha256,stored_sha256,stored_bytes,
        jsonb_set(record,'{quality,verdict}','"RETAKE"'),record_sha256,request_sha256,'forged',
        actor_membership_id,created_at FROM fm.farm_media WHERE id=:m""",
    ):
        with pytest.raises(DBAPIError):
            async with conn.begin_nested():
                await conn.execute(text(statement), {"m": media["media_id"]})
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")
