"""One knowledge-document version as a human writes it, validated and sealed (pure).

The manifest is the only input of the loader. It carries no review status: a loaded version is
unreviewed until the owner records a review for the exact content hash (migration 029). Rules the
database repeats (so a writer that skips this module still cannot store a bad row) are checked
here first, to give a readable error before anything is written:

- ids are `[A-Za-z0-9][A-Za-z0-9._:-]{0,63}`; tags are lower-case ids or the wildcard `*`;
- rights UNKNOWN is accepted for loading (it can never be retrieved, and a later version can fix
  it) but is reported, never silently upgraded; every other rights value is an explicit label;
- dates are real ISO dates, `expires_on` after `effective_from`;
- chunk text is data: 1 to 20000 characters, never trimmed or rewritten here;
- numeric facts are `{name, value, unit}` with `value` a decimal STRING (never a JSON number) that
  parses as a finite `Decimal`;
- a condition group names its size and every member must be present, 2 to 6 chunks of one version;
- the seal is `chunk_count` plus `content_sha256`, the sha256 of the chunk text hashes in ordinal
  order, joined by a newline. The database recomputes the same value before it accepts a review.
"""

from __future__ import annotations

import hashlib
import re
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

ID = r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$"
_ID = re.compile(ID)
Rights = Literal[
    "UNKNOWN", "RESTRICTED_NO_REUSE", "OPEN_LICENSE", "OFFICIAL_PUBLIC", "LICENSED_COMMERCIAL"
]
Ident = Annotated[str, StringConstraints(pattern=ID)]
Tag = Annotated[str, StringConstraints(pattern=r"^([a-z0-9][a-z0-9._:-]{0,63}|\*)$")]


class NumericFactIn(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    name: Ident
    value: str  # a decimal string: a JSON number would pass through a binary float
    unit: str | None = Field(default=None, max_length=32)

    @model_validator(mode="after")
    def _finite_decimal(self) -> NumericFactIn:
        try:
            ok = Decimal(self.value).is_finite()
        except InvalidOperation:
            ok = False
        if not ok or self.value != self.value.strip():
            raise ValueError("numeric fact value must be a finite decimal string")
        return self


class ChunkIn(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    chunk_id: Ident
    language: Literal["te", "hi", "en"]
    text: Annotated[str, StringConstraints(min_length=1, max_length=20000)]
    applicability: Annotated[str, StringConstraints(min_length=1, max_length=500)]
    page: str | None = Field(default=None, max_length=40)
    section: str | None = Field(default=None, max_length=200)
    condition_group: Ident | None = None
    condition_group_size: int | None = Field(default=None, ge=2, le=6)
    numeric_facts: tuple[NumericFactIn, ...] = ()

    @field_validator("text")
    @classmethod
    def _no_nul(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("text may not contain NUL")
        return value

    @model_validator(mode="after")
    def _group_pair(self) -> ChunkIn:
        if (self.condition_group is None) != (self.condition_group_size is None):
            raise ValueError("condition_group and condition_group_size go together")
        return self

    @property
    def text_sha256(self) -> str:
        return hashlib.sha256(self.text.encode("utf-8")).hexdigest()


class VersionIn(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    doc_id: Ident
    version: int = Field(ge=1)
    rights: Rights
    authority: Ident
    source: Annotated[str, StringConstraints(min_length=1, max_length=500)]
    source_date: date
    effective_from: date
    expires_on: date | None = None
    crops: tuple[Tag, ...] = Field(min_length=1, max_length=64)
    stages: tuple[Tag, ...] = Field(min_length=1, max_length=64)
    states: tuple[Tag, ...] = Field(min_length=1, max_length=64)
    chunks: tuple[ChunkIn, ...] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def _consistent(self) -> VersionIn:
        if self.expires_on is not None and self.expires_on <= self.effective_from:
            raise ValueError("expires_on must be after effective_from")
        for name in ("crops", "stages", "states"):
            tags = getattr(self, name)
            if len(set(tags)) != len(tags):
                raise ValueError(f"{name} repeats a tag")
        ids = [c.chunk_id for c in self.chunks]
        if len(set(ids)) != len(ids):
            raise ValueError("chunk ids repeat")
        groups: dict[str, list[ChunkIn]] = {}
        for c in self.chunks:
            if c.condition_group is not None:
                groups.setdefault(c.condition_group, []).append(c)
        for gid, members in groups.items():
            sizes = {m.condition_group_size for m in members}
            if sizes != {len(members)}:
                raise ValueError(f"condition group {gid} is incomplete or its size disagrees")
        return self

    @property
    def content_sha256(self) -> str:
        joined = "\n".join(c.text_sha256 for c in self.chunks)
        return hashlib.sha256(joined.encode("utf-8")).hexdigest()

    @property
    def chunk_count(self) -> int:
        return len(self.chunks)
