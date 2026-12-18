"""Writers for the scene contract: 10-bit AVIF (libavif avifenc), 16-bit log depth PNG, lossless WebP."""
from __future__ import annotations

import os
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

SKY_CODE = 65535
MAX_FINITE_CODE = 65534


def _write_png16(path: Path, rgb: np.ndarray) -> None:
    """rgb(a) float 0..1 -> 16-bit PNG (lossless intermediate, no 8-bit quantisation before AV1)."""
    arr = np.clip(np.round(rgb * 65535.0), 0, 65535).astype(np.uint16)
    if arr.shape[2] == 3:
        bgr = arr[..., ::-1]
    else:
        bgr = arr[..., [2, 1, 0, 3]]
    if not cv2.imwrite(str(path), bgr, [cv2.IMWRITE_PNG_COMPRESSION, 1]):
        raise RuntimeError(f"failed to write {path}")


AVIFENC = Path(os.environ.get("KAIROS_AVIFENC", Path.home() / "kairos-tools" / "depth" / "bin" / "libavif-1.4.2" /
                               ("avifenc.exe" if os.name == "nt" else "avifenc")))


def write_avif(path: Path, rgb: np.ndarray, quality: int, yuv444: bool, alpha_quality: int = 92,
               speed: int = 4, tune: str = "iq") -> int:
    """Encode a still AVIF with libavif's avifenc: 10-bit, sRGB (CICP 1/13/1 = BT.709 primaries, sRGB
    transfer, BT.709 matrix), full range, optional straight (non-premultiplied) alpha. The source is a
    16-bit PNG, so nothing is quantised to 8 bits before AV1. Returns bytes written.

    (ffmpeg 9's AVIF muxer segfaults on two-stream colour+alpha output, so avifenc is used for all tiers.)"""
    if not AVIFENC.exists():
        raise SystemExit(f"avifenc not found at {AVIFENC} (see README: libavif release binaries)")
    h, w = rgb.shape[:2]
    if not yuv444 and (w % 2 or h % 2):
        yuv444 = True
    fd, tmp = tempfile.mkstemp(suffix=".png")
    os.close(fd)
    try:
        _write_png16(Path(tmp), rgb)
        cmd = [str(AVIFENC), "-j", "all", "-d", "10", "-y", "444" if yuv444 else "420", "-r", "full",
               "--cicp", "1/13/1", "-q", str(quality), "-s", str(speed), "--ignore-icc",
               "-a", f"tune={tune}"]  # iq: libaom's perceptual still-image tuning (fine texture, no smearing)
        if not yuv444:
            cmd.append("--sharpyuv")
        if rgb.shape[2] == 4:
            cmd += ["--qalpha", str(alpha_quality)]
        cmd += [tmp, str(path)]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"avifenc failed for {path.name}: {(res.stderr or res.stdout).strip()[-800:]}")
    finally:
        os.unlink(tmp)
    return path.stat().st_size


def encode_depth(depth: np.ndarray, near: float, far: float, sky: np.ndarray, drop_bits: int = 0) -> np.ndarray:
    """metres -> u16 with metres = near * (far/near)^(v/65535); sky (and non-finite) -> 65535.
    drop_bits > 0 rounds codes to multiples of 2**drop_bits (PNG size lever; step stays far below what
    displacement, fog or depth of field can show: 3 bits = 0.07 % of depth for a 1:400 range)."""
    d = np.where(np.isfinite(depth), depth, far)
    v = np.log(np.maximum(d, 1e-6) / near) / np.log(far / near) * 65535.0
    if drop_bits > 0:
        q = float(1 << drop_bits)
        v = np.round(v / q) * q
    v = np.clip(np.round(v), 0, MAX_FINITE_CODE).astype(np.uint16)
    v[sky | ~np.isfinite(depth)] = SKY_CODE
    return v


def decode_depth(v: np.ndarray, near: float, far: float) -> np.ndarray:
    d = near * np.power(far / near, v.astype(np.float64) / 65535.0)
    d[v == SKY_CODE] = np.inf
    return d


def write_depth_png(path: Path, codes: np.ndarray) -> int:
    if not cv2.imwrite(str(path), codes, [cv2.IMWRITE_PNG_COMPRESSION, 9]):
        raise RuntimeError(f"failed to write {path}")
    return path.stat().st_size


def normals_to_gl(normal_cv: np.ndarray) -> np.ndarray:
    """OpenCV camera space (x right, y down, z forward) -> OpenGL view space (x right, y up, z toward viewer)."""
    return normal_cv * np.array([1.0, -1.0, -1.0], np.float32)


def write_normals_webp(path: Path, normal_gl: np.ndarray, quality: int | None = 90) -> int:
    """Normals n*0.5+0.5 as WebP: lossy at `quality` (contract v1.2), or lossless when quality is None."""
    enc = np.clip(np.round((normal_gl * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8)
    if quality is None:
        Image.fromarray(enc, "RGB").save(path, "WEBP", lossless=True, quality=100, method=6)
    else:
        Image.fromarray(enc, "RGB").save(path, "WEBP", quality=int(quality), method=6)
    return path.stat().st_size


def write_masks_webp(path: Path, rgba: np.ndarray, quality: int | None = 85) -> tuple[int, list[float]]:
    """Packed RGBA masks as WebP (lossy at `quality` per contract v1.2, lossless when None).
    Lossy WebP stores RGB as YUV 4:2:0, so packed channels bleed into each other a little at mask edges;
    the returned list is the mean absolute decode error per channel (0..1) so the caller can report it."""
    enc = np.clip(np.round(rgba * 255.0), 0, 255).astype(np.uint8)
    im = Image.fromarray(enc, "RGBA")
    if quality is None:
        im.save(path, "WEBP", lossless=True, quality=100, method=6, exact=True)
    else:
        im.save(path, "WEBP", quality=int(quality), alpha_quality=100, method=6, exact=True)
    dec = np.asarray(Image.open(path).convert("RGBA")).astype(np.int16)
    err = [float(np.abs(dec[..., c] - enc[..., c]).mean()) / 255.0 for c in range(4)]
    return path.stat().st_size, err
