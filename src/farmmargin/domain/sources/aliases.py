"""Reviewed mapping tables (source names -> canonical IDs) and the crop catalog.

A generated table is evidence for review, not permission. Live ingestion loads a table only
after explicit human approval, and entries flagged for review never resolve. Unmapped names are
quarantined, never guessed.
"""

import re
import unicodedata
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import StrictModel
from farmmargin.core.yaml_text import safe_yaml
from farmmargin.domain.sources.batch import AliasEntry, AliasMap, MarketDateWindow

AliasKind = Literal["state", "district", "market", "crop", "variety", "grade"]
CanonicalId = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$")]
# Parent kind whose canonical IDs scope each kind (None: unscoped).
SCOPE_PARENT: dict[str, str | None] = {
    "state": None, "district": "state", "market": "district", "crop": None, "variety": "crop",
    "grade": "crop",
}  # fmt: skip


def fold(text: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def slug(text: str) -> str:
    """Deterministic ASCII-ish identifier fragment for generated canonical IDs."""
    folded = unicodedata.normalize("NFKD", fold(text)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", folded).strip("-") or "x"


class AliasRow(StrictModel):
    kind: AliasKind
    alias: NonEmpty
    canonical_id: CanonicalId
    scope: CanonicalId | None = None
    status: Literal["MAPPED", "REVIEW"]
    note: NonEmpty | None = None
    # Omit absent windows from serialization to preserve existing signed table hashes.
    market_dates: MarketDateWindow | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class Approval(StrictModel):
    status: Literal["PENDING", "APPROVED"]
    ai_review: NonEmpty
    approved_by: NonEmpty | None = None
    approved_at: UTCInstant | None = None
    # The exact table version approved (AliasTable.entries_sha256). Any later edit voids approval.
    entries_sha256: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")] | None = None

    @model_validator(mode="after")
    def consistent(self) -> "Approval":
        approved = (self.approved_by is not None and self.approved_at is not None
                    and self.entries_sha256 is not None)  # fmt: skip
        if approved != (self.status == "APPROVED") or (
            self.status == "PENDING"
            and (self.approved_by or self.approved_at or self.entries_sha256)
        ):
            raise ValueError("APPROVED needs approver, time and table hash; PENDING has neither")
        return self


class AliasTable(StrictModel):
    schema_version: Literal["1"]
    table_id: CanonicalId
    source_id: NonEmpty
    approval: Approval
    entries: tuple[AliasRow, ...] = Field(min_length=1)

    @property
    def entries_sha256(self) -> str:
        """Version of the reviewed content: every entry field, order-independent."""
        rows = sorted((row.model_dump(mode="json") for row in self.entries), key=canonical_hash)
        return canonical_hash(
            {"table_id": self.table_id, "source_id": self.source_id, "entries": rows}
        )

    @model_validator(mode="after")
    def consistent(self) -> "AliasTable":
        groups: dict[tuple[str, str | None, str], list[AliasRow]] = {}
        ids: dict[str, set[str]] = {kind: set() for kind in SCOPE_PARENT}
        for row in self.entries:
            if row.status == "MAPPED":
                ids[row.kind].add(row.canonical_id)
        for row in self.entries:
            if row.market_dates is not None and row.kind != "market":
                raise ValueError("Only market aliases support market date windows")
            parent = SCOPE_PARENT[row.kind]
            if (parent is None) != (row.scope is None):
                raise ValueError(f"Scope rule violated for {row.kind} alias {row.alias!r}")
            if row.status == "MAPPED" and parent is not None and row.scope not in ids[parent]:
                raise ValueError(f"Scope {row.scope!r} is not a mapped {parent}")
            groups.setdefault((row.kind, row.scope, fold(row.alias)), []).append(row)
        for rows in groups.values():
            # Competing targets stay REVIEW until a reviewer keeps exactly one.
            if len(rows) > 1 and any(row.status == "MAPPED" for row in rows):
                raise ValueError(f"Alias {rows[0].alias!r} has several entries; one is MAPPED")
        return self


def _load_yaml(path: Path) -> object:
    return safe_yaml(path.read_text(encoding="utf-8"))


def load_alias_table(path: Path, *, require_approved: bool = True) -> AliasMap:
    """Approved MAPPED rows only. `require_approved=False` is for review dry runs, never live."""
    table = AliasTable.model_validate(_load_yaml(path), strict=False)
    if require_approved and table.approval.status != "APPROVED":
        raise ValueError(f"Mapping table {table.table_id} is not approved for live ingestion")
    if require_approved and table.approval.entries_sha256 != table.entries_sha256:
        raise ValueError(f"Mapping table {table.table_id} changed after approval; review again")
    reviewer = table.approval.approved_by or "PENDING-APPROVAL"
    return AliasMap(
        AliasEntry(kind=row.kind, alias=row.alias, canonical_id=row.canonical_id,
                   scope=row.scope, reviewed_by=reviewer, market_dates=row.market_dates)
        for row in table.entries
        if row.status == "MAPPED"
    )  # fmt: skip


CropCategory = Literal[
    "cereal", "millet", "pulse", "oilseed", "vegetable", "fruit", "spice", "plantation", "fibre",
    "flower", "medicinal_aromatic", "fodder", "sugar", "dry_fruit_nut", "other_crop",
    "livestock_product", "fishery", "forest_product", "processed", "unclassified",
]  # fmt: skip


class CropEntry(StrictModel):
    """Canonical crop/commodity. Agronomic profiles are separate reviewed data; MISSING means
    features must report the crop as unsupported, never fall back to another crop's defaults."""

    crop_id: CanonicalId
    name: NonEmpty
    category: CropCategory
    agmarknet_codes: tuple[NonEmpty, ...] = ()
    support: Literal["MARKET_PRICES", "NON_CROP_MARKET_PRICES", "REVIEW"]
    profile_status: Literal["MISSING", "REVIEWED"] = "MISSING"
    note: NonEmpty | None = None


class CropCatalog(StrictModel):
    schema_version: Literal["1"]
    crops: tuple[CropEntry, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def unique(self) -> "CropCatalog":
        ids = [c.crop_id for c in self.crops]
        codes = [code for c in self.crops for code in c.agmarknet_codes]
        if len(set(ids)) != len(ids) or len(set(codes)) != len(codes):
            raise ValueError("Crop IDs and AGMARKNET codes must be unique")
        return self


def load_crop_catalog(path: Path) -> CropCatalog:
    return CropCatalog.model_validate(_load_yaml(path), strict=False)
