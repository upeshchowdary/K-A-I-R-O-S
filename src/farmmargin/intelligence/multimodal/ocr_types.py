"""Engine-neutral OCR output contract (MASTER_SPEC §10.3, F03-T02).

Any OCR engine adapter produces an `OcrResult`; the deterministic draft parser consumes only this.
Each token keeps its page, bounding polygon (pixel coordinates of the stored image), recognised
text and the engine's own confidence proxy. A confidence is a proxy, never an accuracy claim, and
an engine that gives none leaves it unknown (None), never zero.
"""

from typing import Annotated

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import ExactDecimal, StrictModel

Sha256Hex = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Point = tuple[int, int]


class OcrToken(StrictModel):
    page: int = Field(ge=1)
    text: str = Field(min_length=1, max_length=512)
    polygon: tuple[Point, ...] = Field(min_length=3, max_length=16)
    confidence: ExactDecimal | None  # engine proxy in [0, 1]; None when the engine gives none

    @model_validator(mode="after")
    def bounded(self) -> "OcrToken":
        if self.confidence is not None and not 0 <= self.confidence <= 1:
            raise ValueError("An OCR confidence proxy lies within [0, 1]")
        if any(x < 0 or y < 0 for x, y in self.polygon):
            raise ValueError("Polygon points are non-negative pixel coordinates")
        return self


class OcrResult(StrictModel):
    engine: NonEmpty  # e.g. "paddleocr"
    engine_version: NonEmpty
    model_ids: tuple[NonEmpty, ...]  # detection/recognition model names and versions used
    languages: tuple[NonEmpty, ...]  # scripts/languages the engine was asked to read
    preprocessing_version: NonEmpty
    source_sha256: Sha256Hex  # the stored (re-encoded) image the engine read
    pages: int = Field(ge=1)
    tokens: tuple[OcrToken, ...] = Field(max_length=5000)

    @model_validator(mode="after")
    def pages_cover_tokens(self) -> "OcrResult":
        if any(t.page > self.pages for t in self.tokens):
            raise ValueError("A token cannot lie on a page the result does not have")
        return self
