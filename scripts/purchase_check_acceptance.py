"""Synthetic F03 purchase-check scenario for the isolated identity and PostgreSQL drill.

Runs after the reference review drill, which approved the SYNTHETIC product `syn-drill-urea`
(GTIN 8900000000029, 45 kg bag). Nothing here is a real product, price or farm.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

UREA = dict(
    product=dict(source="BARCODE_SCAN", gtin="8900000000029"),
    pack=dict(value="45", unit="kg"),
    pack_count=2,
    quoted_total_paise=53_400,
    payment="CASH",
    available_cash_paise=100_000,
)


async def exercise_purchase_checks(
    client: httpx.AsyncClient,
    admin: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    operator: dict[str, str],
    farm: UUID,
    season: str,
    records_consent: str,
) -> None:
    r = await client.post(
        "/api/v1/consents",
        headers=owner,
        json=dict(
            farm_id=str(farm),
            purpose="margin_analysis",
            fields=["area", "crop", "expenses", "sales"],
            version=1,
            expires_at=(datetime.now(UTC) + timedelta(hours=1)).isoformat(),
        ),
    )
    assert r.status_code == 201, r.text
    full = str(r.json()["id"])

    async def post(
        facts: dict[str, Any], hdr: dict[str, str], cid: str = full, key: UUID | None = None
    ) -> httpx.Response:
        return await client.post(
            "/api/v1/purchase-checks",
            headers=hdr | {"Idempotency-Key": str(key or uuid4())},
            json=dict(season_id=season, consent_id=cid, facts=facts),
        )

    with admin.connect() as c:
        events_before = c.scalar(
            text("SELECT count(*) FROM fm.farm_events WHERE farm_id=:f"), {"f": farm}
        )
    key = uuid4()
    first = await post(UREA, owner, key=key)
    assert first.status_code == 201, first.text
    body = first.json()
    out = body["outcome"]
    assert out["product_id"] == "syn-drill-urea" and out["pack_listed"] is True
    assert out["decision"]["primary"] == "INSUFFICIENT_EVIDENCE"  # no approved plan yet
    assert out["decision"]["approvable"] is False and out["budget"] is not None
    assert out["price"]["sample_size"] == 0 and body["expired"] is False
    replay = await post(UREA, owner, key=key)
    assert replay.status_code == 200 and replay.json()["check_id"] == body["check_id"]
    reused = await post(UREA | {"pack_count": 3}, owner, key=key)
    assert reused.status_code == 409 and reused.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"

    narrow = await post(UREA | {"pack": dict(value="50", unit="kg")}, owner, cid=records_consent)
    assert narrow.status_code == 201, narrow.text
    narrow_out = narrow.json()["outcome"]
    assert "budget:NO_EXPENSE_CONSENT" in narrow_out["not_assessed"]
    assert "pack:PACK_SIZE_NOT_IN_CATALOG" in narrow_out["decision"]["reasons"]

    swapped = await post(UREA | {"crop_id": "cotton"}, owner)
    assert swapped.status_code == 422
    assert swapped.json()["error"]["code"] == "INVALID_PURCHASE_FACTS"
    assert (await post(UREA, outsider)).status_code == 404
    assert (await post(UREA, operator)).status_code == 403

    path = f"/api/v1/purchase-checks/{body['check_id']}"
    mine = await client.get(path, headers=owner)
    assert mine.status_code == 200 and mine.json()["outcome"] == out, mine.text
    assert (await client.get(path, headers=outsider)).status_code == 404

    with admin.connect() as c:
        rows = c.execute(
            text("""SELECT primary_result, approvable FROM fm.purchase_checks
            WHERE farm_id=:f ORDER BY created_at"""),
            {"f": farm},
        ).all()
        events_after = c.scalar(
            text("SELECT count(*) FROM fm.farm_events WHERE farm_id=:f"), {"f": farm}
        )
    assert [tuple(x) for x in rows] == [("INSUFFICIENT_EVIDENCE", False)] * 2
    assert events_after == events_before  # a check never posts a bill or an order
    for statement in (
        "UPDATE fm.purchase_checks SET approvable=true WHERE farm_id=:f",
        "DELETE FROM fm.purchase_checks WHERE farm_id=:f",
    ):
        try:
            with admin.begin() as t:
                t.execute(text(statement), {"f": farm})
        except DBAPIError:
            continue
        raise AssertionError("purchase_checks accepted a forbidden write")
