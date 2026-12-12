"""Image operations shared by the depth pipeline (CPU, numpy + OpenCV)."""
from __future__ import annotations

import cv2
import numpy as np


def resize(img: np.ndarray, size: tuple[int, int], interp: int = cv2.INTER_AREA) -> np.ndarray:
    """Resize to (w, h)."""
    w, h = size
    if img.shape[1] == w and img.shape[0] == h:
        return img.copy()
    return cv2.resize(img, (w, h), interpolation=interp)


def push_pull(values: np.ndarray, weight: np.ndarray) -> np.ndarray:
    """Fill pixels with weight 0 from pixels with weight 1 (pyramid push-pull, smooth membrane fill).

    values: (H, W) or (H, W, C) float32; weight: (H, W) float32 in [0, 1].
    """
    squeeze = values.ndim == 2
    v = values[..., None] if squeeze else values
    w = np.clip(weight.astype(np.float32), 0.0, 1.0)
    pyr: list[tuple[np.ndarray, np.ndarray]] = [(v.astype(np.float32) * w[..., None], w)]
    while min(pyr[-1][1].shape) > 1:
        pv, pw = pyr[-1]
        h, wd = pw.shape
        size = (max(1, (wd + 1) // 2), max(1, (h + 1) // 2))
        npv = cv2.resize(pv, size, interpolation=cv2.INTER_AREA)
        if npv.ndim == 2:
            npv = npv[..., None]
        npw = cv2.resize(pw, size, interpolation=cv2.INTER_AREA)
        pyr.append((npv, npw))
    pv, pw = pyr[-1]
    filled = pv / np.maximum(pw[..., None], 1e-8)
    for pv, pw in reversed(pyr[:-1]):
        h, wd = pw.shape
        up = cv2.resize(filled, (wd, h), interpolation=cv2.INTER_LINEAR)
        if up.ndim == 2:
            up = up[..., None]
        # "over" composite: known (premultiplied) values over the coarser estimate
        filled = pv + (1.0 - pw[..., None]) * up
    return filled[..., 0] if squeeze else filled


def guided_filter(guide: np.ndarray, src: np.ndarray, r: int, eps: float) -> np.ndarray:
    """Colour-guided filter (He et al. 2010). guide (H,W,3) float32 0..1, src (H,W) float32."""
    def box(x: np.ndarray) -> np.ndarray:
        return cv2.boxFilter(x, -1, (2 * r + 1, 2 * r + 1), normalize=True, borderType=cv2.BORDER_REFLECT)

    I = guide.astype(np.float32)
    p = src.astype(np.float32)
    mean_I = box(I)
    mean_p = box(p)
    mean_Ip = box(I * p[..., None])
    cov_Ip = mean_Ip - mean_I * mean_p[..., None]
    # covariance of I, 3x3 per pixel
    var = np.empty(I.shape[:2] + (3, 3), np.float32)
    for i in range(3):
        for j in range(i, 3):
            c = box(I[..., i] * I[..., j]) - mean_I[..., i] * mean_I[..., j]
            var[..., i, j] = c
            var[..., j, i] = c
    var += eps * np.eye(3, dtype=np.float32)
    a = np.linalg.solve(var, cov_Ip[..., None])[..., 0]  # (H,W,3)
    b = mean_p - np.einsum("hwc,hwc->hw", a, mean_I)
    mean_a = box(a)
    mean_b = box(b)
    return np.einsum("hwc,hwc->hw", mean_a, I) + mean_b


def guided_filter_roi(guide: np.ndarray, src: np.ndarray, roi_mask: np.ndarray, r: int, eps: float) -> np.ndarray:
    """Run the guided filter only on the bounding box of roi_mask (plus margin); elsewhere keep src."""
    out = src.astype(np.float32).copy()
    ys, xs = np.nonzero(roi_mask)
    if len(ys) == 0:
        return out
    m = 3 * r + 2
    y0, y1 = max(0, ys.min() - m), min(src.shape[0], ys.max() + m + 1)
    x0, x1 = max(0, xs.min() - m), min(src.shape[1], xs.max() + m + 1)
    # process in horizontal strips to bound RAM on 6K masters
    strip = 768
    for sy in range(y0, y1, strip):
        ey = min(y1, sy + strip)
        py0, py1 = max(y0, sy - m), min(y1, ey + m)
        q = guided_filter(guide[py0:py1, x0:x1], src[py0:py1, x0:x1], r, eps)
        sel = roi_mask[sy:ey, x0:x1]
        out[sy:ey, x0:x1][sel] = q[sy - py0: ey - py0][sel]
    return out


def disk(radius: int) -> np.ndarray:
    radius = max(1, int(round(radius)))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1, 2 * radius + 1))


def dilate(mask: np.ndarray, radius: float) -> np.ndarray:
    if radius < 0.5:
        return mask.copy()
    return cv2.dilate(mask.astype(np.uint8), disk(int(round(radius)))) > 0


def erode(mask: np.ndarray, radius: float) -> np.ndarray:
    if radius < 0.5:
        return mask.copy()
    return cv2.erode(mask.astype(np.uint8), disk(int(round(radius)))) > 0


def fill_holes(mask: np.ndarray, max_area: int) -> np.ndarray:
    """Fill enclosed background holes smaller than max_area pixels."""
    inv = (~mask).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(inv, connectivity=4)
    out = mask.copy()
    h, w = mask.shape
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        touches = x == 0 or y == 0 or x + bw == w or y + bh == h
        if not touches and area <= max_area:
            out[lab == i] = True
    return out
