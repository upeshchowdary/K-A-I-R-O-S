"""Reviewed source manifests (MASTER_SPEC §6.1). A manifest records rights; it never grants them."""

import re
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import ExactDecimal, StrictModel
from farmmargin.core.yaml_text import safe_yaml

SourceId = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
Host = Annotated[
    str,
    Field(pattern=r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$"),
]
SourceStatus = Literal["DISABLED", "BLOCKED_EXTERNAL", "SYNTHETIC_FIXTURE", "ENABLED"]
FieldKind = Literal["decimal", "text", "date", "datetime"]
# Declared source date layouts. Day/month order is never guessed from the data.
DateFormat = Literal["iso", "dd/mm/yyyy"]
# Media types with a byte-signature check in infrastructure.providers.http.
MediaType = Literal[
    "application/json", "text/csv", "application/pdf", "application/zip", "application/gzip",
    "application/xml", "text/xml", "image/tiff", "application/octet-stream",
    "application/grib", "application/x-grib", "text/html",
]  # fmt: skip
# RFC 2606 / RFC 6761 names that can never resolve to a live provider.
_RESERVED_SUFFIXES = (".invalid", ".test", ".example")
MAX_PAYLOAD_BYTES = 512 * 1024 * 1024


class FieldSpec(StrictModel):
    name: Annotated[str, Field(pattern=r"^[A-Za-z_][A-Za-z0-9_ ./()-]{0,127}$")]
    kind: FieldKind
    unit: NonEmpty | None = None
    required: bool
    # Adapter-level meaning of the column (e.g. "modal_price"); one column per role.
    role: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{1,63}$")] | None = None
    format: DateFormat | None = None


class SourceManifest(StrictModel):
    schema_version: Literal["1"]
    source_id: SourceId
    title: NonEmpty
    authority: NonEmpty
    status: SourceStatus
    blockers: tuple[NonEmpty, ...]
    owner: NonEmpty
    license_ref: NonEmpty
    redistribution: Literal["PERMITTED", "NOT_PERMITTED", "UNKNOWN"]
    permitted_purposes: tuple[NonEmpty, ...] = Field(min_length=1)
    egress_hosts: tuple[Host, ...]
    media_types: tuple[MediaType, ...] = Field(min_length=1)
    max_bytes: int = Field(gt=0, le=MAX_PAYLOAD_BYTES)
    fields: tuple[FieldSpec, ...] = Field(min_length=1)
    natural_key: tuple[NonEmpty, ...] = Field(min_length=1)
    refresh: NonEmpty
    stale_after_seconds: int | None = Field(default=None, gt=0)
    max_rejected_fraction: ExactDecimal = Field(ge=0, le=1)
    allows_future_effective: bool
    requests_per_minute: int | None = Field(default=None, gt=0)
    last_verified_at: UTCInstant | None

    @field_validator("egress_hosts")
    @classmethod
    def lowercase_unique(cls, hosts: tuple[str, ...]) -> tuple[str, ...]:
        if len(set(hosts)) != len(hosts):
            raise ValueError("Duplicate egress host")
        return hosts

    @model_validator(mode="after")
    def consistent(self) -> "SourceManifest":
        names = [f.name for f in self.fields]
        if len(set(names)) != len(names):
            raise ValueError("Duplicate field name")
        roles = [f.role for f in self.fields if f.role is not None]
        if len(set(roles)) != len(roles):
            raise ValueError("Duplicate field role")
        if any(f.format is not None and f.kind != "date" for f in self.fields):
            raise ValueError("Only date fields declare a date format")
        required = {f.name for f in self.fields if f.required}
        if not set(self.natural_key) <= required or len(set(self.natural_key)) != len(
            self.natural_key
        ):
            raise ValueError("Natural key must be distinct required fields")
        reserved = [h.endswith(_RESERVED_SUFFIXES) for h in self.egress_hosts]
        if self.status == "ENABLED":
            if self.blockers or self.last_verified_at is None or not self.egress_hosts:
                raise ValueError("ENABLED requires verification, egress hosts and no blockers")
            if any(reserved):
                raise ValueError("ENABLED sources cannot use reserved test hosts")
        if self.status == "BLOCKED_EXTERNAL" and not self.blockers:
            raise ValueError("BLOCKED_EXTERNAL requires at least one recorded blocker")
        if self.status == "SYNTHETIC_FIXTURE" and not all(reserved):
            raise ValueError("Synthetic fixtures may only name reserved non-resolving hosts")
        return self

    @property
    def sha256(self) -> str:
        return canonical_hash(self)

    def runnable(self, *, allow_synthetic: bool) -> bool:
        return self.status == "ENABLED" or (allow_synthetic and self.status == "SYNTHETIC_FIXTURE")


def load_manifest(path: Path) -> SourceManifest:
    """Load one reviewed YAML manifest. Floats are rejected by the exact decimal fields."""
    if path.suffix != ".yaml" or not re.fullmatch(r"[a-z][a-z0-9_]{2,63}\.yaml", path.name):
        raise ValueError("Manifest file must be data/manifests/<source_id>.yaml")
    data = safe_yaml(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("Manifest must be a mapping")
    if isinstance(data.get("max_rejected_fraction"), float):
        raise ValueError("Quote max_rejected_fraction as a decimal string")
    for key in ("blockers", "permitted_purposes", "egress_hosts", "media_types", "natural_key"):
        if isinstance(data.get(key), list):
            data[key] = tuple(data[key])
    if isinstance(data.get("fields"), list):
        data["fields"] = tuple(data["fields"])
    manifest = SourceManifest.model_validate(data, strict=False)
    if manifest.source_id != path.stem:
        raise ValueError("Manifest source_id must match file name")
    return manifest
