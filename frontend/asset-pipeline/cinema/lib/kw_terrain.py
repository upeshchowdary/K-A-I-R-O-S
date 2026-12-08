"""Canonical heightfield for the KAIROS valley (world.json). Pure numpy, no bpy.

One function, height(x, y), is used by the mesh builder, scatter, camera AGL resolution and projected web
overlays, so every consumer agrees on the ground. Deterministic for a given world.json seed/version.
Coordinates in metres: x east, y north, z up.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import numpy as np

WORLD_JSON = Path(__file__).resolve().parents[1] / "config" / "world.json"
SQ2 = np.sqrt(0.5)


@lru_cache(maxsize=1)
def world() -> dict:
    return json.loads(WORLD_JSON.read_text(encoding="utf8"))


# ----------------------------------------------------------------- noise (vectorized 2D Perlin, seeded)
class Perlin2:
    def __init__(self, seed: int):
        rng = np.random.default_rng(seed)
        self.perm = np.tile(rng.permutation(256), 2)
        ang = rng.uniform(0, 2 * np.pi, 256)
        self.grad = np.stack([np.cos(ang), np.sin(ang)], 1)

    def __call__(self, x: np.ndarray, y: np.ndarray) -> np.ndarray:
        xi, yi = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        xf, yf = x - xi, y - yi
        xi &= 255
        yi &= 255
        p = self.perm

        def g(ix, iy, dx, dy):
            h = p[p[ix] + iy]
            gr = self.grad[h]
            return gr[..., 0] * dx + gr[..., 1] * dy

        u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
        v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
        n00 = g(xi, yi, xf, yf)
        n10 = g((xi + 1) & 255, yi, xf - 1, yf)
        n01 = g(xi, (yi + 1) & 255, xf, yf - 1)
        n11 = g((xi + 1) & 255, (yi + 1) & 255, xf - 1, yf - 1)
        return (n00 + u * (n10 - n00)) + v * ((n01 + u * (n11 - n01)) - (n00 + u * (n10 - n00)))  # ~[-0.7, 0.7]


@lru_cache(maxsize=8)
def _noise(seed: int) -> Perlin2:
    return Perlin2(seed)


def fbm(x, y, seed: int, octaves: int = 6, lac: float = 2.03, gain: float = 0.5, ridged: bool = False):
    n = _noise(seed)
    amp, freq, tot, norm = 1.0, 1.0, np.zeros_like(x, dtype=np.float64), 0.0
    for o in range(octaves):
        v = n(x * freq + 17.3 * o, y * freq - 9.1 * o)
        if ridged:
            v = (1.0 - np.abs(v) * 1.6) ** 2
        tot += amp * v
        norm += amp
        amp *= gain
        freq *= lac
    return tot / norm


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def dist_to_polyline(x, y, pts) -> tuple[np.ndarray, np.ndarray]:
    """Distance from (x,y) to a polyline and the normalized arc parameter (0..1) of the closest point."""
    pts = np.asarray(pts, float)
    seg = pts[1:] - pts[:-1]
    seglen = np.linalg.norm(seg, axis=1)
    cum = np.concatenate([[0], np.cumsum(seglen)])
    best = np.full(np.shape(x), np.inf)
    arc = np.zeros(np.shape(x))
    for i, (a, d) in enumerate(zip(pts[:-1], seg)):
        t = np.clip(((x - a[0]) * d[0] + (y - a[1]) * d[1]) / (d @ d), 0, 1)
        dd = np.hypot(x - (a[0] + t * d[0]), y - (a[1] + t * d[1]))
        m = dd < best
        best = np.where(m, dd, best)
        arc = np.where(m, (cum[i] + t * seglen[i]) / cum[-1], arc)
    return best, arc


# ----------------------------------------------------------------- the heightfield
def farm_plane(x, y):
    """Planar farm grade: 116–127 m, ~3% down to SW (world.json farmPatch)."""
    u = (x + y) * SQ2
    return 117.4 + 0.03 * u


def height(x, y) -> np.ndarray:
    x = np.asarray(x, float)
    y = np.asarray(y, float)
    w = world()
    seed = w["seed"]
    u = (x + y) * SQ2          # +NE (toward ridge)
    v = (x - y) * SQ2          # +SE across the valley
    # domain warp for organic forms
    wx = x + 60 * fbm(x / 700, y / 700, seed + 1, 3)
    wy = y + 60 * fbm(x / 700 + 5, y / 700 - 3, seed + 2, 3)
    wu = (wx + wy) * SQ2
    wv = (wx - wy) * SQ2
    # valley floor: descends SW toward the reservoir
    z = 101.8 + 0.03 * (np.clip(wu, -566, 180) + 566) - 1.2 * smoothstep(-500, -900, wu)
    # NE ridge rise with crest variation and granite tors
    crest = 330 + 22 * fbm(wv / 260, 3.0, seed + 3, 4)
    rise = smoothstep(140, 900, wu) ** 1.35
    fall = smoothstep(900, 1250, wu)
    ridge_h = crest - 126
    z += ridge_h * rise * (1 - 0.55 * fall)
    # valley side walls (NW and SE), lower and softer than the ridge
    side = smoothstep(520, 980, np.abs(wv)) ** 1.5
    z += (70 + 40 * fbm(wu / 300, wv / 300, seed + 4, 4)) * side
    # spur (foreground granite edge for ch01)
    sp = w["landmarks"]["spur"]
    d_sp, _ = dist_to_polyline(wx, wy, sp["crest"])
    spur_base = 101.8 + 0.03 * (np.clip(wu, -566, 180) + 566)
    z = np.maximum(z, spur_base + (sp["crestZ"] - 150) * np.exp(-(d_sp / 70) ** 2) * (0.85 + 0.15 * fbm(wx / 40, wy / 40, seed + 5, 3)))
    # multi-scale relief: ridged erosion on slopes, gentle undulation on the floor
    slope_mask = smoothstep(150, 500, wu) + side
    z += 26 * slope_mask * (fbm(wx / 190, wy / 190, seed + 6, 6, ridged=True) - 0.45)
    z += 4.0 * fbm(wx / 120, wy / 120, seed + 7, 5)
    z_macro = z.copy()
    z += 0.6 * fbm(wx / 18, wy / 18, seed + 8, 4)
    # shallow drainage gullies on the ridge apron (mildly anisotropic, downslope)
    z -= 4 * smoothstep(0.6, 0.9, fbm(wu / 170, wv / 240, seed + 9, 3, ridged=True)) * smoothstep(150, 500, wu) * (1 - side)
    # distant hills (horizon silhouette): zero inside ~2.2 km, rising to 150–400 m relief by 6 km
    rr = np.hypot(x, y)
    far = smoothstep(3200, 9000, rr)
    if np.any(far > 0):
        hills = 120 + 110 * fbm(x / 3800, y / 3800, seed + 30, 3)
        hills *= 0.35 + 0.65 * smoothstep(0.35, 0.75, 0.5 + fbm(x / 2200, y / 2200, seed + 33, 3))   # separate hill masses, plains between
        z += far * (hills + 55 * (fbm(x / 900, y / 900, seed + 31, 5, ridged=True) - 0.45) * (hills / 230))
        z += far * 160 * smoothstep(1500, 7000, u) * (0.55 + 0.45 * fbm(v / 2400, 2.0, seed + 32, 3))  # Ghats range NE
    # flatten the cultivated patch to a graded plane (feathered)
    fp = w["landmarks"]["farmPatch"]["bounds"]
    fx = smoothstep(fp[0][0] - 90, fp[0][0], x) * (1 - smoothstep(fp[1][0], fp[1][0] + 90, x))
    fy = smoothstep(fp[0][1] - 90, fp[0][1], y) * (1 - smoothstep(fp[1][1], fp[1][1] + 90, y))
    fmask = fx * fy
    z = z * (1 - fmask) + (farm_plane(x, y) + 0.12 * fbm(x / 9, y / 9, seed + 10, 3)) * fmask
    # gravel road: follow a smoothed grade
    rd = w["landmarks"]["road"]
    d_rd, _ = dist_to_polyline(x, y, rd["path"])
    rmask = 1 - smoothstep(rd["width"] * 0.5, rd["width"] * 0.5 + 6, d_rd)
    blend_farm = 1 - smoothstep(150, 260, np.hypot(x, y))
    grade = farm_plane(x, y) * blend_farm + z_macro * (1 - blend_farm)
    crown = 0.08 - 0.06 * np.minimum(d_rd / (rd["width"] * 0.5), 1.0) ** 2
    z = z * (1 - rmask) + (grade + crown) * rmask
    # reservoir basin
    r = w["landmarks"]["reservoir"]
    cx, cy = r["center"]
    sx, sy = np.array(r["size"]) / 2
    e = ((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2
    e = e * (1 + 0.9 * fbm(x / 70, y / 70, seed + 11, 4)) + 0.35 * fbm(x / 28, y / 28, seed + 12, 3) * smoothstep(0.4, 1.2, e)
    basin = r["waterZ"] - 4.0 * (1 - smoothstep(0.0, 1.0, e)) + 6.0 * np.maximum(e - 0.85, 0.0) ** 1.5  # unbounded: only bites near the shore
    z = np.minimum(z, basin)
    # Pose B outcrop (D-OV-014): steep-flanked low granite mass on the graded farm plane
    z = np.maximum(z, outcrop_surface(x, y))
    return z


def outcrop_surface(x, y) -> np.ndarray:
    """Absolute surface of outcropB (-inf outside its footprint). Flat-ish domed top to topRadiusM, then a
    convex flank steepening to the base (exfoliated granite), with a warped, lumpy outline."""
    x = np.asarray(x, float); y = np.asarray(y, float)
    w = world(); o = w["landmarks"]["outcropB"]; seed = w["seed"]
    cx, cy = o["center"]; H = o["heightM"]; rt, rb = o["topRadiusM"], o["baseRadiusM"]
    r = np.hypot(x - cx, y - cy) * (1 + 0.10 * fbm(x / 3.5, y / 3.5, seed + 40, 3))
    t = np.clip((r - rt) / (rb - rt), 0.0, 1.0)
    dome = 1 - 0.04 * np.clip(r / rt, 0, 1) ** 2          # top sags 4% toward its rim
    prof = dome * (1 - t ** 2.2)
    surf = farm_plane(cx, cy) + H * prof + 0.12 * fbm(x / 1.4, y / 1.4, seed + 41, 3) * (prof > 0)
    return np.where(r < rb, surf, -np.inf)


def channel_depth(x, y) -> np.ndarray:
    """Depth (m) to subtract for earth channels; only meaningful on fine meshes."""
    w = world()["landmarks"]
    out = np.zeros(np.shape(x))
    for key in ("channelMain", "channelBranch"):
        c = w[key]
        d, _ = dist_to_polyline(x, y, c["path"])
        half = c["width"] * 0.5
        out = np.maximum(out, 0.35 * (1 - smoothstep(half * 0.6, half * 1.6, d)))
    return out


def agl_to_amsl(x: float, y: float, agl: float) -> float:
    return float(height(np.array([x]), np.array([y]))[0] + agl)


FIELD_TYPES = ("green_crop", "young_crop", "ploughed", "fallow_grass", "grove", "green_crop2")


# Context-field mix per season (cumulative thresholds over FIELD_TYPES order). Kharif onset (June-July, P1-P3):
# fields mostly ploughed or freshly sown, fallow greening; late season (P4): mostly standing crop.
# The grove band [0.80, 0.88) is identical in both: trees cannot move between phases (check_world.py).
SEASON_MIX = {"onset": (0.10, 0.30, 0.58, 0.80, 0.88), "late": (0.38, 0.56, 0.64, 0.80, 0.88)}


def field_cells(x, y, season: str = "onset"):
    """Contour-aligned irregular strip fields (context farms). Returns dict: type (int index into FIELD_TYPES),
    rand (0..1 per cell), edge_m (distance to cell edge, m), cell_id (float hash). Shared by shader and scatter.
    season: "onset" or "late" (world.json fieldSeason maps lighting phases to seasons)."""
    x = np.asarray(x, float); y = np.asarray(y, float)
    seed = world()["seed"]
    u = (x + y) * SQ2; v = (x - y) * SQ2
    wu = u + 34 * fbm(x / 160, y / 160, seed + 20, 4)
    wv = v + 34 * fbm(x / 160 + 7, y / 160, seed + 21, 4)
    row_w = 70.0
    b = wv / row_w
    ib = np.floor(b)
    rh = (np.sin(ib * 91.7) * 15731.743) % 1.0
    cell_w = 28.0 + 80.0 * rh
    a = (wu + 997.0 * rh) / cell_w
    ia = np.floor(a)
    fa, fb = a - ia, b - ib
    h = (np.sin(ia * 127.1 + ib * 311.7) * 43758.5453) % 1.0
    h2 = (np.sin(ia * 269.5 + ib * 183.3) * 24634.6345) % 1.0
    edge_m = np.minimum(np.minimum(fa, 1 - fa) * cell_w, np.minimum(fb, 1 - fb) * row_w)
    c = SEASON_MIX[season]
    t = np.select([h < c[0], h < c[1], h < c[2], h < c[3], h < c[4]], [0, 1, 2, 3, 4], 5)
    return {"type": t, "rand": h2, "edge_m": edge_m, "cell_id": (ia * 7.31 + ib * 3.17) % 1.0}
