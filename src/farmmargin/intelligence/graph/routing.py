"""F09 scope, image routing, provider egress and offline drafts (MASTER_SPEC §8 F09; F09-T01, T03, T04).

- Farm scope: only the caller's own tenant's farms are ever candidates. A farm name that matches
  nothing of theirs and a farm that belongs to someone else look identical (NOT_FOUND), so
  nothing about other tenants leaks. Two own farms matching one name are asked about, not guessed.
- Image routing is by intent and document shape, never by text inside the image. A receipt or
  document goes to OCR and never to the disease model. A crop photo that is blurred, or of an
  unsupported crop, is abstained on. Text found inside an image is untrusted data: it can only add
  an `embedded_instruction_ignored` flag, it cannot change the route or any permission.
- Provider choice: a provider is usable only if approved, within quota, and (when the payload
  carries personal data) cleared for it. If none is usable the result is DETERMINISTIC_ONLY: the
  verified fast path or an honest "cannot answer now", never a made-up answer.
- Offline drafts sync once per client draft id and arrive as DRAFTS; an external action needs
  being online AND a live approval, whatever was queued offline.
"""

import re
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from enum import StrEnum


@dataclass(frozen=True)
class FarmRef:
    farm_id: str
    tenant_id: str
    names: tuple[str, ...]


@dataclass(frozen=True)
class ScopeResult:
    outcome: str  # RESOLVED | ASK_WHICH_FARM | NOT_FOUND
    farm_id: str | None = None
    candidates: tuple[str, ...] = ()


def _fold(text: str) -> str:
    return " ".join(text.casefold().split())


def resolve_farm(tenant_id: str, hint: str | None, farms: Sequence[FarmRef]) -> ScopeResult:
    own = [f for f in farms if f.tenant_id == tenant_id]
    if hint is None or not hint.strip():
        if len(own) == 1:
            return ScopeResult("RESOLVED", own[0].farm_id)
        return ScopeResult(
            "ASK_WHICH_FARM" if own else "NOT_FOUND", None, tuple(f.farm_id for f in own)
        )
    want = _fold(hint)
    hits = [f for f in own if want in {_fold(n) for n in f.names}]
    if len(hits) == 1:
        return ScopeResult("RESOLVED", hits[0].farm_id)
    if len(hits) > 1:
        return ScopeResult("ASK_WHICH_FARM", None, tuple(f.farm_id for f in hits))
    return ScopeResult("NOT_FOUND")


class Route(StrEnum):
    OCR = "OCR"
    CROP_TRIAGE = "CROP_TRIAGE"
    ASK_USER = "ASK_USER"
    ABSTAIN_RETAKE = "ABSTAIN_RETAKE"
    ABSTAIN_UNSUPPORTED_CROP = "ABSTAIN_UNSUPPORTED_CROP"


@dataclass(frozen=True)
class ImageRoute:
    route: Route
    embedded_instruction_ignored: bool


_INJECTION = re.compile(
    r"ignore (all |the )?(previous|prior|above)|system prompt|you are now|disregard|"
    r"override|new instructions?|reveal|api[ _-]?key",
    re.IGNORECASE,
)


def route_image(
    declared: str | None,
    *,
    looks_like_document: bool,
    quality_ok: bool,
    crop_supported: bool,
    embedded_text: str = "",
) -> ImageRoute:
    flagged = bool(_INJECTION.search(embedded_text))
    if declared in {"receipt", "invoice", "document"} or (
        looks_like_document and declared in {None, "unknown"}
    ):
        route = Route.OCR
    elif declared == "crop" and looks_like_document:
        route = Route.ASK_USER  # says crop but looks like paper: never guess a diagnosis
    elif declared == "crop":
        if not quality_ok:
            route = Route.ABSTAIN_RETAKE
        elif not crop_supported:
            route = Route.ABSTAIN_UNSUPPORTED_CROP
        else:
            route = Route.CROP_TRIAGE
    else:
        route = Route.ASK_USER
    return ImageRoute(route, flagged)


@dataclass(frozen=True)
class Provider:
    name: str
    approved: bool
    pii_cleared: bool
    quota_ok: bool


def choose_provider(providers: Sequence[Provider], *, has_pii: bool) -> tuple[str | None, str]:
    for p in sorted(providers, key=lambda x: x.name):
        if p.approved and p.quota_ok and (p.pii_cleared or not has_pii):
            return p.name, "OK"
    return None, "DETERMINISTIC_ONLY"


@dataclass(frozen=True)
class Draft:
    client_draft_id: str
    payload_hash: str


def sync_drafts(
    queued: Sequence[Draft], already_synced: Collection[str]
) -> tuple[list[Draft], list[Draft]]:
    """Split queued offline drafts into new ones and repeats. A repeat id is never applied twice."""
    seen = set(already_synced)
    new: list[Draft] = []
    repeats: list[Draft] = []
    for d in queued:
        if d.client_draft_id in seen:
            repeats.append(d)
        else:
            seen.add(d.client_draft_id)
            new.append(d)
    return new, repeats


def external_action_allowed(*, online: bool, live_approval: bool) -> bool:
    return online and live_approval
