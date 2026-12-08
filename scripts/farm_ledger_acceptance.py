"""Synthetic farm-ledger scenario used inside the isolated identity and PostgreSQL drill (P04 e2e)."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError


async def exercise_farm_ledger(
    client: httpx.AsyncClient,
    admin: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    farm: UUID,
) -> tuple[str, str]:
    """Returns (active season id, still-active farm_records consent id)."""

    async def consent(fields: list[str], purpose: str = "margin_analysis") -> str:
        r = await client.post(
            "/api/v1/consents",
            headers=owner,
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

    full = await consent(["area", "crop", "expenses", "sales"])
    records = await consent(["area", "crop"], "farm_records")
    path = f"/api/v1/farms/{farm}/events"
    field, season = str(uuid4()), str(uuid4())

    async def post(
        kind: str,
        payload: dict[str, Any],
        *,
        key: UUID | None = None,
        cid: str = full,
        hdr: dict[str, str] = owner,
        revision: int | None = None,
        on: str = "2025-07-01",
    ) -> httpx.Response:
        body: dict[str, Any] = dict(
            consent_id=cid, kind=kind, effective_at=f"{on}T06:00:00+00:00", payload=payload
        )
        if revision is not None:
            body["expected_revision"] = revision
        return await client.post(
            path, headers=hdr | {"Idempotency-Key": str(key or uuid4())}, json=body
        )

    def money(category: str, paise: int, on: str, **extra: Any) -> dict[str, Any]:
        return dict(
            season_id=season, amount_paise=paise, category=category, occurred_on=on, **extra
        )

    geometry = dict(field_id=field, manual_area="2", manual_unit="acre")
    assert (await post("FIELD_GEOMETRY_VERSIONED", geometry, hdr=outsider)).status_code == 404
    r = await post("FIELD_GEOMETRY_VERSIONED", geometry, cid=records, revision=0)
    assert r.status_code == 201 and r.json()["sequence"] == 1, r.text
    started = dict(
        season_id=season,
        field_id=field,
        crop_id="paddy-common",
        region_id="IN-AP",
        season="KHARIF",
        sowing_date="2025-07-01",
        geometry_version=1,
        planned_budget_paise=5_000_000,
    )
    bad_id = await post("SEASON_STARTED", started | {"season_id": "s1"}, revision=1)
    assert bad_id.status_code == 422 and bad_id.json()["error"]["code"] == "INVALID_SEASON_ID"
    assert (await post("SEASON_STARTED", started, revision=0)).status_code == 409  # stale
    assert (await post("SEASON_STARTED", started, revision=1)).status_code == 201

    # Money needs the margin consent; a records-only consent cannot post expenses.
    inputs = money("INPUTS", 3_000_000, "2025-07-10")
    denied = await post("EXPENSE_POSTED", inputs, cid=records, on="2025-07-10")
    assert denied.status_code == 403
    key = uuid4()
    first = await post("EXPENSE_POSTED", inputs, key=key, on="2025-07-10")
    assert first.status_code == 201, first.text
    again = await post("EXPENSE_POSTED", inputs, key=key, on="2025-07-10")
    assert again.status_code == 200 and again.json()["event_id"] == first.json()["event_id"]
    changed = await post(
        "EXPENSE_POSTED", inputs | {"amount_paise": 3_000_001}, key=key, on="2025-07-10"
    )
    assert changed.status_code == 409 and changed.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    cost_id = first.json()["event_id"]
    refund = await post(
        "EXPENSE_POSTED", money("INPUTS", 500_000, "2025-07-12", refund_of=cost_id), on="2025-07-12"
    )
    assert refund.status_code == 201, refund.text
    sale = money(
        "CROP_SALE",
        8_000_000,
        "2025-11-20",
        deductions=[{"category": "MARKET_FEES", "amount_paise": 200_000}],
    )
    assert (await post("SALE_POSTED", sale, on="2025-11-20")).status_code == 201
    pending = money("MACHINERY", 400_000, "2025-08-01", settlement="PENDING")
    owed = await post("EXPENSE_POSTED", pending, on="2025-08-01")
    assert owed.status_code == 201 and owed.json()["possible_duplicate_of"] is None
    # Double tap with a fresh key: accepted, flagged, then undone by the farmer.
    dup = await post("EXPENSE_POSTED", inputs, on="2025-07-10")
    assert dup.status_code == 201 and dup.json()["possible_duplicate_of"] == cost_id, dup.text
    undo = await post("EVENT_CORRECTED", {"target_event_id": dup.json()["event_id"]})
    assert undo.status_code == 201
    # Credit bill paid off after harvest: payable becomes cash on the payment day.
    payoff = money("MACHINERY", 400_000, "2025-11-25", settles=owed.json()["event_id"])
    assert (await post("EXPENSE_POSTED", payoff, on="2025-11-25")).status_code == 201
    over = money("MACHINERY", 1, "2025-11-26", settles=owed.json()["event_id"])
    assert (await post("EXPENSE_POSTED", over, on="2025-11-26")).status_code == 422
    skewed = await post("EXPENSE_POSTED", inputs, on="2025-07-11")
    assert skewed.status_code == 422 and skewed.json()["error"]["code"] == "DATE_MISMATCH"
    future = (datetime.now(UTC) + timedelta(days=2)).date().isoformat()
    assert (await post("EXPENSE_POSTED", inputs, on=future)).status_code == 422
    assert (
        await post("EXPENSE_POSTED", money("INPUTS", -1, "2025-07-10"), on="2025-07-10")
    ).status_code == 422

    async def read(what: str, cid: str = full, hdr: dict[str, str] = owner) -> httpx.Response:
        return await client.get(
            f"/api/v1/seasons/{season}/{what}", headers=hdr, params={"consent_id": cid}
        )

    flow = await read("cashflow")
    assert flow.status_code == 200, flow.text
    cf = flow.json()
    operating = 8_000_000 - 200_000 - 3_000_000 + 500_000 - 400_000
    assert cf["operating_net"]["amount_paise"] == operating
    days = ["2025-07-10", "2025-07-12", "2025-11-20", "2025-11-25"]
    assert [d["on"] for d in cf["days"]] == days
    assert cf["payables_pending"]["amount_paise"] == 0
    margin = await read("margin")
    assert margin.status_code == 200 and margin.json()["cash_net"]["amount_paise"] == operating
    assert "NO_VERIFIED_HARVEST" in margin.json()["gaps"]
    assert (await read("cashflow", hdr=outsider)).status_code == 404
    assert (await read("cashflow", cid=records)).status_code == 403
    plan = await read("schedule", cid=records)  # the crop-only consent is enough
    assert plan.status_code == 200, plan.text
    # The repository paddy profile is REVIEWED, not APPROVED: no calendar is invented.
    assert plan.json()["schedule"]["stage_status"] == "UNKNOWN", plan.text
    assert "UNAPPROVED_PROFILE" in plan.json()["schedule"]["unsupported_reason"]
    assert plan.json()["weather_adjusted"] is False and plan.json()["profile_region"] is None
    assert (await read("schedule", hdr=outsider)).status_code == 404

    async def snapshot(cid: str = full, hdr: dict[str, str] = owner, **q: str) -> httpx.Response:
        return await client.get(
            f"/api/v1/farms/{farm}/snapshot", headers=hdr, params={"consent_id": cid} | q
        )

    snap = await snapshot()
    assert snap.status_code == 200, snap.text
    body = snap.json()
    assert body["withheld"] == [] and body["money"]["outstanding_paise"] == {}
    assert body["money"]["totals"]["cost_by_category"]["MACHINERY"] == 400_000
    assert season in body["seasons"] and field in body["fields"]
    # Records-only consent sees land and seasons, never money.
    rec = (await snapshot(cid=records)).json()
    assert rec["money"] is None and rec["withheld"] == ["money"] and season in rec["seasons"]
    early = await snapshot(as_of="2020-01-01T00:00:00+00:00")
    assert early.status_code == 200 and early.json()["revision"] == 0, early.text
    assert early.json()["seasons"] == {}
    ahead = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    assert (await snapshot(as_of=ahead)).json()["error"]["code"] == "FUTURE_AS_OF"
    assert (await snapshot(hdr=outsider)).status_code == 404

    # Reversal is an appended correction; the refund goes, the original cost stays.
    fix = await post("EVENT_CORRECTED", {"target_event_id": refund.json()["event_id"]})
    assert fix.status_code == 201, fix.text
    after = (await read("cashflow")).json()["operating_net"]["amount_paise"]
    assert after == operating - 500_000

    with admin.connect() as c:
        rows = c.execute(
            text("""SELECT sequence,quality,source,actor_membership_id IS NOT NULL
            FROM fm.farm_events WHERE farm_id=:f ORDER BY sequence"""),
            {"f": farm},
        ).all()
        assert [r[0] for r in rows] == list(range(1, 11))
        assert {(r[1], r[2], r[3]) for r in rows} == {("REPORTED", "farmer_api", True)}
        for statement in (
            "UPDATE fm.farm_events SET payload=payload WHERE farm_id=:f",
            "DELETE FROM fm.farm_events WHERE farm_id=:f",
        ):
            try:
                with admin.begin() as t:
                    t.execute(text(statement), {"f": farm})
            except DBAPIError:
                continue
            raise AssertionError("farm_events accepted a destructive edit")

    revoked = await client.post(f"/api/v1/consents/{full}/revoke", headers=owner)
    assert revoked.status_code == 200
    assert (await read("cashflow")).status_code == 403
    assert (await post("EXPENSE_POSTED", inputs, on="2025-07-10")).status_code == 403
    return season, records
