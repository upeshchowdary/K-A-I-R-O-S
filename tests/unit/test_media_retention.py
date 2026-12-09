"""P06 farm media retention: erasure reasons, reference counting, grace period, safe deletion.

Only synthetic bytes are written, into pytest's temporary directory.
"""

import hashlib
import json
import os
import stat
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st
from scripts import media_retention as cli

from farmmargin.application.media_retention import (
    NO_REFS,
    POLICY_VERSION,
    ObjectRefs,
    RetentionReport,
    classify_object,
    is_aged,
    lapse_reason,
    validate_grace,
)
from farmmargin.core.clock import INDIA_TZ
from farmmargin.infrastructure.object_store import (
    LocalContentStore,
    UnsafeObjectPath,
    is_partial,
    is_plain,
    media_root,
    object_address,
)

pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 9, 6, 0, tzinfo=UTC)
DAY = timedelta(hours=24)
SHA = hashlib.sha256(b"synthetic").hexdigest()


def _link_dir(target: Path, link: Path) -> None:
    """A directory link: a junction on Windows (no privilege needed), a symlink elsewhere."""
    if sys.platform == "win32":
        import _winapi

        _winapi.CreateJunction(str(target), str(link))
    else:
        os.symlink(target, link, target_is_directory=True)


# --- erasure reason -----------------------------------------------------------------------------


def test_lapse_reason_follows_whichever_came_first() -> None:
    later = NOW + DAY
    assert lapse_reason(None, later, NOW) is None  # active
    assert lapse_reason(NOW - DAY, later, NOW) == "CONSENT_REVOKED"
    assert lapse_reason(None, NOW, NOW) == "CONSENT_EXPIRED"  # expiry instant is not active
    assert lapse_reason(None, NOW - DAY, NOW) == "CONSENT_EXPIRED"
    # Revoked after it had already expired: expiry came first.
    assert lapse_reason(NOW, NOW - DAY, NOW) == "CONSENT_EXPIRED"
    assert lapse_reason(NOW - DAY, NOW - DAY, NOW) == "CONSENT_EXPIRED"
    # An IST instant is the same instant as its UTC form.
    ist = (NOW - DAY).astimezone(INDIA_TZ)
    assert lapse_reason(ist, later, NOW) == "CONSENT_REVOKED"
    with pytest.raises(ValueError, match="timezone-aware"):
        lapse_reason(None, later.replace(tzinfo=None), NOW)
    with pytest.raises(ValueError, match="timezone-aware"):
        lapse_reason(NOW.replace(tzinfo=None), later, NOW)


# --- reference counting -------------------------------------------------------------------------


def test_object_refs_are_consistent_counts() -> None:
    ObjectRefs(3, 2, 1)
    for bad in ((1, 2, 0), (2, 1, 2), (-1, 0, 0), (1, 1, -1)):
        with pytest.raises(ValueError):
            ObjectRefs(*bad)


def test_shared_object_is_released_only_when_every_farm_record_is_erased() -> None:
    old = NOW - 10 * DAY
    # Farm A erased, farm B still live: the bytes stay (dry run and real run agree).
    for dry in (False, True):
        assert classify_object(ObjectRefs(2, 1, 1), old, NOW, DAY, dry_run=dry) == (
            "KEEP_REFERENCED"
        )
    # Both erased: released, whatever the file age (a fresh file has no grace once erased).
    assert classify_object(ObjectRefs(2, 0, 0), NOW, NOW, DAY, dry_run=False) == "RELEASE"
    # Lapsed but not yet erased: a real run waits for the erasure record; a dry run predicts it.
    assert classify_object(ObjectRefs(1, 1, 0), old, NOW, DAY, dry_run=False) == "KEEP_REFERENCED"
    assert classify_object(ObjectRefs(1, 1, 0), old, NOW, DAY, dry_run=True) == "RELEASE"


@pytest.mark.property
@given(
    total=st.integers(0, 6),
    erased=st.integers(0, 6),
    lapsed=st.integers(0, 6),
    age_h=st.integers(-48, 96),
    dry=st.booleans(),
)
def test_no_live_reference_is_ever_released(
    total: int, erased: int, lapsed: int, age_h: int, dry: bool
) -> None:
    erased = min(erased, total)
    unerased = total - erased
    live = max(unerased - lapsed, 0)
    refs = ObjectRefs(total, unerased, live)
    action = classify_object(refs, NOW - timedelta(hours=age_h), NOW, DAY, dry_run=dry)
    if action in ("RELEASE", "DELETE_ORPHAN"):
        assert live == 0 and (dry or unerased == 0)
    if total == 0:
        assert action == ("DELETE_ORPHAN" if age_h >= 24 else "KEEP_YOUNG")


# --- grace period -------------------------------------------------------------------------------


def test_orphans_wait_out_the_grace_period_by_file_time() -> None:
    assert classify_object(NO_REFS, NOW - DAY, NOW, DAY, dry_run=False) == "DELETE_ORPHAN"
    young = NOW - DAY + timedelta(seconds=1)
    assert classify_object(NO_REFS, young, NOW, DAY, dry_run=False) == "KEEP_YOUNG"
    # A file time in the future (clock skew, copied files) is never treated as old.
    assert classify_object(NO_REFS, NOW + 365 * DAY, NOW, DAY, dry_run=False) == "KEEP_YOUNG"
    assert is_aged(NOW - 2 * timedelta(hours=1), NOW, timedelta(hours=1))
    for bad in (timedelta(0), timedelta(minutes=59), timedelta(days=31), -DAY):
        with pytest.raises(ValueError, match="Grace period"):
            validate_grace(bad)
    with pytest.raises(ValueError, match="timezone-aware"):
        is_aged(NOW.replace(tzinfo=None), NOW, DAY)


# --- store layout and link refusal --------------------------------------------------------------


def test_only_the_content_address_layout_is_considered() -> None:
    assert object_address(SHA[:2], SHA) == SHA
    assert object_address("00", SHA) is None  # wrong shard
    assert object_address(SHA[:2].upper(), SHA.upper()) is None
    assert object_address(SHA[:2], SHA + ".jpg") is None
    assert object_address(SHA[:2], SHA[:-1]) is None
    assert object_address("..", SHA) is None and object_address(SHA[:2], "..") is None
    assert object_address(SHA[:2], f"{SHA}/../x") is None
    assert is_partial("ab", ".incoming-k2_9xq1z") and not is_partial("ab", ".incoming-")
    assert not is_partial("..", ".incoming-abc") and not is_partial("ab", ".incoming-../x")
    assert not is_partial("ab", "incoming-abc") and not is_partial("ab", SHA)


def test_links_and_reparse_points_are_never_plain() -> None:
    assert is_plain(stat.S_IFREG | 0o600, directory=False)
    assert is_plain(stat.S_IFDIR | 0o700, directory=True)
    assert not is_plain(stat.S_IFDIR | 0o700, directory=False)
    assert not is_plain(stat.S_IFREG | 0o600, directory=True)
    assert not is_plain(stat.S_IFLNK | 0o777, directory=False)
    assert not is_plain(stat.S_IFLNK | 0o777, directory=True)
    assert not is_plain(stat.S_IFREG | 0o600, 0xA000000C, directory=False)  # Windows symlink
    assert not is_plain(stat.S_IFDIR | 0o700, 0xA0000003, directory=True)  # Windows junction
    assert not is_plain(stat.S_IFIFO | 0o600, directory=False)


def test_scan_classifies_without_following_anything(tmp_path: Path) -> None:
    store = LocalContentStore(media_root(tmp_path))
    assert list(store.scan()) == []  # nothing stored yet is not an error
    sha = store.put(b"synthetic-object")
    root = store.root
    (root / sha[:2] / ".incoming-ab12_cd3").write_bytes(b"partial")
    (root / sha[:2] / "notes.txt").write_bytes(b"junk")
    (root / "zz").mkdir()
    (root / "zz" / SHA).write_bytes(b"wrong shard name")
    (root / SHA[:2]).mkdir(exist_ok=True)
    (root / SHA[:2] / SHA).mkdir()  # a directory under an object name
    (root / "loose.bin").write_bytes(b"x")
    entries = list(store.scan())
    kinds = sorted(e.kind for e in entries)
    assert kinds == ["IGNORED"] * 4 + ["OBJECT", "PARTIAL"]
    obj = next(e for e in entries if e.kind == "OBJECT")
    assert obj.sha256 == sha and obj.modified_at is not None
    assert obj.modified_at.tzinfo is UTC
    part = next(e for e in entries if e.kind == "PARTIAL")
    assert part.partial == (sha[:2], ".incoming-ab12_cd3")


def test_delete_is_idempotent_and_confined_to_the_layout(tmp_path: Path) -> None:
    store = LocalContentStore(tmp_path / "media")
    assert store.delete(SHA) is False  # never stored: not an error
    sha = store.put(b"synthetic-object")
    assert store.delete(sha) is True and not store.exists(sha)
    assert store.delete(sha) is False  # second delete: already gone
    assert store.put(b"synthetic-object") == sha and store.exists(sha)  # re-upload rewrites
    for bad in ("../" + SHA[3:], SHA.upper(), "", SHA + "0"):
        with pytest.raises(ValueError):
            store.delete(bad)
    with pytest.raises(ValueError):
        store.delete_partial(sha[:2], sha)  # an object is never removed as a partial
    with pytest.raises(ValueError):
        store.delete_partial("..", ".incoming-abc")
    (store.root / sha[:2] / ".incoming-old1").write_bytes(b"partial")
    assert store.delete_partial(sha[:2], ".incoming-old1") is True
    assert store.delete_partial(sha[:2], ".incoming-old1") is False
    os.remove(store.root / sha[:2] / sha)
    (store.root / sha[:2] / sha).mkdir()
    with pytest.raises(UnsafeObjectPath):
        store.delete(sha)  # a directory where an object belongs is refused, not removed


def test_linked_shard_directory_is_neither_listed_nor_deleted_through(tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    victim = outside / SHA
    victim.write_bytes(b"not part of the media store")
    store = LocalContentStore(tmp_path / "media")
    store.root.mkdir(parents=True)
    _link_dir(outside, store.root / SHA[:2])
    assert [e.kind for e in store.scan()] == ["IGNORED"]
    with pytest.raises(UnsafeObjectPath):
        store.delete(SHA)
    assert victim.read_bytes() == b"not part of the media store"


def test_media_root_swapped_for_a_link_is_refused(tmp_path: Path) -> None:
    store = LocalContentStore(tmp_path / "media")
    sha = store.put(b"synthetic-object")
    elsewhere = tmp_path / "elsewhere"
    (elsewhere / sha[:2]).mkdir(parents=True)
    (elsewhere / sha[:2] / sha).write_bytes(b"synthetic-object")
    os.remove(store.root / sha[:2] / sha)
    (store.root / sha[:2]).rmdir()
    store.root.rmdir()
    _link_dir(elsewhere, store.root)  # the root is replaced by a link after start-up
    with pytest.raises(UnsafeObjectPath):
        list(store.scan())
    with pytest.raises(UnsafeObjectPath):
        store.delete(sha)
    assert (elsewhere / sha[:2] / sha).exists()


def test_symlinked_object_file_is_ignored_and_not_followed(tmp_path: Path) -> None:
    store = LocalContentStore(tmp_path / "media")
    (store.root / SHA[:2]).mkdir(parents=True)
    target = tmp_path / "secret.bin"
    target.write_bytes(b"outside")
    try:
        os.symlink(target, store.root / SHA[:2] / SHA)
    except OSError:
        pytest.skip("File symlinks need a privilege this Windows account does not hold")
    assert [e.kind for e in store.scan()] == ["IGNORED"]
    with pytest.raises(UnsafeObjectPath):
        store.delete(SHA)
    assert target.read_bytes() == b"outside"


# --- report and CLI -----------------------------------------------------------------------------


def test_report_carries_counts_only() -> None:
    report = RetentionReport(dry_run=True, grace_hours=24)
    report.erasures.add("CONSENT_REVOKED")
    report.erasures.add("CONSENT_EXPIRED")
    doc = report.model_dump(mode="json")
    assert doc["policy_version"] == POLICY_VERSION
    assert doc["erasures"] == {"consent_revoked": 1, "consent_expired": 1}
    leaves = [v for section in ("erasures", "objects") for v in doc[section].values()]
    assert all(isinstance(v, int) for v in leaves)
    assert set(doc) == {"policy_version", "dry_run", "grace_hours", "erasures", "objects"}


def test_cli_bounds_and_missing_configuration(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    args = cli.parse_args([])
    assert (args.dry_run, args.grace_hours, args.batch) == (False, 24, 500)
    assert cli.parse_args(["--dry-run", "--grace-hours", "720"]).grace_hours == 720
    for bad in (["--grace-hours", "0"], ["--grace-hours", "721"], ["--batch", "0"]):
        with pytest.raises(SystemExit):
            cli.parse_args(bad)
    monkeypatch.chdir(tmp_path)  # no .env here
    monkeypatch.delenv("FARMMARGIN_MIGRATION_DATABASE_URL", raising=False)
    assert cli.main(["--dry-run"]) == 2
    out = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert out == {"error": "FARMMARGIN_MIGRATION_DATABASE_URL is not configured"}
