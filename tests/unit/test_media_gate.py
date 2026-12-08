"""P06-T01 image security and quality gate, object store and media record (synthetic images only).

Every image here is generated in memory; no photograph, receipt or real location is used.
"""

import hashlib
import io
import random
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import pytest
from PIL import Image, ImageCms, ImageDraw, ImageFilter
from PIL.PngImagePlugin import PngInfo

from farmmargin.application.media import MediaRecord, upload_request_sha
from farmmargin.infrastructure.object_store import (
    LocalContentStore,
    ObjectMissing,
    StoredObjectCorrupt,
)
from farmmargin.intelligence.multimodal import (
    POLICY_VERSION,
    GateRejected,
    ImagePolicy,
    inspect_image,
    sniff_format,
)
from farmmargin.intelligence.multimodal.image_gate import assess_quality

pytestmark = pytest.mark.unit
POLICY = ImagePolicy()
GPS_MARKER = "SynthGpsTestDevice"


def _field(size: tuple[int, int] = (1600, 1200), seed: int = 0) -> Image.Image:
    """A sharp synthetic 'field': seeded noise texture with crop rows (same seed, same pixels)."""
    texture = random.Random(seed).randbytes(size[0] * size[1])
    noise = Image.frombytes("L", size, texture).point(lambda v: 64 + v // 2)
    img = Image.merge(
        "RGB", [noise.point(lambda v: v // 2 + 40), noise, noise.point(lambda v: v // 3)]
    )
    draw = ImageDraw.Draw(img)
    for x in range(0, size[0], 40):
        draw.line([(x, 0), (x, size[1])], fill=(30, 90, 20), width=3)
    return img


def _encode(img: Image.Image, fmt: str = "JPEG", **options: object) -> bytes:
    out = io.BytesIO()
    img.save(out, fmt, **options)
    return out.getvalue()


def _rejected(data: bytes, policy: ImagePolicy = POLICY) -> GateRejected:
    with pytest.raises(GateRejected) as caught:
        inspect_image(data, policy)
    return caught.value


def _gps_exif(orientation: int = 1) -> Image.Exif:
    exif = Image.Exif()
    exif[0x0112] = orientation
    exif[0x010F] = GPS_MARKER  # camera make
    exif[0x8825] = {1: "N", 2: (16.0, 18.0, 30.0), 3: "E", 4: (80.0, 26.0, 15.0)}
    return exif


def _stored(data: bytes) -> Image.Image:
    img = Image.open(io.BytesIO(data), formats=["JPEG"])
    img.load()
    return img


# --- format and security ----------------------------------------------------------------------


def test_format_comes_from_magic_bytes_only() -> None:
    field = _field((800, 600))
    assert sniff_format(_encode(field)) == "JPEG"
    assert sniff_format(_encode(field, "PNG")) == "PNG"
    assert sniff_format(_encode(field, "WEBP", lossless=True)) == "WEBP"
    for other in (_encode(field, "GIF"), _encode(field, "BMP"), _encode(field, "TIFF")):
        assert sniff_format(other) is None
        assert _rejected(other).code == "UNSUPPORTED_MEDIA_TYPE"
    html = b"<!doctype html><script>alert(1)</script>"  # e.g. sent as photo.jpg / image/jpeg
    assert _rejected(html).status == 415
    # PNG bytes are a PNG whatever the client called them.
    assert inspect_image(_encode(field, "PNG"), POLICY).facts.source_format == "PNG"
    webp = inspect_image(_encode(field, "WEBP", lossless=True), POLICY)
    assert webp.facts.source_format == "WEBP" and webp.facts.stored_format == "JPEG"


def test_jpeg_magic_with_script_body_is_corrupt() -> None:
    fake = b"\xff\xd8\xff\xe0" + b"<html><script>fetch('/x')</script></html>" * 20
    err = _rejected(fake)
    assert (err.code, err.status) == ("CORRUPT_IMAGE", 422)


def test_polyglot_trailing_payload_is_never_stored() -> None:
    payload = b"PK\x03\x04<script>alert('x')</script>" + b"Z" * 512
    data = _encode(_field()) + payload
    result = inspect_image(data, POLICY)
    assert result.quality.verdict == "ACCEPTED"
    assert payload[:20] not in result.stored and b"<script>" not in result.stored
    assert result.facts.original_sha256 == hashlib.sha256(data).hexdigest()
    assert result.facts.stored_sha256 == hashlib.sha256(result.stored).hexdigest()
    assert result.stored != data and _stored(result.stored).size == (1600, 1200)


def test_truncated_and_corrupt_images_are_refused() -> None:
    jpeg = _encode(_field())
    png = _encode(_field((900, 700)), "PNG")
    for broken in (jpeg[: len(jpeg) // 2], jpeg[:400], png[: len(png) // 2], png[:60]):
        err = _rejected(broken)
        assert (err.code, err.status) == ("CORRUPT_IMAGE", 422)
    flipped = bytearray(png)
    flipped[40] ^= 0xFF  # inside IHDR/first chunk: CRC no longer matches
    assert _rejected(bytes(flipped)).code == "CORRUPT_IMAGE"


def test_size_limits_and_empty_upload() -> None:
    data = _encode(_field())
    assert (_rejected(b"").code, _rejected(b"").status) == ("EMPTY_UPLOAD", 422)
    small = ImagePolicy(max_bytes=len(data) - 1)
    assert (_rejected(data, small).code, _rejected(data, small).status) == ("TOO_LARGE", 413)
    assert inspect_image(data, ImagePolicy(max_bytes=len(data))).quality.verdict == "ACCEPTED"


def test_pixel_bomb_refused_before_decoding() -> None:
    # 5000 x 4001 = 20,005,000 pixels of one colour: a few KB that would decode to 60 MB.
    bomb = _encode(Image.new("L", (5000, 4001), 128), "PNG", optimize=True)
    assert len(bomb) < 100_000
    err = _rejected(bomb)
    assert (err.code, err.status) == ("IMAGE_DIMENSIONS_EXCEEDED", 422)
    tight = ImagePolicy(max_pixels=1600 * 1200 - 1)
    assert _rejected(_encode(_field()), tight).code == "IMAGE_DIMENSIONS_EXCEEDED"
    assert inspect_image(_encode(_field()), ImagePolicy(max_pixels=1600 * 1200)).facts.width == 1600


def test_forged_giant_jpeg_header_is_refused() -> None:
    data = bytearray(_encode(_field((640, 480))))
    sof = data.index(b"\xff\xc0")  # baseline SOF0: length(2) precision(1) height(2) width(2)
    data[sof + 5 : sof + 9] = (60000).to_bytes(2, "big") + (60000).to_bytes(2, "big")
    assert _rejected(bytes(data)).code == "IMAGE_DIMENSIONS_EXCEEDED"


def test_animation_and_unusual_pixel_formats_are_refused() -> None:
    frames = [_field((640, 480)), _field((640, 480)).transpose(Image.Transpose.FLIP_LEFT_RIGHT)]
    apng = _encode(frames[0], "PNG", save_all=True, append_images=frames[1:])
    awebp = _encode(frames[0], "WEBP", save_all=True, append_images=frames[1:], lossless=True)
    deep = _encode(Image.new("I;16", (800, 600), 30000), "PNG")
    for data in (apng, awebp, deep):
        assert _rejected(data).code == "UNSUPPORTED_IMAGE"


def test_multi_picture_jpeg_keeps_only_the_primary_image() -> None:
    primary, second = _field((800, 600)), Image.new("RGB", (320, 240), (255, 0, 0))
    mpo = _encode(primary, "MPO", save_all=True, append_images=[second], quality=95)
    result = inspect_image(mpo, POLICY)
    assert result.facts.source_format == "JPEG" and (result.facts.width, result.facts.height) == (
        800,
        600,
    )
    assert b"MPF" not in result.stored


def test_exif_gps_xmp_comment_removed_and_orientation_applied() -> None:
    img = _field((1200, 900))
    ImageDraw.Draw(img).rectangle([0, 0, 199, 199], fill=(255, 0, 0))  # red at stored top-left
    xmp = b'<x:xmpmeta xmlns:x="adobe:ns:meta/"><GPSLatitude>16,18N</GPSLatitude></x:xmpmeta>'
    data = _encode(
        img, exif=_gps_exif(orientation=6).tobytes(), xmp=xmp, comment=b"farmer phone note"
    )
    source = Image.open(io.BytesIO(data))
    assert source.getexif().get_ifd(0x8825), "precondition: the synthetic upload carries GPS"
    result = inspect_image(data, POLICY)
    facts = result.facts
    assert set(facts.metadata_removed) >= {"EXIF", "GPS", "XMP", "COMMENT"}
    assert facts.orientation == 6 and (facts.width, facts.height) == (900, 1200)
    stored = _stored(result.stored)
    assert len(stored.getexif()) == 0
    assert not {"exif", "xmp", "icc_profile", "comment", "photoshop"} & set(stored.info)
    for leaked in (b"Exif\x00\x00", GPS_MARKER.encode(), b"xmpmeta", b"farmer phone note"):
        assert leaked not in result.stored
    # Orientation 6 = rotate 90 degrees clockwise for display: the red block moves to top-right.
    r, g, b = stored.getpixel((900 - 50, 50))  # type: ignore[misc]
    assert r > 200 and g < 60 and b < 60
    r2, _, _ = stored.getpixel((50, 50))  # type: ignore[misc]
    assert r2 < 200


def test_png_text_and_exif_removed() -> None:
    info = PngInfo()
    info.add_text("Location", "synthetic village")
    data = _encode(_field((900, 700)), "PNG", pnginfo=info, exif=_gps_exif().tobytes())
    result = inspect_image(data, POLICY)
    assert {"EXIF", "GPS", "TEXT"} <= set(result.facts.metadata_removed)
    assert b"synthetic village" not in result.stored and GPS_MARKER.encode() not in result.stored


def test_icc_profile_converted_to_srgb_never_kept() -> None:
    srgb = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    converted = inspect_image(_encode(_field(), icc_profile=srgb), POLICY)
    assert converted.facts.color == "CONVERTED_TO_SRGB"
    assert "ICC_PROFILE" in converted.facts.metadata_removed
    assert "icc_profile" not in _stored(converted.stored).info
    junk = inspect_image(_encode(_field(), icc_profile=b"not a profile" * 10), POLICY)
    assert junk.facts.color == "ASSUMED_SRGB" and junk.quality.verdict == "ACCEPTED"
    plain = inspect_image(_encode(_field()), POLICY)
    assert plain.facts.color == "ASSUMED_SRGB" and plain.facts.metadata_removed == ()


def test_alpha_is_flattened_onto_white() -> None:
    rgba = _field((800, 600)).convert("RGBA")
    ImageDraw.Draw(rgba).rectangle([0, 0, 99, 99], fill=(0, 0, 0, 0))  # fully transparent corner
    result = inspect_image(_encode(rgba, "PNG"), POLICY)
    stored = _stored(result.stored)
    assert stored.mode == "RGB" and min(stored.getpixel((40, 40))) > 245  # type: ignore[arg-type]


def test_reencoding_is_deterministic_and_duplicates_share_a_hash() -> None:
    pixels = _field()
    plain = _encode(pixels, quality=92)
    tagged = _encode(pixels, quality=92, exif=_gps_exif().tobytes(), comment=b"x")
    a, b, c = (inspect_image(d, POLICY) for d in (plain, plain, tagged))
    assert a.stored == b.stored and a.facts == b.facts and a.quality == b.quality
    # Same picture with different metadata: different upload hash, same stored image hash.
    assert a.facts.original_sha256 != c.facts.original_sha256
    assert a.facts.stored_sha256 == c.facts.stored_sha256
    assert a.policy_version == POLICY_VERSION and a.facts.encoder.startswith("Pillow ")


# --- quality ---------------------------------------------------------------------------------


def test_quality_accepts_a_sharp_well_exposed_photo() -> None:
    result = inspect_image(_encode(_field(), quality=92), POLICY)
    q = result.quality
    assert q.verdict == "ACCEPTED" and q.reasons == ()
    assert (q.metrics.analysis_width, q.metrics.analysis_height) == (800, 600)  # 1600 / 2
    assert q.metrics.laplacian_variance > POLICY.min_laplacian_variance


@pytest.mark.parametrize(
    ("transform", "reason"),
    [
        (lambda im: im.filter(ImageFilter.GaussianBlur(4)), "BLURRY"),
        (lambda im: im.point(lambda v: v // 6), "UNDEREXPOSED"),
        (lambda im: im.point(lambda v: min(255, v + 160)), "OVEREXPOSED"),
        (lambda im: im.resize((400, 300)), "TOO_SMALL"),
    ],
)
def test_quality_retake_reasons(transform: object, reason: str) -> None:
    img = transform(_field())  # type: ignore[operator]
    result = inspect_image(_encode(img, quality=92), POLICY)
    assert result.quality.verdict == "RETAKE" and reason in result.quality.reasons


def test_quality_metrics_are_exact_at_the_threshold() -> None:
    # 4 x 3 grey image, middle row [0, 10, 0, 0]: interior Laplacians are -40 and 10,
    # population variance ((-25)^2 + 25^2) / 2 = 625 exactly.
    gray = Image.new("L", (4, 3), 0)
    gray.putpixel((1, 1), 10)
    rgb = gray.convert("RGB")
    loose = ImagePolicy(min_short_side=1, min_long_side=1, min_laplacian_variance=625)
    at = assess_quality(rgb, loose)
    assert str(at.metrics.laplacian_variance) == "625.00" and "BLURRY" not in at.reasons
    assert (
        "BLURRY"
        in assess_quality(
            rgb, ImagePolicy(min_short_side=1, min_long_side=1, min_laplacian_variance=626)
        ).reasons
    )
    # 11 of 12 pixels are 0, one is 10: mean 10/12; luma <= 10 counts as dark, so all 12 are.
    assert str(at.metrics.mean_luma) == "0.83" and str(at.metrics.dark_fraction) == "1.0000"
    assert at.reasons == ("UNDEREXPOSED",)


def test_policy_validation() -> None:
    for bad in (
        dict(max_bytes=0),
        dict(jpeg_quality=100),
        dict(min_short_side=900, min_long_side=640),
        dict(min_mean_luma=200, max_mean_luma=100),
        dict(dark_level=250, bright_level=245),
    ):
        with pytest.raises(ValueError):
            ImagePolicy(**bad)  # type: ignore[arg-type]


# --- object store and record ------------------------------------------------------------------


def test_object_store_is_content_addressed_and_verified(tmp_path: Path) -> None:
    store = LocalContentStore(tmp_path)
    data = inspect_image(_encode(_field((800, 600))), POLICY).stored
    sha = store.put(data)
    assert sha == hashlib.sha256(data).hexdigest() and store.put(data) == sha
    path = tmp_path / sha[:2] / sha
    assert path.read_bytes() == data and store.get(sha) == data and store.exists(sha)
    assert sorted(p.name for p in tmp_path.rglob("*") if p.is_file()) == [sha]  # no temp files
    path.write_bytes(data[:-1] + b"\x00")
    with pytest.raises(StoredObjectCorrupt):
        store.get(sha)
    assert store.put(data) == sha and store.get(sha) == data  # a damaged object is repaired
    for bad in ("../" + sha[3:], sha.upper(), "photo.jpg", ""):
        with pytest.raises(ValueError):
            store.get(bad)
    with pytest.raises(ObjectMissing):
        store.get("0" * 64)
    with pytest.raises(ValueError):
        store.put(b"")


def test_media_record_holds_only_accepted_images() -> None:
    accepted = inspect_image(_encode(_field()), POLICY)
    blurry = inspect_image(_encode(_field().filter(ImageFilter.GaussianBlur(4))), POLICY)
    common = dict(
        media_id=uuid4(),
        farm_id=uuid4(),
        season_id=uuid4(),
        kind="CROP_PHOTO",
        created_at=datetime(2026, 12, 8, 6, 0, tzinfo=UTC),
        image=accepted.facts,
        policy_version=POLICY_VERSION,
    )
    record = MediaRecord.model_validate(common | dict(quality=accepted.quality))
    assert record.original_retained is False
    with pytest.raises(ValueError):
        MediaRecord.model_validate(common | dict(quality=blurry.quality))
    season, consent = uuid4(), uuid4()
    sha = accepted.facts.original_sha256
    assert upload_request_sha(season, consent, "RECEIPT", sha) != upload_request_sha(
        season, consent, "CROP_PHOTO", sha
    )
