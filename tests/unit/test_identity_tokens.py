import json
import time
from pathlib import Path
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from farmmargin.core.identity import LocalVerifier, TokenRejected

pytestmark = pytest.mark.unit


def test_verified_claims_rotation_and_rejections(tmp_path: Path) -> None:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    file = tmp_path / "public.json"

    def publish(public: rsa.RSAPublicKey) -> None:
        jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(public))
        file.write_text(json.dumps({"keys": [jwk | {"kid": "k1", "alg": "RS256", "use": "sig"}]}))

    publish(key.public_key())
    verifier = LocalVerifier("https://demo.invalid", "farmmargin-demo", file)
    now = int(time.time())
    claims = dict(
        iss="https://demo.invalid",
        aud="farmmargin-demo",
        sub="synthetic",
        iat=now,
        exp=now + 60,
        tenant_id=str(uuid4()),
        membership_id=str(uuid4()),
    )

    def sign(payload: dict[str, object], private: rsa.RSAPrivateKey = key) -> str:
        return jwt.encode(
            payload, private, algorithm="RS256", headers={"kid": "k1", "typ": "at+jwt"}
        )

    token = sign(claims)
    assert verifier.verify(token).subject == "synthetic"
    for changed in (
        {"iss": "other"},
        {"aud": "other"},
        {"exp": now - 1},
        {"membership_id": "bad"},
        {"exp": str(now + 60)},
    ):
        with pytest.raises(TokenRejected):
            verifier.verify(sign(claims | changed))
    with pytest.raises(TokenRejected):
        verifier.verify(sign(claims, other))
    publish(other.public_key())
    with pytest.raises(TokenRejected):
        verifier.verify(token)
    assert verifier.verify(sign(claims, other)).subject == "synthetic"
