from __future__ import annotations

import base64
import hashlib
import hmac
import json
from datetime import UTC, datetime, timedelta, timezone

import pytest

from farmmargin.domain.execution import ActionEvent, ActionState
from farmmargin.intelligence.graph.preferences import ActorRole
from farmmargin.intelligence.mcp import approval as ap
from farmmargin.intelligence.mcp.approval import (
    ActionView,
    ApprovalVerifier,
    InMemoryNonceLedger,
    KeyRing,
    Reason,
    VerifiedCaller,
    mint_approval_token,
)

pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
K1 = b"k1-" + b"A" * 40
K2 = b"k2-" + b"B" * 40
HASH = "a" * 64
ACTION = "act-0001"
CALLER = VerifiedCaller("tenant-1", "farmer-1", ActorRole.FARMER, True)


class Clock:
    def __init__(self, t: datetime = NOW) -> None:
        self.t = t

    def __call__(self) -> datetime:
        return self.t


def ring(retired: frozenset[str] = frozenset()) -> KeyRing:
    return KeyRing({"k1": K1, "k2": K2}, "k1", retired)


def view(
    h: str = HASH, state: ActionState = "PREVIEWED", expires: timedelta = timedelta(hours=2)
) -> ActionView:
    return ActionView(ACTION, h, NOW + expires, state)


def mint(
    keys: KeyRing | None = None,
    who: VerifiedCaller = CALLER,
    life: timedelta = timedelta(minutes=10),
    iat: datetime = NOW,
    nonce: str | None = "n" * 22,
    h: str = HASH,
) -> str:
    return mint_approval_token(
        keys or ring(),
        who,
        action_id=ACTION,
        preview_hash=h,
        issued_at=iat,
        expires_at=iat + life,
        nonce=nonce,
    )


def verifier(keys: KeyRing | None = None, clock: Clock | None = None) -> ApprovalVerifier:
    c = clock or Clock()
    return ApprovalVerifier(keys or ring(), InMemoryNonceLedger(c), c)


def check(
    v: ApprovalVerifier,
    token: object,
    caller: VerifiedCaller = CALLER,
    action: ActionView | None = None,
    action_id: str = ACTION,
) -> ap.Decision:
    return v.verify(token, caller, action_id, action or view())


def denied(d: ap.Decision, reason: Reason) -> None:
    assert not d.allowed
    assert d.public_code == "DENIED"
    assert d.reason is reason


def forge(claims: dict[str, object], key: bytes = K1) -> str:
    """A validly signed token over arbitrary claims (key-holder forgery, to test strictness)."""
    payload = json.dumps(claims, sort_keys=True, separators=(",", ":")).encode()
    return sign_raw(payload, key)


def sign_raw(payload: bytes, key: bytes = K1) -> str:
    mac = hmac.new(key, ap._DOMAIN + payload, hashlib.sha256).digest()
    return f"fm1.{ap._b64e(payload)}.{ap._b64e(mac)}"


def claims_of(token: str) -> dict[str, object]:
    out = json.loads(base64.urlsafe_b64decode(token.split(".")[1] + "=="))
    assert isinstance(out, dict)
    return out


def test_happy_path_and_public_code() -> None:
    d = check(verifier(), mint())
    assert d.allowed and d.public_code == "OK" and d.reason is Reason.OK


def test_replay_is_denied() -> None:
    v, t = verifier(), mint()
    assert check(v, t).allowed
    denied(check(v, t), Reason.REPLAY)


def test_second_token_for_same_preview_is_denied() -> None:
    v = verifier()
    assert check(v, mint(nonce="a" * 22)).allowed
    denied(check(v, mint(nonce="b" * 22)), Reason.REPLAY)


def test_failed_check_does_not_consume_the_token() -> None:
    v, t = verifier(), mint()
    denied(check(v, t, action=view(h="b" * 64)), Reason.HASH_MISMATCH)
    assert check(v, t).allowed


def test_ledger_error_fails_closed() -> None:
    class Broken:
        def consume(self, key: str, expires_at: datetime) -> bool:
            raise RuntimeError("db down secret-dsn")

    v = ApprovalVerifier(ring(), Broken(), Clock())
    denied(check(v, mint()), Reason.LEDGER_ERROR)


def test_ledger_second_key_error_fails_closed() -> None:
    class Flaky:
        n = 0

        def consume(self, key: str, expires_at: datetime) -> bool:
            self.n += 1
            if self.n == 2:
                raise RuntimeError("boom")
            return True

    denied(check(ApprovalVerifier(ring(), Flaky(), Clock()), mint()), Reason.LEDGER_ERROR)


def test_ledger_entries_are_pruned_after_expiry() -> None:
    clock = Clock()
    ledger = InMemoryNonceLedger(clock)
    assert ledger.consume("k", NOW + timedelta(seconds=5))
    assert not ledger.consume("k", NOW + timedelta(seconds=5))
    clock.t = NOW + timedelta(seconds=5)
    assert ledger.consume("k", NOW + timedelta(seconds=99))


def test_tampered_payload_and_signature_denied() -> None:
    t = mint()
    head, payload, mac = t.split(".")
    other = claims_of(t) | {"action_id": "act-9999"}
    forged = f"{head}.{ap._b64e(ap._canonical(other))}.{mac}"
    denied(check(verifier(), forged), Reason.BAD_SIGNATURE)
    flipped = mac[:-2] + ("AA" if mac[-2:] != "AA" else "BB")
    denied(check(verifier(), f"{head}.{payload}.{flipped}"), Reason.BAD_SIGNATURE)


def test_wrong_key_denied() -> None:
    other = KeyRing({"k1": b"z" * 40}, "k1")
    denied(check(verifier(), mint(keys=other)), Reason.BAD_SIGNATURE)


def test_key_rotation_old_key_still_verifies_new_one_signs() -> None:
    old = KeyRing({"k1": K1}, "k1")
    t_old = mint(keys=old, nonce="o" * 22)
    rotated = KeyRing({"k1": K1, "k2": K2}, "k2")
    assert claims_of(mint(keys=rotated, nonce="p" * 22))["kid"] == "k2"
    v = verifier(rotated)
    assert check(v, t_old).allowed  # signed by k1, k1 still accepted
    assert check(v, mint(keys=rotated, nonce="q" * 22), action=view(h=HASH)).reason in (
        Reason.REPLAY,
    )  # k2 verifies too; only the once-per-preview rule stops it


def test_retired_and_unknown_key_denied() -> None:
    t = mint(keys=KeyRing({"k1": K1}, "k1"))
    retired = KeyRing({"k1": K1, "k2": K2}, "k2", frozenset({"k1"}))
    denied(check(verifier(retired), t), Reason.RETIRED_KEY)
    only_k2 = KeyRing({"k2": K2}, "k2")
    denied(check(verifier(only_k2), t), Reason.UNKNOWN_KEY)


def test_keyring_rules() -> None:
    with pytest.raises(ValueError):
        KeyRing({"k1": b"short"}, "k1")
    with pytest.raises(ValueError):
        KeyRing({"k1": K1}, "k2")
    with pytest.raises(ValueError):
        KeyRing({"k1": K1}, "k1", frozenset({"k1"}))
    with pytest.raises(ValueError):
        KeyRing({"k1": K1, "bad kid!": K2}, "k1")
    with pytest.raises(ValueError):
        KeyRing({"k1": K1}, "k1", frozenset({"zz"}))
    with pytest.raises(ValueError):
        ring().sign("k2", b"x")  # only the current key signs
    assert "AAAA" not in repr(ring()) and "k1-" not in repr(ring())


def test_expiry_and_exact_boundary() -> None:
    clock = Clock()
    v = verifier(clock=clock)
    t = mint(life=timedelta(minutes=5))
    clock.t = NOW + timedelta(minutes=5) - timedelta(seconds=1)
    assert check(v, t).allowed
    clock.t = NOW + timedelta(minutes=5)
    denied(check(v, mint(life=timedelta(minutes=5), nonce="x" * 22)), Reason.EXPIRED)


def test_iat_skew() -> None:
    v = verifier()
    ok = mint(iat=NOW + timedelta(seconds=60), nonce="s" * 22)
    assert check(v, ok).allowed
    late = mint(iat=NOW + timedelta(seconds=61), nonce="t" * 22)
    denied(check(v, late), Reason.NOT_YET_VALID)


def test_lifetime_cap_on_mint_and_on_verify() -> None:
    with pytest.raises(ValueError):
        mint(life=timedelta(minutes=15, seconds=1))
    with pytest.raises(ValueError):
        mint(life=timedelta(0))
    assert check(verifier(), mint(life=timedelta(minutes=15))).allowed
    iat = int(NOW.timestamp())
    long = forge(
        {**claims_of(mint()), "iat": iat, "exp": iat + 901}
    )  # a key holder who ignores the cap
    denied(check(verifier(), long), Reason.LIFETIME)


def test_ist_aware_times_are_equivalent_and_naive_refused() -> None:
    ist = timezone(timedelta(hours=5, minutes=30))
    t = mint(iat=NOW.astimezone(ist))
    assert claims_of(t)["iat"] == int(NOW.timestamp())
    assert check(verifier(), t).allowed
    with pytest.raises(ValueError):
        mint(iat=NOW.replace(tzinfo=None))
    with pytest.raises(ValueError):
        mint_approval_token(
            ring(), CALLER, action_id=ACTION, preview_hash=HASH, issued_at=NOW,
            expires_at=NOW.replace(tzinfo=None) + timedelta(minutes=1),
        )  # fmt: skip
    naive_clock = Clock(NOW.replace(tzinfo=None))
    denied(check(verifier(clock=naive_clock), mint()), Reason.CLOCK_NAIVE)
    naive_view = ActionView(
        ACTION, HASH, (NOW + timedelta(hours=1)).replace(tzinfo=None), "PREVIEWED"
    )
    denied(check(verifier(), mint(), action=naive_view), Reason.CLOCK_NAIVE)


def test_tenant_and_actor_bound_to_caller() -> None:
    t = mint()
    other_tenant = VerifiedCaller("tenant-2", "farmer-1", ActorRole.FARMER, True)
    other_actor = VerifiedCaller("tenant-1", "farmer-2", ActorRole.FARMER, True)
    denied(check(verifier(), t, caller=other_tenant), Reason.TENANT_MISMATCH)
    denied(check(verifier(), t, caller=other_actor), Reason.ACTOR_MISMATCH)


def test_action_id_must_equal_argument_and_stored_action() -> None:
    t = mint()
    denied(check(verifier(), t, action_id="act-9999"), Reason.ACTION_MISMATCH)
    other = ActionView("act-9999", HASH, NOW + timedelta(hours=1), "PREVIEWED")
    denied(check(verifier(), t, action=other), Reason.ACTION_MISMATCH)


def test_changed_preview_invalidates_approval() -> None:
    # a price, quantity or recipient edit gives a new preview hash
    denied(check(verifier(), mint(), action=view(h="b" * 64)), Reason.HASH_MISMATCH)


def test_scope_must_be_execute() -> None:
    t = forge({**claims_of(mint()), "scope": "read"})
    denied(check(verifier(), t), Reason.SCOPE)


@pytest.mark.parametrize(
    "role,authorized",
    [
        (ActorRole.MODEL, True),
        (ActorRole.SYSTEM, True),
        (ActorRole.MEMBER, True),
        (ActorRole.REVIEWER, True),
    ],
)
def test_non_human_or_unlisted_roles_cannot_approve(role: ActorRole, authorized: bool) -> None:
    who = VerifiedCaller("tenant-1", "farmer-1", role, authorized)
    with pytest.raises(ValueError):
        mint(who=who)
    # even a validly signed token is useless to such a caller
    t = forge(claims_of(mint()))
    denied(check(verifier(), t, caller=who), Reason.ACTOR_KIND)


def test_unauthorized_session_cannot_approve_or_execute() -> None:
    shared = VerifiedCaller("tenant-1", "farmer-1", ActorRole.FARMER, False)
    with pytest.raises(ValueError):
        mint(who=shared)
    denied(check(verifier(), mint(), caller=shared), Reason.NOT_AUTHORIZED)


def test_reviewer_allowed_only_when_configured() -> None:
    rev = VerifiedCaller("tenant-1", "staff-1", ActorRole.REVIEWER, True)
    roles = frozenset({ActorRole.FARMER, ActorRole.REVIEWER})
    t = mint_approval_token(
        ring(), rev, action_id=ACTION, preview_hash=HASH, issued_at=NOW,
        expires_at=NOW + timedelta(minutes=5), nonce="r" * 22, human_roles=roles,
    )  # fmt: skip
    c = Clock()
    v = ApprovalVerifier(ring(), InMemoryNonceLedger(c), c, human_roles=roles)
    assert check(v, t, caller=rev).allowed


@pytest.mark.parametrize("state", ["CANCELLED", "EXPIRED"])
def test_cancelled_or_expired_state_refused(state: ActionState) -> None:
    denied(check(verifier(), mint(), action=view(state=state)), Reason.ACTION_STATE)


def test_preview_expiry_refused_even_if_state_says_previewed() -> None:
    d = check(verifier(), mint(), action=view(expires=timedelta(0)))
    denied(d, Reason.PREVIEW_EXPIRED)


def test_oversized_and_non_string_tokens() -> None:
    denied(check(verifier(), "fm1." + "A" * 2048), Reason.TOO_LARGE)
    for bad in (None, 123, b"fm1.a.b", ["x"]):
        denied(check(verifier(), bad), Reason.NOT_A_STRING)
    assert len(mint()) < ap.MAX_TOKEN_BYTES


@pytest.mark.parametrize(
    "token",
    ["", "fm1.", "fm1..", "fm1.a.b.c", "fm1.onlyone", "x.y.z", "jwt-style.aaa.bbb"],
)
def test_malformed_structure(token: str) -> None:
    assert check(verifier(), token).reason in (Reason.MALFORMED, Reason.BAD_ENCODING)


def test_wrong_base64() -> None:
    _, payload, mac = mint().split(".")
    for bad in (payload + "=", payload + "!", "a+b/", payload[:-1] + "é", " " + payload):
        assert check(verifier(), f"fm1.{bad}.{mac}").reason in (
            Reason.BAD_ENCODING,
            Reason.MALFORMED,
        )
    # non-canonical trailing bits decode to the same bytes but are refused
    if len(payload) % 4 != 0:
        alt = payload[:-1] + ("B" if payload[-1] != "B" else "C")
        if ap._b64d(alt) is None:
            denied(check(verifier(), f"fm1.{alt}.{mac}"), Reason.BAD_ENCODING)
    denied(check(verifier(), f"fm1.{payload}.{mac[:-4]}"), Reason.BAD_ENCODING)  # short MAC


def test_extra_missing_and_duplicate_keys() -> None:
    base = claims_of(mint())
    denied(check(verifier(), forge({**base, "extra": 1})), Reason.CLAIM_SET)
    short = {k: v for k, v in base.items() if k != "nonce"}
    denied(check(verifier(), forge(short)), Reason.CLAIM_SET)
    dup = ap._canonical(base).decode().replace('"scope":"execute"', '"scope":"x","scope":"execute"')
    denied(check(verifier(), sign_raw(dup.encode())), Reason.DUPLICATE_KEY)


def test_algorithm_confusion_refused() -> None:
    base = claims_of(mint())
    denied(check(verifier(), forge({**base, "alg": "none"})), Reason.CLAIM_SET)
    denied(check(verifier(), forge({**base, "alg": "HS256", "typ": "JWT"})), Reason.CLAIM_SET)
    header = ap._b64e(b'{"alg":"none","typ":"JWT"}')
    unsigned = f"{header}.{ap._b64e(ap._canonical(base))}."
    assert not check(verifier(), unsigned).allowed
    assert not check(verifier(), f"fm1.{ap._b64e(ap._canonical(base))}.").allowed


@pytest.mark.parametrize("bad", [1.5, 1e3, "1789000000", True, None, [1], {"a": 1}])
def test_non_integer_timestamps_refused(bad: object) -> None:
    base = claims_of(mint())
    for field in ("iat", "exp"):
        t = forge({**base, field: bad})
        d = check(verifier(), t)
        assert not d.allowed and d.reason is Reason.CLAIM_VALUE


def test_non_finite_and_float_json_refused() -> None:
    base = claims_of(mint())
    raw = ap._canonical(base).decode().replace(f'"iat":{base["iat"]}', '"iat":NaN')
    assert check(verifier(), sign_raw(raw.encode())).reason is Reason.BAD_JSON
    raw = ap._canonical(base).decode().replace(f'"iat":{base["iat"]}', f'"iat":{base["iat"]}.0')
    assert check(verifier(), sign_raw(raw.encode())).reason is Reason.CLAIM_VALUE


def test_invalid_claim_values_and_non_canonical_payload() -> None:
    base = claims_of(mint())
    for key, val in (
        ("preview_hash", "A" * 64),
        ("preview_hash", "a" * 63),
        ("nonce", "short"),
        ("tenant_id", "bad id"),
        ("action_id", ""),
        ("kid", "k 1"),
    ):
        assert check(verifier(), forge({**base, key: val})).reason in (
            Reason.CLAIM_VALUE,
            Reason.BAD_SIGNATURE,
        )
    spaced = json.dumps(base, sort_keys=True).encode()  # valid claims, non-canonical bytes
    denied(check(verifier(), sign_raw(spaced)), Reason.CLAIM_VALUE)
    denied(check(verifier(), sign_raw(b"\xff\xfe")), Reason.BAD_JSON)
    denied(check(verifier(), sign_raw(b"[1,2]")), Reason.CLAIM_SET)
    denied(check(verifier(), sign_raw(b"[" * 600)), Reason.BAD_JSON)


def test_mint_validates_inputs_and_uses_random_nonce() -> None:
    with pytest.raises(ValueError):
        mint(h="not-a-hash")
    with pytest.raises(ValueError):
        mint(nonce="short")
    a, b = mint(nonce=None), mint(nonce=None)
    assert claims_of(a)["nonce"] != claims_of(b)["nonce"]
    assert set(claims_of(a)) == set(ap._CLAIMS)


def test_messages_never_echo_token_or_key_material() -> None:
    t = mint()
    d = check(verifier(), t[:-3] + "AAA")
    blob = repr(d) + str(d.reason) + d.public_code + repr(ring())
    assert t not in blob and "k1-" not in blob and K1.decode() not in blob


def test_verify_never_raises() -> None:
    class Weird(str):
        def startswith(self, *a: object, **k: object) -> bool:
            raise RuntimeError("secret")

    d = check(verifier(), Weird("fm1.a.b"))
    assert not d.allowed and d.public_code == "DENIED"


def test_action_view_from_preview_uses_state_and_expiry() -> None:
    class P:  # minimal stand-in carrying only what ActionView reads
        action_id = ACTION
        expires_at = NOW + timedelta(hours=1)

    live = ActionView.from_preview(P(), HASH, (), NOW)
    assert live.state == "PREVIEWED" and live.preview_hash == HASH
    cancelled = ActionView.from_preview(
        P(),
        HASH,
        (ActionEvent(seq=1, state="CANCELLED", at=NOW),),
        NOW,
    )
    assert cancelled.state == "CANCELLED"
    late = ActionView.from_preview(P(), HASH, (), NOW + timedelta(hours=2))
    assert late.state == "EXPIRED"
