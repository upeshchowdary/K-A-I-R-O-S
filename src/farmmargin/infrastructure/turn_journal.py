"""PostgreSQL turn journal for the orchestrator (migration 030_turn_journal).

Implements `graph.orchestrator.TurnJournal` (`get`, `put`) as a durable, tenant-scoped,
first-write-wins store, so a replay after a crash or a restart reuses the stored model outcome,
tool result or final outcome instead of calling the provider or a tool again.

- One instance serves one tenant: the tenant is bound at construction and set on every
  transaction through `tenant_transaction`, never taken from a key or a value.
- Values go through the closed `graph.journal_codec` (exact Decimal and time, no floats, no
  pickle) and are sealed with AES-256-GCM under the caller's `CheckpointKeys` ring (a distinct
  HKDF label, so a key shared with checkpoints still gives an unrelated cipher key). The tenant,
  journal key, save time and key id are authenticated data, so a ciphertext copied to another key,
  tenant or time fails to open.
- `put` is `INSERT ... ON CONFLICT DO NOTHING`: the first value stays. It raises on a real failure
  (so the orchestrator's `JOURNAL_ERROR` path runs: a call that happened is never repeated blindly).
- `get` never returns a value it cannot open or decode: that raises `TurnJournalError`. An expired
  row is not returned, and is never an older stand-in for a missing one.
- Errors carry a short code only, never a key, a value or a driver message.

Limits: this is the journal, not a lease. Two workers that both miss the same key still both call
the model before one write wins, so a per-turn lease (one worker per turn) stays a separate step.
"""

from __future__ import annotations

import os
import re
from datetime import UTC, datetime
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from farmmargin.infrastructure.checkpoint_store import CheckpointKeys
from farmmargin.infrastructure.tenant_session import tenant_transaction
from farmmargin.intelligence.graph import journal_codec

_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,254}$")
_KEY_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")
_AAD = "farmmargin.turn_journal.v1"
_LABEL = b"farmmargin.turn_journal.aes256gcm.v1|"
NONCE_BYTES = 12


class TurnJournalError(RuntimeError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _cipher(keys: CheckpointKeys, key_id: str) -> AESGCM:
    raw = keys.keys.get(key_id)
    if raw is None:
        raise TurnJournalError("UNKNOWN_KEY")
    info = _LABEL + key_id.encode()
    return AESGCM(HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=info).derive(raw))


def _aad(tenant: UUID, key: str, saved_at: datetime, key_id: str) -> bytes:
    stamp = saved_at.astimezone(UTC).isoformat()
    return "|".join((_AAD, str(tenant), key, stamp, key_id)).encode()


def _check_key(key: object) -> str:
    if not isinstance(key, str) or not _KEY.fullmatch(key):
        raise TurnJournalError("BAD_KEY")
    return key


class DbTurnJournal:
    def __init__(
        self, sessions: async_sessionmaker[AsyncSession], tenant: UUID, keys: CheckpointKeys
    ) -> None:
        if not isinstance(tenant, UUID):
            raise TurnJournalError("BAD_TENANT")
        self._sessions, self._tenant, self._keys = sessions, tenant, keys

    async def get(self, key: str) -> object | None:
        key = _check_key(key)
        try:
            async with tenant_transaction(self._sessions, self._tenant) as db:
                row = (
                    await db.execute(
                        text("""SELECT saved_at, key_id, nonce, ciphertext FROM fm.turn_journal
                            WHERE tenant_id=:t AND key=:k AND expires_at > clock_timestamp()"""),
                        {"t": self._tenant, "k": key},
                    )
                ).first()
        except DBAPIError:
            raise TurnJournalError("DB_ERROR") from None
        if row is None:
            return None
        if not _KEY_ID.fullmatch(row.key_id) or len(bytes(row.nonce)) != NONCE_BYTES:
            raise TurnJournalError("CORRUPT")
        ad = _aad(self._tenant, key, row.saved_at, row.key_id)
        try:
            plain = _cipher(self._keys, row.key_id).decrypt(
                bytes(row.nonce), bytes(row.ciphertext), ad
            )
            return journal_codec.decode(plain)
        except InvalidTag:
            raise TurnJournalError("CORRUPT") from None
        except journal_codec.JournalCodecError:
            raise TurnJournalError("CORRUPT") from None

    async def put(self, key: str, value: object) -> None:
        key = _check_key(key)
        try:
            data = journal_codec.encode(value)
        except journal_codec.JournalCodecError as e:
            raise TurnJournalError(f"ENCODE_{e}") from None
        try:
            async with tenant_transaction(self._sessions, self._tenant) as db:
                saved_at = await db.scalar(text("SELECT clock_timestamp()"))
                if not isinstance(saved_at, datetime):
                    raise TurnJournalError("DB_ERROR")
                nonce = os.urandom(NONCE_BYTES)
                kid = self._keys.active
                sealed = _cipher(self._keys, kid).encrypt(
                    nonce, data, _aad(self._tenant, key, saved_at, kid)
                )
                await db.execute(  # an expired row of this key must not block a fresh first write
                    text("""DELETE FROM fm.turn_journal WHERE tenant_id=:t AND key=:k
                        AND expires_at <= clock_timestamp()"""),
                    {"t": self._tenant, "k": key},
                )
                await db.execute(
                    text("""INSERT INTO fm.turn_journal(tenant_id,key,saved_at,expires_at,key_id,
                        nonce,ciphertext) VALUES (:t,:k,:s,CAST(:s AS timestamptz)
                        + interval '24 hours',:kid,:n,:c) ON CONFLICT (tenant_id,key) DO NOTHING"""),
                    {"t": self._tenant, "k": key, "s": saved_at, "kid": kid, "n": nonce,
                     "c": sealed},
                )  # fmt: skip
        except DBAPIError:
            raise TurnJournalError("DB_ERROR") from None
