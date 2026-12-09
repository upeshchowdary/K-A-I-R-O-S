"""PaddleOCR adapter behind the engine-neutral OCR contract (MASTER_SPEC §10.3, §3.3).

`PaddleOcrEngine.read(image, languages=...)` returns an `OcrResult`; nothing PaddleOCR-specific
leaves this module. Rules:

- Optional: PaddleOCR/PaddlePaddle come from the `ocr` extra. This module imports without them;
  constructing the engine without them raises `OcrEngineUnavailable("ocr_extra_missing")`.
- Models are pinned: one detection model and one recognition model per script, each a fixed
  directory name under the configured model directory, checked by SHA-256 before use. No caller
  supplies a path and the engine never reads an image from a path (it decodes the bytes it is
  given). Weights are downloaded only when `allow_download` is set (settings allow that only in
  local/test demo mode), from the PaddlePaddle organisation on Hugging Face at a pinned revision
  (Apache-2.0); PaddleX's own hoster lookup is disabled.
- One recognition model per read: each PP-OCRv5 script model's dictionary also covers Latin letters,
  digits, '.', and the rupee sign, so Telugu+English uses the Telugu model, Hindi+English the
  Devanagari model, English alone the English model. Telugu and Hindi in one read are refused.
- No preprocessing beyond decoding to RGB: document orientation, unwarping and text-line angle models
  are off (MASTER_SPEC: preprocess only where validated). oneDNN is off: PaddlePaddle 3.3.1's oneDNN
  path fails on PP-OCRv5 programs on Windows CPU (`ConvertPirAttribute2RuntimeAttribute`).
- Output is deterministic for the same bytes: polygon points are rounded half-even to integer pixels
  and clamped to the image; a confidence is the engine float's exact binary value rounded half-even
  to 4 decimal places; empty lines are dropped; tokens are ordered by top edge, then left edge, then
  text. Line grouping and field extraction belong to the parser, not here.
- Limits: image bytes and pixels (the media limits), at most 5000 lines, 512 characters per line and
  `max_characters` in all. Over a limit the read is refused, never silently truncated.
"""

from __future__ import annotations

import hashlib
import importlib
import io
import math
import os
import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_EVEN, Decimal
from pathlib import Path
from types import ModuleType
from typing import TYPE_CHECKING, Any, Final

from PIL import Image, UnidentifiedImageError

from farmmargin.intelligence.multimodal.ocr_types import OcrResult, OcrToken

if TYPE_CHECKING:
    from farmmargin.core.config import Settings

ENGINE_NAME: Final = "paddleocr"
PREPROCESSING_VERSION: Final = "paddle-pre-1:decode-rgb;no-doc-orientation;no-unwarp;no-line-angle"
CONFIDENCE_QUANTUM: Final = Decimal("0.0001")
MAX_TOKENS: Final = 5000  # OcrResult.tokens bound
MAX_TOKEN_CHARS: Final = 512  # OcrToken.text bound
_IMAGE_FORMATS: Final = frozenset({"JPEG", "PNG", "WEBP"})


class OcrEngineError(Exception):
    """An OCR read failed; `code` is a stable machine-readable reason."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class OcrEngineUnavailable(OcrEngineError):
    """The engine cannot run here: extra missing, models missing/altered, or load failure."""


class OcrInputRejected(OcrEngineError):
    """The image or request is outside the engine's limits or supported languages."""


@dataclass(frozen=True, slots=True)
class PinnedModel:
    name: str  # PaddleOCR model name; also the directory name under the model directory
    revision: str  # commit of huggingface.co/PaddlePaddle/<name>
    sha256: Mapping[str, str]  # file name -> SHA-256 hex digest


DETECTION_MODEL: Final = PinnedModel(
    "PP-OCRv5_mobile_det",
    "0d63e78e2b680928f6b1747d76a08db6e645efb7",
    {
        "inference.json": "05feef1acb00aa4cd7362b15f7f501fc4f99d7b1fa73c1c871e0c7b1504b0f5c",
        "inference.pdiparams": "afa1820cb16c1fd0dad589d0f8b389139061c1ef6d68019685fd07be997dda5b",
        "inference.yml": "98069072e1b6b37d727fd9d9f11725faa46d6ea0de012f2ed26caea011c37699",
    },
)
RECOGNITION_MODELS: Final[Mapping[str, PinnedModel]] = {
    "en": PinnedModel(
        "en_PP-OCRv5_mobile_rec",
        "267c36e24c331595590fe7bd72bde2436fd286f2",
        {
            "inference.json": "fd1b6ec722ea841a72d3ba43e527df1d1066d5d7808e0503ee3eec7265188753",
            "inference.pdiparams": (
                "3ec8a97ed6cefe8568d3e2ee90bb193299b566a7661aa4fd52d224b96b59f66b"
            ),
            "inference.yml": "27e91d0582f40168aa218303c76e184bc78fa7a5d105aad0cfbad8458b441067",
        },
    ),
    "te": PinnedModel(
        "te_PP-OCRv5_mobile_rec",
        "151ab3b1c2f2a058f07a944416b92e9eaec6bf36",
        {
            "inference.json": "ad866e22872fbc0ee498b2c47d9537bd8f49f125353e43d82a4d173b595e6bfb",
            "inference.pdiparams": (
                "45967d00d6b4af590221733bf0d93791babc1feb17b98da401dba53d3cf110c9"
            ),
            "inference.yml": "acebbe53f1831bf28ddfed75aedf58225d7aa5d09100c1d5a9140a2a53b137ce",
        },
    ),
    "hi": PinnedModel(
        "devanagari_PP-OCRv5_mobile_rec",
        "99dcce6d196bd4aaf268c7a5c72c3cc9f3ea4932",
        {
            "inference.json": "20d3b121184ec6b7de1705015022f4b22117990f6e5728a5d21c314bac9c1444",
            "inference.pdiparams": (
                "719be7d20bfe9530e2deae324c999e9911087496bce5e70846767c448d023a01"
            ),
            "inference.yml": "9bd172dd26440c8ce94d1cde5d5baea6aefdc7cf3c5c8492e0beedef656d4e54",
        },
    ),
}
ALL_MODELS: Final = (DETECTION_MODEL, *RECOGNITION_MODELS.values())

Importer = Callable[[], tuple[ModuleType, ModuleType]]
Downloader = Callable[[PinnedModel, Path], None]


def recognition_language(languages: Sequence[str]) -> str:
    """Pick the one recognition model key for the requested languages (ISO 639-1 codes)."""
    asked = set(languages)
    if not asked or not asked <= set(RECOGNITION_MODELS):
        raise OcrInputRejected(
            "ocr_language_unsupported", "OCR reads only en, te and hi (ISO 639-1)"
        )
    scripts = asked - {"en"}
    if len(scripts) > 1:
        raise OcrInputRejected(
            "ocr_language_unsupported", "One read covers English plus at most one Indic script"
        )
    return scripts.pop() if scripts else "en"


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _model_problem(root: Path, model: PinnedModel) -> str | None:
    folder = root / model.name
    if not folder.is_dir():
        return "ocr_models_missing"
    if not folder.resolve().is_relative_to(root):
        return "ocr_model_path_escape"
    for file_name, expected in model.sha256.items():
        file = folder / file_name
        if file.is_symlink() or not file.is_file():
            return "ocr_models_missing"
        if _sha256_file(file) != expected:
            return "ocr_model_digest_mismatch"
    return None


def _hf_download(model: PinnedModel, target: Path) -> None:
    try:
        hub = importlib.import_module("huggingface_hub")
    except ImportError as exc:
        raise OcrEngineUnavailable("ocr_extra_missing", "huggingface_hub is not installed") from exc
    hub.snapshot_download(
        repo_id=f"PaddlePaddle/{model.name}",
        revision=model.revision,
        local_dir=str(target),
        allow_patterns=sorted(model.sha256),
    )


def verify_models(
    model_dir: Path, *, allow_download: bool, downloader: Downloader = _hf_download
) -> dict[str, Path]:
    """Return each pinned model's verified folder, downloading only when explicitly allowed."""
    root = model_dir.resolve()
    folders: dict[str, Path] = {}
    for model in ALL_MODELS:
        problem = _model_problem(root, model)
        if problem is not None and allow_download and problem != "ocr_model_path_escape":
            root.mkdir(parents=True, exist_ok=True)
            downloader(model, root / model.name)
            problem = _model_problem(root, model)
        if problem is not None:
            raise OcrEngineUnavailable(problem, f"OCR model {model.name} is not usable ({problem})")
        folders[model.name] = root / model.name
    return folders


def _import_paddle() -> tuple[ModuleType, ModuleType]:
    # PaddleX probes its model hosters over the network unless told not to; models are local here.
    os.environ["PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK"] = "True"
    try:
        return importlib.import_module("paddleocr"), importlib.import_module("paddle")
    except ImportError as exc:
        raise OcrEngineUnavailable(
            "ocr_extra_missing", "PaddleOCR is not installed (uv sync --extra ocr)"
        ) from exc


def _malformed(detail: str) -> OcrEngineError:
    return OcrEngineError("ocr_engine_output_malformed", f"Unexpected PaddleOCR output: {detail}")


def _coordinate(value: Any, upper: int) -> int:
    number = float(value)  # numpy scalar or Python number
    if not math.isfinite(number):
        raise _malformed("non-finite coordinate")
    return min(max(round(number), 0), upper)


def _polygon(points: Any, width: int, height: int) -> tuple[tuple[int, int], ...]:
    polygon = tuple((_coordinate(x, width - 1), _coordinate(y, height - 1)) for x, y in points)
    if not 3 <= len(polygon) <= 16:
        raise _malformed("polygon point count")
    return polygon


def _confidence(score: Any) -> Decimal:
    number = float(score)  # numpy scalar or Python number
    if not math.isfinite(number) or not 0.0 <= number <= 1.0:
        raise _malformed("confidence outside [0, 1]")
    return Decimal(number).quantize(CONFIDENCE_QUANTUM, rounding=ROUND_HALF_EVEN)


def to_ocr_result(
    raw: Mapping[str, Any],
    *,
    width: int,
    height: int,
    engine_version: str,
    model_ids: tuple[str, ...],
    languages: tuple[str, ...],
    source_sha256: str,
    max_characters: int,
) -> OcrResult:
    """Convert one PaddleOCR page result (rec_texts/rec_scores/rec_polys) into an `OcrResult`."""
    try:
        texts, scores, polys = list(raw["rec_texts"]), list(raw["rec_scores"]), raw["rec_polys"]
    except (KeyError, TypeError) as exc:
        raise _malformed("missing recognition fields") from exc
    polys = list(polys)
    if not len(texts) == len(scores) == len(polys):
        raise _malformed("field lengths differ")
    tokens: list[OcrToken] = []
    for text, score, points in zip(texts, scores, polys, strict=True):
        if not isinstance(text, str):
            raise _malformed("non-text recognition")
        clean = text.strip()
        if not clean:
            continue
        if len(clean) > MAX_TOKEN_CHARS:
            raise OcrInputRejected("ocr_line_too_long", "A recognised line exceeds 512 characters")
        tokens.append(
            OcrToken(
                page=1,
                text=clean,
                polygon=_polygon(points, width, height),
                confidence=_confidence(score),
            )
        )
    if len(tokens) > MAX_TOKENS:
        raise OcrInputRejected("ocr_too_many_lines", "The image holds more than 5000 text lines")
    if sum(len(t.text) for t in tokens) > max_characters:
        raise OcrInputRejected("ocr_too_many_characters", "Recognised text exceeds the limit")
    tokens.sort(key=lambda t: (min(y for _, y in t.polygon), min(x for x, _ in t.polygon), t.text))
    return OcrResult(
        engine=ENGINE_NAME,
        engine_version=engine_version,
        model_ids=model_ids,
        languages=languages,
        preprocessing_version=PREPROCESSING_VERSION,
        source_sha256=source_sha256,
        pages=1,
        tokens=tuple(tokens),
    )


class PaddleOcrEngine:
    """Structural `OcrEngine`: `read(image, *, languages) -> OcrResult`. Thread-safe (one lock)."""

    def __init__(
        self,
        model_dir: Path,
        *,
        allow_download: bool = False,
        max_image_bytes: int = 10 * 1024 * 1024,
        max_pixels: int = 20_000_000,
        max_characters: int = 20_000,
        importer: Importer = _import_paddle,
        downloader: Downloader = _hf_download,
    ) -> None:
        paddleocr, paddle = importer()
        self._folders = verify_models(
            model_dir, allow_download=allow_download, downloader=downloader
        )
        self._paddleocr = paddleocr
        self._engine_version = (
            f"{paddleocr.__version__} (paddlepaddle {paddle.__version__}, cpu, onednn off)"
        )
        self._max_image_bytes = max_image_bytes
        self._max_pixels = max_pixels
        self._max_characters = max_characters
        self._pipelines: dict[str, Any] = {}
        self._lock = threading.Lock()

    @classmethod
    def from_settings(cls, settings: Settings) -> PaddleOcrEngine:
        return cls(
            settings.ocr_model_dir,
            allow_download=settings.ocr_allow_model_download,
            max_image_bytes=settings.media_max_bytes,
            max_pixels=settings.media_max_pixels,
            max_characters=settings.ocr_max_characters,
        )

    def _pipeline(self, language: str) -> Any:
        if language not in self._pipelines:
            rec = RECOGNITION_MODELS[language]
            try:
                self._pipelines[language] = self._paddleocr.PaddleOCR(
                    text_detection_model_name=DETECTION_MODEL.name,
                    text_detection_model_dir=str(self._folders[DETECTION_MODEL.name]),
                    text_recognition_model_name=rec.name,
                    text_recognition_model_dir=str(self._folders[rec.name]),
                    use_doc_orientation_classify=False,
                    use_doc_unwarping=False,
                    use_textline_orientation=False,
                    device="cpu",
                    enable_mkldnn=False,
                )
            except Exception as exc:  # third-party loader: surface as a typed capability failure
                raise OcrEngineUnavailable(
                    "ocr_pipeline_failed", f"PaddleOCR could not load {rec.name}"
                ) from exc
        return self._pipelines[language]

    def _decode(self, image: bytes) -> tuple[int, int, Any]:
        if not image or len(image) > self._max_image_bytes:
            raise OcrInputRejected("ocr_image_size", "Image is empty or over the byte limit")
        try:
            with Image.open(io.BytesIO(image)) as img:
                if img.format not in _IMAGE_FORMATS:
                    raise OcrInputRejected("ocr_image_format", "Only JPEG, PNG or WebP is read")
                width, height = img.size
                if width * height > self._max_pixels:
                    raise OcrInputRejected("ocr_image_pixels", "Image exceeds the pixel limit")
                rgb = img.convert("RGB")
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
            raise OcrInputRejected("ocr_image_undecodable", "Image could not be decoded") from exc
        numpy = importlib.import_module("numpy")
        bgr = numpy.ascontiguousarray(numpy.asarray(rgb)[:, :, ::-1])  # PaddleOCR expects BGR
        return width, height, bgr

    def read(self, image: bytes, *, languages: tuple[str, ...]) -> OcrResult:
        language = recognition_language(languages)
        width, height, bgr = self._decode(image)
        with self._lock:
            pipeline = self._pipeline(language)
            try:
                pages = list(pipeline.predict(bgr))
            except Exception as exc:  # third-party inference: typed failure, never partial output
                raise OcrEngineError("ocr_inference_failed", "PaddleOCR inference failed") from exc
        if len(pages) != 1:
            raise _malformed("expected exactly one page")
        rec = RECOGNITION_MODELS[language]
        return to_ocr_result(
            pages[0],
            width=width,
            height=height,
            engine_version=self._engine_version,
            model_ids=tuple(
                f"{m.name}@sha256:{m.sha256['inference.pdiparams']}" for m in (DETECTION_MODEL, rec)
            ),
            languages=tuple(dict.fromkeys(languages)),
            source_sha256=hashlib.sha256(image).hexdigest(),
            max_characters=self._max_characters,
        )


def build_ocr_engine(settings: Settings) -> PaddleOcrEngine | None:
    """The configured engine, or None when OCR is off. Raises `OcrEngineUnavailable` if broken."""
    if settings.ocr_engine == "none":
        return None
    return PaddleOcrEngine.from_settings(settings)
