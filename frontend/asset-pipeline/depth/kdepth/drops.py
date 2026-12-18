"""Optional water-drop mask for macro shots (no model): round, high-contrast refracting blobs on the fg.

Drops on a blade are near-circular, carry a refracted (inverted, high-contrast) image of the bokeh and a
specular highlight, and sit on or along the in-focus foreground. The heuristic finds circles (Hough on
the luminance gradient) inside the foreground alpha and keeps those whose interior is clearly more
textured than the blade around them. Off by default; enable per shot only after checking the debug
overlay, because it can also fire on round bokeh or seed heads.
"""
from __future__ import annotations

import cv2
import numpy as np


def drop_mask(rgb: np.ndarray, fg_alpha: np.ndarray, cfg: dict) -> tuple[np.ndarray, list[tuple[int, int, int]]]:
    """rgb (h,w,3) float 0..1 and fg_alpha (h,w) at the same (mask) resolution. Returns a soft mask (h,w)
    and the accepted circles (x, y, r) in that resolution."""
    h, w = fg_alpha.shape
    short = min(h, w)
    lum = (rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32) * 255).astype(np.uint8)
    lum_s = cv2.GaussianBlur(lum, (0, 0), 1.2)
    rmin = max(3, int(cfg.get("rMinFrac", 0.006) * short))
    rmax = max(rmin + 2, int(cfg.get("rMaxFrac", 0.06) * short))
    circles = cv2.HoughCircles(lum_s, cv2.HOUGH_GRADIENT, dp=1.2, minDist=rmin * 1.5,
                               param1=float(cfg.get("canny", 60)), param2=float(cfg.get("acc", 22)),
                               minRadius=rmin, maxRadius=rmax)
    out = np.zeros((h, w), np.float32)
    kept: list[tuple[int, int, int]] = []
    if circles is None:
        return out, kept
    near_fg = cv2.dilate((fg_alpha > 0.5).astype(np.uint8), np.ones((5, 5), np.uint8), iterations=2) > 0
    yy, xx = np.mgrid[0:h, 0:w]
    for x, y, r in np.round(circles[0]).astype(int):
        if not (0 <= x < w and 0 <= y < h) or not near_fg[y, x]:
            continue
        d2 = (xx - x) ** 2 + (yy - y) ** 2
        inside = d2 <= (0.8 * r) ** 2
        ring = (d2 > (1.2 * r) ** 2) & (d2 <= (1.8 * r) ** 2) & near_fg
        if inside.sum() < 12 or ring.sum() < 12:
            continue
        tex_in = float(lum[inside].std())
        tex_ring = float(lum[ring].std())
        bright = float(np.percentile(lum[inside], 99)) - float(np.median(lum[ring]))
        if tex_in > cfg.get("texRatio", 1.6) * max(tex_ring, 2.0) and bright > cfg.get("specular", 40):
            kept.append((int(x), int(y), int(r)))
            disc = np.clip((1.05 * r - np.sqrt(d2)) / max(1.0, 0.1 * r), 0.0, 1.0)
            out = np.maximum(out, disc.astype(np.float32))
    return out, kept
