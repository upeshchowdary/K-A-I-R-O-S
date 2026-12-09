"""PaddleOCR adapter: conversion to the engine-neutral `OcrResult`, limits, model pinning, settings.

`RECORDED` is the raw PaddleOCR 3.8.0 page result (te_PP-OCRv5_mobile_rec + PP-OCRv5_mobile_det, CPU)
captured from the compatibility probe on a SYNTHETIC receipt rendered with Pillow; no real receipt.
The `ocr_model` test at the end runs real inference and is excluded from the default `test` target.
"""

from __future__ import annotations

import hashlib
import io
import os
import types
from decimal import Decimal
from pathlib import Path
from typing import Any, ClassVar

import httpx
import pytest
from PIL import Image, ImageDraw, ImageFont
from pydantic import ValidationError

from farmmargin.core.config import load_settings
from farmmargin.infrastructure import ocr_paddle
from farmmargin.infrastructure.ocr_paddle import (
    PREPROCESSING_VERSION,
    OcrEngineError,
    OcrEngineUnavailable,
    OcrInputRejected,
    PaddleOcrEngine,
    PinnedModel,
    build_ocr_engine,
    recognition_language,
    to_ocr_result,
    verify_models,
)
from farmmargin.main import create_app

TELUGU = "యూరియ బస్త ధర"
RECORDED: dict[str, Any] = {
    "rec_texts": [
        "SRI LAKSHMI AGRO TRADERS",
        "Invoice 2026/117 Date 09-12-2026",
        "Urea 45 kg bag 2 x 266.50 533.00",
        "DAP 50 kg bag 1 x 1350.00 1350.00",
        "Total Rs. 1883.00",
        TELUGU,
        "HC14 BC RTT",
    ],
    "rec_scores": [
        0.9949987530708313,
        0.9955911636352539,
        0.9348142147064209,
        0.9708042740821838,
        0.9994927644729614,
        0.9478000402450562,
        0.5563253164291382,
    ],
    "rec_polys": [
        [[37, 32], [479, 32], [479, 75], [37, 75]],
        [[35, 98], [517, 100], [517, 150], [35, 148]],
        [[36, 169], [516, 169], [516, 219], [36, 219]],
        [[35, 238], [546, 240], [546, 290], [35, 288]],
        [[37, 311], [282, 311], [282, 359], [37, 359]],
        [[36, 383], [355, 380], [356, 434], [37, 438]],
        [[34, 455], [258, 446], [260, 505], [37, 514]],
    ],
}
SHA = "e" * 64
IDS = ("PP-OCRv5_mobile_det@sha256:" + "a" * 64, "te_PP-OCRv5_mobile_rec@sha256:" + "b" * 64)


def _convert(raw: dict[str, Any], *, max_characters: int = 20_000) -> Any:
    return to_ocr_result(
        raw,
        width=900,
        height=560,
        engine_version="3.8.0 (paddlepaddle 3.3.1, cpu, onednn off)",
        model_ids=IDS,
        languages=("te", "en"),
        source_sha256=SHA,
        max_characters=max_characters,
    )


def _raw(lines: list[tuple[str, float, list[list[Any]]]]) -> dict[str, Any]:
    return {
        "rec_texts": [t for t, _, _ in lines],
        "rec_scores": [s for _, s, _ in lines],
        "rec_polys": [p for _, _, p in lines],
    }


@pytest.mark.unit
def test_recorded_paddle_output_converts_to_exact_contract() -> None:
    result = _convert(RECORDED)
    assert (result.engine, result.pages, result.source_sha256) == ("paddleocr", 1, SHA)
    assert result.model_ids == IDS and result.languages == ("te", "en")
    assert result.preprocessing_version == PREPROCESSING_VERSION
    assert [t.text for t in result.tokens] == RECORDED["rec_texts"]
    first = result.tokens[0]
    assert first.page == 1
    assert first.polygon == ((37, 32), (479, 32), (479, 75), (37, 75))
    assert all(isinstance(c, int) for point in first.polygon for c in point)
    assert [t.confidence for t in result.tokens] == [
        Decimal(v) for v in ("0.9950", "0.9956", "0.9348", "0.9708", "0.9995", "0.9478", "0.5563")
    ]
    assert result.tokens[4].text == "Total Rs. 1883.00"  # decimals kept verbatim, never re-parsed
    assert result.tokens[5].text == TELUGU


@pytest.mark.unit
def test_order_is_top_then_left_whatever_the_engine_order() -> None:
    lines = list(zip(*RECORDED.values(), strict=True))
    shuffled = _raw([lines[i] for i in (6, 2, 0, 5, 1, 4, 3)])
    assert _convert(shuffled) == _convert(RECORDED)
    same_row = _raw(
        [
            ("right", 0.9, [[300, 10], [400, 10], [400, 30], [300, 30]]),
            ("left", 0.9, [[10, 10], [90, 10], [90, 30], [10, 30]]),
        ]
    )
    assert [t.text for t in _convert(same_row).tokens] == ["left", "right"]


@pytest.mark.unit
def test_empty_and_blank_lines() -> None:
    assert _convert({"rec_texts": [], "rec_scores": [], "rec_polys": []}).tokens == ()
    blank = _raw(
        [("  ", 0.4, [[0, 0], [5, 0], [5, 5]]), (" Rs. 5.00 ", 0.9, [[0, 9], [9, 9], [9, 19]])]
    )
    assert [t.text for t in _convert(blank).tokens] == ["Rs. 5.00"]


@pytest.mark.unit
def test_polygon_rounding_and_clamping() -> None:
    raw = _raw([("x", 0.5, [[10.5, 11.5], [-3.0, 0.4], [950.0, 600.0], [12.49, 7.5]])])
    assert _convert(raw).tokens[0].polygon == ((10, 12), (0, 0), (899, 559), (12, 8))


@pytest.mark.unit
def test_confidence_is_exact_binary_value_rounded_half_even() -> None:
    raw = _raw(
        [
            ("a", 0.03125, [[0, 0], [1, 0], [1, 1]]),
            ("b", 0.09375, [[0, 5], [1, 5], [1, 6]]),
            ("c", 1.0, [[0, 9], [1, 9], [1, 10]]),
            ("d", 0.0, [[0, 12], [1, 12], [1, 13]]),
        ]
    )
    assert [t.confidence for t in _convert(raw).tokens] == [
        Decimal("0.0312"),
        Decimal("0.0938"),
        Decimal("1.0000"),
        Decimal("0.0000"),
    ]


@pytest.mark.unit
@pytest.mark.parametrize(
    "raw",
    [
        _raw([("a", float("nan"), [[0, 0], [1, 0], [1, 1]])]),
        _raw([("a", 1.01, [[0, 0], [1, 0], [1, 1]])]),
        _raw([("a", 0.5, [[0, 0], [1, 0]])]),
        _raw([("a", 0.5, [[0, 0], [1, 0], [float("inf"), 1]])]),
        {"rec_texts": ["a"], "rec_scores": [], "rec_polys": []},
        {"rec_texts": ["a"]},
    ],
)
def test_malformed_engine_output_is_a_typed_error(raw: dict[str, Any]) -> None:
    with pytest.raises(OcrEngineError) as caught:
        _convert(raw)
    assert caught.value.code == "ocr_engine_output_malformed"


@pytest.mark.unit
def test_limits_refuse_rather_than_truncate() -> None:
    with pytest.raises(OcrInputRejected) as chars:
        _convert(RECORDED, max_characters=100)
    assert chars.value.code == "ocr_too_many_characters"
    with pytest.raises(OcrInputRejected) as long_line:
        _convert(_raw([("9" * 513, 0.9, [[0, 0], [1, 0], [1, 1]])]))
    assert long_line.value.code == "ocr_line_too_long"
    many = _raw([("x", 0.9, [[0, i], [1, i], [1, i + 1]]) for i in range(5001)])
    with pytest.raises(OcrInputRejected) as lines:
        _convert(many)
    assert lines.value.code == "ocr_too_many_lines"


@pytest.mark.unit
def test_language_selects_one_recognition_model() -> None:
    assert recognition_language(("te", "en")) == "te"
    assert recognition_language(("en", "te", "te")) == "te"
    assert recognition_language(("hi", "en")) == "hi"
    assert recognition_language(("en",)) == "en"
    for bad in ((), ("te", "hi"), ("ta",), ("TE",)):
        with pytest.raises(OcrInputRejected):
            recognition_language(bad)


@pytest.mark.unit
def test_engine_without_extra_is_unavailable(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def no_module(name: str) -> types.ModuleType:
        raise ModuleNotFoundError(name)

    monkeypatch.setattr(ocr_paddle, "importlib", types.SimpleNamespace(import_module=no_module))
    with pytest.raises(OcrEngineUnavailable) as caught:
        PaddleOcrEngine(tmp_path)
    assert caught.value.code == "ocr_extra_missing"


@pytest.mark.unit
def test_models_never_download_unless_allowed(tmp_path: Path) -> None:
    calls: list[str] = []

    def downloader(model: PinnedModel, target: Path) -> None:
        calls.append(model.name)
        target.mkdir(parents=True, exist_ok=True)
        for name in model.sha256:
            (target / name).write_bytes(b"not the pinned weights")

    with pytest.raises(OcrEngineUnavailable) as missing:
        verify_models(tmp_path, allow_download=False, downloader=downloader)
    assert missing.value.code == "ocr_models_missing" and calls == []
    with pytest.raises(OcrEngineUnavailable) as altered:
        verify_models(tmp_path, allow_download=True, downloader=downloader)
    assert altered.value.code == "ocr_model_digest_mismatch"
    assert calls == ["PP-OCRv5_mobile_det"]
    with pytest.raises(OcrEngineUnavailable) as still_altered:  # altered files are never used
        verify_models(tmp_path, allow_download=False, downloader=downloader)
    assert still_altered.value.code == "ocr_model_digest_mismatch"


class _FakePipeline:
    """Explicit test double for PaddleOCR's pipeline: returns the recorded raw page."""

    created: ClassVar[list[dict[str, Any]]] = []

    def __init__(self, **kwargs: Any) -> None:
        _FakePipeline.created.append(kwargs)

    def predict(self, image: Any) -> list[dict[str, Any]]:
        assert image.ndim == 3 and image.shape[2] == 3 and image.flags["C_CONTIGUOUS"]
        return [RECORDED]


def _fake_engine(monkeypatch: pytest.MonkeyPatch, tmp_path: Path, **kwargs: Any) -> PaddleOcrEngine:
    models = []
    for name in ("det", "rec_en", "rec_te", "rec_hi"):
        folder = tmp_path / name
        folder.mkdir()
        (folder / "inference.pdiparams").write_bytes(name.encode())
        models.append(
            PinnedModel(
                name, "0" * 40, {"inference.pdiparams": hashlib.sha256(name.encode()).hexdigest()}
            )
        )
    monkeypatch.setattr(ocr_paddle, "DETECTION_MODEL", models[0])
    monkeypatch.setattr(
        ocr_paddle, "RECOGNITION_MODELS", dict(zip(("en", "te", "hi"), models[1:], strict=True))
    )
    monkeypatch.setattr(ocr_paddle, "ALL_MODELS", tuple(models))
    fakes = (
        types.SimpleNamespace(__version__="3.8.0", PaddleOCR=_FakePipeline),
        types.SimpleNamespace(__version__="3.3.1"),
    )
    return PaddleOcrEngine(tmp_path, importer=lambda: fakes, **kwargs)  # type: ignore[arg-type,return-value]


def _jpeg(size: tuple[int, int] = (900, 560)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, "white").save(buffer, format="JPEG", quality=90)
    return buffer.getvalue()


@pytest.mark.unit
def test_read_decodes_bytes_and_is_deterministic(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _FakePipeline.created.clear()
    engine = _fake_engine(monkeypatch, tmp_path)
    image = _jpeg()
    first = engine.read(image, languages=("te", "en", "te"))
    assert first == engine.read(image, languages=("te", "en", "te"))
    assert first.source_sha256 == hashlib.sha256(image).hexdigest()
    assert first.languages == ("te", "en")
    assert first.model_ids == (
        f"det@sha256:{hashlib.sha256(b'det').hexdigest()}",
        f"rec_te@sha256:{hashlib.sha256(b'rec_te').hexdigest()}",
    )
    assert first.engine_version == "3.8.0 (paddlepaddle 3.3.1, cpu, onednn off)"
    assert len(_FakePipeline.created) == 1  # one pipeline per recognition model, reused
    settings = _FakePipeline.created[0]
    assert settings["enable_mkldnn"] is False and settings["device"] == "cpu"
    assert settings["text_recognition_model_dir"] == str(tmp_path.resolve() / "rec_te")
    assert not any(
        settings[k]
        for k in ("use_doc_orientation_classify", "use_doc_unwarping", "use_textline_orientation")
    )


@pytest.mark.unit
def test_read_rejects_images_outside_limits(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    engine = _fake_engine(monkeypatch, tmp_path, max_image_bytes=200_000, max_pixels=600_000)
    gif = io.BytesIO()
    Image.new("RGB", (20, 20)).save(gif, format="GIF")
    cases = {
        b"": "ocr_image_size",
        b"\0" * 200_001: "ocr_image_size",
        b"not an image": "ocr_image_undecodable",
        gif.getvalue(): "ocr_image_format",
        _jpeg((1000, 700)): "ocr_image_pixels",
    }
    for data, code in cases.items():
        with pytest.raises(OcrInputRejected) as caught:
            engine.read(data, languages=("en",))
        assert caught.value.code == code


@pytest.mark.unit
def test_settings_default_to_no_engine_and_no_download(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("OCR_ENGINE", "OCR_MODEL_DIR", "OCR_ALLOW_MODEL_DOWNLOAD", "OCR_MAX_CHARACTERS"):
        monkeypatch.delenv(name, raising=False)
    base = {
        "_env_file": None,
        "database_url": "postgresql+psycopg://tester:pw@127.0.0.1:15433/farmmargin_test",
        "valkey_url": "valkey://:pw@127.0.0.1:6380/0",
    }
    settings = load_settings(**base)
    assert settings.ocr_engine == "none" and settings.ocr_allow_model_download is False
    assert settings.ocr_model_dir == Path("./artifacts/ocr_models")
    assert settings.ocr_max_characters == 20_000
    assert build_ocr_engine(settings) is None
    with pytest.raises(ValidationError):
        load_settings(**base, app_env="staging", ocr_allow_model_download=True)
    with pytest.raises(ValidationError):
        load_settings(**base, ocr_engine="tesseract")


class _ReadyProbe:
    async def check_readiness(self) -> Any:
        raise AssertionError("not called")

    async def close(self) -> None:
        return None


@pytest.mark.unit
async def test_unusable_engine_leaves_app_state_none(tmp_path: Path) -> None:
    settings = load_settings(
        _env_file=None,
        app_env="test",
        database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/farmmargin_test",
        valkey_url="valkey://:pw@127.0.0.1:6380/0",
        ocr_engine="paddle",
        ocr_model_dir=tmp_path,  # empty: either the extra or the models are missing
    )
    app = create_app(settings, dependency_probe=_ReadyProbe())
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver"),
    ):
        assert app.state.ocr_engine is None


def _synthetic_receipt() -> bytes:
    image = Image.new("RGB", (900, 420), "white")
    draw = ImageDraw.Draw(image)
    try:
        font: Any = ImageFont.truetype("arial.ttf", 30)
    except OSError:
        font = ImageFont.load_default(size=30)
    for row, text in enumerate(
        ("SYNTHETIC AGRO STORE", "Urea 45 kg bag 2 x 266.50 533.00", "Total Rs. 1883.00")
    ):
        draw.text((40, 30 + 80 * row), text, fill="black", font=font)
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=90)
    return buffer.getvalue()


@pytest.mark.ocr_model
def test_real_paddle_inference_on_synthetic_receipt() -> None:
    """Opt-in: needs `uv sync --extra ocr` and pinned models (FARMMARGIN_OCR_MODEL_DIR, or download
    with FARMMARGIN_OCR_ALLOW_DOWNLOAD=1). Proves load, inference and determinism, not accuracy."""
    pytest.importorskip("paddleocr")
    model_dir = Path(os.environ.get("FARMMARGIN_OCR_MODEL_DIR", "artifacts/ocr_models"))
    allow = os.environ.get("FARMMARGIN_OCR_ALLOW_DOWNLOAD") == "1"
    image = _synthetic_receipt()
    engine = PaddleOcrEngine(model_dir, allow_download=allow)
    first = engine.read(image, languages=("te", "en"))
    assert first == engine.read(image, languages=("te", "en"))
    assert first == PaddleOcrEngine(model_dir).read(image, languages=("te", "en"))
    assert any("1883.00" in t.text for t in first.tokens)
    english = engine.read(image, languages=("en",))
    assert english.model_ids[1].startswith("en_PP-OCRv5_mobile_rec@sha256:")
    print("OCR_MODEL_SUMMARY", [(t.text, str(t.confidence)) for t in first.tokens])
