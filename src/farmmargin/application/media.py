"""P06-T01 farm media records: what was stored for a farm season, under which consent.

A record exists only for an ACCEPTED image. It names the stored object by its SHA-256 and keeps
the gate's facts and quality metrics; it never holds image bytes, a file name or metadata values.
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, model_validator

from farmmargin.core.contracts import canonical_hash
from farmmargin.intelligence.multimodal import ImageFacts, QualityCheck

MediaKind = Literal["CROP_PHOTO", "RECEIPT", "PRODUCT_LABEL"]


class MediaRecord(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    media_id: UUID
    farm_id: UUID
    season_id: UUID
    kind: MediaKind
    created_at: datetime
    image: ImageFacts
    quality: QualityCheck
    policy_version: str
    original_retained: Literal[False] = False  # only the metadata-free re-encoding is kept

    @model_validator(mode="after")
    def accepted_only(self) -> "MediaRecord":
        if self.quality.verdict != "ACCEPTED":
            raise ValueError("Only an accepted image is stored")
        return self


def upload_request_sha(season_id: UUID, consent_id: UUID, kind: MediaKind, original: str) -> str:
    """What an Idempotency-Key is bound to: the target, the purpose and the exact bytes sent."""
    return canonical_hash(
        dict(season_id=season_id, consent_id=consent_id, kind=kind, original_sha256=original)
    )
