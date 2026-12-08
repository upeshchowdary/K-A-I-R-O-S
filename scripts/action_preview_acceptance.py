"""Synthetic F10 purchase-preview scenario on the drill farm (SYNTHETIC shop, product and prices).

Runs inside the quote drill after the quote-bound checks: the plan (90 kg of `syn-drill-urea`) is
approved, the shop's current quote is 2 x 45 kg at Rs 265 plus Rs 40 own bus fare.
"""

from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError


async def exercise_purchase_previews(
    client: httpx.AsyncClient,
    admin: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    farm: UUID,
    season: str,
    consent: str,
    current: str,
    blocked_check: str,
) -> None:
    async def post(
        path: str, body: dict[str, Any], hdr: dict[str, str] = owner, key: Any = None
    ) -> httpx.Response:
        return await client.post(
            path, headers=hdr | {"Idempotency-Key": str(key or uuid4())}, json=body
        )

    async def recount() -> None:
        r = await post(
            f"/api/v1/farms/{farm}/stock-counts",
            dict(
                consent_id=consent,
                count=dict(
                    product_id="syn-drill-urea",
                    on_hand=dict(value="0", unit="kg"),
                    on_order=dict(value="0", unit="kg"),
                    applied=[dict(season_id=season, quantity=dict(value="0", unit="kg"))],
                ),
            ),
        )
        assert r.status_code == 201, r.text

    async def check(**body: Any) -> dict[str, Any]:
        r = await post("/api/v1/purchase-checks", dict(season_id=season, consent_id=consent) | body)
        assert r.status_code == 201, r.text
        return dict(r.json())

    async def preview(
        check_id: str, hdr: dict[str, str] = owner, key: Any = None
    ) -> httpx.Response:
        return await post("/api/v1/actions/previews", dict(purchase_check_id=check_id), hdr, key)

    await recount()  # empty shed: the whole 90 kg plan is still to buy
    ok = await check(quote_id=current, facts={})
    assert ok["outcome"]["decision"]["approvable"] is True, ok["outcome"]["decision"]
    key = uuid4()
    first = await preview(ok["check_id"], key=key)
    assert first.status_code == 201, first.text
    act = first.json()
    p = act["preview"]
    assert act["state"] == "PREVIEWED" and act["history"] == [] and len(act["preview_sha256"]) == 64
    assert p["supplier"]["name"] == "Syn Agro Kendra" and p["supplier"]["verified"] is False
    assert p["line"]["product_id"] == "syn-drill-urea" and p["line"]["pack_count"] == 2
    charges = p["charges"]
    assert charges["counter_total_paise"] == 53_000 and charges["transport_paise"] == 4_000
    assert charges["paid_out_total_paise"] == 57_000 and charges["payment_terms"] == "CASH"
    assert p["execution"] == "IN_PERSON_ONLY" and p["submittable"] is False
    assert p["data_shared"] == [] and p["expires_at"] == ok["expires_at"]
    assert p["evidence"]["quote_id"] == current
    assert p["check_reasons"] == ok["outcome"]["decision"]["reasons"]

    assert (await preview(ok["check_id"], key=key)).json() == act  # retry replays
    other = await preview(blocked_check, key=key)
    assert other.status_code == 409 and other.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    again = await preview(ok["check_id"])  # double tap: the same preview, not a second one
    assert again.status_code == 200 and again.json()["action_id"] == act["action_id"]
    path = f"/api/v1/actions/{act['action_id']}"
    assert (await client.get(path, headers=owner)).json() == act
    assert (await client.get(path, headers=outsider)).status_code == 404
    assert (await preview(ok["check_id"], outsider)).status_code == 404
    assert (await client.post(f"{path}/cancel", headers=outsider)).status_code == 404

    blocked = await preview(blocked_check)  # superseded quote: INSUFFICIENT_EVIDENCE
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "CHECK_NOT_APPROVABLE"

    await recount()  # the farmer recounts, checks again, then checks a loose bag too
    ok2 = await check(quote_id=current, facts={})
    assert ok2["outcome"]["decision"]["approvable"] is True, ok2["outcome"]["decision"]
    # Previewing and cancelling wrote nothing to the farm log.
    assert ok2["outcome"]["evidence"]["twin_revision"] == ok["outcome"]["evidence"]["twin_revision"]
    loose = await check(
        facts=dict(
            product=dict(source="BARCODE_SCAN", gtin="8900000000029"),
            pack=dict(value="45", unit="kg"),
            pack_count=1,
        )
    )
    unbound = await preview(loose["check_id"])
    assert unbound.status_code == 422 and unbound.json()["error"]["code"] == "QUOTE_REQUIRED"
    stale = await preview(ok2["check_id"])  # the bag checked since may already be bought
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "CHECK_STALE", stale.text
    assert f"need:RECOUNT_AFTER_CHECK:{loose['check_id']}" in stale.json()["error"]["message"]

    cancelled = await client.post(f"{path}/cancel", headers=owner)
    assert cancelled.status_code == 200 and cancelled.json()["state"] == "CANCELLED"
    assert [e["state"] for e in cancelled.json()["history"]] == ["CANCELLED"]
    assert (await client.post(f"{path}/cancel", headers=owner)).json() == cancelled.json()
    assert (await client.get(path, headers=owner)).json()["state"] == "CANCELLED"
    assert (await preview(ok["check_id"])).json()["state"] == "CANCELLED"  # not revived

    with admin.connect() as c:
        row = c.execute(
            text("SELECT tenant_id, actor_membership_id FROM fm.actions WHERE id=:a"),
            dict(a=act["action_id"]),
        ).one()
    forged_id = str(uuid4())
    for statement in (
        "UPDATE fm.actions SET expires_at=expires_at+interval '1 day' WHERE id=:a",
        "DELETE FROM fm.action_events WHERE action_id=:a",
        "TRUNCATE fm.actions CASCADE",
        # A second state change after the terminal one.
        """INSERT INTO fm.action_events(tenant_id,action_id,farm_id,seq,state,at,
        actor_membership_id) VALUES (:t,:a,:f,2,'CANCELLED',now(),:m)""",
        # A preview forged from a check that was not approvable.
        """INSERT INTO fm.actions(tenant_id,id,farm_id,action_type,source_check_id,preview,
        preview_sha256,request_sha256,idempotency_key,actor_membership_id,created_at,expires_at)
        SELECT a.tenant_id,CAST(:n AS uuid),a.farm_id,a.action_type,c.id,
        jsonb_set(jsonb_set(a.preview,'{action_id}',to_jsonb(CAST(:n AS text))),
            '{evidence,purchase_check_id}',to_jsonb(c.id::text)),
        a.preview_sha256,a.request_sha256,'forged',a.actor_membership_id,a.created_at,c.expires_at
        FROM fm.actions a, fm.purchase_checks c WHERE a.id=:a AND c.id=:b""",
    ):
        try:
            with admin.begin() as t:
                t.execute(
                    text(statement),
                    dict(
                        a=act["action_id"], f=farm, t=row[0], m=row[1], n=forged_id, b=blocked_check
                    ),
                )
        except DBAPIError:
            continue
        raise AssertionError(f"accepted a forbidden write: {statement[:60]}")
