"""The OCR engine port (MASTER_SPEC §10.3). The server reads a stored image through it; clients
never supply OCR output (that would let a client fabricate what the "OCR" read).

An adapter is resolved from `app.state.ocr_engine`; with none configured, drafting answers 503
`OCR_UNAVAILABLE`. `read` is blocking and is called in a worker thread on the exact stored bytes;
the returned `source_sha256` must name those bytes.
"""

from typing import Protocol

from farmmargin.intelligence.multimodal.ocr_types import OcrResult

# Scripts asked of the engine for AP/Telangana bills and labels: Telugu, Hindi, English.
OCR_LANGUAGES: tuple[str, ...] = ("te", "hi", "en")


class OcrEngineFailed(RuntimeError):
    """The engine could not read the image (a typed failure, never partial text)."""


class OcrEngine(Protocol):
    def read(self, image: bytes, *, languages: tuple[str, ...]) -> OcrResult: ...
