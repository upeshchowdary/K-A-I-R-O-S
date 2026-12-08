"""Synthetic F11 scenario: a reviewed scheme rule, farmer screening, withdrawal and revocation.

The scheme `syn-drill-toy`, its clause, source hash and thresholds are invented; it is not a real
government scheme. Only the official-domain allowlist for links is real.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

SCHEME = "syn-drill-toy"


def _rule_doc(now: datetime) -> dict[str, Any]:
    fact = dict(provenance="FARMER_CONFIRMED", source_ref="reviewer-truth-table")
    seen = (now - timedelta(days=1)).isoformat()
    return dict(
        scheme_id=SCHEME,
        version="v1",
        titles={"en": "Synthetic drill scheme", "te": "కృత్రిమ డ్రిల్ పథకం"},
        geography=["IN-AP"],
        effective_from="2025-01-01",
        status="DRAFT",
        sources=[
            dict(
                url="https://www.myscheme.gov.in/schemes/synthetic-drill",
                authority="Synthetic drill authority",
                document_sha256="d" * 64,
                section="2.1",
                language="en",
                clause_text="Synthetic clause: small landholders in the state, not institutions.",
            )
        ],
        rule=dict(
            op="AND",
            args=[
                dict(op="EQ", fact="state_code", value="IN-AP"),
                dict(op="LTE", fact="cultivable_land_area", value=dict(value="5", unit="acre")),
                dict(
                    op="NOT",
                    arg=dict(op="EQ", fact="is_institutional_landholder", value=True),
                ),
            ],
        ),
        application_url="https://www.myscheme.gov.in/schemes/synthetic-drill",
        boundary_tests=[
            dict(
                facts=[
                    dict(name="state_code", value="IN-AP", observed_at=seen, **fact),
                    dict(
                        name="cultivable_land_area",
                        value="500",
                        unit="cent",  # 500 cents = 5 acres: the cutoff itself is eligible
                        observed_at=seen,
                        **fact,
                    ),
                    dict(name="is_institutional_landholder", value=False, observed_at=seen, **fact),
                ],
                as_of=now.isoformat(),
                expect="TRUE",
            )
        ],
    )


async def exercise_schemes(
    client: httpx.AsyncClient,
    admin: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    operator: dict[str, str],
    reviewer: dict[str, str],
    farm: UUID,
) -> None:
    now = datetime.now(UTC)

    async def post(path: str, hdr: dict[str, str], body: Any, key: UUID | None = None) -> Any:
        return await client.post(
            path, headers=hdr | {"Idempotency-Key": str(key or uuid4())}, json=body
        )

    async def listed(**params: str) -> list[str]:
        r = await client.get("/api/v1/schemes", headers=owner, params=params)
        assert r.status_code == 200, r.text
        return [s["scheme_id"] for s in r.json()]

    draft = await post(
        "/api/v1/admin/scheme-rules/revisions",
        operator,
        dict(expected_revision=0, document=_rule_doc(now)),
    )
    assert draft.status_code == 201, draft.text
    assert SCHEME not in await listed()  # a draft is never live
    review = dict(ref_key=f"{SCHEME}|v1", revision=1, action="PUBLISH")
    until = (now + timedelta(days=180)).isoformat()
    assert (
        await post("/api/v1/admin/scheme-rules/reviews", operator, review)
    ).status_code == 403  # operators draft, reviewers publish
    published = await post(
        "/api/v1/admin/scheme-rules/reviews", reviewer, review | dict(review_valid_until=until)
    )
    assert published.status_code == 201, published.text

    r = await client.get(
        "/api/v1/schemes", headers=owner, params=dict(state="IN-AP", language="te")
    )
    (mine,) = [s for s in r.json() if s["scheme_id"] == SCHEME]
    assert mine["title"] == "కృత్రిమ డ్రిల్ పథకం" and mine["review_current"] is True
    assert SCHEME not in await listed(state="IN-TG")

    def consent(purpose: str, fields: list[str]) -> Any:
        return client.post(
            "/api/v1/consents",
            headers=owner,
            json=dict(
                farm_id=str(farm),
                purpose=purpose,
                fields=fields,
                version=1,
                expires_at=(now + timedelta(hours=1)).isoformat(),
            ),
        )

    wrong = await consent("scheme_eligibility", ["expenses"])
    assert wrong.status_code == 422 and wrong.json()["error"]["code"] == "INVALID_SCOPE"
    granted = await consent("scheme_eligibility", ["eligibility_facts"])
    assert granted.status_code == 201, granted.text
    cid = str(granted.json()["id"])
    path = f"/api/v1/schemes/{SCHEME}/eligibility-checks"
    facts = [
        dict(name="state_code", value="IN-AP"),
        dict(name="cultivable_land_area", value="4.5", unit="acre"),
        dict(name="is_institutional_landholder", value=False),
        dict(name="district_code", value="SYN-D1"),  # not read by the rule: not kept
    ]
    body = dict(farm_id=str(farm), consent_id=cid, language="te", facts=facts)

    key = uuid4()
    first = await post(path, owner, body, key)
    assert first.status_code == 201, first.text
    rec = first.json()["record"]
    assert rec["eligibility"]["outcome"] == "LIKELY_ELIGIBLE_BY_RULES", rec
    assert {f["name"] for f in rec["facts_used"]} == {
        "state_code",
        "cultivable_land_area",
        "is_institutional_landholder",
    }
    assert {f["provenance"] for f in rec["facts_used"]} == {"FARMER_CONFIRMED"}
    assert rec["eligibility"]["application_url"].startswith("https://www.myscheme.gov.in/")
    assert (await post(path, owner, body, key)).json() == first.json()
    assert (await post(path, owner, body | dict(language="en"), key)).status_code == 409
    gap = await post(path, owner, body | dict(facts=facts[:2]))
    assert gap.json()["record"]["eligibility"]["ask_for"] == ["is_institutional_landholder"]
    nostate = await post(path, owner, body | dict(facts=facts[1:3]))
    assert nostate.json()["record"]["eligibility"]["reason"] == "STATE_NEEDED"
    for bad in (
        [dict(name="is_landholder", value=True, provenance="VERIFIED")],  # cannot self-verify
        [dict(name="farmer_age_years", value=40.5)],  # floats are refused
    ):
        assert (await post(path, owner, body | dict(facts=bad))).status_code == 422
    for fs, code in (
        ([dict(name="aadhaar_number", value="0000")], "INVALID_FACT"),  # not whitelisted
        ([dict(name="cultivable_land_area", value="2", unit="bigha")], "INVALID_FACT"),
    ):
        r = await post(path, owner, body | dict(facts=fs))
        assert r.status_code == 422 and r.json()["error"]["code"] == code, r.text
    unknown = await post("/api/v1/schemes/syn-no-such/eligibility-checks", owner, body)
    assert unknown.status_code == 404 and unknown.json()["error"]["code"] == "UNKNOWN_SCHEME"
    assert (await post(path, outsider, body)).status_code == 404  # not their farm
    assert (await post(path, operator, body)).status_code == 403
    check = f"/api/v1/eligibility-checks/{rec['check_id']}"
    assert (await client.get(check, headers=outsider)).status_code == 404

    withdrawn = await post(
        "/api/v1/admin/scheme-rules/reviews",
        reviewer,
        dict(ref_key=f"{SCHEME}|v1", revision=2, action="WITHDRAW"),
    )
    assert withdrawn.status_code == 201, withdrawn.text
    again = await client.get(check, headers=owner)
    assert again.status_code == 200 and again.json()["rule_still_current"] is False
    after = await post(path, owner, body)
    assert after.json()["record"]["eligibility"]["reason"] == "RULE_VERSION_WITHDRAWN"
    assert after.json()["record"]["eligibility"]["application_url"] is None
    assert SCHEME not in await listed(state="IN-AP")

    assert (await client.post(f"/api/v1/consents/{cid}/revoke", headers=owner)).status_code == 200
    gone = await post(path, owner, body)
    assert gone.status_code == 403 and gone.json()["error"]["code"] == "CONSENT_REQUIRED"

    for statement in (
        "UPDATE fm.eligibility_checks SET scheme_id='x' WHERE farm_id=:f",
        "DELETE FROM fm.eligibility_checks WHERE farm_id=:f",
        "TRUNCATE fm.eligibility_checks",
    ):
        try:
            with admin.begin() as t:
                t.execute(text(statement), dict(f=farm))
        except DBAPIError:
            continue
        raise AssertionError(f"accepted a forbidden write: {statement[:40]}")
    with admin.connect() as c:
        stored = c.scalar(
            text("SELECT document::text FROM fm.eligibility_checks WHERE id=:i"),
            dict(i=UUID(rec["check_id"])),
        )
    assert stored and "SYN-D1" not in stored  # the unused district never reached storage
