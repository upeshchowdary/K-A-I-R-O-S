import hashlib
from uuid import uuid4

import pytest
from cryptography.fernet import Fernet

from farmmargin.core.artifact_codec import ArtifactCodec, decode_sale

pytestmark = pytest.mark.unit


def test_only_allowlisted_synthetic_document() -> None:
    good = b'{"schema":"fm.synthetic-sale.v1","amount_paise":125}'
    assert decode_sale(good) == good
    for bad in (
        b"",
        b"%PDF-1.4",
        good.replace(b"125", b"1.25"),
        good.replace(b"125", b"true"),
        good.replace(b"125", b"125," + b'"path":"../secret"'),
        good.replace(b"125", b"125," + b'"amount_paise":0'),
    ):
        with pytest.raises(ValueError):
            decode_sale(bad)


def test_ticket_scope_and_cache_expiry() -> None:
    codec = ArtifactCodec(Fernet.generate_key())
    ids = (uuid4(), uuid4(), uuid4(), uuid4())
    digest = hashlib.sha256(b"data").hexdigest()
    token = codec.ticket(*ids, digest, now=100)
    assert codec.authorized(token, *ids, digest, now=159)
    assert not codec.authorized(token, *ids, digest, now=160)
    assert not codec.authorized(token, uuid4(), *ids[1:], digest, now=100)
    assert not codec.authorized(token, *ids, "0" * 64, now=100)
    assert not codec.authorized("invalid", *ids, digest, now=100)
