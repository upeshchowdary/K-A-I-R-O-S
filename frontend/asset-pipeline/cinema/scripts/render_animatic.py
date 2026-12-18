"""G0 clay animatic: Workbench render of the keyed film camera with shot burn-in, then an ffmpeg encode.

Resumable (existing frames are skipped) and budgeted (--budget-min stops cleanly). Before rendering it
cross-checks Blender's camera world matrix against kw_shots.world_matrix() on sample frames, so the web
overlay matrices (export_camera_metadata.py) are proven to match the rendered camera.

Usage: "$PY" -I render_animatic.py --blend world_shots.blend --out-dir artifacts/frontend/cinema/animatic/frames
         [--frames 0-2015] [--res 960x540] [--budget-min 60] [--encode frontend/public/_animatic/animatic.mp4]
Prints one JSON line.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "lib"))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from kw_shots import manifest, pose, world_matrix  # noqa: E402

PALETTE = [("terrain", (0.40, 0.38, 0.27)), ("leaf", (0.20, 0.33, 0.13)), ("bark", (0.30, 0.22, 0.16)),
           ("water", (0.32, 0.42, 0.50)), ("rock", (0.46, 0.44, 0.41)), ("tor", (0.46, 0.44, 0.41))]


def clay_look(sc) -> None:
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light, sh.color_type = "STUDIO", "MATERIAL"
    sh.show_shadows, sh.shadow_intensity = True, 0.45
    sh.show_cavity, sh.cavity_type = True, "BOTH"
    sh.use_dof = True
    sc.display.light_direction = (-0.35, -0.45, 0.82)          # roughly the P3 morning sun (from the east, high)
    if sc.world:
        sc.world.color = (0.62, 0.68, 0.74)
    for m in bpy.data.materials:
        if m.name.startswith("CLAY_"):
            continue
        low = m.name.lower()
        for key, rgb in PALETTE:
            if key in low:
                m.diffuse_color = (*rgb, 1.0)
                break
    for ob in bpy.data.objects:
        if ob.name.startswith("vol_"):
            ob.hide_render = True
    r = sc.render
    r.use_stamp = True
    for flag in ("use_stamp_date", "use_stamp_time", "use_stamp_render_time", "use_stamp_camera", "use_stamp_lens", "use_stamp_scene",
                 "use_stamp_filename", "use_stamp_memory", "use_stamp_hostname", "use_stamp_marker", "use_stamp_frame_range", "use_stamp_sequencer_strip"):
        if hasattr(r, flag):
            setattr(r, flag, False)
    r.use_stamp_frame, r.use_stamp_note, r.stamp_font_size = True, True, 14
    r.image_settings.file_format = "PNG"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--blend", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--frames", default="0-2015")
    ap.add_argument("--res", default="960x540")
    ap.add_argument("--budget-min", type=float, default=60.0)
    ap.add_argument("--encode", default="")
    args = ap.parse_args()
    t0 = time.time()
    bpy.ops.wm.open_mainfile(filepath=args.blend)
    sc = bpy.context.scene
    cam = sc.camera
    m = manifest()
    # matrix cross-check (Blender rig vs kw_shots)
    diffs = []
    for f in (0, 200, 420, 560, 700, 900, 1250, 1500, 1700, 1900, 2015):
        sc.frame_set(f)
        B = np.array(cam.matrix_world)
        diffs.append(float(np.max(np.abs(B - world_matrix(pose(f))))))
    clay_look(sc)
    w, h = map(int, args.res.split("x"))
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    out = Path(args.out_dir); out.mkdir(parents=True, exist_ok=True)
    fa, fb = map(int, args.frames.split("-"))
    done, skipped, t_r = 0, 0, time.time()
    stopped = None
    for f in range(fa, fb + 1):
        png = out / f"{f:04d}.png"
        if png.exists():
            skipped += 1
            continue
        if (time.time() - t0) / 60 > args.budget_min:
            stopped = f
            break
        p = pose(f)
        sc.frame_set(f)
        sc.render.stamp_note_text = f"{p['chapter']} {p['shot']}  {p['lensMm']}mm f/{p['fStop']:.1f}  {p['set']}{'  HOLD ' + p['hold'] if p['hold'] else ''}"
        sc.render.filepath = str(png)
        bpy.ops.render.render(write_still=True)
        done += 1
    spf = (time.time() - t_r) / done if done else 0.0
    res = {"ok": max(diffs) < 1e-4 and stopped is None, "matrixMaxDiff": round(max(diffs), 8), "rendered": done, "skipped": skipped,
           "stoppedAt": stopped, "secPerFrame": round(spf, 3), "minutes": round((time.time() - t0) / 60, 2), "manifest": m["version"]}
    if args.encode and stopped is None:
        enc = Path(args.encode); enc.parent.mkdir(parents=True, exist_ok=True)
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(m["fps"]), "-start_number", str(fa), "-i", str(out / "%04d.png"),
               "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-g", "12", "-keyint_min", "12", "-sc_threshold", "0",
               "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(enc)]
        res["encode"] = subprocess.run(cmd, capture_output=True, text=True).returncode == 0
        res["mp4Kb"] = round(enc.stat().st_size / 1024) if enc.exists() else 0
    print("ANIMATIC", json.dumps(res))
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
