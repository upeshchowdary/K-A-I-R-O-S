"""Export per-frame camera matrices for the web overlays (pure numpy; same kw_shots.pose() as the Blender rig).

Output (default frontend/public/_animatic/camera.json, git-ignored until OV-05 promotes it):
  {"version", "manifest", "fps", "frames", "aspect", "sensorWidthMm", "near", "far", "convention",
   "shots": {id: {"lensMm", "proj": [16]}}, "f": [{"shot", "view": [16]}...]}
Matrices are column-major (WebGL/three.js order). view = inverse(camera world matrix); Blender camera looks
down its local -Z with +Y up. render_animatic.py cross-checks these world matrices against Blender's.
Run: "$PY" -I export_camera_metadata.py [--out path] [--aspect 1.7777778]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "lib"))
from kw_shots import ROOT, manifest, pose, projection, world_matrix  # noqa: E402

NEAR, FAR = 0.05, 20000.0


def colmajor(M: np.ndarray, nd: int = 6) -> list[float]:
    return [round(float(v), nd) for v in M.T.ravel()]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "frontend" / "public" / "_animatic" / "camera.json"))
    ap.add_argument("--aspect", type=float, default=16 / 9)
    args = ap.parse_args()
    m = manifest()
    shots = {s["id"]: {"lensMm": s["lensMm"], "proj": colmajor(projection(s["lensMm"], args.aspect, m["sensor"]["widthMm"], NEAR, FAR))}
             for c in m["chapters"] for s in c["segments"]}
    frames = []
    for f in range(m["frames"]):
        p = pose(f)
        frames.append({"shot": p["shot"], "view": colmajor(np.linalg.inv(world_matrix(p)))})
    out = {"version": 1, "manifest": m["version"], "fps": m["fps"], "frames": m["frames"], "aspect": round(args.aspect, 7),
           "sensorWidthMm": m["sensor"]["widthMm"], "near": NEAR, "far": FAR,
           "convention": "column-major; view = inverse(world); camera looks -Z, +Y up; world x=east y=north z=up (metres)",
           "shots": shots, "f": frames}
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(out, separators=(",", ":")), encoding="utf8")
    print(json.dumps({"ok": True, "out": str(Path(args.out).relative_to(ROOT)), "frames": len(frames), "kb": round(Path(args.out).stat().st_size / 1024)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
