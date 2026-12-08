"""Synthetic F03 need-input scenario (input plan four-eyes, stock count, need-aware checks).

Runs after the purchase-check drill on the same farm, season and SYNTHETIC product
`syn-drill-urea` (45 kg bag). Nothing here is a real product, plan or farm.
"""

import json
from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

UREA = dict(
    product=dict(source="BARCODE_SCAN", gtin="8900000000029"),
    pack=dict(value="45", unit="kg"),
    pack_count=1,
)


async def exercise_input_plans(
    client: httpx.AsyncClient,
    admin: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    operator: dict[str, str],
    reviewer: dict[str, str],
    owner_as_reviewer: dict[str, str],
    farm: UUID,
    season: str,
    records: str,
) -> None:
    base = f"/api/v1/seasons/{season}/input-plan"

    async def send(
        path: str, hdr: dict[str, str], body: dict[str, Any], key: UUID | None = None
    ) -> httpx.Response:
        return await client.post(
            path, headers=hdr | {"Idempotency-Key": str(key or uuid4())}, json=body
        )

    async def check() -> dict[str, Any]:
        r = await send(
            "/api/v1/purchase-checks", owner, dict(season_id=season, consent_id=records, facts=UREA)
        )
        assert r.status_code == 201, r.text
        return dict(r.json())

    def need(body: dict[str, Any]) -> dict[str, Any]:
        return dict(body["outcome"]["need"])

    assert need(await check())["reasons"] == [f"NO_APPROVED_PLAN:{season}"]

    plan = dict(lines=[dict(product_id="syn-drill-urea", quantity=dict(value="90", unit="kg"))])
    proposal = dict(consent_id=records, expected_revision=0, plan=plan)
    key = uuid4()
    first = await send(f"{base}/proposals", owner, proposal, key)
    assert first.status_code == 201 and first.json()["revision"] == 1, first.text
    assert str(first.json()["document"]["crop_id"]) and first.json()["document"]["area_ha"]
    assert (await send(f"{base}/proposals", owner, proposal, key)).status_code == 200
    stale = await send(f"{base}/proposals", owner, proposal)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "STALE_PLAN"
    assert (await send(f"{base}/proposals", outsider, proposal)).status_code == 404
    assert (await send(f"{base}/proposals", operator, proposal)).status_code == 403
    assert (await send(f"{base}/proposals", reviewer, proposal)).status_code == 403

    pending = await client.get("/api/v1/input-plans/pending", headers=reviewer)
    assert [p["revision"] for p in pending.json() if p["season_id"] == season] == [1]
    assert (await client.get("/api/v1/input-plans/pending", headers=operator)).status_code == 403
    # The farmer holding a reviewer role too is still the same person.
    mine = await send(f"{base}/reviews", owner_as_reviewer, dict(revision=1, decision="APPROVE"))
    assert mine.status_code == 403 and mine.json()["error"]["code"] == "SELF_REVIEW", mine.text
    no_reason = await send(f"{base}/reviews", reviewer, dict(revision=1, decision="REJECT"))
    assert no_reason.status_code == 422
    approved = await send(f"{base}/reviews", reviewer, dict(revision=1, decision="APPROVE"))
    assert approved.status_code == 201 and approved.json()["revision"] == 2, approved.text
    assert approved.json()["document"] == first.json()["document"]  # copied, not edited
    again = await send(f"{base}/reviews", reviewer, dict(revision=1, decision="APPROVE"))
    assert again.status_code == 409 and again.json()["error"]["code"] == "STALE_PLAN"
    read = await client.get(base, headers=owner)
    assert read.status_code == 200 and read.json()["live"]["revision"] == 2, read.text
    assert (await client.get(base, headers=reviewer)).status_code == 200
    assert (await client.get(base, headers=outsider)).status_code == 404

    assert need(await check())["reasons"] == ["INVENTORY_NOT_RECORDED"]
    counts = f"/api/v1/farms/{farm}/stock-counts"
    stated = dict(
        product_id="syn-drill-urea",
        on_hand=dict(value="45", unit="kg"),
        on_order=dict(value="0", unit="kg"),
        applied=[dict(season_id=season, quantity=dict(value="0", unit="kg"))],
    )
    count_body = dict(consent_id=records, count=stated)
    key = uuid4()
    counted = await send(counts, owner, count_body, key)
    assert counted.status_code == 201, counted.text
    assert (await send(counts, owner, count_body, key)).json() == counted.json()
    assert (await send(counts, outsider, count_body)).status_code == 404
    litres = dict(count_body, count=stated | {"on_hand": dict(value="45", unit="L")})
    bad_unit = await send(counts, owner, litres)
    assert bad_unit.status_code == 422 and bad_unit.json()["error"]["code"] == "UNIT_MISMATCH"

    ok = await check()  # 90 planned, 45 in the shed: one 45 kg bag is within need
    assert need(ok)["flag"] == "WITHIN_NEED", ok
    assert ok["outcome"]["decision"]["primary"] == "PASS_CHECKS"
    assert ok["outcome"]["evidence"]["plan_revisions"] == [f"{season}@2"]
    # A second check before a recount: the first bag may already be bought.
    assert need(await check())["reasons"] == [f"RECOUNT_AFTER_CHECK:{ok['check_id']}"]

    raised = dict(proposal, expected_revision=2)
    raised["plan"] = dict(
        lines=[dict(product_id="syn-drill-urea", quantity=dict(value="900", unit="kg"))]
    )
    assert (await send(f"{base}/proposals", owner, raised)).status_code == 201
    live = (await client.get(base, headers=owner)).json()
    assert live["live"]["revision"] == 2 and live["revisions"][0]["action"] == "PROPOSE"

    revoked = await client.post(f"/api/v1/consents/{records}/revoke", headers=owner)
    assert revoked.status_code == 200, revoked.text
    assert (await client.get(base, headers=reviewer)).status_code == 404  # no longer shared
    still = await client.get("/api/v1/input-plans/pending", headers=reviewer)
    assert all(p["season_id"] != season for p in still.json())
    late = await send(f"{base}/reviews", reviewer, dict(revision=3, decision="APPROVE"))
    assert late.status_code == 404, late.text

    with admin.connect() as c:
        row = c.execute(
            text("""SELECT tenant_id,document,document_sha256,consent_id FROM
            fm.input_plan_revisions WHERE season_id=:s AND revision=3"""),
            {"s": season},
        ).one()
        self_rev = c.scalar(
            text("""SELECT m.id FROM fm.memberships m JOIN fm.memberships o ON o.user_id=m.user_id
            JOIN fm.farm_owners f ON f.membership_id=o.id
            WHERE f.farm_id=:f AND m.role='agronomist_reviewer'"""),
            {"f": farm},
        )
    forged = """INSERT INTO fm.input_plan_revisions(tenant_id,id,farm_id,season_id,revision,
        action,reviews_revision,document,document_sha256,consent_id,request_sha256,
        idempotency_key,actor_membership_id,recorded_at) VALUES (:t,:id,:f,:s,4,'APPROVE',3,
        CAST(:doc AS jsonb),:sha,:c,:sha,:k,:a,now())"""
    for statement, params in (
        (
            forged,
            dict(
                t=row.tenant_id,
                id=uuid4(),
                f=farm,
                s=season,
                doc=json.dumps(row.document),
                sha=row.document_sha256,
                c=row.consent_id,
                k=str(uuid4()),
                a=self_rev,
            ),
        ),
        ("UPDATE fm.input_plan_revisions SET reason='x' WHERE season_id=:s", dict(s=season)),
        ("DELETE FROM fm.stock_counts WHERE farm_id=:f", dict(f=farm)),
    ):
        try:
            with admin.begin() as t:
                t.execute(text(statement), params)
        except DBAPIError:
            continue
        raise AssertionError(f"accepted a forbidden write: {statement[:40]}")
