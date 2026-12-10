"""Logic of the DB nonce ledger and the ActorRole move, with no database.

A scripted connection is used ONLY to test how the ledger maps answers and errors (fail closed,
no raw nonce in a parameter). One-winner, tenant isolation, append-only and purge behaviour are
proven against real PostgreSQL in tests/db/test_p08_nonce_ledger_db.py.
"""

from __future__ import annotations

import importlib.util
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy.exc import DBAPIError

from farmmargin.infrastructure import nonce_ledger as nl
from farmmargin.infrastructure.nonce_ledger import (
    DbNonceLedger,
    NonceLedgerError,
    parse_key,
)
from farmmargin.intelligence import roles
from farmmargin.intelligence.graph import preferences as pf
from farmmargin.intelligence.mcp import approval as ap
from farmmargin.intelligence.mcp import registry
from farmmargin.intelligence.mcp.approval import (
    ActionView,
    ApprovalVerifier,
    InMemoryNonceLedger,
    KeyRing,
    Reason,
    VerifiedCaller,
    mint_approval_token,
)
from farmmargin.intelligence.roles import ActorRole

pytestmark = pytest.mark.unit

MIGRATION = Path(nl.__file__).parent / "alembic" / "versions" / "v027.py"
NOW = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
TENANT = str(uuid4())
NONCE = "N0nce-Secret_value-0123"
HASH = "a" * 64
ACTION = "act-0001"
KEYS = KeyRing({"k1": b"k1-" + b"A" * 40}, "k1")
CALLER = VerifiedCaller(TENANT, "farmer-1", ActorRole.FARMER, True)
EXPIRES = NOW + timedelta(minutes=11)


class Boom(Exception):
    """A driver error carrying a SQLSTATE."""

    def __init__(self, sqlstate: str) -> None:
        super().__init__(sqlstate)
        self.sqlstate = sqlstate


class FakeConn:
    def __init__(self, answers: list[object]) -> None:
        self.answers = answers
        self.params: list[dict[str, Any]] = []
        self.sql: list[str] = []

    def execute(self, stmt: Any, params: Any = None) -> None:
        self.sql.append(str(stmt))

    def scalar(self, stmt: Any, params: Any = None) -> object:
        self.sql.append(str(stmt))
        self.params.append(dict(params or {}))
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def ledger(*answers: object) -> tuple[DbNonceLedger, FakeConn]:
    conn = FakeConn(list(answers))

    @contextmanager
    def scope() -> Iterator[FakeConn]:
        yield conn

    return DbNonceLedger(scope), conn  # type: ignore[arg-type]


def _token(nonce: str = NONCE) -> str:
    return mint_approval_token(
        KEYS,
        CALLER,
        action_id=ACTION,
        preview_hash=HASH,
        issued_at=NOW,
        expires_at=NOW + timedelta(minutes=10),
        nonce=nonce,
    )


def _view() -> ActionView:
    return ActionView(ACTION, HASH, NOW + timedelta(hours=2), "PREVIEWED")


def _verify(led: Any, token: str | None = None) -> ap.Decision:
    return ApprovalVerifier(KEYS, led, lambda: NOW).verify(
        token or _token(), CALLER, ACTION, _view()
    )


# ---- ActorRole lives in the neutral module and is re-exported --------------------------------
def test_actor_role_is_one_class_reexported_from_its_old_home() -> None:
    assert pf.ActorRole is roles.ActorRole is ActorRole
    assert [r.value for r in roles.ActorRole] == ["FARMER", "REVIEWER", "SYSTEM", "MEMBER", "MODEL"]
    assert roles.ActorRole.__module__ == "farmmargin.intelligence.roles"
    assert {type(r) for r in ap.DEFAULT_HUMAN_ROLES} == {roles.ActorRole}  # the verifier's own use


# ---- migration pinned to the verifier --------------------------------------------------------
def _migration() -> Any:
    spec = importlib.util.spec_from_file_location("v027_under_test", MIGRATION)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_migration_retention_covers_every_token_the_verifier_can_accept() -> None:
    m = _migration()
    assert m.revision == "027_approval_nonces" and m.down_revision == "026_farm_preferences"
    assert m.LIFETIME_CAP_S == ap.MAX_LIFETIME_S and m.SKEW_S == ap.MAX_SKEW_S
    assert m.MARGIN_S >= 15 * 60  # room for a database/app clock gap
    # The verifier stores exp + skew, and exp <= now + (iat skew + lifetime cap): the longest a
    # still-acceptable token can be ahead of "now" must be under the retention that follows expiry.
    assert m.RETENTION_S > ap.MAX_LIFETIME_S + 2 * ap.MAX_SKEW_S
    assert set(m.KINDS) == {"NONCE", "ACTION"}
    assert f"'{registry.ID_RE.pattern}'" == m.ID
    with pytest.raises(RuntimeError):
        m.downgrade()


# ---- key parsing ------------------------------------------------------------------------------
def test_parse_nonce_and_action_keys_store_only_hashes() -> None:
    n = parse_key(f"nonce:{TENANT}:{NONCE}")
    assert (n.kind, n.action_id, str(n.key_tenant)) == ("NONCE", None, TENANT)
    assert len(n.key_hash) == 64 and NONCE not in n.key_hash
    a = parse_key(f"action:{TENANT}:act:with:colons:{HASH}")
    assert (a.kind, a.action_id) == ("ACTION", "act:with:colons")
    assert a.key_hash != n.key_hash
    other = parse_key(f"action:{TENANT}:act-2:{HASH}")
    assert other.key_hash != a.key_hash


@pytest.mark.parametrize(
    "key",
    [
        None,
        b"nonce",
        42,
        "",
        "nonce",
        f"nonce:{TENANT}",
        f"nonce:{TENANT}:short",
        f"nonce:{TENANT}:{'x' * 65}",
        f"nonce:{TENANT}:{NONCE}:extra",
        f"nonce:{TENANT.upper()}:{NONCE}",
        f"nonce:{TENANT.replace('-', '')}:{NONCE}",
        f"nonce:not-a-uuid:{NONCE}",
        f"token:{TENANT}:{NONCE}",
        f"action:{TENANT}:{HASH}",
        f"action:{TENANT}::{HASH}",
        f"action:{TENANT}:act:{'b' * 63}",
        f"action:{TENANT}:act:{'B' * 64}",
        f"action:{TENANT}:{'x' * 65}:{HASH}",
        f"action:{TENANT}:bad id:{HASH}",
        "nonce:" + TENANT + ":" + "x" * 300,
    ],
)
def test_malformed_keys_are_refused(key: object) -> None:
    with pytest.raises(NonceLedgerError) as e:
        parse_key(key)
    assert e.value.code == "BAD_KEY"


def test_every_key_the_real_verifier_builds_parses() -> None:
    seen: list[str] = []

    class Recording(InMemoryNonceLedger):
        def consume(self, key: str, expires_at: datetime) -> bool:
            seen.append(key)
            return super().consume(key, expires_at)

    v = ApprovalVerifier(KEYS, Recording(lambda: NOW), lambda: NOW)
    assert v.verify(_token(), CALLER, ACTION, _view()).allowed
    assert len(seen) == 2
    kinds = [parse_key(k).kind for k in seen]
    assert kinds == ["NONCE", "ACTION"]
    assert all(str(parse_key(k).key_tenant) == TENANT for k in seen)


# ---- consume mapping and fail-closed ---------------------------------------------------------
def test_first_use_and_replay_follow_the_database_answer() -> None:
    led, conn = ledger(True, False)
    assert led.consume(f"nonce:{TENANT}:{NONCE}", EXPIRES) is True
    assert led.consume(f"nonce:{TENANT}:{NONCE}", EXPIRES) is False
    assert len(conn.params) == 2


def test_no_raw_nonce_token_or_preview_content_reaches_the_database() -> None:
    led, conn = ledger(True, True)
    assert _verify(led).allowed
    blob = repr(conn.params) + " ".join(conn.sql)
    assert NONCE not in blob and "fm1." not in blob
    assert HASH not in blob  # the preview hash is hashed into the key, never stored as such
    kinds = {p["kind"] for p in conn.params}
    assert kinds == {"NONCE", "ACTION"}
    assert {p["action"] for p in conn.params} == {None, ACTION}
    assert all(len(p["hash"]) == 64 for p in conn.params)


@pytest.mark.parametrize("answer", [None, 1, 0, "t", "true", [True]])
def test_an_unexpected_answer_fails_closed(answer: object) -> None:
    led, _ = ledger(answer)
    with pytest.raises(NonceLedgerError) as e:
        led.consume(f"nonce:{TENANT}:{NONCE}", EXPIRES)
    assert e.value.code == "BAD_ANSWER"


@pytest.mark.parametrize(
    ("sqlstate", "code"),
    [
        ("FM034", "TENANT_SCOPE"),
        ("42501", "TENANT_SCOPE"),
        ("FM031", "EXPIRY_WINDOW"),
        ("55P03", "LOCK_TIMEOUT"),
        ("08006", "DB_ERROR"),
        ("XX000", "DB_ERROR"),
    ],
)
def test_database_errors_map_to_a_short_code(sqlstate: str, code: str) -> None:
    err = DBAPIError("SELECT secret", {"k": NONCE}, Boom(sqlstate))
    led, _ = ledger(err)
    with pytest.raises(NonceLedgerError) as e:
        led.consume(f"nonce:{TENANT}:{NONCE}", EXPIRES)
    assert e.value.code == code
    assert NONCE not in repr(e.value) and e.value.__cause__ is None


def test_a_dead_connection_or_missing_scope_fails_closed() -> None:
    @contextmanager
    def broken() -> Iterator[Any]:
        raise ConnectionError("cannot connect")
        yield

    with pytest.raises(NonceLedgerError) as e:
        DbNonceLedger(broken).consume(f"nonce:{TENANT}:{NONCE}", EXPIRES)
    assert e.value.code == "DB_ERROR"
    led, _ = ledger(RuntimeError("driver bug"))
    with pytest.raises(NonceLedgerError):
        led.consume(f"nonce:{TENANT}:{NONCE}", EXPIRES)


@pytest.mark.parametrize("bad", [datetime(2026, 12, 10, 6, 0), "2026-12-10", None, 0])
def test_a_naive_or_missing_expiry_is_refused_before_any_statement(bad: Any) -> None:
    led, conn = ledger(True)
    with pytest.raises(NonceLedgerError) as e:
        led.consume(f"nonce:{TENANT}:{NONCE}", bad)
    assert e.value.code == "BAD_EXPIRY" and not conn.sql


def test_a_bad_key_never_reaches_the_database() -> None:
    led, conn = ledger(True)
    with pytest.raises(NonceLedgerError):
        led.consume("nonce:oops", EXPIRES)
    assert not conn.sql


# ---- the verifier denies on every ledger failure ---------------------------------------------
def test_verifier_allows_only_when_both_keys_are_first_use() -> None:
    led, _ = ledger(True, True)
    assert _verify(led).allowed


def test_verifier_replay_is_denied_without_the_second_key() -> None:
    led, conn = ledger(False)
    d = _verify(led)
    assert not d.allowed and d.reason is Reason.REPLAY and d.public_code == "DENIED"
    assert len(conn.params) == 1


def test_verifier_second_token_for_same_preview_is_denied() -> None:
    led, _ = ledger(True, False)
    d = _verify(led)
    assert not d.allowed and d.reason is Reason.REPLAY


@pytest.mark.parametrize(
    "answers",
    [
        [DBAPIError("s", {}, Boom("08006"))],
        [True, DBAPIError("s", {}, Boom("55P03"))],
        [RuntimeError("x")],
        [True, None],
    ],
)
def test_verifier_denies_on_any_ledger_error(answers: list[object]) -> None:
    led, _ = ledger(*answers)
    d = _verify(led)
    assert not d.allowed and d.reason is Reason.LEDGER_ERROR and d.public_code == "DENIED"


def test_a_token_for_another_tenant_key_cannot_even_be_parsed_as_the_session_tenant() -> None:
    # The database compares the key's tenant with the session tenant (proved in the DB tests);
    # here, the key keeps the tenant the verifier bound it to, not any default.
    other = str(uuid4())
    assert str(parse_key(f"nonce:{other}:{NONCE}").key_tenant) == other != TENANT
