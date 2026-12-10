"""PostgreSQL P08 session checkpoints (migration 025_agent_checkpoints): tenant RLS, sealed payload.

ENCRYPTION IS REAL: the payload is sealed with AES-256-GCM before it reaches the database
(`cryptography`, already installed through the direct dependency `pyjwt[crypto]`; nothing was
added to pyproject). The caller supplies the keys (`CheckpointKeys`); this module never reads a key
from the repository or the environment. Each key must be at least 32 bytes and is stretched to the
32-byte AES key with HKDF-SHA256 (label and key id bound in), so a key reused as the checkpoint
HMAC key still yields an unrelated cipher key. The key id is stored per row, so keys rotate: new
rows use the active key, older rows open with any key still in the ring. The tenant, thread, seq,
saved_at, key id and MAC are bound as associated data, so a ciphertext moved to another row,
tenant or thread, or paired with another MAC, fails to open.

The checkpoint's own HMAC is not checked here: `graph.state.resume` does that on what `load_latest`
returns, byte for byte as saved. Replay protection is the database's job (see the migration): a
stale, repeated or older save is refused with `SaveStatus.STALE` and nothing is overwritten. After
loading, the newest stored row is the only candidate: if it has expired or cannot be opened the
result is None or an error, never an older row. Errors carry a short code only, never a payload.
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from types import MappingProxyType
from typing import Any
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.intelligence.graph.state import MAX_CHECKPOINT_AGE, MAX_PAYLOAD_BYTES, Checkpoint
from farmmargin.intelligence.graph.state import thread_id as derive_thread_id

MIN_KEY_BYTES = 32
NONCE_BYTES = 12
_KEY_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")
_THREAD = re.compile(r"^th-[0-9a-f]{40}$")
_MAC = re.compile(r"^[0-9a-f]{64}$")
_AAD_TAG = b"farmmargin.agent_checkpoint.v1"
_KDF_LABEL = b"farmmargin.agent_checkpoint.aes256gcm.v1|"
_MAX_SEQ = 2**63 - 1
# SQLSTATEs raised by the migration's triggers.
_STALE = {"FM001", "23505"}
_FUTURE = "FM003"
_RLS = "42501"


class CheckpointStoreError(ValueError):
    """A short code only, never the payload, a key or a stored value."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class CheckpointCorrupt(CheckpointStoreError):
    """The newest stored checkpoint cannot be opened (tampered, moved or sealed with a lost key)."""


class SaveStatus(StrEnum):
    SAVED = "SAVED"
    STALE = "STALE"  # older, repeated or lost the race: nothing was written
    FUTURE_DATED = "FUTURE_DATED"
    TENANT_MISMATCH = "TENANT_MISMATCH"  # the checkpoint's state belongs to another tenant
    THREAD_MISMATCH = "THREAD_MISMATCH"  # thread id is not the one derived from the state


@dataclass(frozen=True)
class CheckpointKeys:
    """Active key id plus every key id that may still open stored rows."""

    active: str
    keys: Mapping[str, bytes] = field(repr=False)

    def __post_init__(self) -> None:
        if not isinstance(self.keys, Mapping) or self.active not in self.keys:
            raise CheckpointStoreError("BAD_KEY")
        for key_id, key in self.keys.items():
            if not isinstance(key_id, str) or not _KEY_ID.fullmatch(key_id):
                raise CheckpointStoreError("BAD_KEY_ID")
            if not isinstance(key, bytes) or len(key) < MIN_KEY_BYTES:
                raise CheckpointStoreError("BAD_KEY")
        object.__setattr__(self, "keys", MappingProxyType(dict(self.keys)))

    def __repr__(self) -> str:
        return f"CheckpointKeys(active={self.active!r}, keys=<{len(self.keys)} redacted>)"


@dataclass(frozen=True)
class Sealed:
    key_id: str
    nonce: bytes
    ciphertext: bytes


def aad(tenant: UUID, thread_id: str, seq: int, saved_at: datetime, key_id: str, mac: str) -> bytes:
    """Associated data. Every field is validated and none can contain the separator `|`."""
    if not isinstance(tenant, UUID):
        raise CheckpointStoreError("BAD_TENANT")
    if not isinstance(thread_id, str) or not _THREAD.fullmatch(thread_id):
        raise CheckpointStoreError("BAD_THREAD")
    if not isinstance(seq, int) or isinstance(seq, bool) or not 0 <= seq <= _MAX_SEQ:
        raise CheckpointStoreError("BAD_SEQ")
    if not isinstance(saved_at, datetime) or saved_at.tzinfo is None:
        raise CheckpointStoreError("NAIVE_TIME")
    if not isinstance(key_id, str) or not _KEY_ID.fullmatch(key_id):
        raise CheckpointStoreError("BAD_KEY_ID")
    if not isinstance(mac, str) or not _MAC.fullmatch(mac):
        raise CheckpointStoreError("BAD_MAC")
    parts = (
        _AAD_TAG.decode(), str(tenant), thread_id, str(seq), key_id,
        saved_at.astimezone(UTC).isoformat(), mac,
    )  # fmt: skip
    return "|".join(parts).encode()


def _cipher(keys: CheckpointKeys, key_id: str) -> AESGCM:
    raw = keys.keys.get(key_id)
    if raw is None:
        raise CheckpointStoreError("UNKNOWN_KEY")
    derived = HKDF(
        algorithm=hashes.SHA256(), length=32, salt=None, info=_KDF_LABEL + key_id.encode()
    ).derive(raw)
    return AESGCM(derived)


def seal(keys: CheckpointKeys, tenant: UUID, cp: Checkpoint) -> Sealed:
    """Encrypt the payload with the active key and a fresh random nonce."""
    data = cp.payload.encode() if isinstance(cp.payload, str) else b""
    if not data or len(data) > MAX_PAYLOAD_BYTES:
        raise CheckpointStoreError("BAD_PAYLOAD")
    ad = aad(tenant, cp.thread_id, cp.seq, cp.saved_at, keys.active, cp.mac)
    nonce = os.urandom(NONCE_BYTES)
    return Sealed(keys.active, nonce, _cipher(keys, keys.active).encrypt(nonce, data, ad))


def unseal(
    keys: CheckpointKeys,
    tenant: UUID,
    thread_id: str,
    seq: int,
    saved_at: datetime,
    mac: str,
    sealed: Sealed,
) -> str:
    """Decrypt a stored payload; any mismatch of key, tenant, row identity or bytes is corrupt."""
    ad = aad(tenant, thread_id, seq, saved_at, sealed.key_id, mac)
    cipher = _cipher(keys, sealed.key_id)
    if len(sealed.nonce) != NONCE_BYTES:
        raise CheckpointCorrupt("CORRUPT")
    try:
        return cipher.decrypt(sealed.nonce, sealed.ciphertext, ad).decode()
    except (InvalidTag, UnicodeDecodeError, ValueError):
        raise CheckpointCorrupt("CORRUPT") from None


def _validate(tenant: UUID, cp: Checkpoint) -> None:
    if not isinstance(tenant, UUID):
        raise CheckpointStoreError("BAD_TENANT")
    aad(tenant, cp.thread_id, cp.seq, cp.saved_at, "k", cp.mac)  # shape of every stored field


def check_binding(tenant: UUID, cp: Checkpoint) -> SaveStatus | None:
    """The state inside must be this tenant's and must derive this thread id."""
    try:
        doc = json.loads(cp.payload)
        state_tenant, request = doc["tenant_id"], doc["request_id"]
        derived = derive_thread_id(state_tenant, request)
    except (ValueError, KeyError, TypeError):
        raise CheckpointStoreError("BAD_PAYLOAD") from None
    if state_tenant != str(tenant):
        return SaveStatus.TENANT_MISMATCH
    if derived != cp.thread_id:
        return SaveStatus.THREAD_MISMATCH
    return None


def _sqlstate(error: DBAPIError) -> str | None:
    state = getattr(error.orig, "sqlstate", None)
    return state if isinstance(state, str) else None


async def save(db: AsyncSession, keys: CheckpointKeys, tenant: UUID, cp: Checkpoint) -> SaveStatus:
    """Append one checkpoint. Older, repeated or racing saves are refused, never overwritten.

    `db` is a tenant transaction (`tenant_transaction`) for `tenant`. A refusal rolls back only
    this insert; the caller's transaction stays usable.
    """
    _validate(tenant, cp)
    refused = check_binding(tenant, cp)
    if refused is not None:
        return refused
    sealed = seal(keys, tenant, cp)
    try:
        async with db.begin_nested():
            await db.execute(
                text("""INSERT INTO fm.agent_checkpoints(tenant_id,thread_id,seq,saved_at,
                expires_at,mac,key_id,nonce,ciphertext)
                VALUES (:t,:th,:seq,:at,:exp,:mac,:kid,:nonce,:ct)"""),
                dict(
                    t=tenant,
                    th=cp.thread_id,
                    seq=cp.seq,
                    at=cp.saved_at,
                    exp=cp.saved_at + MAX_CHECKPOINT_AGE,
                    mac=cp.mac,
                    kid=sealed.key_id,
                    nonce=sealed.nonce,
                    ct=sealed.ciphertext,
                ),
            )
    except DBAPIError as e:
        state = _sqlstate(e)
        if state in _STALE:
            return SaveStatus.STALE
        if state == _FUTURE:
            return SaveStatus.FUTURE_DATED
        if state == _RLS:
            raise CheckpointStoreError("TENANT_SCOPE") from None
        raise CheckpointStoreError("DB_ERROR") from None
    return SaveStatus.SAVED


async def load_latest(
    db: AsyncSession, keys: CheckpointKeys, tenant: UUID, thread_id: str, now: datetime
) -> Checkpoint | None:
    """The newest checkpoint of the thread for this tenant, or None.

    None for an unknown thread, another tenant's thread (RLS, identical answer) and a newest row
    that has expired. An older row is never returned in place of the newest one.
    """
    if not isinstance(tenant, UUID):
        raise CheckpointStoreError("BAD_TENANT")
    if now.tzinfo is None:
        raise CheckpointStoreError("NAIVE_TIME")
    if not isinstance(thread_id, str) or not _THREAD.fullmatch(thread_id):
        raise CheckpointStoreError("BAD_THREAD")
    try:
        row = (
            await db.execute(
                text("""SELECT seq,saved_at,expires_at,mac,key_id,nonce,ciphertext
                FROM fm.agent_checkpoints WHERE tenant_id=:t AND thread_id=:th
                ORDER BY seq DESC LIMIT 1"""),
                {"t": tenant, "th": thread_id},
            )
        ).first()
    except DBAPIError:
        raise CheckpointStoreError("DB_ERROR") from None
    if row is None:
        return None
    m: Any = row._mapping
    if m["expires_at"] <= now:
        return None
    payload = unseal(
        keys,
        tenant,
        thread_id,
        m["seq"],
        m["saved_at"],
        m["mac"],
        Sealed(m["key_id"], bytes(m["nonce"]), bytes(m["ciphertext"])),
    )
    return Checkpoint(thread_id, m["seq"], m["saved_at"], payload, m["mac"])


async def purge_expired(db: AsyncSession, tenant: UUID, now: datetime) -> int:
    """Delete this tenant's expired checkpoints (and expired replay heads); returns rows deleted.

    `now` is capped at the database clock, so a wrong caller clock cannot delete a live row.
    """
    if not isinstance(tenant, UUID):
        raise CheckpointStoreError("BAD_TENANT")
    if now.tzinfo is None:
        raise CheckpointStoreError("NAIVE_TIME")
    try:
        deleted = await db.execute(
            text("""DELETE FROM fm.agent_checkpoints WHERE tenant_id=:t
            AND expires_at <= least(CAST(:now AS timestamptz), clock_timestamp())"""),
            {"t": tenant, "now": now},
        )
        await db.execute(text("SELECT fm.agent_checkpoint_heads_purge()"))
    except DBAPIError:
        raise CheckpointStoreError("DB_ERROR") from None
    return int(deleted.rowcount)  # type: ignore[attr-defined]


async def delete_thread(db: AsyncSession, tenant: UUID, thread_id: str) -> int:
    """Erase every stored checkpoint of one thread (right to erasure); returns rows deleted.

    The replay head stays (it holds no payload) until the newest checkpoint could no longer be
    resumed, so the erased thread cannot be restored from a captured copy.
    """
    if not isinstance(tenant, UUID):
        raise CheckpointStoreError("BAD_TENANT")
    if not isinstance(thread_id, str) or not _THREAD.fullmatch(thread_id):
        raise CheckpointStoreError("BAD_THREAD")
    try:
        await db.execute(
            text("SELECT set_config('fm.checkpoint_erase', :th, true)"), {"th": thread_id}
        )
        deleted = await db.execute(
            text("DELETE FROM fm.agent_checkpoints WHERE tenant_id=:t AND thread_id=:th"),
            {"t": tenant, "th": thread_id},
        )
        await db.execute(text("SELECT set_config('fm.checkpoint_erase', '', true)"))
    except DBAPIError:
        raise CheckpointStoreError("DB_ERROR") from None
    return int(deleted.rowcount)  # type: ignore[attr-defined]


__all__ = [
    "CheckpointCorrupt",
    "CheckpointKeys",
    "CheckpointStoreError",
    "SaveStatus",
    "Sealed",
    "aad",
    "check_binding",
    "delete_thread",
    "load_latest",
    "purge_expired",
    "save",
    "seal",
    "unseal",
]
