"""Local content-addressed object store for re-encoded media (no external writes).

An object's path comes only from its SHA-256 (`<root>/<sha[0:2]>/<sha>`); no file name, user text
or tenant input is ever part of a path. Writes are atomic (temporary file in the same directory,
fsync, rename), so a crash never leaves a partial object under a valid name. Reads re-hash the
bytes, so an edited or damaged object fails closed. Objects are written before the database row
that names them; an object without a row (a failed insert) is unreachable and safe to sweep.
"""

import hashlib
import os
import re
import tempfile
from pathlib import Path
from typing import Protocol

_SHA = re.compile(r"[0-9a-f]{64}")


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
