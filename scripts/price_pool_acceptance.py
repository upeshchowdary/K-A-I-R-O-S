"""Synthetic F03 price pool scenario: opt-in quote sharing judging a counter price.

Six SYNTHETIC farmers in the drill tenant record cash quotes for the SYNTHETIC `syn-drill-urea`
45 kg bag; most shops charge the same fixed price, one a little more. Only people who opted in
before recording count, one person counts once however many farms they own, and revoking the
opt-in drops them. Names, shops and prices are invented.
"""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Engine, text

from farmmargin.core.clock import local_india_date

Headers = Callable[[str, UUID], dict[str, str]]


async def exercise_price_pool(
    client: httpx.AsyncClient,
    admin: Engine,
    headers: Headers,
    issuer: str,
    tenant: UUID,
    owner: dict[str, str],
    owner_farm: UUID,
    season: str,
) -> None:
    people = [(f"syn-pool-{i}", uuid4()) for i in range(7)]
    farms: dict[str, list[UUID]] = {s: [uuid4()] for s, _ in people}
    farms["syn-pool-0"].append(uuid4())  # one farmer, two farms: still one contributor
    with admin.begin() as c:
        for subject, mid in people:
            uid = c.scalar(
                text("INSERT INTO fm.users(issuer,subject) VALUES (:i,:s) RETURNING id"),
                dict(i=issuer, s=subject),
            )
            c.execute(
                text("""INSERT INTO fm.memberships(tenant_id,id,user_id,role)
                VALUES (:t,:m,:u,'farmer')"""),
                dict(t=tenant, m=mid, u=uid),
            )
            for f in farms[subject]:
                c.execute(
                    text("INSERT INTO fm.farms(id,tenant_id,name) VALUES (:f,:t,'syn pool')"),
                    dict(f=f, t=tenant),
                )
                c.execute(
                    text("""INSERT INTO fm.farm_owners(tenant_id,farm_id,membership_id)
                    VALUES (:t,:f,:m)"""),
                    dict(t=tenant, f=f, m=mid),
                )
    expires = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    today = local_india_date(datetime.now(UTC)).isoformat()

    async def consent(hdr: dict[str, str], farm: UUID, purpose: str, fields: list[str]) -> Any:
        return await client.post(
            "/api/v1/consents",
            headers=hdr,
            json=dict(
                farm_id=str(farm), purpose=purpose, fields=fields, version=1, expires_at=expires
            ),
        )

    async def granted(hdr: dict[str, str], farm: UUID, purpose: str, fields: list[str]) -> str:
        r = await consent(hdr, farm, purpose, fields)
        assert r.status_code == 201, r.text
        return str(r.json()["id"])

    async def record(hdr: dict[str, str], farm: UUID, cid: str, shop: str, price: int) -> None:
        q = dict(
            supplier_name=shop,
            product=dict(source="BARCODE_SCAN", gtin="8900000000029"),
            status="RESPONDED",
            received_on=today,
            valid_through=today,
            pack=dict(value="45", unit="kg"),
            pack_count=1,
            price_per_pack_paise=price,
            tax_included=True,
            fulfilment="PICKUP",
            delivery_paise=3_000,  # bus fare: transport, not part of the counter price
            other_fees_paise=0,
            discount_paise=0,
            payment="CASH",
        )
        r = await client.post(
            "/api/v1/quotes",
            headers=hdr | {"Idempotency-Key": str(uuid4())},
            json=dict(farm_id=str(farm), consent_id=cid, quote=q),
        )
        assert r.status_code == 201, r.text

    hdr0 = headers(*people[0])
    bad = await consent(hdr0, farms["syn-pool-0"][0], "price_benchmark", ["expenses"])
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "INVALID_SCOPE"
    bad = await consent(hdr0, farms["syn-pool-0"][0], "margin_analysis", ["prices"])
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "INVALID_SCOPE"

    records_consent = await granted(owner, owner_farm, "farm_records", ["crop"])
    shared: dict[str, str] = {}
    for n, (subject, mid) in enumerate(people):
        hdr = headers(subject, mid)
        for k, farm in enumerate(farms[subject]):
            margin = await granted(hdr, farm, "margin_analysis", ["expenses"])
            if subject == "syn-pool-5":  # recorded first, opted in later: not retroactive
                await record(hdr, farm, margin, "Syn Late Shop", 20_000)
                await granted(hdr, farm, "price_benchmark", ["prices"])
                continue
            if subject != "syn-pool-6":  # syn-pool-6 never opts in
                shared[subject] = await granted(hdr, farm, "price_benchmark", ["prices"])
            shops = [f"Syn Shop {n}{k}a", f"Syn Shop {n}{k}b"][: 1 if k else 2]
            for shop in shops:
                dearer = subject == "syn-pool-4" and shop.endswith("b")
                await record(hdr, farm, margin, shop, 27_000 if dearer else 26_650)

    async def check(**facts: Any) -> dict[str, Any]:
        doc = dict(
            product=dict(source="BARCODE_SCAN", gtin="8900000000029"),
            pack=dict(value="45", unit="kg"),
            pack_count=2,
        )
        r = await client.post(
            "/api/v1/purchase-checks",
            headers=owner | {"Idempotency-Key": str(uuid4())},
            json=dict(season_id=season, consent_id=records_consent, facts=doc | facts),
        )
        assert r.status_code == 201, r.text
        assert not any(str(f) in r.text for fs in farms.values() for f in fs)  # no farm ids
        out: dict[str, Any] = r.json()["outcome"]
        return out

    fair = await check(quoted_total_paise=53_300, payment="CASH")  # Rs 266.50 a bag
    price = fair["price"]
    assert price["status"] == "WITHIN_RANGE", price
    assert (price["sample_size"], price["contributors"]) == (11, 5), price
    assert price["reasons"] == ["MEAN_ABSOLUTE_DEVIATION_USED"] and price["cohort_sha256"]
    over = await check(quoted_total_paise=60_000, payment="CASH")  # Rs 300 a bag
    assert over["price"]["status"] == "HIGH_PRICE_ALERT"
    assert "PRICE_ALERT" in over["decision"]["results"]
    credit = await check(quoted_total_paise=60_000, payment="CREDIT", credit_days=30)
    assert credit["price"]["status"] == "INSUFFICIENT_EVIDENCE"
    assert credit["price"]["sample_size"] == 0  # no credit quotes: not compared with cash
    vague = await check(quoted_total_paise=53_300)
    assert vague["price"] is None and "price:PAYMENT_TERMS_NOT_STATED" in vague["not_assessed"]

    revoke = await client.post(
        f"/api/v1/consents/{shared['syn-pool-1']}/revoke", headers=headers(*people[1])
    )
    assert revoke.status_code == 200, revoke.text
    after = (await check(quoted_total_paise=53_300, payment="CASH"))["price"]
    assert after["status"] == "INSUFFICIENT_EVIDENCE" and after["contributors"] == 4, after
    assert after["median"] is None  # below the privacy floor nothing about the cohort is shown
