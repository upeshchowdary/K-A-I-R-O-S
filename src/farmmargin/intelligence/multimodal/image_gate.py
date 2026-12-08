"""P06-T01 image security and quality gate (MASTER_SPEC §10.1; quality checks of §10.2).

Pure: bytes in, a typed verdict and the re-encoded bytes out. No file system, network or logging,
and nothing here ever echoes image bytes or metadata values; only which kinds of metadata were
found is reported.

Security (any failure refuses the upload; nothing is stored):
- size: 1 byte to `max_bytes`;
- format from magic bytes only (JPEG, PNG, WebP), decoded only by that format's decoder; the file
  name and Content-Type are never consulted;
- the header's pixel count is checked against `max_pixels` before any pixel is decoded
  (decompression bombs), then the image is fully decoded (truncated or corrupt data is refused);
- animated PNG/WebP and unusual pixel formats (16-bit, I/F modes) are refused; a multi-picture
  JPEG (MPO) keeps only its primary image;
- the EXIF orientation is applied to the pixels, an RGB ICC profile is converted to sRGB, alpha is
  flattened onto white, and the pixels are re-encoded into a fresh baseline JPEG with no EXIF
  (GPS included), XMP, IPTC, ICC, comments or trailing data. Only that re-encoding is ever stored;
  it is decoded again and checked to carry no metadata.

Quality (not diagnosis, no OCR): computed on the stored bytes so anyone can reproduce it.
Luma is ITU-R 601-2 (Pillow "L", integer). The analysis image is an integer box reduction by
`ceil(long_side / analysis_long_side)`. Blur is the population variance of the 4-neighbour
Laplacian over interior pixels, from exact integer sums; exposure is the mean luma and the share
of near-black / near-white pixels from the exact histogram. All comparisons use exact fractions.
Thresholds are candidates, not yet calibrated against human judgement (MASTER_SPEC §10.2).
"""

from __future__ import annotations

import hashlib
import io
from array import array
from dataclasses import dataclass
from decimal import ROUND_HALF_EVEN, Decimal
from fractions import Fraction
from typing import Literal

from PIL import Image, ImageCms, ImageMath
from PIL import __version__ as _PILLOW_VERSION
from pydantic import BaseModel, ConfigDict, Field

POLICY_VERSION = "fm-media-gate-2026-12"
ENCODER = f"Pillow {_PILLOW_VERSION}"

SourceFormat = Literal["JPEG", "PNG", "WEBP"]
MetadataKind = Literal["COMMENT", "EXIF", "GPS", "ICC_PROFILE", "IPTC", "TEXT", "XMP"]
RetakeReason = Literal["TOO_SMALL", "BLURRY", "UNDEREXPOSED", "OVEREXPOSED"]
Verdict = Literal["ACCEPTED", "RETAKE"]
ColorHandling = Literal["CONVERTED_TO_SRGB", "ASSUMED_SRGB"]

_PIL_FORMATS: dict[SourceFormat, frozenset[str]] = {
    "JPEG": frozenset({"JPEG", "MPO"}),
    "PNG": frozenset({"PNG"}),
    "WEBP": frozenset({"WEBP"}),
}
_MODES = frozenset({"1", "L", "LA", "P", "RGB", "RGBA", "CMYK"})
_ORIENTATION_TAG = 0x0112
_GPS_IFD_TAG = 0x8825
_TRANSPOSE: dict[int, Image.Transpose] = {
    2: Image.Transpose.FLIP_LEFT_RIGHT,
    3: Image.Transpose.ROTATE_180,
    4: Image.Transpose.FLIP_TOP_BOTTOM,
    5: Image.Transpose.TRANSPOSE,
    6: Image.Transpose.ROTATE_270,
    7: Image.Transpose.TRANSVERSE,
    8: Image.Transpose.ROTATE_90,
}
_SRGB = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB"))
_CENT = Decimal("0.01")
_TEN_THOUSANDTH = Decimal("0.0001")


class GateRejected(ValueError):
    """The upload is refused by the security gate; nothing may be stored."""

    def __init__(self, code: str, message: str, status: int) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


@dataclass(frozen=True)
class ImagePolicy:
    """Limits and candidate quality thresholds (local defaults from MASTER_SPEC §10.1)."""

    max_bytes: int = 10 * 1024 * 1024
    max_pixels: int = 20_000_000
    max_icc_bytes: int = 1024 * 1024
    jpeg_quality: int = 90
    analysis_long_side: int = 1024
    min_short_side: int = 480
    min_long_side: int = 640
    min_laplacian_variance: int = 100
    min_mean_luma: int = 45
    max_mean_luma: int = 215
    dark_level: int = 10  # luma <= this counts as crushed black
    bright_level: int = 245  # luma >= this counts as blown white
    max_clipped_fraction: Fraction = Fraction(1, 2)

    def __post_init__(self) -> None:
        positive = (
            self.max_bytes,
            self.max_pixels,
            self.max_icc_bytes,
            self.analysis_long_side,
            self.min_short_side,
            self.min_long_side,
        )
        if any(v < 1 for v in positive):
            raise ValueError("Image limits must be positive")
        if not 1 <= self.jpeg_quality <= 95:
            raise ValueError("JPEG quality must be 1..95")
        if self.min_short_side > self.min_long_side:
            raise ValueError("Minimum short side cannot exceed minimum long side")
        if not 0 <= self.min_mean_luma < self.max_mean_luma <= 255:
            raise ValueError("Mean luma bounds must satisfy 0 <= min < max <= 255")
        if not 0 <= self.dark_level < self.bright_level <= 255:
            raise ValueError("Clip levels must satisfy 0 <= dark < bright <= 255")
        if not 0 < self.max_clipped_fraction <= 1 or self.min_laplacian_variance < 0:
            raise ValueError("Invalid quality thresholds")


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class ImageFacts(_Frozen):
    source_format: SourceFormat
    original_sha256: str = Field(pattern="^[0-9a-f]{64}$")
    original_bytes: int = Field(gt=0)
    source_width: int = Field(gt=0)
    source_height: int = Field(gt=0)
    orientation: int = Field(ge=1, le=8)  # EXIF orientation applied to the stored pixels
    color: ColorHandling
    metadata_removed: tuple[MetadataKind, ...]  # kinds found; every kind is dropped regardless
    stored_format: Literal["JPEG"]
    stored_sha256: str = Field(pattern="^[0-9a-f]{64}$")
    stored_bytes: int = Field(gt=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    encoder: str


class QualityMetrics(_Frozen):
    analysis_width: int = Field(ge=0)
    analysis_height: int = Field(ge=0)
    laplacian_variance: Decimal  # 0.01, half-even; the verdict uses the exact value
    mean_luma: Decimal
    dark_fraction: Decimal  # 0.0001
    bright_fraction: Decimal


class QualityCheck(_Frozen):
    verdict: Verdict
    reasons: tuple[RetakeReason, ...]
    metrics: QualityMetrics


@dataclass(frozen=True)
class GateOutcome:
    facts: ImageFacts
    quality: QualityCheck
    stored: bytes  # the re-encoded image; the original bytes are never kept
    policy_version: str = POLICY_VERSION


def sniff_format(data: bytes) -> SourceFormat | None:
    """Format from magic bytes alone."""
    if data[:3] == b"\xff\xd8\xff":
        return "JPEG"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "PNG"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "WEBP"
    return None


def _metadata(img: Image.Image) -> tuple[set[MetadataKind], int]:
    """Kinds of metadata present and the EXIF orientation (1 when absent or unreadable)."""
    found: set[MetadataKind] = set()
    orientation = 1
    info = img.info
    try:
        exif = img.getexif()
    except Exception:  # unreadable EXIF is still EXIF, and is dropped with the rest
        found.add("EXIF")
    else:
        if len(exif) > 0:
            found.add("EXIF")
            if _GPS_IFD_TAG in exif:
                found.add("GPS")
            value = exif.get(_ORIENTATION_TAG)
            if isinstance(value, int) and value in _TRANSPOSE:
                orientation = value
    if "exif" in info:
        found.add("EXIF")
    if "xmp" in info or "XML:com.adobe.xmp" in info:
        found.add("XMP")
    if "icc_profile" in info:
        found.add("ICC_PROFILE")
    if "comment" in info:
        found.add("COMMENT")
    if "photoshop" in info or "iptc" in info:
        found.add("IPTC")
    text = getattr(img, "text", None)
    if isinstance(text, dict) and any(k != "XML:com.adobe.xmp" for k in text):
        found.add("TEXT")
    return found, orientation


def _to_rgb(img: Image.Image) -> Image.Image:
    if img.mode == "P":
        img = img.convert("RGBA" if "transparency" in img.info else "RGB")
    if img.mode in ("RGBA", "LA"):
        rgba = img.convert("RGBA")
        flat = Image.new("RGB", rgba.size, (255, 255, 255))
        flat.paste(rgba, mask=rgba.getchannel("A"))
        return flat
    return img if img.mode == "RGB" else img.convert("RGB")


def _to_srgb(
    rgb: Image.Image, icc: object, source_mode: str, policy: ImagePolicy
) -> tuple[Image.Image, ColorHandling]:
    if (
        not isinstance(icc, bytes)
        or not 0 < len(icc) <= policy.max_icc_bytes
        or source_mode not in ("RGB", "RGBA", "P")
    ):
        return rgb, "ASSUMED_SRGB"
    try:
        source = ImageCms.ImageCmsProfile(io.BytesIO(icc))
        if source.profile.xcolor_space.strip() != "RGB":
            return rgb, "ASSUMED_SRGB"
        converted = ImageCms.profileToProfile(
            rgb,
            source,
            _SRGB,
            renderingIntent=ImageCms.Intent.PERCEPTUAL,
            outputMode="RGB",
        )
    except (ImageCms.PyCMSError, OSError, ValueError, TypeError, AttributeError):
        return rgb, "ASSUMED_SRGB"  # an unreadable profile is ignored, never kept
    if not isinstance(converted, Image.Image):
        return rgb, "ASSUMED_SRGB"
    return converted, "CONVERTED_TO_SRGB"


@dataclass(frozen=True)
class _Decoded:
    pixels: Image.Image  # oriented sRGB, a fresh image with no metadata attached
    width: int
    height: int
    orientation: int
    color: ColorHandling
    found: tuple[MetadataKind, ...]


def _decode(data: bytes, fmt: SourceFormat, policy: ImagePolicy) -> _Decoded:
    """Header checks before any pixel is decoded, then a full decode inside the file's scope."""
    try:
        with Image.open(io.BytesIO(data), formats=[fmt]) as img:
            if img.format not in _PIL_FORMATS[fmt]:
                raise GateRejected("CORRUPT_IMAGE", "The image could not be decoded", 422)
            width, height = img.size
            if width < 1 or height < 1:
                raise GateRejected("CORRUPT_IMAGE", "The image could not be decoded", 422)
            if width * height > policy.max_pixels:
                raise GateRejected(
                    "IMAGE_DIMENSIONS_EXCEEDED", "The image has too many pixels", 422
                )
            if fmt != "JPEG" and getattr(img, "n_frames", 1) != 1:
                raise GateRejected(
                    "UNSUPPORTED_IMAGE", "Animated images are not accepted; send a photo", 422
                )
            if img.mode not in _MODES:
                raise GateRejected("UNSUPPORTED_IMAGE", "Unsupported pixel format", 422)
            img.load()
            found, orientation = _metadata(img)
            source_mode = img.mode
            rgb, color = _to_srgb(_to_rgb(img), img.info.get("icc_profile"), source_mode, policy)
            if orientation in _TRANSPOSE:
                rgb = rgb.transpose(_TRANSPOSE[orientation])
            # A fresh image (not a view of the file) so no info or metadata is carried over.
            pixels = Image.frombytes("RGB", rgb.size, rgb.tobytes())
    except GateRejected:
        raise
    except Image.DecompressionBombError:
        raise GateRejected(
            "IMAGE_DIMENSIONS_EXCEEDED", "The image has too many pixels", 422
        ) from None
    except Exception:  # fail closed: any decoder error (truncated, corrupt, malformed) refuses
        raise GateRejected("CORRUPT_IMAGE", "The image could not be decoded", 422) from None
    return _Decoded(
        pixels=pixels,
        width=width,
        height=height,
        orientation=orientation,
        color=color,
        found=tuple(sorted(found)),
    )


def _fraction(value: Fraction, step: Decimal) -> Decimal:
    exact = Decimal(value.numerator) / Decimal(value.denominator)
    return exact.quantize(step, rounding=ROUND_HALF_EVEN)


def _laplacian_variance(gray: Image.Image) -> Fraction:
    w, h = gray.size
    if w < 3 or h < 3:
        return Fraction(0)
    i32 = gray.convert("I")
    planes = dict(
        c=i32.crop((1, 1, w - 1, h - 1)),
        u=i32.crop((1, 0, w - 1, h - 2)),
        d=i32.crop((1, 2, w - 1, h)),
        l=i32.crop((0, 1, w - 2, h - 1)),
        r=i32.crop((2, 1, w, h - 1)),
    )
    lap = ImageMath.lambda_eval(lambda a: a["u"] + a["d"] + a["l"] + a["r"] - 4 * a["c"], **planes)
    if not isinstance(lap, Image.Image) or lap.mode != "I":
        raise RuntimeError("Laplacian must be a 32-bit integer image")
    sq = ImageMath.lambda_eval(lambda a: a["x"] * a["x"], x=lap)  # |v| <= 1020: no overflow
    if not isinstance(sq, Image.Image) or sq.mode != "I":
        raise RuntimeError("Squared Laplacian must be a 32-bit integer image")
    values, squares = array("i", lap.tobytes()), array("i", sq.tobytes())
    n = (w - 2) * (h - 2)
    if values.itemsize != 4 or len(values) != n or len(squares) != n:
        raise RuntimeError("Unexpected integer image layout")
    total, total_sq = sum(values), sum(squares)
    return Fraction(n * total_sq - total * total, n * n)


def assess_quality(stored: Image.Image, policy: ImagePolicy) -> QualityCheck:
    """Quality verdict for the decoded stored image (RGB)."""
    w, h = stored.size
    gray = stored.convert("L")
    factor = -(-max(w, h) // policy.analysis_long_side)
    if factor > 1:
        gray = gray.reduce(factor)
    aw, ah = gray.size
    n = aw * ah
    hist = gray.histogram()
    mean = Fraction(sum(i * c for i, c in enumerate(hist)), n)
    dark = Fraction(sum(hist[: policy.dark_level + 1]), n)
    bright = Fraction(sum(hist[policy.bright_level :]), n)
    variance = _laplacian_variance(gray)
    reasons: list[RetakeReason] = []
    if min(w, h) < policy.min_short_side or max(w, h) < policy.min_long_side:
        reasons.append("TOO_SMALL")
    if variance < policy.min_laplacian_variance:
        reasons.append("BLURRY")
    if mean < policy.min_mean_luma or dark > policy.max_clipped_fraction:
        reasons.append("UNDEREXPOSED")
    if mean > policy.max_mean_luma or bright > policy.max_clipped_fraction:
        reasons.append("OVEREXPOSED")
    return QualityCheck(
        verdict="RETAKE" if reasons else "ACCEPTED",
        reasons=tuple(reasons),
        metrics=QualityMetrics(
            analysis_width=aw,
            analysis_height=ah,
            laplacian_variance=_fraction(variance, _CENT),
            mean_luma=_fraction(mean, _CENT),
            dark_fraction=_fraction(dark, _TEN_THOUSANDTH),
            bright_fraction=_fraction(bright, _TEN_THOUSANDTH),
        ),
    )


def _verified_stored(stored: bytes, size: tuple[int, int]) -> Image.Image:
    """Decode the re-encoding and prove it carries no metadata."""
    with Image.open(io.BytesIO(stored), formats=["JPEG"]) as check:
        check.load()
        found, _ = _metadata(check)
        if check.format != "JPEG" or check.mode != "RGB" or check.size != size or found:
            raise RuntimeError("Re-encoded image failed its own verification")
        return check.copy()


def inspect_image(data: bytes, policy: ImagePolicy) -> GateOutcome:
    """Run the security gate, re-encode, and assess quality. Raises `GateRejected`."""
    if not data:
        raise GateRejected("EMPTY_UPLOAD", "The upload is empty", 422)
    if len(data) > policy.max_bytes:
        raise GateRejected("TOO_LARGE", "Upload exceeds size limit", 413)
    fmt = sniff_format(data)
    if fmt is None:
        raise GateRejected(
            "UNSUPPORTED_MEDIA_TYPE", "Only JPEG, PNG and WebP images are accepted", 415
        )
    decoded = _decode(data, fmt, policy)
    clean = decoded.pixels
    out = io.BytesIO()
    clean.save(
        out,
        format="JPEG",
        quality=policy.jpeg_quality,
        subsampling=0,  # 4:4:4 keeps small colour detail (lesions, label print)
        optimize=False,
        progressive=False,
    )
    stored = out.getvalue()
    reloaded = _verified_stored(stored, clean.size)
    facts = ImageFacts(
        source_format=fmt,
        original_sha256=hashlib.sha256(data).hexdigest(),
        original_bytes=len(data),
        source_width=decoded.width,
        source_height=decoded.height,
        orientation=decoded.orientation,
        color=decoded.color,
        metadata_removed=decoded.found,
        stored_format="JPEG",
        stored_sha256=hashlib.sha256(stored).hexdigest(),
        stored_bytes=len(stored),
        width=clean.width,
        height=clean.height,
        encoder=ENCODER,
    )
    return GateOutcome(facts=facts, quality=assess_quality(reloaded, policy), stored=stored)
