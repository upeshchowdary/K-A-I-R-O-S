"""Strict decoder and scoped cryptographic bindings for synthetic demo artifacts."""

import base64
import hashlib
import hmac
import re
from uuid import UUID

from cryptography.fernet import Fernet, InvalidToken

MEDIA_TYPE = "application/vnd.farmmargin.synthetic-sale+json"
LIMIT = 4096
SALE = re.compile(rb'\{"schema":"fm\.synthetic-sale\.v1","amount_paise":(0|[1-9][0-9]{0,18})\}')


def decode_sale(data: bytes) -> bytes:
    match = SALE.fullmatch(data)
    if not match or int(match[1]) > 2**63 - 1:
        raise ValueError("Unsupported synthetic sale encoding")
    return data


class ArtifactCodec:
    def __init__(self, master: bytes) -> None:
        raw = base64.b64decode(master, altchars=b"-_", validate=True)
        if len(raw) != 32:
            raise ValueError("Artifact key must contain 32 random bytes")
        self.content = Fernet(
            base64.urlsafe_b64encode(hmac.digest(raw, b"fm:content:v1", "sha256"))
        )
        self.access = Fernet(base64.urlsafe_b64encode(hmac.digest(raw, b"fm:access:v1", "sha256")))

    @staticmethod
    def binding(tenant: UUID, member: UUID, consent: UUID, artifact: UUID, digest: str) -> bytes:
        return f"fm:v1:{tenant}:{member}:{consent}:{artifact}:{digest}".encode("ascii")

    def ticket(
        self, tenant: UUID, member: UUID, consent: UUID, artifact: UUID, digest: str, *, now: int
    ) -> str:
        return self.access.encrypt_at_time(
            self.binding(tenant, member, consent, artifact, digest), now
        ).decode("ascii")

    def authorized(
        self,
        token: str,
        tenant: UUID,
        member: UUID,
        consent: UUID,
        artifact: UUID,
        digest: str,
        *,
        now: int,
    ) -> bool:
        if len(token) > 2048:
            return False
        try:
            plain = self.access.decrypt_at_time(token.encode("ascii"), ttl=59, current_time=now)
        except (InvalidToken, ValueError):
            return False
        return hmac.compare_digest(plain, self.binding(tenant, member, consent, artifact, digest))

    def seal(self, data: bytes) -> bytes:
        return self.content.encrypt(data)

    def open(self, cipher: bytes, digest: str) -> bytes:
        data = self.content.decrypt(cipher)
        if not hmac.compare_digest(hashlib.sha256(data).hexdigest(), digest):
            raise ValueError("Artifact integrity check failed")
        return data
