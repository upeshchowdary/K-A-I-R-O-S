"""Signed access-token verification using a locally provisioned public JWKS."""

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from uuid import UUID

import jwt


class TokenRejected(ValueError):
    """Invalid access token."""


@dataclass(frozen=True)
class Claims:
    issuer: str
    subject: str
    tenant: UUID
    membership: UUID


@lru_cache(maxsize=8)
def _public_keys(document: bytes) -> dict[str, jwt.PyJWK]:
    keys: dict[str, jwt.PyJWK] = {}
    for entry in json.loads(document)["keys"]:
        if (
            entry.get("kty") != "RSA"
            or entry.get("use", "sig") != "sig"
            or entry.get("alg", "RS256") != "RS256"
        ):
            continue
        kid = entry["kid"]
        if not isinstance(kid, str) or not kid or kid in keys or "d" in entry:
            raise ValueError("Invalid public key set")
        keys[kid] = jwt.PyJWK.from_dict(entry, algorithm="RS256")
    return keys


@dataclass(frozen=True)
class LocalVerifier:
    issuer: str
    audience: str
    jwks: Path

    def verify(self, token: str) -> Claims:
        if len(token) > 16384:
            raise TokenRejected("Invalid token")
        try:
            header = jwt.get_unverified_header(token)
            if header.get("typ") != "at+jwt" or header.get("alg") != "RS256" or header.get("crit"):
                raise TokenRejected("Invalid header")
            with self.jwks.open("rb") as stream:
                document = stream.read(65537)
            if len(document) > 65536:
                raise ValueError("Excessive JWKS size")
            key = _public_keys(document)[header["kid"]]
            claims = jwt.decode(
                token,
                key,
                algorithms=["RS256"],
                issuer=self.issuer,
                audience=self.audience,
                options={
                    "require": ["iss", "aud", "sub", "iat", "exp", "tenant_id", "membership_id"],
                    "strict_aud": True,
                },
            )
            if (
                any(type(claims[k]) is not int for k in ("iat", "exp"))
                or claims["exp"] <= claims["iat"]
            ):
                raise ValueError("Invalid time claims")
            if not isinstance(claims["sub"], str) or not 0 < len(claims["sub"]) <= 255:
                raise ValueError("Invalid subject")
            return Claims(
                self.issuer, claims["sub"], UUID(claims["tenant_id"]), UUID(claims["membership_id"])
            )
        except (
            jwt.PyJWTError,
            KeyError,
            ValueError,
            TypeError,
            AttributeError,
            OverflowError,
        ) as exc:
            raise TokenRejected("Invalid access token") from exc
