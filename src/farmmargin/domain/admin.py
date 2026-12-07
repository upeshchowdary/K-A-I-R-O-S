"""Versioned administrative districts (owner request 2026-12-07; MASTER_SPEC location rules).

A district *identity* (stable ID, the LGD code where one exists) can keep its name and code while
its territory changes. Each era therefore has its own district *versions* (`<id>@<era>`). Older
records keep the version in force on their date; nothing is renamed or re-keyed afterwards.

Every predecessor link carries its own evidence status:
- DOCUMENTED: an official notification lists the transfer (e.g. G.O.Ms.No.524 for Markapuram);
- REPORTED: only secondary reports so far (the primary gazette copy is not on file);
- PENDING: the link is plausible (same identity continues) but no transfer list is on file.
Labels as sources write them ("Y.S.R.", "SPSR NELLORE") resolve through reviewed aliases to an
identity, then to the version in force on the record's date, or to nothing if that district did
not exist then. Geographic (point-in-polygon) validation needs licensed boundary polygons, which
are not adopted yet, so this module validates labels and dates only.
"""

import re
from collections.abc import Iterable
from datetime import date
from itertools import pairwise
from pathlib import Path
from typing import Literal

import yaml
from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import StrictModel

LinkStatus = Literal["DOCUMENTED", "REPORTED", "PENDING"]
LgdStatus = Literal["LISTED", "LGD_TERRITORY_LAGS", "NOT_IN_LGD"]
_ID = r"^[A-Z]{2}-[A-Z]{2}\.[a-z0-9-]{2,80}$"


def label_key(text: str) -> str:
    """Spelling-insensitive key for district labels (case, dots, spaces, 'district')."""
    text = re.sub(r"(?i)\bdistrict\b", " ", text)
    return re.sub(r"[^a-z0-9]", "", text.lower())


class Era(StrictModel):
    era: str = Field(pattern=r"^\d{4}$")
    valid_from: date
    valid_to: date | None  # inclusive last day; None = in force


class Link(StrictModel):
    version: NonEmpty  # "<id>@<era>"
    status: LinkStatus
    evidence: NonEmpty


class DistrictVersion(StrictModel):
    district_id: str = Field(pattern=_ID)
    era: str = Field(pattern=r"^\d{4}$")
    name: NonEmpty
    lgd_code: int | None = Field(default=None, gt=0)
    lgd_status: LgdStatus
    predecessors: tuple[Link, ...] = ()

    @property
    def key(self) -> str:
        return f"{self.district_id}@{self.era}"


class AdminHistory(StrictModel):
    state_id: str = Field(pattern=r"^[A-Z]{2}-[A-Z]{2}$")
    eras: tuple[Era, ...] = Field(min_length=1)
    versions: tuple[DistrictVersion, ...] = Field(min_length=1)
    aliases: tuple[tuple[str, str], ...]  # (label as a source writes it, district_id)

    @model_validator(mode="after")
    def consistent(self) -> "AdminHistory":
        eras = sorted(self.eras, key=lambda e: e.valid_from)
        for before, after in pairwise(eras):
            if before.valid_to is None or (after.valid_from - before.valid_to).days != 1:
                raise ValueError("Eras must be contiguous and non-overlapping")
        if eras[-1].valid_to is not None:
            raise ValueError("The latest era must be in force")
        known = {e.era for e in eras}
        keys = [v.key for v in self.versions]
        if len(set(keys)) != len(keys) or any(v.era not in known for v in self.versions):
            raise ValueError("Each district has one version per known era")
        previous = {e.era: p.era for p, e in pairwise(eras)}
        valid = set(keys)
        for v in self.versions:
            for link in v.predecessors:
                if link.version not in valid or link.version.split("@")[1] != previous.get(v.era):
                    raise ValueError(f"{v.key}: predecessors must be versions of the previous era")
        ids = {v.district_id for v in self.versions}
        seen: dict[str, str] = {}
        for label, target in self.aliases:
            if target not in ids or seen.setdefault(label_key(label), target) != target:
                raise ValueError("Aliases must name known districts, one district per label")
        for v in self.versions:  # a district's own names are aliases too
            if seen.setdefault(label_key(v.name), v.district_id) != v.district_id:
                raise ValueError("A district name is used by two districts")
        return self

    def era_on(self, day: date) -> Era | None:
        for era in self.eras:
            if era.valid_from <= day and (era.valid_to is None or day <= era.valid_to):
                return era
        return None

    def districts_on(self, day: date) -> tuple[DistrictVersion, ...]:
        era = self.era_on(day)
        return tuple(v for v in self.versions if era and v.era == era.era)

    def resolve(self, label: str, day: date) -> DistrictVersion | None:
        """The version a label meant on `day`, or None (unknown label, or no such district)."""
        key = label_key(label)
        target = dict((label_key(a), t) for a, t in self.aliases).get(key)
        target = target or next((v.district_id for v in self.versions if label_key(v.name) == key),
                                None)  # fmt: skip
        return next((v for v in self.districts_on(day) if v.district_id == target), None)

    def successors(self, version_key: str) -> tuple[tuple[DistrictVersion, Link], ...]:
        return tuple((v, link) for v in self.versions for link in v.predecessors
                     if link.version == version_key)  # fmt: skip

    def check_reported(
        self, district_id: str, periods: Iterable[tuple[date, date]]
    ) -> tuple[str, ...]:
        """Problems with a market's reported district history (empty when consistent)."""
        problems = []
        for start, end in periods:
            if end < start:
                problems.append(f"{start}..{end}: period ends before it starts")
                continue
            for day in sorted({start, end}):
                if not any(v.district_id == district_id for v in self.districts_on(day)):
                    problems.append(f"{day}: {district_id} did not exist on that date")
        return tuple(problems)


def load_admin_history(path: Path) -> AdminHistory:
    return AdminHistory.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)
