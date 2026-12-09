"""F03-T02 OCR drafts over HTTP against real PostgreSQL RLS (synthetic images and synthetic OCR).

Everything runs on one connection inside an outer transaction that is rolled back (as in
`test_media_upload.py`). The OCR engine is a deterministic test double that returns SYNTHETIC
`OcrResult`s for the exact stored bytes it is given; it is set on app state after startup.
"""

import asyncio
import hashlib
import json
import os
import selectors
import time
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import Connection, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from tests.db.test_media_upload import _consent, _encode, _field, _season

from farmmargin.core.clock import local_india_date
from farmmargin.core.config import load_settings
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.intelligence.multimodal.ocr_engine import OcrEngineFailed
from farmmargin.intelligence.multimodal.ocr_types import OcrResult, OcrToken
from farmmargin.main import create_app

pytestmark = pytest.mark.db
ISSUER = "https://demo.invalid"
Row = list[tuple[str, int]]


def _bill_day() -> date:
    """A recent India day whose day-of-month > 12, so dd/mm/yy has one reading."""
    today = local_india_date(datetime.now(UTC))
    return next(d for d in (today - timedelta(days=k) for k in range(3, 40)) if d.day > 12)


def _receipt(invoice: str = "1234") -> list[Row]:
    day = _bill_day().strftime("%d/%m/%y")
    return [
        [("Sri Synthetic Agro Traders", 10)],
        [(f"Bill No: {invoice}", 10), (f"Date: {day}", 400)],
        [("Item", 10), ("Qty", 300), ("Rate", 420), ("Amount", 560)],
        [("Urea 45kg", 10), ("2", 300), ("266.50", 420), ("533.00", 560)],
        [("Neem oil", 10), ("1 L", 300), ("₹350", 420), ("350.00", 560)],
        [("Total", 10), ("883.00", 560)],
    ]


def _label() -> list[Row]:
    return [
        [("Synthetic Mystery Powder", 10)],
        [("Net Content: 500 g", 10)],
        [("Batch No: B-77", 10)],
    ]


class FakeEngine:
    """Deterministic test double: SYNTHETIC tokens registered per stored-image hash."""

    def __init__(self) -> None:
        self.pages: dict[str, list[Row]] = {}
        self.calls = 0

    def read(self, image: bytes, *, languages: tuple[str, ...]) -> OcrResult:
        self.calls += 1
        sha = hashlib.sha256(image).hexdigest()
        if sha not in self.pages:
            raise OcrEngineFailed("synthetic: no script for this image")
        toks = tuple(
            OcrToken(
                page=1,
                text=t,
                polygon=((x, 40 * i), (x + 12 * len(t), 40 * i), (x + 12 * len(t), 40 * i + 20)),
                confidence=Decimal("0.97"),
            )
            for i, row in enumerate(self.pages[sha])
            for t, x in row
        )
        return OcrResult(
            engine="synthetic-test-double",
            engine_version="0",
            model_ids=("none",),
            languages=languages,
            preprocessing_version="none",
            source_sha256=sha,
            pages=1,
            tokens=toks,
        )


def test_ocr_drafts_owner_only_confirmed_and_duplicate_safe(tmp_path: Path) -> None:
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

    settings = load_settings(
        _env_file=None,
        app_env="test",
        mode="demo",
        database_url=url,
        valkey_url=os.environ.get("FARMMARGIN_TEST_VALKEY_URL", "valkey://localhost:6380/0"),
        oidc_issuer=ISSUER,
        oidc_audience="demo-api",
        oidc_jwks_file=jwks,
        object_store_root=tmp_path / "objects",
        otel_enabled=False,
    )
    app = create_app(settings)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client,
    ):
        # Startup sets app state; the session factory is replaced after it.
        app.state.identity_sessions = async_sessionmaker(
            bind=conn, join_transaction_mode="create_savepoint"
        )
        await _run(
            app,
            client,
            conn,
            headers("farmer-a", a_m),
            headers("farmer-b", b_m),
            farm_a,
            farm_b,
        )


async def _run(
    app: Any,
    client: httpx.AsyncClient,
    conn: AsyncConnection,
    a: dict[str, str],
    b: dict[str, str],
    farm_a: UUID,
    farm_b: UUID,
) -> None:
    season_a = await _season(client, a, farm_a)
    season_b = await _season(client, b, farm_b)
    photos_a = await _consent(client, a, farm_a, "farm_media", ["photos"])
    photos_b = await _consent(client, b, farm_b, "farm_media", ["photos"])
    records_a = await _consent(client, a, farm_a, "farm_records", ["area", "crop"])

    async def upload(hdr: dict[str, str], season: str, consent: str, seed: int, kind: str) -> Any:
        r = await client.post(
            f"/api/v1/seasons/{season}/media",
            params=dict(consent_id=consent, kind=kind),
            headers=hdr | {"Idempotency-Key": str(uuid4()), "Content-Type": "image/jpeg"},
            content=_encode(_field(seed=seed), quality=92),
        )
        assert r.status_code in (200, 201), r.text
        return r.json()["media"]

    async def draft(
        media: Any,
        hdr: dict[str, str] = a,
        consent: str = photos_a,
        idem: Any = None,
        language: str | None = None,
    ) -> httpx.Response:
        return await client.post(
            f"/api/v1/media/{media['media_id']}/ocr-drafts",
            params={"consent_id": consent, **({"language": language} if language else {})},
            headers=hdr | {"Idempotency-Key": str(idem or uuid4())},
        )

    async def confirm(
        draft_id: str, items: list[dict[str, Any]], hdr: dict[str, str] = a, idem: Any = None
    ) -> httpx.Response:
        return await client.post(
            f"/api/v1/ocr-drafts/{draft_id}/confirmations",
            headers=hdr | {"Idempotency-Key": str(idem or uuid4())},
            json=dict(changes=items),
        )

    def everything(body: Any) -> list[dict[str, Any]]:
        out = []
        for fld in body["draft"]["document"]["fields"]:
            if not fld["critical"]:
                continue
            if fld["value"] is not None:
                out.append(dict(key=fld["key"], action="CONFIRM"))
            elif fld["absent_allowed"]:
                out.append(dict(key=fld["key"], action="ABSENT"))
            else:
                assert fld["kind"] == "UNIT", fld["key"]
                out.append(dict(key=fld["key"], action="CORRECT", value="bag"))
        return out

    async def as_superuser(sql: str, args: dict[str, Any] | None = None) -> Any:
        await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
        try:
            result = await conn.execute(text(sql), args or {})
            return result.scalar() if result.returns_rows else None
        finally:
            await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    bill = await upload(a, season_a, photos_a, 31, "RECEIPT")
    crop = await upload(a, season_a, photos_a, 32, "CROP_PHOTO")
    again = await upload(a, season_a, photos_a, 33, "RECEIPT")  # the same bill photographed again
    tag = await upload(a, season_a, photos_a, 34, "PRODUCT_LABEL")
    other = await upload(b, season_b, photos_b, 35, "RECEIPT")

    # No engine configured: a typed refusal, nothing stored.
    none = await draft(bill)
    assert none.status_code == 503 and none.json()["error"]["code"] == "OCR_UNAVAILABLE"
    engine = FakeEngine()
    app.state.ocr_engine = engine  # after startup, which sets it to None
    for media, rows in ((bill, _receipt()), (again, _receipt()), (tag, _label())):
        engine.pages[media["image"]["stored_sha256"]] = rows

    # Owner only, own image consent, documents only; never a client-supplied OCR result.
    assert (await client.post(f"/api/v1/media/{bill['media_id']}/ocr-drafts")).status_code in (
        401,
        422,
    )
    assert (await draft(bill, hdr=b, consent=photos_b)).status_code == 404
    wrong = await draft(bill, consent=records_a)
    assert wrong.status_code == 403 and wrong.json()["error"]["code"] == "CONSENT_REQUIRED"
    assert (await draft(crop)).json()["error"]["code"] == "NOT_A_DOCUMENT"
    failed = await draft(other, hdr=b, consent=photos_b)  # the double has no script: engine fails
    assert failed.status_code == 503 and failed.json()["error"]["code"] == "OCR_FAILED"
    assert await as_superuser("SELECT count(*) FROM fm.ocr_drafts") == 0

    key = uuid4()
    created = await draft(bill, idem=key)
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["draft"]["provenance"]["languages"] == ["te", "en"]
    draft_id = body["draft"]["draft_id"]
    assert body["draft"]["verified"] is False and body["state"]["posted"] is False
    assert body["state"]["status"] == "DRAFT" and body["duplicate"] is False
    fields = {f["key"]: f for f in body["draft"]["document"]["fields"]}
    assert fields["total"]["value"] == 88_300 and fields["invoice_number"]["value"] == "1234"
    assert body["draft"]["provenance"]["source_sha256"] == bill["image"]["stored_sha256"]
    assert set(body["state"]["resolved"]["pending"]) == {
        k for k, f in fields.items() if f["critical"]
    }
    calls = engine.calls
    replay = await draft(bill, idem=key)
    assert replay.status_code == 200 and replay.json()["draft"]["draft_id"] == draft_id
    dup = await draft(bill)  # the same image again: the existing draft, no second read
    assert dup.status_code == 200 and dup.json()["duplicate"] is True
    assert dup.json()["draft"]["draft_id"] == draft_id and engine.calls == calls

    got = await client.get(f"/api/v1/ocr-drafts/{draft_id}", headers=a)
    assert got.status_code == 200 and got.headers["cache-control"] == "private, no-store"
    assert (await client.get(f"/api/v1/ocr-drafts/{draft_id}", headers=b)).status_code == 404
    assert (
        await confirm(draft_id, [dict(key="total", action="CONFIRM")], hdr=b)
    ).status_code == 404

    # Per-field confirmation; CONFIRMED only after every critical field.
    absent = await confirm(draft_id, [dict(key="total", action="ABSENT")])
    assert absent.status_code == 422 and absent.json()["error"]["code"] == "ABSENT_NOT_ALLOWED"
    ckey = uuid4()
    first = await confirm(draft_id, [dict(key="total", action="CONFIRM")], idem=ckey)
    assert first.status_code == 201 and first.json()["state"]["status"] == "DRAFT"
    assert "total" not in first.json()["state"]["resolved"]["pending"]
    again_c = await confirm(draft_id, [dict(key="total", action="CONFIRM")], idem=ckey)
    assert again_c.status_code == 200 and again_c.json()["state"]["confirmations"] == 1
    rest = [c for c in everything(body) if c["key"] != "total"]
    done = await confirm(draft_id, rest)
    assert done.status_code == 201, done.text
    state = done.json()["state"]
    assert state["status"] == "CONFIRMED" and state["posted"] is False
    assert state["resolved"]["complete"] is True and state["resolved"]["arithmetic"] == "CONSISTENT"
    unit = next(s for s in state["resolved"]["fields"] if s["key"] == "line.1.unit")
    assert (unit["resolution"], unit["value"]) == ("CORRECTED", "bag")
    stored = await as_superuser(
        """SELECT document FROM fm.ocr_draft_confirmations WHERE draft_id=:d AND sequence=2""",
        {"d": draft_id},
    )
    change = next(c for c in stored["changes"] if c["key"] == "line.1.unit")
    assert (change["before"], change["after"]) == (None, "bag")
    closed = await confirm(draft_id, [dict(key="total", action="CONFIRM")])
    assert closed.status_code == 409 and closed.json()["error"]["code"] == "DRAFT_CLOSED"

    # The same bill photographed again: flagged, and never confirmed as a second bill.
    second = await draft(again, language="en")
    assert second.json()["draft"]["provenance"]["languages"] == ["en"]
    assert second.status_code == 201 and second.json()["draft"]["duplicate_invoice_candidate"]
    second_id = second.json()["draft"]["draft_id"]
    twice = await confirm(second_id, everything(second.json()))
    assert twice.json()["state"]["status"] == "DUPLICATE_INVOICE"
    assert await as_superuser("SELECT count(*) FROM fm.ocr_receipt_invoices") == 1
    fixed = await confirm(
        second_id, [dict(key="invoice_number", action="CORRECT", value="1235")]
    )  # the farmer finds OCR misread the number: now a different bill
    assert fixed.json()["state"]["status"] == "CONFIRMED"
    assert await as_superuser("SELECT count(*) FROM fm.ocr_receipt_invoices") == 2

    # A label: identity stays a candidate; non-critical fields are not required.
    lab = await draft(tag, language="hi")
    assert lab.json()["draft"]["provenance"]["languages"] == ["hi", "en"]
    assert lab.status_code == 201 and lab.json()["draft"]["document"]["identity"]["status"] in (
        "CANDIDATE",
        "NOT_FOUND",
    )
    lab_done = await confirm(lab.json()["draft"]["draft_id"], everything(lab.json()))
    assert lab_done.json()["state"]["status"] == "CONFIRMED"

    # Append-only, even for the schema owner's login.
    await conn.exec_driver_sql("RESET SESSION AUTHORIZATION")
    for statement in (
        "UPDATE fm.ocr_drafts SET created_at=now() WHERE id=:d",
        "DELETE FROM fm.ocr_drafts WHERE id=:d",
        "TRUNCATE fm.ocr_drafts CASCADE",
        "UPDATE fm.ocr_draft_confirmations SET status_after='DRAFT' WHERE draft_id=:d",
        "DELETE FROM fm.ocr_draft_confirmations WHERE draft_id=:d",
        "DELETE FROM fm.ocr_receipt_invoices WHERE draft_id=:d",
        "TRUNCATE fm.ocr_receipt_invoices",
        """INSERT INTO fm.ocr_draft_confirmations(tenant_id,id,draft_id,farm_id,consent_id,sequence,
        status_after,created_at,document,document_sha256,request_sha256,idempotency_key,
        actor_membership_id) SELECT tenant_id,gen_random_uuid(),draft_id,farm_id,consent_id,9,
        status_after,created_at,document,document_sha256,request_sha256,'forged',
        actor_membership_id FROM fm.ocr_draft_confirmations WHERE draft_id=:d AND sequence=1""",
    ):
        with pytest.raises(DBAPIError):
            async with conn.begin_nested():
                await conn.execute(text(statement), {"d": draft_id})
    await conn.exec_driver_sql("SET SESSION AUTHORIZATION farmmargin_app")

    # Revoking the image consent hides the drafts with the image.
    assert (await client.post(f"/api/v1/consents/{photos_a}/revoke", headers=a)).status_code == 200
    assert (await client.get(f"/api/v1/ocr-drafts/{draft_id}", headers=a)).status_code == 404
