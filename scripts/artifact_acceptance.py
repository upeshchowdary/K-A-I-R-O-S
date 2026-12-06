"""Exercise uploads, evidence, signed reads and retention in the isolated HTTP/DB drill."""

import hashlib
from uuid import UUID

import httpx
from sqlalchemy import Engine, text

from farmmargin.core.artifact_codec import MEDIA_TYPE


async def exercise_artifacts(
    client: httpx.AsyncClient,
    engine: Engine,
    owner: dict[str, str],
    outsider: dict[str, str],
    consent: UUID,
) -> tuple[str, str, str]:
    data = b'{"schema":"fm.synthetic-sale.v1","amount_paise":1234}'

    def headers(blob: bytes) -> dict[str, str]:
        return {
            "Content-Type": MEDIA_TYPE,
            "X-Consent-ID": str(consent),
            "X-Content-SHA256": hashlib.sha256(blob).hexdigest(),
        }

    upload = "/api/v1/artifacts/uploads"
    for body, changed, expected in [
        (data, {"Content-Disposition": 'attachment; filename="../escape"'}, 422),
        (data, {"X-Content-SHA256": "0" * 64}, 422),
        (b"%PDF-1.4", {"Content-Type": "application/pdf"}, 415),
        (b"%PDF-1.4", {}, 422),
        (b"x" * 4097, {}, 413),
        (b'{"schema":"fm.synthetic-sale.v1","amount_paise":1,"path":"../../x"}', {}, 422),
    ]:
        assert (
            await client.post(upload, headers=owner | headers(body) | changed, content=body)
        ).status_code == expected
    assert (
        await client.post(upload, headers=outsider | headers(data), content=data)
    ).status_code == 403
    assert (await client.post(upload, headers=headers(data), content=data)).status_code == 401
    with engine.connect() as c:
        assert c.scalar(text("SELECT count(*) FROM fm.artifact_content")) == 0
    res = await client.post(upload, headers=owner | headers(data), content=data)
    assert res.status_code == 201, res.text
    info = res.json()
    assert (await client.post(upload, headers=owner | headers(data), content=data)).json() == info
    meta = "/api/v1/artifacts/" + info["artifact_id"]
    ev = "/api/v1/evidence/" + info["evidence_id"]
    m = await client.get(meta, headers=owner)
    assert m.status_code == 200, m.text
    link = m.json()["download_url"]
    download = await client.get(link, headers=owner)
    assert download.status_code == 200 and download.content == data
    assert (await client.get(link + "x", headers=owner)).status_code == 404
    evidence_response = await client.get(ev, headers=owner)
    assert evidence_response.headers["Cache-Control"] == "private, no-store"
    record = evidence_response.json()
    assert record["quality"] == "SYNTHETIC" and record["artifact_id"] == info["artifact_id"]
    for url in (meta, ev, link):
        assert (await client.get(url, headers=outsider)).status_code == 404
    exp = data.replace(b"1234", b"55")
    exp_info = (await client.post(upload, headers=owner | headers(exp), content=exp)).json()
    with engine.begin() as c:
        c.execute(
            text("UPDATE fm.artifacts SET expires_at=now()-interval '1 second' WHERE id=:id"),
            {"id": exp_info["artifact_id"]},
        )
        c.execute(
            text(
                "UPDATE fm.artifact_content SET expires_at=now()-interval '1 second' WHERE id=:id"
            ),
            {"id": exp_info["artifact_id"]},
        )
        assert c.scalar(text("SELECT fm.purge_expired_content()")) == 1
        assert c.scalar(text("SELECT count(*) FROM fm.artifact_content")) == 1
    assert (
        await client.get("/api/v1/artifacts/" + exp_info["artifact_id"], headers=owner)
    ).status_code == 404
    return meta, ev, link
