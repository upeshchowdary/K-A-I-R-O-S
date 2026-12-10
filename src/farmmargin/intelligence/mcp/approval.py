"""One-time approval token for the MCP execute path (MASTER_SPEC 7.6 execution-mcp, F10 step 2).

`execute_approved_action(action_id)` takes NO token argument from a model (the registry forbids
`approval_token`). The server hands the token it holds for the human approval to this verifier;
nothing here reads identity from tool arguments.

Token: `fm1.<payload>.<mac>`, both base64url without padding. `payload` is the canonical JSON of
exactly {tenant_id, actor_id, action_id, preview_hash, scope, iat, exp, nonce, kid}; `mac` is
HMAC-SHA256 under the key named by `kid`, over a fixed domain prefix plus the payload bytes. There
is no header and no algorithm field: the algorithm is fixed by the `fm1` format, so "alg: none" and
algorithm swaps are structurally impossible (an `alg` key is an extra key and is refused).

Verification denies, with one public code (`DENIED`) and an internal `Reason` for audit, unless:
- size <= 2 KB, strict base64url, strict JSON (no duplicate or extra keys, integer times only);
- the key exists and is not retired, and the MAC matches (constant time);
- iat is not more than 60 s in the future, exp has not passed, lifetime <= 15 minutes;
- tenant and actor equal the server-verified caller and the caller is an authorized human
  (FARMER by default), never a model, bystander or service;
- action_id equals the call's action, preview_hash equals the CURRENT stored preview hash (so a
  changed price, quantity or supplier after approval voids it), scope is `execute`, the preview
  is still PREVIEWED and not expired;
- the nonce, then the (tenant, action, preview hash) pair, are consumed once in the ledger. A
  replay, a second token for an already-executed preview, or any ledger error fails CLOSED.

Limits: the in-memory ledger is per process and not durable. A DB-backed ledger (unique-key insert,
same `consume` contract) is a separate step; production must not use the in-memory one across
workers. A consumed token is spent even if dispatch later fails: the farmer must preview again
(never blindly resend an unsafe write).
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import re
import secrets
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from typing import Protocol

from farmmargin.domain.execution import ActionEvent, ActionState, current_state
from farmmargin.intelligence.graph.preferences import ActorRole
from farmmargin.intelligence.mcp.registry import ID_RE

EXECUTE_SCOPE = "execute"
MAX_TOKEN_BYTES = 2048
MAX_LIFETIME_S = 15 * 60
MAX_SKEW_S = 60
MIN_KEY_BYTES = 32
PUBLIC_DENIED = "DENIED"
DEFAULT_HUMAN_ROLES: frozenset[ActorRole] = frozenset({ActorRole.FARMER})

_PREFIX = "fm1."
_DOMAIN = b"farmmargin/approval-token/v1\n"
_B64_RE = re.compile(r"^[A-Za-z0-9_-]+$")
_KID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
_NONCE_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
_HASH_RE = re.compile(r"^[0-9a-f]{64}$")
_CLAIMS = frozenset(
    {"tenant_id", "actor_id", "action_id", "preview_hash", "scope", "iat", "exp", "nonce", "kid"}
)


class Reason(StrEnum):
    """Internal audit reason. Never shown to a caller or a model."""

    OK = "OK"
    NOT_A_STRING = "NOT_A_STRING"
    TOO_LARGE = "TOO_LARGE"
    MALFORMED = "MALFORMED"
    BAD_ENCODING = "BAD_ENCODING"
    BAD_JSON = "BAD_JSON"
    DUPLICATE_KEY = "DUPLICATE_KEY"
    CLAIM_SET = "CLAIM_SET"
    CLAIM_VALUE = "CLAIM_VALUE"
    UNKNOWN_KEY = "UNKNOWN_KEY"
    RETIRED_KEY = "RETIRED_KEY"
    BAD_SIGNATURE = "BAD_SIGNATURE"
    LIFETIME = "LIFETIME"
    EXPIRED = "EXPIRED"
    NOT_YET_VALID = "NOT_YET_VALID"
    CLOCK_NAIVE = "CLOCK_NAIVE"
    TENANT_MISMATCH = "TENANT_MISMATCH"
    ACTOR_MISMATCH = "ACTOR_MISMATCH"
    ACTOR_KIND = "ACTOR_KIND"
    NOT_AUTHORIZED = "NOT_AUTHORIZED"
    ACTION_MISMATCH = "ACTION_MISMATCH"
    HASH_MISMATCH = "HASH_MISMATCH"
    SCOPE = "SCOPE"
    ACTION_STATE = "ACTION_STATE"
    PREVIEW_EXPIRED = "PREVIEW_EXPIRED"
    REPLAY = "REPLAY"
    LEDGER_ERROR = "LEDGER_ERROR"


@dataclass(frozen=True)
class Decision:
    allowed: bool
    public_code: str  # "OK" or PUBLIC_DENIED, the only thing a caller may be told
    reason: Reason  # for the audit log only


def _allow() -> Decision:
    return Decision(True, "OK", Reason.OK)


def _deny(reason: Reason) -> Decision:
    return Decision(False, PUBLIC_DENIED, reason)


@dataclass(frozen=True)
class VerifiedCaller:
    """Resolved by the server from the authenticated session; never from tool arguments."""

    tenant_id: str
    actor_id: str
    role: ActorRole
    authorized: bool  # session verified for this farm with approval rights


class _Previewed(Protocol):
    """What ActionView reads from a PurchasePreview."""

    @property
    def action_id(self) -> str: ...

    @property
    def expires_at(self) -> datetime: ...


@dataclass(frozen=True)
class ActionView:
    """The CURRENT stored state of the action the call names, read by the server."""

    action_id: str
    preview_hash: str
    expires_at: datetime
    state: ActionState

    @classmethod
    def from_preview(
        cls,
        preview: _Previewed,
        sha256: str,
        events: tuple[ActionEvent, ...],
        now: datetime,
    ) -> ActionView:
        return cls(
            preview.action_id,
            sha256,
            preview.expires_at,
            current_state(events, preview.expires_at, now),
        )


class NonceLedger(Protocol):
    def consume(self, key: str, expires_at: datetime) -> bool:
        """Atomically record `key`; True only for the first caller. Raises on storage failure.

        A DB-backed ledger must be a unique-key insert (one statement, committed before the action
        runs). It is out of scope here and documented in the module docstring.
        """
        ...


class InMemoryNonceLedger:
    """Process-local ledger for tests and single-process use. Not durable across restarts."""

    def __init__(self, clock: Callable[[], datetime]) -> None:
        self._clock = clock
        self._seen: dict[str, datetime] = {}
        self._lock = threading.Lock()

    def consume(self, key: str, expires_at: datetime) -> bool:
        now = self._clock()
        with self._lock:
            for k in [k for k, e in self._seen.items() if e <= now]:
                del self._seen[k]
            if key in self._seen:
                return False
            self._seen[key] = expires_at
            return True


class KeyRing:
    """Signing keys by id. Sign with the current one; verify with any non-retired one."""

    def __init__(
        self, keys: dict[str, bytes], current_kid: str, retired: frozenset[str] = frozenset()
    ) -> None:
        for kid, key in keys.items():
            if not _KID_RE.match(kid):
                raise ValueError("invalid key id")
            if not isinstance(key, bytes) or len(key) < MIN_KEY_BYTES:
                raise ValueError(f"key {kid} must be at least {MIN_KEY_BYTES} bytes")
        if current_kid not in keys:
            raise ValueError("current key id is not in the key ring")
        if current_kid in retired:
            raise ValueError("the current key cannot be retired")
        if retired - set(keys):
            raise ValueError("retired key id is not in the key ring")
        self._keys = dict(keys)
        self._current = current_kid
        self._retired = retired

    def __repr__(self) -> str:  # never print key material
        return f"KeyRing(current={self._current!r}, size={len(self._keys)})"

    @property
    def current_kid(self) -> str:
        return self._current

    def sign(self, kid: str, data: bytes) -> bytes:
        if kid != self._current:
            raise ValueError("tokens are signed only with the current key")
        return hmac.new(self._keys[kid], _DOMAIN + data, hashlib.sha256).digest()

    def check(self, kid: str, data: bytes, mac: bytes) -> Reason:
        if kid not in self._keys:
            return Reason.UNKNOWN_KEY
        if kid in self._retired:
            return Reason.RETIRED_KEY
        want = hmac.new(self._keys[kid], _DOMAIN + data, hashlib.sha256).digest()
        return Reason.OK if hmac.compare_digest(want, mac) else Reason.BAD_SIGNATURE


def _b64e(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


def _b64d(s: str) -> bytes | None:
    """Strict: URL-safe alphabet, no padding, canonical (re-encodes to the same text)."""
    if not _B64_RE.match(s) or len(s) % 4 == 1:
        return None
    try:
        raw = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    except (binascii.Error, ValueError):
        return None
    return raw if _b64e(raw) == s else None


def _canonical(claims: dict[str, object]) -> bytes:
    return json.dumps(
        claims, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False
    ).encode("ascii")


class _DuplicateKey(ValueError):
    pass


def _pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
    out: dict[str, object] = {}
    for k, v in pairs:
        if k in out:
            raise _DuplicateKey
        out[k] = v
    return out


def _refuse_constant(_: str) -> object:
    raise ValueError("non-finite number")


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _timestamp(dt: datetime) -> int:
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError("naive datetime refused")
    return int(dt.astimezone(UTC).timestamp())


def mint_approval_token(
    keys: KeyRing,
    approver: VerifiedCaller,
    *,
    action_id: str,
    preview_hash: str,
    issued_at: datetime,
    expires_at: datetime,
    nonce: str | None = None,
    human_roles: frozenset[ActorRole] = DEFAULT_HUMAN_ROLES,
) -> str:
    """Human-approval path only: the approval endpoint, after an explicit authenticated approval.

    Refuses a non-human or unauthorized approver, a naive time, and a lifetime over 15 minutes.
    Times are truncated to whole seconds.
    """
    if approver.role not in human_roles or not approver.authorized:
        raise ValueError("approver is not an authorized human")
    iat, exp = _timestamp(issued_at), _timestamp(expires_at)
    if not 0 < exp - iat <= MAX_LIFETIME_S:
        raise ValueError("approval lifetime must be positive and at most 15 minutes")
    nonce = secrets.token_urlsafe(16) if nonce is None else nonce
    claims: dict[str, object] = {
        "tenant_id": approver.tenant_id,
        "actor_id": approver.actor_id,
        "action_id": action_id,
        "preview_hash": preview_hash,
        "scope": EXECUTE_SCOPE,
        "iat": iat,
        "exp": exp,
        "nonce": nonce,
        "kid": keys.current_kid,
    }
    if not _claims_valid(claims):
        raise ValueError("invalid approval claims")
    payload = _canonical(claims)
    mac = keys.sign(keys.current_kid, payload)
    return f"{_PREFIX}{_b64e(payload)}.{_b64e(mac)}"


def _claims_valid(c: dict[str, object]) -> bool:
    ids = ("tenant_id", "actor_id", "action_id")
    return (
        all(isinstance(c[k], str) and ID_RE.match(str(c[k])) for k in ids)
        and isinstance(c["preview_hash"], str)
        and _HASH_RE.match(c["preview_hash"]) is not None
        and isinstance(c["scope"], str)
        and isinstance(c["nonce"], str)
        and _NONCE_RE.match(c["nonce"]) is not None
        and isinstance(c["kid"], str)
        and _KID_RE.match(c["kid"]) is not None
        and _is_int(c["iat"])
        and _is_int(c["exp"])
    )


def _eq(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


class ApprovalVerifier:
    def __init__(
        self,
        keys: KeyRing,
        ledger: NonceLedger,
        clock: Callable[[], datetime],
        human_roles: frozenset[ActorRole] = DEFAULT_HUMAN_ROLES,
    ) -> None:
        self._keys = keys
        self._ledger = ledger
        self._clock = clock
        self._human_roles = human_roles

    def verify(
        self, token: object, caller: VerifiedCaller, action_id: str, action: ActionView
    ) -> Decision:
        """Verify and, only if everything holds, consume the token. Never raises."""
        try:
            return self._verify(token, caller, action_id, action)
        except Exception:  # any unexpected failure denies; its text is never exposed
            return _deny(Reason.MALFORMED)

    def _verify(
        self, token: object, caller: VerifiedCaller, action_id: str, action: ActionView
    ) -> Decision:
        now = self._clock()
        if now.tzinfo is None or action.expires_at.tzinfo is None:
            return _deny(Reason.CLOCK_NAIVE)
        claims_or_reason = self._open(token)
        if isinstance(claims_or_reason, Reason):
            return _deny(claims_or_reason)
        c = claims_or_reason
        now_s = _timestamp(now)
        iat, exp = int(str(c["iat"])), int(str(c["exp"]))
        if not 0 < exp - iat <= MAX_LIFETIME_S:
            return _deny(Reason.LIFETIME)
        if now_s >= exp:
            return _deny(Reason.EXPIRED)
        if iat > now_s + MAX_SKEW_S:
            return _deny(Reason.NOT_YET_VALID)
        if caller.role not in self._human_roles:
            return _deny(Reason.ACTOR_KIND)
        if not caller.authorized:
            return _deny(Reason.NOT_AUTHORIZED)
        if not _eq(str(c["tenant_id"]), caller.tenant_id):
            return _deny(Reason.TENANT_MISMATCH)
        if not _eq(str(c["actor_id"]), caller.actor_id):
            return _deny(Reason.ACTOR_MISMATCH)
        if c["scope"] != EXECUTE_SCOPE:
            return _deny(Reason.SCOPE)
        if not _eq(str(c["action_id"]), action_id) or action.action_id != action_id:
            return _deny(Reason.ACTION_MISMATCH)
        if not _eq(str(c["preview_hash"]), action.preview_hash):
            return _deny(Reason.HASH_MISMATCH)
        if action.state != "PREVIEWED":
            return _deny(Reason.ACTION_STATE)
        if now >= action.expires_at:
            return _deny(Reason.PREVIEW_EXPIRED)
        until = datetime.fromtimestamp(exp + MAX_SKEW_S, UTC)
        tenant = caller.tenant_id
        try:
            first = self._ledger.consume(f"nonce:{tenant}:{c['nonce']}", until)
            if not first:
                return _deny(Reason.REPLAY)
            once = self._ledger.consume(f"action:{tenant}:{action_id}:{action.preview_hash}", until)
        except Exception:  # fail closed on any ledger error
            return _deny(Reason.LEDGER_ERROR)
        return _allow() if once else _deny(Reason.REPLAY)

    def _open(self, token: object) -> dict[str, object] | Reason:
        """Parse and authenticate; returns the claims or the reason it is refused."""
        if not isinstance(token, str):
            return Reason.NOT_A_STRING
        if len(token) > MAX_TOKEN_BYTES:  # bytes == chars for the base64url alphabet checked below
            return Reason.TOO_LARGE
        if not token.startswith(_PREFIX) or token.count(".") != 2:
            return Reason.MALFORMED
        payload_b64, mac_b64 = token[len(_PREFIX) :].split(".")
        payload, mac = _b64d(payload_b64), _b64d(mac_b64)
        if payload is None or mac is None or len(mac) != hashlib.sha256().digest_size:
            return Reason.BAD_ENCODING
        try:
            doc = json.loads(
                payload.decode("utf-8"),
                object_pairs_hook=_pairs,
                parse_constant=_refuse_constant,
            )
        except _DuplicateKey:
            return Reason.DUPLICATE_KEY
        except (ValueError, RecursionError):
            return Reason.BAD_JSON
        if not isinstance(doc, dict) or set(doc) != _CLAIMS:
            return Reason.CLAIM_SET
        kid = doc["kid"]
        if not isinstance(kid, str) or not _KID_RE.match(kid):
            return Reason.CLAIM_VALUE
        verdict = self._keys.check(kid, payload, mac)
        if verdict is not Reason.OK:
            return verdict
        if not _claims_valid(doc) or _canonical(doc) != payload:
            return Reason.CLAIM_VALUE
        return doc
