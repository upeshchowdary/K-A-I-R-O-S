"""Local content-addressed object store for re-encoded media (no external writes).

An object's path comes only from its SHA-256 (`<root>/<sha[0:2]>/<sha>`); no file name, user text
or tenant input is ever part of a path. Writes are atomic (temporary file in the same directory,
fsync, rename), so a crash never leaves a partial object under a valid name. Reads re-hash the
bytes, so an edited or damaged object fails closed. Objects are written before the database row
that names them; an object without a row (a failed insert) is unreachable and safe to sweep.

Retention (`scan`, `delete`, `delete_partial`) never follows a link: a symbolic link, a Windows
junction or any other reparse point below the root is neither listed nor deleted through, and
only names in the `<sha[0:2]>/<sha>` layout (or a crashed write's `.incoming-` file in a shard
directory) are ever considered.
"""

import hashlib
import os
import re
import stat
import tempfile
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal, Protocol

_SHA = re.compile(r"[0-9a-f]{64}")
_SHARD = re.compile(r"[0-9a-f]{2}")
_PARTIAL = re.compile(r"\.incoming-[A-Za-z0-9_]{1,32}")  # tempfile.mkstemp names from `put`
MEDIA_SUBDIR = "media"


def media_root(object_store_root: Path) -> Path:
    """Where farm images live under the configured object store root (app and retention job)."""
    return object_store_root / MEDIA_SUBDIR


def object_address(shard: str, name: str) -> str | None:
    """The SHA-256 an entry `<shard>/<name>` stores, or None when it is not in the layout."""
    if _SHARD.fullmatch(shard) and _SHA.fullmatch(name) and name[:2] == shard:
        return name
    return None


def is_partial(shard: str, name: str) -> bool:
    """A temporary file left by a write that crashed before its rename."""
    return bool(_SHARD.fullmatch(shard) and _PARTIAL.fullmatch(name))


def is_plain(mode: int, reparse_tag: int = 0, *, directory: bool) -> bool:
    """A real file or directory: not a link, junction or other reparse point."""
    if reparse_tag or stat.S_ISLNK(mode):
        return False
    return stat.S_ISDIR(mode) if directory else stat.S_ISREG(mode)


def _plain(st: os.stat_result, *, directory: bool) -> bool:
    return is_plain(st.st_mode, getattr(st, "st_reparse_tag", 0), directory=directory)


class UnsafeObjectPath(RuntimeError):
    """A retention step met a link or a non-regular entry where an object belongs; it refused."""


EntryKind = Literal["OBJECT", "PARTIAL", "IGNORED"]


@dataclass(frozen=True)
class StoredEntry:
    kind: EntryKind
    sha256: str | None  # OBJECT only
    partial: tuple[str, str] | None  # PARTIAL only: (shard, name)
    modified_at: datetime | None  # None for IGNORED


class StoredObjectCorrupt(RuntimeError):
    """A stored object no longer matches its address."""


class ObjectMissing(LookupError):
    """No object is stored under this address."""


class ContentStore(Protocol):
    def put(self, data: bytes) -> str:
        """Store `data`; return its SHA-256 address. Idempotent."""
        ...

    def get(self, sha256: str) -> bytes:
        """The bytes stored under `sha256`, verified against it."""
        ...

    def exists(self, sha256: str) -> bool: ...


class LocalContentStore:
    def __init__(self, root: Path) -> None:
        self._root = root.resolve()

    @property
    def root(self) -> Path:
        return self._root

    def _path(self, sha256: str) -> Path:
        if not _SHA.fullmatch(sha256):
            raise ValueError("Object address must be a lowercase SHA-256 hex digest")
        return self._root / sha256[:2] / sha256

    def exists(self, sha256: str) -> bool:
        return self._path(sha256).is_file()

    def get(self, sha256: str) -> bytes:
        try:
            data = self._path(sha256).read_bytes()
        except FileNotFoundError:
            raise ObjectMissing("Object not found") from None
        if hashlib.sha256(data).hexdigest() != sha256:
            raise StoredObjectCorrupt("Stored object failed integrity check")
        return data

    def put(self, data: bytes) -> str:
        if not data:
            raise ValueError("Empty objects are not stored")
        sha256 = hashlib.sha256(data).hexdigest()
        path = self._path(sha256)
        if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == sha256:
            return sha256  # already stored intact
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".incoming-")
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(tmp, path)  # also repairs a damaged object with the verified bytes
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
        return sha256

    def scan(self) -> Iterator[StoredEntry]:
        """Every entry two levels below the root, classified; nothing is followed or opened."""
        try:
            if not _plain(os.lstat(self._root), directory=True):
                raise UnsafeObjectPath("Media root is not a plain directory")
        except FileNotFoundError:
            return  # nothing was ever stored
        with os.scandir(self._root) as shards:
            for shard in shards:
                if not (_SHARD.fullmatch(shard.name) and self._entry_is_dir(shard)):
                    yield StoredEntry("IGNORED", None, None, None)
                    continue
                with os.scandir(shard.path) as names:
                    for entry in names:
                        yield self._classify(shard.name, entry)

    @staticmethod
    def _entry_is_dir(entry: os.DirEntry[str]) -> bool:
        if entry.is_symlink() or entry.is_junction():
            return False
        return _plain(entry.stat(follow_symlinks=False), directory=True)

    @staticmethod
    def _classify(shard: str, entry: os.DirEntry[str]) -> StoredEntry:
        ignored = StoredEntry("IGNORED", None, None, None)
        if entry.is_symlink() or entry.is_junction():
            return ignored
        st = entry.stat(follow_symlinks=False)
        if not _plain(st, directory=False):
            return ignored
        at = datetime.fromtimestamp(st.st_mtime, UTC)
        sha = object_address(shard, entry.name)
        if sha is not None:
            return StoredEntry("OBJECT", sha, None, at)
        if is_partial(shard, entry.name):
            return StoredEntry("PARTIAL", None, (shard, entry.name), at)
        return ignored

    def _unlink(self, path: Path) -> bool:
        """Remove one plain file in a plain shard directory; False when it is already gone."""
        try:
            if not _plain(os.lstat(self._root), directory=True) or not _plain(
                os.lstat(path.parent), directory=True
            ):
                raise UnsafeObjectPath("Refusing to delete through a link")
            if not _plain(os.lstat(path), directory=False):
                raise UnsafeObjectPath("Refusing to delete a link or non-regular entry")
            os.unlink(path)  # never follows a final link (and the checks refused one)
        except FileNotFoundError:
            return False
        return True

    def delete(self, sha256: str) -> bool:
        """Remove the object stored under `sha256`. Idempotent: a missing object is not an error."""
        return self._unlink(self._path(sha256))

    def delete_partial(self, shard: str, name: str) -> bool:
        """Remove a crashed write's temporary file (never a stored object)."""
        if not is_partial(shard, name):
            raise ValueError("Not a partial write in the store layout")
        return self._unlink(self._root / shard / name)
