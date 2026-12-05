"""Request correlation and trace identifier utilities."""

from __future__ import annotations

import re
from uuid import uuid4

CORRELATION_ID_RE = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


def new_correlation_id() -> str:
    """Generate a new opaque hex correlation identifier."""
    return uuid4().hex


def is_valid_correlation_id(candidate: str | None) -> bool:
    """Validate incoming correlation ID syntax to prevent log/header injection."""
    if not candidate:
        return False
    return bool(CORRELATION_ID_RE.match(candidate.strip()))


def resolve_correlation_id(header_value: str | None) -> str:
    """Reuse a safe incoming correlation ID or generate a fresh one."""
    if header_value and is_valid_correlation_id(header_value):
        return header_value.strip()
    return new_correlation_id()
