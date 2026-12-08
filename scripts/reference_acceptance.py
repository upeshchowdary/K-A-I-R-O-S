"""Synthetic F03 reference review scenario for the isolated identity and PostgreSQL drill.

The product, GTIN, registration and label here are SYNTHETIC test fixtures, not real entries.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

from farmmargin.core.contracts import canonical_hash


def _pack(v: str) -> dict[str, Any]:
    return dict(
        original_value=v,
        original_unit="kg",
        value=v,
        unit="kg",
        dimension="mass",
        source="observed",
        package_weight=None,
    )


PRODUCT = dict(
    product_id="syn-drill-urea",
    brand="SynFert",
    name="Syn Urea 46",
    category="FERTILIZER",
    gtins=["8900000000029"],
    pack_sizes=[_pack("45")],
    status="DRAFT",
)
LABEL = dict(
    registration_no="CIR-SYN-DRILL",
    label_version="L1",
    regulatory_status="REGISTERED",
    effective_from="2026-01-01",
    status="DRAFT",
    sources=[
        dict(
            url="https://ppqs.gov.in/synthetic-drill-label",
            authority="CIB&RC",
            document_sha256="b" * 64,
            retrieved_at="2026-07-01T00:00:00Z",
        )
    ],
    uses=[dict(crop_id="paddy-common", targets=["stem_borer"])],
)


async def exercise_reference_review(
    client: httpx.AsyncClient,
    admin: Engine,
    operator: dict[str, str],
    reviewer: dict[str, str],
    second_reviewer: dict[str, str],
    farmer: dict[str, str],
    tenant: UUID,
) -> None:
    async def call(
        path: str, body: dict[str, Any], hdr: dict[str, str], key: UUID | None = None
    ) -> httpx.Response:
        return await client.post(
            f"/api/v1/admin/{path}",
            headers=hdr | {"Idempotency-Key": str(key or uuid4())},
            json=body,
        )

    draft = dict(expected_revision=0, document=PRODUCT)
    assert (await call("catalog/revisions", draft, farmer)).status_code == 403
    key = uuid4()
    first = await call("catalog/revisions", draft, operator, key)
    assert first.status_code == 201 and first.json()["revision"] == 1, first.text
    replay = await call("catalog/revisions", draft, operator, key)
    assert replay.status_code == 200 and replay.json()["created"] is False
    other = await call("catalog/revisions", dict(draft, expected_revision=1), operator, key)
    assert other.status_code == 409 and other.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    stale = await call("catalog/revisions", draft, operator)
    assert stale.json()["error"]["code"] == "REVISION_CONFLICT"

    approve = dict(ref_key="syn-drill-urea", revision=1, action="APPROVE")
    assert (await call("catalog/reviews", approve, operator)).status_code == 403  # not a reviewer
    ok = await call("catalog/reviews", approve, reviewer)
    assert ok.status_code == 201 and ok.json()["reviews_revision"] == 1, ok.text

    # A reviewer's own draft needs the other reviewer.
    label = await call("label-rules/revisions", dict(expected_revision=0, document=LABEL), reviewer)
    assert label.status_code == 201, label.text
    ref = label.json()["ref_key"]
    until = (datetime.now(UTC) + timedelta(days=180)).isoformat()
    publish = dict(ref_key=ref, revision=1, action="PUBLISH", review_valid_until=until)
    self_review = await call("label-rules/reviews", publish, reviewer)
    assert self_review.json()["error"]["code"] == "SELF_REVIEW"
    assert (await call("label-rules/reviews", publish, second_reviewer)).status_code == 201

    with admin.connect() as c:
        rows = c.execute(
            text("""SELECT kind,revision,action,document->>'status',document->>'reviewed_by'
            FROM fm.reference_revisions WHERE tenant_id=:t ORDER BY kind,revision"""),
            {"t": tenant},
        ).all()
    assert [tuple(r)[:4] for r in rows] == [
        ("CATALOG_PRODUCT", 1, "DRAFT", "DRAFT"),
        ("CATALOG_PRODUCT", 2, "APPROVE", "APPROVED"),
        ("LABEL_RULE", 1, "DRAFT", "DRAFT"),
        ("LABEL_RULE", 2, "PUBLISH", "PUBLISHED"),
    ]
    assert rows[1][4] is not None and rows[3][4] is not None and rows[1][4] != rows[3][4]

    # The database refuses edits and a self-approval even without the API.
    with admin.connect() as c:
        author = c.scalar(
            text("""SELECT actor_membership_id FROM fm.reference_revisions
            WHERE tenant_id=:t AND kind='LABEL_RULE' AND revision=1"""),
            {"t": tenant},
        )
    redraft = """INSERT INTO fm.reference_revisions(tenant_id,id,kind,ref_key,revision,action,
        reviews_revision,document,document_sha256,request_sha256,idempotency_key,
        actor_membership_id,recorded_at) VALUES (:t,gen_random_uuid(),'LABEL_RULE',:k,:rev,:a,
        :rr,'{}'::jsonb,:sha,repeat('c',64),:i,:m,now())"""
    empty = canonical_hash({})  # a well-formed row: only the trigger rules are under test
    with admin.begin() as t:
        t.execute(
            text(redraft),
            dict(t=tenant, k=ref, rev=3, a="DRAFT", rr=None, i="drill-3", m=author, sha=empty),
        )
    for statement, params in (
        (
            redraft,
            dict(t=tenant, k=ref, rev=4, a="PUBLISH", rr=3, i="drill-4", m=author, sha=empty),
        ),
        ("UPDATE fm.reference_revisions SET action=action WHERE tenant_id=:t", dict(t=tenant)),
        ("DELETE FROM fm.reference_revisions WHERE tenant_id=:t", dict(t=tenant)),
    ):
        try:
            with admin.begin() as t:
                t.execute(text(statement), params)
        except DBAPIError:
            continue
        raise AssertionError("reference_revisions accepted a forbidden write")
