"""P08 checkpoint store, pure parts: key ring, associated data, sealing, tamper and moved rows."""

from __future__ import annotations

import dataclasses
from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID

import pytest

from farmmargin.infrastructure.checkpoint_store import (
    CheckpointCorrupt,
    CheckpointKeys,
    CheckpointStoreError,
    SaveStatus,
    Sealed,
    aad,
    check_binding,
    seal,
    unseal,
)
from farmmargin.intelligence.graph import state as st
from farmmargin.intelligence.graph.state import AgentState, Checkpoint

pytestmark = pytest.mark.unit

TENANT = UUID("11111111-1111-4111-8111-111111111111")
OTHER = UUID("22222222-2222-4222-8222-222222222222")
NOW = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
HMAC_KEY = b"h" * 32
KEYS = CheckpointKeys("k1", {"k1": b"a" * 32})


def cp(seq: int = 1, tenant: UUID = TENANT, at: datetime = NOW) -> Checkpoint:
    state = AgentState(
        request_id="req-1", tenant_id=str(tenant), actor_id="u1", trace_id="trace-0001"
    )
    return st.save(state, HMAC_KEY, seq, at)


def sealed_of(c: Checkpoint, keys: CheckpointKeys = KEYS, tenant: UUID = TENANT) -> Sealed:
    return seal(keys, tenant, c)


def open_(c: Checkpoint, s: Sealed, keys: CheckpointKeys = KEYS, tenant: UUID = TENANT) -> str:
    return unseal(keys, tenant, c.thread_id, c.seq, c.saved_at, c.mac, s)


def test_round_trip_returns_the_exact_payload() -> None:
    c = cp()
    s = sealed_of(c)
    assert s.key_id == "k1" and len(s.nonce) == 12
    assert c.payload.encode() not in s.ciphertext  # sealed, not stored in clear
    assert open_(c, s) == c.payload


def test_every_seal_uses_a_fresh_nonce() -> None:
    c = cp()
    a, b = sealed_of(c), sealed_of(c)
    assert a.nonce != b.nonce and a.ciphertext != b.ciphertext


@pytest.mark.parametrize("bad", [b"", b"short", b"x" * 31, "a" * 32, None])
def test_keys_shorter_than_32_bytes_or_not_bytes_are_refused(bad: object) -> None:
    with pytest.raises(CheckpointStoreError) as e:
        CheckpointKeys("k1", {"k1": bad})  # type: ignore[dict-item]
    assert e.value.code == "BAD_KEY"


def test_key_ring_validation() -> None:
    with pytest.raises(CheckpointStoreError, match="BAD_KEY"):
        CheckpointKeys("missing", {"k1": b"a" * 32})
    with pytest.raises(CheckpointStoreError, match="BAD_KEY_ID"):
        CheckpointKeys("k 1", {"k 1": b"a" * 32})
    with pytest.raises(CheckpointStoreError, match="BAD_KEY_ID"):
        CheckpointKeys("a|b", {"a|b": b"a" * 32})
    longer = CheckpointKeys("k1", {"k1": b"z" * 64})  # 32 bytes or more is accepted
    c = cp()
    assert open_(c, sealed_of(c, longer), longer) == c.payload


def test_key_ring_is_read_only_and_never_prints_a_key() -> None:
    raw = {"k1": b"secretsecretsecretsecretsecretse"}
    keys = CheckpointKeys("k1", raw)
    raw["k2"] = b"b" * 32  # later changes to the caller's dict do not reach the ring
    assert "k2" not in keys.keys
    with pytest.raises(TypeError):
        keys.keys["k3"] = b"c" * 32  # type: ignore[index]
    assert "secret" not in repr(keys) and "redacted" in repr(keys)


def test_wrong_key_does_not_open() -> None:
    c = cp()
    s = sealed_of(c)
    with pytest.raises(CheckpointCorrupt):
        open_(c, s, CheckpointKeys("k1", {"k1": b"b" * 32}))


def test_unknown_key_id_is_a_typed_error() -> None:
    c = cp()
    s = sealed_of(c)
    with pytest.raises(CheckpointStoreError) as e:
        open_(c, s, CheckpointKeys("k2", {"k2": b"a" * 32}))
    assert e.value.code == "UNKNOWN_KEY"


def test_rotation_new_rows_use_the_active_key_and_old_rows_still_open() -> None:
    old = CheckpointKeys("k1", {"k1": b"a" * 32})
    ring = CheckpointKeys("k2", {"k1": b"a" * 32, "k2": b"b" * 32})
    c = cp()
    before, after = sealed_of(c, old), sealed_of(c, ring)
    assert (before.key_id, after.key_id) == ("k1", "k2")
    assert open_(c, before, ring) == c.payload == open_(c, after, ring)


def test_same_secret_under_a_different_key_id_derives_a_different_cipher() -> None:
    c = cp()
    s = sealed_of(c)
    relabelled = CheckpointKeys("k9", {"k9": b"a" * 32})
    with pytest.raises(CheckpointCorrupt):
        open_(c, dataclasses.replace(s, key_id="k9"), relabelled)


def test_tampered_ciphertext_nonce_or_truncation_is_corrupt() -> None:
    c = cp()
    s = sealed_of(c)
    flipped = bytes([s.ciphertext[0] ^ 1]) + s.ciphertext[1:]
    for bad in (
        dataclasses.replace(s, ciphertext=flipped),
        dataclasses.replace(s, ciphertext=s.ciphertext[:-1]),
        dataclasses.replace(s, nonce=bytes([s.nonce[0] ^ 1]) + s.nonce[1:]),
        dataclasses.replace(s, nonce=s.nonce[:-1]),
    ):
        with pytest.raises(CheckpointCorrupt):
            open_(c, bad if bad.nonce else s)


def test_a_ciphertext_moved_to_another_row_does_not_open() -> None:
    c = cp(seq=1)
    s = sealed_of(c)
    moved = [
        dict(seq=2),
        dict(thread_id=st.thread_id("t-other", "req-1")),
        dict(saved_at=NOW + timedelta(seconds=1)),
        dict(mac="0" * 64),
    ]
    for change in moved:
        row = dataclasses.replace(c, **change)  # type: ignore[arg-type]
        with pytest.raises(CheckpointCorrupt):
            open_(row, s)
    with pytest.raises(CheckpointCorrupt):
        open_(c, s, tenant=OTHER)  # another tenant


def test_aad_is_canonical_unambiguous_and_binds_every_field() -> None:
    c = cp()
    base = aad(TENANT, c.thread_id, c.seq, c.saved_at, "k1", c.mac)
    assert base.split(b"|")[:2] == [b"farmmargin.agent_checkpoint.v1", str(TENANT).encode()]
    assert len(base.split(b"|")) == 7
    # saved_at in another zone is the same instant, so the same associated data
    ist = c.saved_at.astimezone(timezone_ist())
    assert aad(TENANT, c.thread_id, c.seq, ist, "k1", c.mac) == base
    variants = [
        aad(OTHER, c.thread_id, c.seq, c.saved_at, "k1", c.mac),
        aad(TENANT, st.thread_id("x", "y"), c.seq, c.saved_at, "k1", c.mac),
        aad(TENANT, c.thread_id, c.seq + 1, c.saved_at, "k1", c.mac),
        aad(TENANT, c.thread_id, c.seq, c.saved_at + timedelta(microseconds=1), "k1", c.mac),
        aad(TENANT, c.thread_id, c.seq, c.saved_at, "k2", c.mac),
        aad(TENANT, c.thread_id, c.seq, c.saved_at, "k1", "f" * 64),
    ]
    assert len({base, *variants}) == 7


def timezone_ist() -> timezone:
    return timezone(timedelta(hours=5, minutes=30))


@pytest.mark.parametrize(
    "args,code",
    [
        (dict(tenant="t"), "BAD_TENANT"),
        (dict(thread_id="th-x"), "BAD_THREAD"),
        (dict(thread_id="th-" + "A" * 40), "BAD_THREAD"),
        (dict(seq=-1), "BAD_SEQ"),
        (dict(seq=True), "BAD_SEQ"),
        (dict(seq=2**63), "BAD_SEQ"),
        (dict(saved_at=datetime(2026, 12, 10)), "NAIVE_TIME"),
        (dict(key_id="a|b"), "BAD_KEY_ID"),
        (dict(mac="abc"), "BAD_MAC"),
    ],
)
def test_aad_refuses_malformed_fields(args: dict[str, object], code: str) -> None:
    c = cp()
    ok: dict[str, object] = dict(
        tenant=TENANT, thread_id=c.thread_id, seq=1, saved_at=NOW, key_id="k1", mac=c.mac
    )
    with pytest.raises(CheckpointStoreError) as e:
        aad(**{**ok, **args})  # type: ignore[arg-type]
    assert e.value.code == code


def test_sealing_refuses_an_empty_or_oversized_payload() -> None:
    c = cp()
    for payload in ("", "x" * (st.MAX_PAYLOAD_BYTES + 1)):
        with pytest.raises(CheckpointStoreError, match="BAD_PAYLOAD"):
            seal(KEYS, TENANT, dataclasses.replace(c, payload=payload))
    big = dataclasses.replace(c, payload="x" * st.MAX_PAYLOAD_BYTES)
    assert unseal(KEYS, TENANT, c.thread_id, c.seq, c.saved_at, c.mac, seal(KEYS, TENANT, big)) == (
        big.payload
    )


def test_errors_never_carry_the_payload() -> None:
    c = cp()
    s = sealed_of(c)
    with pytest.raises(CheckpointCorrupt) as e:
        open_(c, dataclasses.replace(s, ciphertext=s.ciphertext[:-1]))
    assert c.payload not in str(e.value) and e.value.__cause__ is None


def test_binding_accepts_only_this_tenants_state_and_its_own_thread() -> None:
    assert check_binding(TENANT, cp()) is None
    assert check_binding(OTHER, cp()) is SaveStatus.TENANT_MISMATCH  # state of another tenant
    forged = dataclasses.replace(cp(), thread_id=st.thread_id(str(TENANT), "req-2"))
    assert check_binding(TENANT, forged) is SaveStatus.THREAD_MISMATCH
    for payload in ("{", "[]", '{"tenant_id": "x"}', "null"):
        with pytest.raises(CheckpointStoreError, match="BAD_PAYLOAD"):
            check_binding(TENANT, dataclasses.replace(cp(), payload=payload))
