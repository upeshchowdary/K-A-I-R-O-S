"""Sky plates (contract v1.1): `calm` = the scene's own sky continued behind the land; named plates (e.g.
`storm`) = the sky of another photo with its ground removed, framed to the scene's aspect."""
from __future__ import annotations

import cv2
import numpy as np

from . import models
from .imgops import dilate, resize


def column_horizon(sky: np.ndarray) -> np.ndarray:
    """Per column, the first row (from the top) that is not sky; h if the whole column is sky."""
    h = sky.shape[0]
    land = ~sky
    first = np.where(land.any(axis=0), land.argmax(axis=0), h)
    return first


def below_horizon(sky: np.ndarray, margin_px: int) -> np.ndarray:
    """Everything at or below each column's first land row (minus margin), smoothed across columns so the
    cut never follows a single noisy column. Guarantees that no land pixel and nothing under it survives."""
    h, w = sky.shape
    first = column_horizon(sky).astype(np.float32)
    k = max(3, (w // 200) | 1)
    first = -cv2.erode(-first[None, :], np.ones((1, k), np.uint8))[0]  # running min: be conservative
    first = np.clip(first - margin_px, 0, h)
    rows = np.arange(h, dtype=np.float32)[:, None]
    return rows >= first[None, :]


def sky_mask(rgb_half: np.ndarray, sem_sky: np.ndarray) -> np.ndarray:
    """Hard sky at the given resolution: MoGe-2 validity mask when available, else segmentation sky."""
    if models.moge_available():
        geo = models.run_moge(rgb_half)
        return ~geo.valid
    return sem_sky > 0.5


def calm_plate(bg: np.ndarray, sky_master: np.ndarray, cfg: dict) -> tuple[np.ndarray, float]:
    """bg (H,W,3 float 0..1) with all land inpainted, so the sky continues behind ridges and trees.
    Returns (plate, lama scale)."""
    H, W = sky_master.shape
    short = min(H, W)
    hole = dilate(~sky_master, cfg["landDilateFrac"] * short)
    if not (~hole).any():
        raise SystemExit("calm plate: the scene has no sky")
    u8 = np.clip(np.round(bg * 255), 0, 255).astype(np.uint8)
    plate, s = models.run_lama(u8, hole, cfg["maxSide"], cfg["coarseSide"], int(cfg["bandFrac"] * short))
    return plate, s


def foreign_plate(photo_u8: np.ndarray, scene_wh: tuple[int, int], cfg: dict, flag_frac_max: float
                  ) -> tuple[np.ndarray, float, dict]:
    """Sky of another photo, cropped to the scene aspect (cover, anchored at the top), ground removed and
    the sky extended to the bottom of the frame. Returns (plate HxW float, horizonV, report)."""
    W, H = scene_wh
    ph, pw = photo_u8.shape[:2]
    # cover-crop to the scene aspect, keeping the top (the sky) and the centre column
    target = W / H
    if pw / ph > target:
        cw = round(ph * target)
        x0 = (pw - cw) // 2
        crop = photo_u8[:, x0:x0 + cw]
    else:
        ch = round(pw / target)
        crop = photo_u8[:ch]
    crop = resize(crop, (W, H), cv2.INTER_AREA if crop.shape[1] >= W else cv2.INTER_LANCZOS4)
    hw, hh = max(1, round(W / 2)), max(1, round(H / 2))
    half = resize(crop, (hw, hh))
    sem = models.run_oneformer(half, (hw, hh), cfg.get("segShortEdge", 640))
    sky_half = sky_mask(half, sem.groups["sky"])
    hole_half = below_horizon(sky_half, int(cfg["horizonMarginFrac"] * hh)) | dilate(~sky_half, 0.01 * min(hw, hh))
    kept = ~hole_half
    if not kept.any():
        raise SystemExit("sky plate: no sky found in the plate photo")
    flagged_in_sky = float((sem.flag_map & kept).mean()) if sem.flag_map is not None else 0.0
    if flagged_in_sky > flag_frac_max:
        raise SystemExit(f"REFUSED: sky plate has flagged objects inside its sky ({flagged_in_sky:.4%})")
    first = column_horizon(sky_half)
    horizon_v = float(np.median(first) / hh)
    hole = cv2.resize(hole_half.astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST) > 0
    hole = dilate(hole, 2)
    short = min(H, W)
    # manual retouch: [[u, v, rFrac], ...] in the output plate frame (dust spots, birds, streaks)
    for u, v, rf in cfg.get("plateRetouch", []):
        cv2.circle(hole.view(np.uint8), (int(u * W), int(v * H)), max(2, int(rf * short)), 1, -1)
    plate, s = models.run_lama(crop, hole, cfg["maxSide"], cfg["coarseSide"], int(cfg["bandFrac"] * short))
    rep = {"retouchSpots": len(cfg.get("plateRetouch", [])), "horizonV": horizon_v, "skyFrac": float(kept.mean()), "lamaScale": s, "flags": sem.flags,
           "flaggedInSky": flagged_in_sky}
    return plate, horizon_v, rep


def denoise_plate(img: np.ndarray, cfg: dict) -> np.ndarray:
    """Non-generative, luminance-weighted denoise of a sky plate (float RGB 0..1).

    One non-local-means pass (OpenCV fastNlMeans, CIELab with separate luminance/chroma strengths) is
    blended back by a darkness weight: full strength in dark storm cloud, `baseMix` in bright sky. NLM
    averages similar patches, so cloud edges and rain-shaft streaks (self-similar along the streak) keep
    their structure; nothing is sharpened. The denoise is applied as a delta on the float image, so the
    8-bit working copy cannot introduce banding into smooth gradients."""
    if not cfg.get("enabled", True):
        return img
    u8 = np.clip(np.round(img * 255.0), 0, 255).astype(np.uint8)
    den = cv2.fastNlMeansDenoisingColored(u8[..., ::-1].copy(), None, float(cfg.get("hLuma", 7.0)),
                                          float(cfg.get("hChroma", 5.0)), 7, 21)[..., ::-1]
    delta = (den.astype(np.float32) - u8.astype(np.float32)) / 255.0
    lum = img @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    lo, hi = cfg.get("darkLum", 0.25), cfg.get("brightLum", 0.65)
    dark = np.clip((hi - lum) / max(hi - lo, 1e-6), 0.0, 1.0)
    base = float(cfg.get("baseMix", 0.35))
    w = cv2.GaussianBlur((base + (1.0 - base) * dark).astype(np.float32), (0, 0), 3.0)
    return np.clip(img + delta * w[..., None], 0.0, 1.0).astype(np.float32)
