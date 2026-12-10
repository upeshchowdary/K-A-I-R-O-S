"""Reviewed model allowlist and deterministic eligibility (CD-P08-02).

Order of decisions: classify the payload first, then check the model. A model is eligible only if
it is on a reviewed allowlist, free or local (never paid or unknown cost), has the capability, the
locale and the context, and may receive that data class. PERSONAL and RESTRICTED data never leave
the device, whatever an entry says. Nothing here calls a provider or holds prompt text.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from enum import StrEnum

MAX_DEADLINE_S = 120.0
_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$")


class DataClass(StrEnum):
    PUBLIC = "PUBLIC"
    SYNTHETIC = "SYNTHETIC"
    INTERNAL = "INTERNAL"
    PERSONAL = "PERSONAL"
    RESTRICTED = "RESTRICTED"


_RANK = {
    DataClass.PUBLIC: 0,
    DataClass.SYNTHETIC: 0,
    DataClass.INTERNAL: 1,
    DataClass.PERSONAL: 2,
    DataClass.RESTRICTED: 3,
}
# Classes a reviewed remote model may ever receive; the rest stay on the device.
REMOTE_CEILING = frozenset({DataClass.PUBLIC, DataClass.SYNTHETIC, DataClass.INTERNAL})


def classify(*labels: DataClass | str | None) -> DataClass:
    """Highest class wins. No label, a missing label or an unknown label is RESTRICTED."""
    if not labels:
        return DataClass.RESTRICTED
    worst = DataClass.PUBLIC
    for raw in labels:
        try:
            c = DataClass(raw) if raw is not None else DataClass.RESTRICTED
        except ValueError:
            c = DataClass.RESTRICTED
        if _RANK[c] > _RANK[worst]:
            worst = c
    return worst


class Capability(StrEnum):
    TEXT = "text"
    TOOLS = "tools"
    VISION = "vision"
    ASR = "asr"
    TRANSLATION = "translation"
    JSON = "json"


class Location(StrEnum):
    LOCAL = "LOCAL"
    REMOTE = "REMOTE"


class Cost(StrEnum):
    LOCAL = "LOCAL"  # runs on our own hardware
    FREE = "FREE"  # free tier whose terms were reviewed
    PAID = "PAID"
    UNKNOWN = "UNKNOWN"


@dataclass(frozen=True)
class ModelEntry:
    provider: str
    model_id: str
    location: Location
    cost: Cost
    capabilities: frozenset[Capability]
    context_tokens: int
    max_output_tokens: int
    locales: frozenset[str]  # lower-case, e.g. "te-in" or "te"
    review_ref: str  # who reviewed this exact model id and when
    deadline_s: float = 30.0
    daily_token_cap: int = 100_000
    daily_request_cap: int = 1_000
    max_concurrency: int = 2
    remote_classes: frozenset[DataClass] = field(default_factory=frozenset)
    terms_ref: str = ""  # verified privacy and commercial terms, required for REMOTE
    approval_ref: str = ""  # owner approval, required before INTERNAL data goes remote

    @property
    def key(self) -> str:
        return f"{self.provider}/{self.model_id}"


def _pos_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v > 0


def entry_problems(e: ModelEntry) -> list[str]:
    p: list[str] = []
    if not _ID_RE.match(e.provider) or not _ID_RE.match(e.model_id):
        p.append("ID")
    if not e.review_ref.strip():
        p.append("REVIEW_REF")
    if e.cost in (Cost.PAID, Cost.UNKNOWN):
        p.append("COST_NOT_FREE")  # unknown pricing is refused, paid is never auto-routed
    if (e.location is Location.LOCAL) != (e.cost is Cost.LOCAL):
        p.append("LOCATION_COST_MISMATCH")
    if not e.capabilities:
        p.append("CAPABILITIES")
    if not e.locales or any(not x or x != x.lower() for x in e.locales):
        p.append("LOCALES")
    if not (
        _pos_int(e.context_tokens)
        and _pos_int(e.max_output_tokens)
        and e.max_output_tokens < e.context_tokens
    ):
        p.append("TOKENS")
    if not (
        _pos_int(e.daily_token_cap)
        and _pos_int(e.daily_request_cap)
        and _pos_int(e.max_concurrency)
    ):
        p.append("CAPS")
    if not 0 < e.deadline_s <= MAX_DEADLINE_S:
        p.append("DEADLINE")
    if e.location is Location.REMOTE:
        if not e.terms_ref.strip():
            p.append("TERMS_REF")
        if not e.remote_classes or not e.remote_classes <= REMOTE_CEILING:
            p.append("REMOTE_CLASSES")
        elif DataClass.INTERNAL in e.remote_classes and not e.approval_ref.strip():
            p.append("INTERNAL_NEEDS_APPROVAL")
    elif e.remote_classes:
        p.append("REMOTE_CLASSES_ON_LOCAL")
    return p


class Allowlist:
    """Fails at construction, never at request time. An empty allowlist is valid: it means no model."""

    def __init__(self, entries: Iterable[ModelEntry]) -> None:
        items = tuple(entries)
        seen: set[str] = set()
        for e in items:
            bad = entry_problems(e)
            if e.key in seen:
                bad.append("DUPLICATE")
            if bad:
                raise ValueError(f"model entry {e.key!r} refused: {','.join(bad)}")
            seen.add(e.key)
        # Local first (private by default, no quota), then remote; stable by name.
        self.entries: tuple[ModelEntry, ...] = tuple(
            sorted(items, key=lambda x: (x.location is Location.REMOTE, x.provider, x.model_id))
        )


@dataclass(frozen=True)
class Request:
    """Metadata only. The prompt text is passed separately and never stored by the policy."""

    tenant_id: str
    data_class: DataClass
    capability: Capability
    locale: str
    prompt_tokens: int
    max_output_tokens: int
    safe_to_retry: bool = False  # only a read with no side effect may be retried
    deadline_s: float = 30.0

    def __post_init__(self) -> None:
        ok = (
            isinstance(self.tenant_id, str)
            and self.tenant_id.strip()
            and isinstance(self.data_class, DataClass)
            and isinstance(self.capability, Capability)
            and isinstance(self.locale, str)
            and self.locale.strip()
            and isinstance(self.prompt_tokens, int)
            and not isinstance(self.prompt_tokens, bool)
            and self.prompt_tokens >= 0
            and _pos_int(self.max_output_tokens)
            and isinstance(self.safe_to_retry, bool)
            and 0 < self.deadline_s <= MAX_DEADLINE_S
        )
        if not ok:
            raise ValueError("invalid provider request")

    @property
    def estimate(self) -> int:
        return self.prompt_tokens + self.max_output_tokens


def locale_ok(entry_locales: frozenset[str], locale: str) -> bool:
    loc = locale.strip().lower().replace("_", "-")
    lang = loc.split("-")[0]
    return loc in entry_locales or lang in entry_locales


def ineligible(e: ModelEntry, r: Request) -> str | None:
    """First reason a model may not serve this request, or None when it may."""
    if e.location is Location.REMOTE and r.data_class not in e.remote_classes:
        return "DATA_CLASS"
    if r.capability not in e.capabilities:
        return "CAPABILITY"
    if not locale_ok(e.locales, r.locale):
        return "LOCALE"
    if r.estimate > e.context_tokens or r.max_output_tokens > e.max_output_tokens:
        return "CONTEXT"
    return None


def candidates(allow: Allowlist, r: Request) -> tuple[list[ModelEntry], dict[str, int]]:
    ok: list[ModelEntry] = []
    why: dict[str, int] = {}
    for e in allow.entries:
        reason = ineligible(e, r)
        if reason is None:
            ok.append(e)
        else:
            why[reason] = why.get(reason, 0) + 1
    return ok, why
