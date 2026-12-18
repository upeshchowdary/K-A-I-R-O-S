"""Camera evaluation from SHOT_MANIFEST.json (pure numpy, no bpy). One source for the Blender rig, stills,
the animatic and the per-frame camera matrices the web overlays use.

Interpolation: keys are grouped into *runs* of continuous camera motion. A run breaks at every cut (listed
cuts and chapter transitions that are not "continuous"). Inside a run each channel (x, y, z, unwrapped
heading, pitch, log focus, f-stop) uses a monotone cubic Hermite (Fritsch-Carlson). This gives C1 motion
across shot boundaries, no overshoot, exactly flat holds, and zero velocity at run ends (ease in and out).
Lens is constant per shot (a focal change only happens behind a cut).
"""
from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[4]
MANIFEST = ROOT / "docs" / "frontend" / "overview" / "SHOT_MANIFEST.json"


@lru_cache(maxsize=1)
def manifest() -> dict:
    return json.loads(MANIFEST.read_text(encoding="utf8"))


def _pchip_slopes(t: np.ndarray, y: np.ndarray) -> np.ndarray:
    h = np.diff(t)
    d = np.diff(y) / h
    m = np.zeros_like(y)
    for i in range(1, len(y) - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    return m                                  # end slopes stay 0: every run eases in and out


def _hermite(t: np.ndarray, y: np.ndarray, m: np.ndarray, x: float) -> float:
    i = int(np.clip(np.searchsorted(t, x, side="right") - 1, 0, len(t) - 2))
    h = t[i + 1] - t[i]
    s = (x - t[i]) / h
    h00, h10, h01, h11 = 2 * s**3 - 3 * s**2 + 1, s**3 - 2 * s**2 + s, -2 * s**3 + 3 * s**2, s**3 - s**2
    return float(h00 * y[i] + h10 * h * m[i] + h01 * y[i + 1] + h11 * h * m[i + 1])


@lru_cache(maxsize=1)
def runs() -> list[dict]:
    m = manifest()
    out: list[dict] = []
    cur: list[dict] | None = None
    prev_ch = None
    for c in m["chapters"]:
        cut_frames = {k["atFrame"] for k in c["cuts"]}
        for si, s in enumerate(c["segments"]):
            start = s["frames"][0]
            new_run = cur is None or start in cut_frames or (si == 0 and prev_ch is not None and prev_ch["transitionOut"]["type"] != "continuous")
            if new_run:
                cur = []
                out.append({"keys": cur})
            for k in s["keys"]:
                if cur and cur[-1]["f"] == k["f"]:
                    continue                  # shared boundary key
                cur.append(k)
        prev_ch = c
    for r in out:
        ks = r["keys"]
        t = np.array([k["f"] for k in ks], float)
        hd = np.unwrap(np.radians([k["headingDeg"] for k in ks]))
        ch = {"x": [k["pos"][0] for k in ks], "y": [k["pos"][1] for k in ks], "z": [k["pos"][2] for k in ks],
              "heading": np.degrees(hd), "pitch": [k["pitchDeg"] for k in ks], "logfocus": np.log([max(k["focusM"], 0.01) for k in ks])}
        r["t"] = t
        r["f0"], r["f1"] = ks[0]["f"], ks[-1]["f"]
        r["ch"] = {n: (np.asarray(v, float), _pchip_slopes(t, np.asarray(v, float))) for n, v in ch.items()}
    return out


def shot_at(frame: int) -> tuple[dict, dict]:
    for c in manifest()["chapters"]:
        for s in c["segments"]:
            if s["frames"][0] <= frame < s["frames"][1]:
                return c, s
    c = manifest()["chapters"][-1]
    return c, c["segments"][-1]


def pose(frame: float) -> dict:
    """Camera at a (possibly fractional) frame: pos, headingDeg, pitchDeg, focusM, lensMm, fStop, shot, chapter."""
    c, s = shot_at(int(math.floor(frame)))
    r = next(r for r in runs() if r["f0"] <= s["frames"][0] < r["f1"])   # the run that owns this shot (cut frames start the new run)
    ev = {n: _hermite(r["t"], y, m_, frame) for n, (y, m_) in r["ch"].items()}
    f0, f1 = s["frames"]
    u = (frame - f0) / max(1, f1 - f0)
    return {"pos": [ev["x"], ev["y"], ev["z"]], "headingDeg": ev["heading"] % 360, "pitchDeg": ev["pitch"],
            "focusM": math.exp(ev["logfocus"]), "lensMm": s["lensMm"], "fStop": s["fStop"][0] + (s["fStop"][1] - s["fStop"][0]) * u,
            "shot": s["id"], "chapter": c["id"], "set": s["set"], "hold": s["hold"]}


def euler_xyz(heading_deg: float, pitch_deg: float) -> tuple[float, float, float]:
    """Blender camera euler (XYZ): compass heading (0=N, 90=E), pitch (negative = down). Same as kw_blend.camera_rotation."""
    return (math.radians(90 + pitch_deg), 0.0, math.radians(-heading_deg))


def world_matrix(p: dict) -> np.ndarray:
    ax, ay, az = euler_xyz(p["headingDeg"], p["pitchDeg"])
    cx, sx, cy, sy, cz, sz = math.cos(ax), math.sin(ax), math.cos(ay), math.sin(ay), math.cos(az), math.sin(az)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    M = np.eye(4)
    M[:3, :3] = Rz @ Ry @ Rx
    M[:3, 3] = p["pos"]
    return M


def projection(lens_mm: float, aspect: float, sensor_w: float = 36.0, near: float = 0.05, far: float = 20000.0) -> np.ndarray:
    """OpenGL-style projection for a horizontally fitted sensor (Blender sensor_fit HORIZONTAL)."""
    fx = 2 * lens_mm / sensor_w
    fy = fx * aspect
    return np.array([[fx, 0, 0, 0], [0, fy, 0, 0], [0, 0, -(far + near) / (far - near), -2 * far * near / (far - near)], [0, 0, -1, 0]])
