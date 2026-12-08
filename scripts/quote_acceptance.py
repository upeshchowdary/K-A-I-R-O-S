"""Synthetic F03 quote scenario: farmer-recorded shop quotes and frozen comparisons.

Runs after the input-plan drill on the same farm and SYNTHETIC product `syn-drill-urea` (45 kg
bag). Shops, prices and the farm are invented; nothing here is a real offer.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

from farmmargin.core.clock import local_india_date
from scripts.action_preview_acceptance import exercise_purchase_previews


async def exercise_quotes(
    client: httpx.AsyncClient,
    admin: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    operator: dict[str, str],
    farm: UUID,
    season: str,
) -> None:
    r = await client.post(
        "/api/v1/consents",
        headers=owner,
        json=dict(
            farm_id=str(farm),
            purpose="margin_analysis",
            fields=["expenses"],
            version=1,
            expires_at=(datetime.now(UTC) + timedelta(hours=1)).isoformat(),
        ),
    )
    assert r.status_code == 201, r.text
    consent = str(r.json()["id"])
    today = local_india_date(datetime.now(UTC)).isoformat()

    def quote(shop: str, **over: Any) -> dict[str, Any]:
        return (
            dict(
                supplier_name=shop,
                product=dict(source="BARCODE_SCAN", gtin="8900000000029"),
                status="RESPONDED",
                received_on=today,
                valid_through=today,
                pack=dict(value="45", unit="kg"),
                pack_count=2,
                price_per_pack_paise=26_650,
                tax_included=True,
                fulfilment="PICKUP",
                delivery_paise=4_000,  # the farmer's own bus fare to fetch it
                other_fees_paise=0,
                discount_paise=0,
                payment="CASH",
            )
            | over
        )

    async def post(
        path: str, hdr: dict[str, str], body: dict[str, Any] | None, key: UUID | None = None
    ) -> httpx.Response:
        return await client.post(
            path, headers=hdr | {"Idempotency-Key": str(key or uuid4())}, json=body
        )

    async def record(q: dict[str, Any], hdr: dict[str, str] = owner) -> httpx.Response:
        return await post(
            "/api/v1/quotes", hdr, dict(farm_id=str(farm), consent_id=consent, quote=q)
        )

    async def recorded(q: dict[str, Any]) -> str:
        r = await record(q)
        assert r.status_code == 201, r.text
        return str(r.json()["record"]["quote"]["quote_id"])

    async def compare(quote_id: str, key: UUID | None = None) -> httpx.Response:
        return await post(f"/api/v1/quotes/{quote_id}/compare", owner, None, key)

    body = dict(farm_id=str(farm), consent_id=consent, quote=quote("Syn Agro Kendra"))
    key = uuid4()
    first = await post("/api/v1/quotes", owner, body, key)
    assert first.status_code == 201, first.text
    a = str(first.json()["record"]["quote"]["quote_id"])
    assert first.json()["record"]["quote"]["supplier_verified"] is False
    assert (await post("/api/v1/quotes", owner, body, key)).json() == first.json()
    reused = await post("/api/v1/quotes", owner, body | {"quote": quote("Other")}, key)
    assert reused.status_code == 409, reused.text
    assert (await record(quote("Syn Agro Kendra"), outsider)).status_code == 404
    assert (await record(quote("Syn Agro Kendra"), operator)).status_code == 403
    no_tax = await record(quote("Syn Shop X", tax_included=None))
    assert no_tax.status_code == 422 and no_tax.json()["error"]["code"] == "INVALID_QUOTE"
    unknown = await record(
        quote("Syn Shop X", product=dict(source="BARCODE_SCAN", gtin="8900000000012"))
    )
    assert unknown.json()["error"]["code"] == "IDENTITY_NOT_EXACT", unknown.text
    assert (await client.get(f"/api/v1/quotes/{a}", headers=owner)).status_code == 200
    assert (await client.get(f"/api/v1/quotes/{a}", headers=outsider)).status_code == 404

    b = await recorded(
        quote(
            "Syn Shop B", price_per_pack_paise=26_000, fulfilment="DELIVERED", delivery_paise=1_000
        )
    )
    c = await recorded(
        quote("Syn Shop C", price_per_pack_paise=25_000, payment="CREDIT", credit_days=90)
    )
    d = await recorded(quote("Syn Shop D", pack_count=10, price_per_pack_paise=25_500))
    blank = dict.fromkeys(
        (
            "valid_through",
            "pack",
            "pack_count",
            "price_per_pack_paise",
            "tax_included",
            "fulfilment",
            "delivery_paise",
            "other_fees_paise",
            "discount_paise",
            "payment",
        )
    )
    e = await recorded(quote("Syn Shop E", status="NO_RESPONSE", **blank))

    key = uuid4()
    cmp1 = await compare(a, key)
    assert cmp1.status_code == 201, cmp1.text
    rec = cmp1.json()["record"]
    assert [x["quote_id"] for x in rec["comparison"]["ranked"]] == [b, a]  # 53,000 < 57,300
    assert rec["anchor_rank"] == 2
    assert dict(map(tuple, rec["comparison"]["excluded"])) == {
        c: "DIFFERENT_TERMS",  # a 90-day credit price is not a cash price
        d: "DIFFERENT_QUANTITY",  # a 10-bag price is not a 2-bag price
        e: "NO_RESPONSE",
    }
    assert set(rec["quote_sha256"]) == {a, b, c, d, e}
    assert (await compare(a, key)).json() == cmp1.json()
    assert (await post(f"/api/v1/quotes/{a}/compare", outsider, None)).status_code == 404
    path = f"/api/v1/quote-comparisons/{rec['comparison_id']}"
    assert (await client.get(path, headers=owner)).json()["expired"] is False
    assert (await client.get(path, headers=outsider)).status_code == 404

    withdrawn = await recorded(quote("Syn Shop B", status="WITHDRAWN", **blank))  # out of stock
    rec2 = (await compare(a)).json()["record"]
    assert [x["quote_id"] for x in rec2["comparison"]["ranked"]] == [a]
    excluded = dict(map(tuple, rec2["comparison"]["excluded"]))
    assert excluded[b] == "SUPERSEDED" and excluded[withdrawn] == "WITHDRAWN"

    newer = await recorded(quote("Syn Agro Kendra", price_per_pack_paise=26_500))
    stale = await compare(a)  # the shop has since given a new price
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "QUOTE_NOT_COMPARABLE"
    await check_bound_to_quotes(client, admin, owner, outsider, farm, season, a, newer, e)

    revoked = await client.post(f"/api/v1/consents/{consent}/revoke", headers=owner)
    assert revoked.status_code == 200, revoked.text
    gone = await compare(newer)
    assert gone.status_code == 403 and gone.json()["error"]["code"] == "CONSENT_REQUIRED"

    for statement in (
        "UPDATE fm.quotes SET status='WITHDRAWN' WHERE farm_id=:f",
        "DELETE FROM fm.quote_comparisons WHERE farm_id=:f",
        "TRUNCATE fm.quotes CASCADE",
    ):
        try:
            with admin.begin() as t:
                t.execute(text(statement), dict(f=farm))
        except DBAPIError:
            continue
        raise AssertionError(f"accepted a forbidden write: {statement[:40]}")


async def check_bound_to_quotes(
    client: httpx.AsyncClient,
    admin: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    farm: UUID,
    season: str,
    replaced: str,
    current: str,
    no_reply: str,
) -> None:
    """Purchase checks that name a recorded quote instead of restating it."""
    r = await client.post(
        "/api/v1/consents",
        headers=owner,
        json=dict(
            farm_id=str(farm),
            purpose="margin_analysis",
            fields=["crop", "expenses"],
            version=1,
            expires_at=(datetime.now(UTC) + timedelta(hours=1)).isoformat(),
        ),
    )
    assert r.status_code == 201, r.text
    consent = str(r.json()["id"])

    async def check(quote_id: str, hdr: dict[str, str] = owner, **facts: Any) -> httpx.Response:
        return await client.post(
            "/api/v1/purchase-checks",
            headers=hdr | {"Idempotency-Key": str(uuid4())},
            json=dict(season_id=season, consent_id=consent, quote_id=quote_id, facts=facts),
        )

    old = await check(replaced)
    assert old.status_code == 201, old.text
    out = old.json()["outcome"]
    assert f"quote:SUPERSEDED_BY:{current}" in out["decision"]["reasons"]
    assert out["decision"]["approvable"] is False and out["evidence"]["quote_id"] == replaced

    now = await check(current, available_cash_paise=55_000)
    assert now.status_code == 201, now.text
    out = now.json()["outcome"]
    assert out["evidence"]["quote_id"] == current and len(out["evidence"]["quote_sha256"]) == 64
    assert not any(x.startswith("quote:") for x in out["decision"]["reasons"])
    assert out["evidence"]["farmer_reported"] == ["recorded_quote", "available_cash_paise"]
    # Rs 530 at the counter plus Rs 40 bus fare is Rs 570 paid out: more than the Rs 550 in hand.
    assert out["budget"]["cash_status"] == "SHORTFALL", out["budget"]
    assert now.json()["expires_at"] <= out["evidence"]["quote_valid_until"]

    twice = await check(current, pack_count=3)
    assert twice.json()["error"]["code"] == "QUOTE_FACTS_CONFLICT", twice.text
    silent = await check(no_reply)
    assert silent.json()["error"]["code"] == "QUOTE_NOT_PRICED", silent.text
    assert (await check(str(uuid4()))).status_code == 404
    assert (await check(current, outsider)).status_code == 404
    await exercise_purchase_previews(
        client, admin, owner, outsider, farm, season, consent, current, old.json()["check_id"]
    )
