"""Immutable content-addressed raw source snapshots on local disk (public source data only)."""

import hashlib
import os
import re
import tempfile
from pathlib import Path

from farmmargin.domain.sources.batch import RawPayload

_COMPONENT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._=-]{0,127}$")


class RawStore:
    def __init__(self, root: Path) -> None:
        self._root = root.resolve()

    def _path(self, key: str) -> Path:
        parts = key.split("/")
        if len(parts) != 3 or not all(_COMPONENT.fullmatch(p) and ".." not in p for p in parts):
            raise ValueError("Invalid raw storage key")
        path = self._root.joinpath(*parts).resolve()
        if not path.is_relative_to(self._root):
            raise ValueError("Raw storage key escapes the store root")
        return path

    def put(self, source_id: str, payload: RawPayload) -> str:
        """Atomically write once; an existing object must hash to the same digest."""
        if payload.outcome != "CONTENT" or payload.sha256 is None:
            raise ValueError("Only content payloads are stored")
        key = f"{source_id}/{payload.sha256[:2]}/{payload.sha256}.raw"
        path = self._path(key)
        if path.exists():
            self.read(key, payload.sha256)
            return key
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, temp = tempfile.mkstemp(dir=path.parent, prefix=".partial-")
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(payload.content)
                handle.flush()
                os.fsync(handle.fileno())
            os.chmod(temp, 0o444)
            os.replace(temp, path)
        except BaseException:
            Path(temp).unlink(missing_ok=True)
            raise
        return key

    def read(self, key: str, expected_sha256: str) -> bytes:
        body = self._path(key).read_bytes()
        if hashlib.sha256(body).hexdigest() != expected_sha256:
            raise ValueError("Raw snapshot checksum mismatch")
        return body
