"""PostgreSQL single-use ledger for MCP approval tokens (migration 027_approval_nonces).

Implements `intelligence.mcp.approval.NonceLedger` on `fm.consume_approval_key`: one statement,
committed before `consume` returns, so a key is spent before the action runs and two workers racing
on one key get exactly one True. A replay returns False. ANY failure (bad key, naive time, no
tenant scope, database error, an unexpected answer) raises `NonceLedgerError`, and the verifier
turns that into a denial (`LEDGER_ERROR`): the ledger never answers "first use" without a stored row.

- The tenant is the database session's `fm.tenant_id`, set by `tenant_connection` for the server-
  resolved tenant. The tenant inside the verifier's key is only compared with it by the database
  (FM034); it never decides where a row goes.
- Only a SHA-256 of the nonce (or of the action key) is stored, with the typed action id and the
  expiry. The nonce, the token and any preview content never reach the database or an error.
- Errors carry a short code only, never a key, a nonce or a tenant.

Time: retention and the window check use the database clock; `expires_at` is the verifier's
`exp + skew`. Purging is `purge_expired`, which can only remove rows past the retention window.
The `consume` contract is synchronous, as the verifier is; call it from a worker thread if the
caller is async.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import Connection, Engine, text
from sqlalchemy.exc import DBAPIError

from farmmargin.intelligence.mcp.registry import ID_RE

Scope = Callable[[], AbstractContextManager[Connection]]

_NONCE_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
_HASH_RE = re.compile(r"^[0-9a-f]{64}$")
_LOCK_TIMEOUT_MS = 5000  # a racing consume waits for the first commit, not for ever
_CODES = {
    "42501": "TENANT_SCOPE",
    "23503": "UNKNOWN_TENANT",
    "FM031": "EXPIRY_WINDOW",
    "FM034": "TENANT_SCOPE",
    "FM035": "PURGE_SCOPE",
    "55P03": "LOCK_TIMEOUT",
}


class NonceLedgerError(RuntimeError):
    """A short code only. The verifier denies on it."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class ConsumeKey:
    """A verifier key split into what the table stores. `key_tenant` is only compared."""

    key_tenant: UUID
    kind: str
    key_hash: str
    action_id: str | None


def parse_key(key: object) -> ConsumeKey:
    """Split `nonce:<tenant>:<nonce>` or `action:<tenant>:<action_id>:<preview_hash>`.

    Anything else raises; nothing is guessed. The hash input keeps the kind, so a nonce and an
    action key can never share a hash.
    """
    if not isinstance(key, str) or len(key) > 256:
        raise NonceLedgerError("BAD_KEY")
    parts = key.split(":", 2)
    if len(parts) != 3 or parts[0] not in ("nonce", "action"):
        raise NonceLedgerError("BAD_KEY")
    kind, tenant_text, rest = parts
    try:
        tenant = UUID(tenant_text)
    except ValueError:
        raise NonceLedgerError("BAD_KEY") from None
    if str(tenant) != tenant_text:  # one spelling only
        raise NonceLedgerError("BAD_KEY")
    if kind == "nonce":
        if _NONCE_RE.match(rest) is None:
            raise NonceLedgerError("BAD_KEY")
        return ConsumeKey(tenant, "NONCE", _sha256(f"nonce:{rest}"), None)
    action_id, sep, preview_hash = rest.rpartition(":")
    if not sep or ID_RE.match(action_id) is None or _HASH_RE.match(preview_hash) is None:
        raise NonceLedgerError("BAD_KEY")
    return ConsumeKey(tenant, "ACTION", _sha256(f"action:{action_id}:{preview_hash}"), action_id)


def _sha256(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _sqlstate(error: DBAPIError) -> str | None:
    state = getattr(error.orig, "sqlstate", None)
    return state if isinstance(state, str) else None


def _error(error: DBAPIError) -> NonceLedgerError:
    return NonceLedgerError(_CODES.get(_sqlstate(error) or "", "DB_ERROR"))


def tenant_connection(engine: Engine, authorized_tenant: UUID) -> Scope:
    """A transaction scope bound to the server-resolved tenant, for `DbNonceLedger`.

    Mirrors `tenant_session.tenant_transaction`: only the restricted application login is accepted,
    and `fm.tenant_id` is set for this transaction alone. Commit on exit, roll back on error.
    """
    if not isinstance(authorized_tenant, UUID):
        raise ValueError("Resolved tenant UUID required")

    @contextmanager
    def scope() -> Iterator[Connection]:
        with engine.begin() as conn:
            restricted = conn.scalar(
                text("""
                SELECT current_user = 'farmmargin_app' AND session_user = current_user
                   AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
                   AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = pg_roles.oid)
                FROM pg_roles WHERE rolname=current_user
            """)
            )
            if restricted is not True:
                raise PermissionError("Restricted farmmargin_app login required")
            conn.execute(
                text("SELECT set_config('fm.tenant_id', :tenant, true)"),
                {"tenant": str(authorized_tenant)},
            )
            yield conn

    return scope


class DbNonceLedger:
    """`NonceLedger` on PostgreSQL. `scope()` yields a tenant-scoped connection that commits."""

    def __init__(self, scope: Scope) -> None:
        self._scope = scope

    def consume(self, key: str, expires_at: datetime) -> bool:
        parsed = parse_key(key)
        if (
            not isinstance(expires_at, datetime)
            or expires_at.tzinfo is None
            or expires_at.utcoffset() is None
        ):
            raise NonceLedgerError("BAD_EXPIRY")
        try:
            with self._scope() as conn:
                conn.execute(text(f"SET LOCAL lock_timeout = {_LOCK_TIMEOUT_MS}"))
                first = conn.scalar(
                    text("SELECT fm.consume_approval_key(:tenant,:kind,:hash,:action,:exp)"),
                    {
                        "tenant": parsed.key_tenant,
                        "kind": parsed.kind,
                        "hash": parsed.key_hash,
                        "action": parsed.action_id,
                        "exp": expires_at,
                    },
                )
        except NonceLedgerError:
            raise
        except DBAPIError as e:
            raise _error(e) from None
        except Exception:  # no scope, no connection, a driver fault: all fail closed
            raise NonceLedgerError("DB_ERROR") from None
        if not isinstance(first, bool):
            raise NonceLedgerError("BAD_ANSWER")
        return first

    def purge_expired(self, limit: int = 10_000) -> int:
        """Delete rows whose retention has passed (database clock). Never frees a live key."""
        try:
            with self._scope() as conn:
                n = conn.scalar(text("SELECT fm.purge_approval_consumed(:n)"), {"n": limit})
        except DBAPIError as e:
            raise _error(e) from None
        except Exception:
            raise NonceLedgerError("DB_ERROR") from None
        if not isinstance(n, int) or isinstance(n, bool):
            raise NonceLedgerError("BAD_ANSWER")
        return n
