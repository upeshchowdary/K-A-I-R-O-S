"""Foreground selection (depth discontinuities), alpha refinement, and background/foreground fills."""
from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np

from .imgops import dilate, disk, erode, fill_holes, guided_filter_roi, push_pull


@dataclass
class FgReport:
    components: list[dict] = field(default_factory=list)
    max_depth_m: float = 0.0
    area_frac: float = 0.0
    labels: np.ndarray | None = None


def _uv_to_px(uv: list[float], w: int, h: int) -> tuple[int, int]:
    return min(w - 1, max(0, int(uv[0] * w))), min(h - 1, max(0, int(uv[1] * h)))


def select_foreground(depth: np.ndarray, normal: np.ndarray, valid: np.ndarray, cfg: dict,
                      foliage: np.ndarray | None = None) -> tuple[np.ndarray, FgReport]:
    """Near-field occluders at depth resolution.

    A pixel set qualifies when it is (a) nearer than maxDepthM, (b) not ground-like (normal not pointing
    up), and (c) a connected component (after cutting along the far side of depth discontinuities) whose
    boundary is, for at least minEdgeFrac of its length, an occlusion edge: a depth jump >= edgeRatio to
    something behind it within a small window. Manual include/exclude UV points override the decision.
    """
    h, w = depth.shape
    rep = FgReport()
    fin = depth[valid]
    if fin.size == 0:
        return np.zeros_like(valid), rep
    max_d = cfg.get("maxDepthM") or float(np.percentile(fin, cfg.get("autoMaxDepthPercentile", 40)))
    rep.max_depth_m = float(max_d)
    far_fill = float(np.log(np.percentile(fin, 99.9) * 4.0))
    logd = np.where(valid, np.log(np.maximum(depth, 1e-4)), far_fill).astype(np.float32)
    r = max(2, int(round(cfg.get("edgeWindowFrac", 0.006) * min(h, w))))
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    lmax = cv2.dilate(logd, k)
    lmin = cv2.erode(logd, k)
    thr = float(np.log(cfg.get("edgeRatio", 1.35)))
    near_edge = (lmax - logd) > thr          # something clearly behind within r
    far_side = (logd - lmin) > thr           # something clearly in front within r
    up = np.asarray(cfg.get("upVector", [0.0, -1.0, 0.0]), np.float32)  # OpenCV camera space (y down)
    ground = (normal @ up) > cfg.get("groundDot", 0.8)
    cand = valid & (depth < max_d) & ~ground & ~(far_side & ~near_edge)
    cand = cv2.morphologyEx(cand.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
    frame_band = np.zeros((h, w), bool)
    frame_band[:2, :] = frame_band[-2:, :] = True
    frame_band[:, :2] = frame_band[:, -2:] = True
    n, lab, stats, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=8)
    min_area = cfg.get("minAreaFrac", 0.002) * h * w
    min_edge = cfg.get("minEdgeFrac", 0.12)
    include = [_uv_to_px(p, w, h) for p in cfg.get("include", [])]
    exclude = [_uv_to_px(p, w, h) for p in cfg.get("exclude", [])]
    inc_labels = {int(lab[y, x]) for x, y in include if lab[y, x] > 0}
    exc_labels = {int(lab[y, x]) for x, y in exclude if lab[y, x] > 0}
    fg = np.zeros((h, w), bool)
    for i in range(1, n):
        area = int(stats[i, cv2.CC_STAT_AREA])
        if area < min_area and i not in inc_labels:
            continue
        comp = lab == i
        boundary = comp & ~erode(comp, 1)
        boundary[[0, -1], :] = False  # the frame edge says nothing about occlusion
        boundary[:, [0, -1]] = False
        boundary &= ~frame_band
        bcount = max(1, int(boundary.sum()))
        edge_frac = float((boundary & near_edge).sum()) / bcount
        med = float(np.median(depth[comp]))
        fol = float(foliage[comp].mean()) if foliage is not None else 0.0
        # needle/leaf masses cannot be cut cleanly from depth alone (no matting): they stay in bg, where
        # the engine sways them with the foliage mask, unless a manual include point asks for them
        too_leafy = fol > cfg.get("maxFoliageShare", 0.6) and i not in inc_labels
        keep = (edge_frac >= min_edge or i in inc_labels) and i not in exc_labels and not too_leafy
        rep.components.append({"label": i, "areaFrac": round(area / (h * w), 5), "edgeFrac": round(edge_frac, 3),
                               "medianDepthM": round(med, 3), "foliage": round(fol, 3), "kept": bool(keep)})
        if keep:
            fg |= comp
    # hysteresis: extend selected parts along continuous surfaces up to growFactor x the depth cap (a face
    # turned away from the camera recedes past the cap without any occlusion edge), never across
    # occlusion edges or into ground
    grow = float(cfg.get("growFactor", 1.8))
    if fg.any() and grow > 1.0:
        ext = valid & ~ground & (depth < max_d * grow) & ~(far_side & ~near_edge)
        if foliage is not None:
            ext &= foliage < cfg.get("maxFoliageShare", 0.6)
        ext = cv2.morphologyEx(ext.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
        _, flab = cv2.connectedComponents(fg.astype(np.uint8), connectivity=8)
        out = fg.copy()
        max_ratio = float(cfg.get("growMaxRatio", 1.6))
        steps = max(1, int(cfg.get("growPxFrac", 0.06) * min(h, w)))
        k3 = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
        for part in range(1, int(flab.max()) + 1):
            seed = flab == part
            # geodesic dilation from this part through ext pixels, at most growPxFrac of the short side
            allowed = (ext | seed).astype(np.uint8)
            grown = seed.astype(np.uint8)
            for _ in range(steps):
                nxt = cv2.dilate(grown, k3) & allowed
                if np.array_equal(nxt, grown):
                    break
                grown = nxt
            grown = grown > 0
            if any(grown[y, x] and not seed[y, x] for x, y in exclude):
                continue
            if grown.sum() <= seed.sum() * max_ratio:
                out |= grown
            else:
                rep.components.append({"label": 0, "note": "growth rejected (leak)", "seedAreaFrac":
                                       round(float(seed.mean()), 4), "areaFrac": round(float(grown.mean()), 4),
                                       "edgeFrac": -1, "medianDepthM": -1, "kept": False})
        fg = out

    # manual include points: flood the relaxed candidate set (no depth cap) from each point, bounded by
    # occlusion edges and ground, for parts the depth model put too far (e.g. a face turned away)
    if include:
        relaxed = valid & ~ground & ~(far_side & ~near_edge)
        _, rlab = cv2.connectedComponents(relaxed.astype(np.uint8), connectivity=4)
        for x, y in include:
            if rlab[y, x] > 0:
                add = rlab == rlab[y, x]
                if add.mean() < cfg.get("includeMaxAreaFrac", 0.35):
                    fg |= add
                    rep.components.append({"label": -1, "areaFrac": round(float(add.mean()), 5), "edgeFrac": -1,
                                           "medianDepthM": round(float(np.median(depth[add])), 3), "kept": True,
                                           "include": [x / w, y / h]})
    for x, y in exclude:
        if fg[y, x]:
            _, flab = cv2.connectedComponents(fg.astype(np.uint8), connectivity=8)
            fg &= flab != flab[y, x]
    rep.labels = lab
    if fg.any():
        fg = fill_holes(fg, int(cfg.get("holeFillFrac", 0.01) * h * w))
        fg = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
    rep.area_frac = float(fg.mean())
    return fg, rep


def refine_alpha(master: np.ndarray, fg_lo: np.ndarray, cfg: dict) -> np.ndarray:
    """Edge-aware soft alpha at master resolution from a low-res hard mask.

    master: (H, W, 3) float32 0..1. Guided filter (colour guide) snaps the upsampled mask to colour edges,
    a smoothstep re-hardens the interior, and a sub-pixel blur gives the 2–4 px feather.
    """
    H, W = master.shape[:2]
    p = cv2.resize(fg_lo.astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR)
    short = min(H, W)
    r = max(2, int(round(cfg.get("guideRadiusFrac", 0.004) * short)))
    band = dilate(p > 0.02, 2 * r) & ~erode(p > 0.98, 2 * r)
    q = guided_filter_roi(master, p, band, r, float(cfg.get("guideEps", 1e-4)))
    # second, tighter pass sharpens the transition onto the colour edge
    r2 = max(2, r // 3)
    q = np.clip(q, 0, 1)
    q = guided_filter_roi(master, q, band, r2, float(cfg.get("guideEps", 1e-4)))
    lo, hi = cfg.get("alphaLow", 0.3), cfg.get("alphaHigh", 0.7)
    t = np.clip((q - lo) / (hi - lo), 0.0, 1.0)
    a = t * t * (3.0 - 2.0 * t)
    feather = float(cfg.get("featherPx", 3.0))
    a = cv2.GaussianBlur(a.astype(np.float32), (0, 0), sigmaX=feather / 4.0)
    # drop specks far from the selected region, and slivers/rings thinner than ~2*openPx (they read as
    # cut-out outlines once the layers separate)
    a[~dilate(p > 0.02, 3 * r)] = 0.0
    op = int(cfg.get("openPx", max(3, round(0.0015 * short))))
    solid = cv2.morphologyEx((a > 0.5).astype(np.uint8), cv2.MORPH_OPEN, disk(op)) > 0
    keep = cv2.GaussianBlur(dilate(solid, op + feather).astype(np.float32), (0, 0), feather / 2.0)
    a = a * np.clip(keep * 1.5, 0.0, 1.0)
    return np.clip(a, 0.0, 1.0).astype(np.float32)


def decontaminate(master: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Foreground colour without background bleed: inside alpha≈1 keep the photo, elsewhere extend the
    interior colour outwards (push-pull). Removes halos when the layer is composited over the inpaint."""
    solid = erode(alpha >= 0.98, 1)
    if not solid.any():
        solid = alpha >= 0.5
    filled = push_pull(master, solid.astype(np.float32))
    return np.where(solid[..., None], master, filled).astype(np.float32)


def fill_bg_depth(depth: np.ndarray, normal: np.ndarray, valid: np.ndarray, hole: np.ndarray,
                  fg_depth: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Extend background depth/normals/sky into the hole behind the foreground.

    Uses only pixels outside the hole (never the foreground's own depth). Filled depth is forced to lie
    at least 3% behind the foreground at the same pixel. Returns (depth with inf for sky, normals, sky)."""
    known = ~hole
    sky = ~valid
    w_depth = (known & valid).astype(np.float32)
    logd = np.where(valid, np.log(np.maximum(depth, 1e-4)), 0.0).astype(np.float32)
    logd_f = push_pull(logd, w_depth)
    sky_f = push_pull(sky.astype(np.float32), known.astype(np.float32))
    n_f = push_pull(np.where(valid[..., None], normal, 0.0).astype(np.float32), w_depth)
    n_f /= np.maximum(np.linalg.norm(n_f, axis=-1, keepdims=True), 1e-6)
    d_f = np.exp(logd_f)
    d_f = np.maximum(d_f, fg_depth * 1.03)
    out_d = np.where(hole, d_f, depth)
    out_sky = np.where(hole, sky_f > 0.5, sky)
    out_d = np.where(out_sky, np.inf, out_d)
    out_n = np.where(hole[..., None], n_f, normal)
    return out_d.astype(np.float32), out_n.astype(np.float32), out_sky


def fill_fg_depth(depth: np.ndarray, normal: np.ndarray, fg: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Foreground depth everywhere: interior depth (minus a 1 px rim of edge-blended 'flying' pixels)
    extended outward, so the fg mesh never stretches toward the background at its silhouette."""
    core = erode(fg, 1)
    if core.sum() < 16:
        core = fg
    logd = np.log(np.maximum(np.where(core, depth, 1.0), 1e-4)).astype(np.float32)
    d = np.exp(push_pull(logd, core.astype(np.float32)))
    n = push_pull(np.where(core[..., None], normal, 0.0).astype(np.float32), core.astype(np.float32))
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    d = np.where(core, depth, d)
    n = np.where(core[..., None], normal, n)
    return d.astype(np.float32), n.astype(np.float32)


def diff_matte(master: np.ndarray, bg: np.ndarray, alpha: np.ndarray, cfg: dict) -> np.ndarray:
    """Tighten a depth-derived alpha against the inpainted background (difference matting).

    Inside the outer band of the alpha, a pixel whose colour matches the LaMa background estimate is
    background that the coarse depth edge swallowed (bokeh around a blade or drop); it is removed. Works
    when the background behind the edge is smooth and therefore well predicted (macro bokeh), not when it
    is busy. Enclosed holes are refilled so the subject's own flat areas never become transparent."""
    H, W = alpha.shape
    short = min(H, W)
    band_px = max(2, int(cfg.get("bandFrac", 0.025) * short))
    solid = alpha > 0.5
    core = erode(solid, band_px)
    d = np.linalg.norm(cv2.GaussianBlur(master - bg, (0, 0), 1.0), axis=-1)
    t0, t1 = float(cfg.get("t0", 0.03)), float(cfg.get("t1", 0.08))
    keep = np.clip((d - t0) / max(t1 - t0, 1e-6), 0.0, 1.0)
    keep = np.where(core, 1.0, keep).astype(np.float32)
    hard = (keep > 0.5) & solid
    hard = cv2.morphologyEx(hard.astype(np.uint8), cv2.MORPH_CLOSE, disk(max(2, band_px // 8))) > 0
    hard = fill_holes(hard, int(cfg.get("holeFillFrac", 0.002) * H * W))
    # keep only parts connected to the core (drops sitting on the blade stay; stray specks go)
    n, lab = cv2.connectedComponents(hard.astype(np.uint8), connectivity=8)
    if core.any() and n > 1:
        ids = np.unique(lab[core & hard])
        ids = ids[ids > 0]
        if ids.size:
            hard = np.isin(lab, ids)
    feather = float(cfg.get("featherPx", 3.0))
    soft = cv2.GaussianBlur(hard.astype(np.float32), (0, 0), feather / 4.0)
    return np.minimum(alpha, soft).astype(np.float32)
