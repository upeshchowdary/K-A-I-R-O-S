"""Verified human referral contacts: agricultural extension and the organisational privacy contact.

A contact is served only when a human verified it against an official directory (source URL,
verification date, reviewer). Otherwise the result is NO_VERIFIED_CONTACT / PENDING and the caller
gives generic, honest guidance. Nothing here invents a name, office or number, and nothing claims
an expert reviewed a case. Geography: the most specific match wins (district, then state, then
`IN`), so other states are added as data, not code.
"""

from datetime import date
from enum import StrEnum
from pathlib import Path
from typing import Literal

import yaml
from pydantic import Field

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import StrictModel

_GEO = r"^IN(-[A-Z]{2}(\.[a-z0-9-]+)?)?$"


class ExtensionContact(StrictModel):
    contact_id: NonEmpty
    kind: Literal["KVK", "STATE_AGRICULTURE_OFFICE", "VILLAGE_EXTENSION_CENTRE"]
    name: NonEmpty
    geography: str = Field(pattern=_GEO)
    phone: NonEmpty
    source_url: NonEmpty = Field(pattern=r"^https://")
    verified_on: date
    reviewed_by: NonEmpty


class ContactDirectory(StrictModel):
    schema_version: Literal["1"]
    contacts: tuple[ExtensionContact, ...] = ()


class ReferralStatus(StrEnum):
    VERIFIED = "VERIFIED"
    NO_VERIFIED_CONTACT = "NO_VERIFIED_CONTACT"


class Referral(StrictModel):
    status: ReferralStatus
    contacts: tuple[ExtensionContact, ...] = ()


def load_directory(path: Path) -> ContactDirectory:
    return ContactDirectory.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)


def _levels(geography: str) -> list[str]:
    """`IN-AP.guntur` -> [`IN-AP.guntur`, `IN-AP`, `IN`] (most specific first)."""
    out = [geography]
    if "." in geography:
        out.append(geography.split(".", 1)[0])
    if geography != "IN":
        out.append("IN")
    return list(dict.fromkeys(out))


def referral_for(
    directory: ContactDirectory, geography: str, *, as_of: date, max_age_days: int = 365
) -> Referral:
    """Verified contacts at the most specific level; contacts older than `max_age_days` lapse."""
    fresh = [c for c in directory.contacts if 0 <= (as_of - c.verified_on).days <= max_age_days]
    for level in _levels(geography):
        found = tuple(c for c in fresh if c.geography == level)
        if found:
            return Referral(status=ReferralStatus.VERIFIED, contacts=found)
    return Referral(status=ReferralStatus.NO_VERIFIED_CONTACT)


class PrivacyContact(StrictModel):
    schema_version: Literal["1"]
    status: Literal["PENDING", "VERIFIED"]
    contact: dict[str, str] | None = None


def privacy_contact(path: Path) -> PrivacyContact:
    pc = PrivacyContact.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)
    if (pc.status == "VERIFIED") != (pc.contact is not None):
        raise ValueError("A VERIFIED privacy contact needs its details; PENDING has none")
    return pc
