"""Render one lookdev/blocking still of a manifest frame from a built world .blend.

Usage: python -I render_still.py --blend world.blend --frame 0 --out still.png [--res 960x540] [--samples 64] [--device CUDA]
Camera pose: linear-in-time eased interpolation of the segment's camStart→camEnd (blocking only; build_shots.py
replaces this with arc-length-resampled rigs). zRef 'agl' resolves through kw_terrain.height (same ground as the mesh).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "lib"))
import bpy  # noqa: E402
from kw_blend import ROOT, camera_rotation  # noqa: E402
from kw_terrain import agl_to_amsl  # noqa: E402

MANIFEST = ROOT / "docs/frontend/overview/SHOT_MANIFEST.json"


def segment_for(frame: int):
    m = json.loads(MANIFEST.read_text(encoding="utf8"))
    for ch in m["chapters"]:
        for s in ch["segments"]:
            if s["frames"][0] <= frame < s["frames"][1]:
                return m, ch, s
    raise SystemExit(f"frame {frame} not in manifest")


def pose(seg: dict, frame: int):
    f0, f1 = seg["frames"]
    t = (frame - f0) / max(1, f1 - 1 - f0)
    t = t * t * (3 - 2 * t)
    a, b = seg["camStart"], seg["camEnd"]
    lerp = lambda p, q: p + (q - p) * t  # noqa: E731
    pos = [lerp(p, q) for p, q in zip(a["pos"], b["pos"])]
    if seg["zRef"] == "agl":
        pos[2] = agl_to_amsl(pos[0], pos[1], pos[2])
    lens = lerp(*seg["lensMm"])
    return pos, lerp(a["headingDeg"], b["headingDeg"]), lerp(a["pitchDeg"], b["pitchDeg"]), lens


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--blend", required=True)
    ap.add_argument("--frame", type=int, required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--res", default="960x540")
    ap.add_argument("--samples", type=int, default=64)
    ap.add_argument("--device", default="CUDA")
    ap.add_argument("--hide", default="", help="comma-separated object names to hide from render (diagnostics)")
    ap.add_argument("--exposure", type=float, default=None)
    ap.add_argument("--override-black", action="store_true", help="diagnostic: all surfaces pure black diffuse")
    args = ap.parse_args()
    bpy.ops.wm.open_mainfile(filepath=args.blend)
    m, ch, seg = segment_for(args.frame)
    pos, hdg, pitch, lens = pose(seg, args.frame)
    sc = bpy.context.scene
    cam = bpy.data.objects.get("CAM_still") or bpy.data.objects.new("CAM_still", bpy.data.cameras.new("CAM_still"))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    cam.location = pos
    cam.rotation_euler = camera_rotation(hdg, pitch)
    cam.data.lens = lens
    cam.data.sensor_width = m["sensor"]["widthMm"]
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.clip_start = 0.01 if seg["zRef"] == "agl" and seg["camStart"]["pos"][2] < 3 else 0.5
    cam.data.clip_end = 20000
    sc.camera = cam
    for nm in filter(None, args.hide.split(",")):
        if nm in bpy.data.objects:
            bpy.data.objects[nm].hide_render = True
    if args.override_black:
        mb = bpy.data.materials.new("DIAG_black"); mb.use_nodes = True
        mb.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0, 0, 0, 1)
        mb.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0.0
        for ob in bpy.data.objects:
            if ob.type == "MESH" and not ob.name.startswith("vol_"):
                for slot in ob.material_slots:
                    slot.material = mb
    if args.exposure is not None:
        sc.view_settings.exposure = args.exposure
    wn = sc.world.node_tree.nodes
    if "cam_pos" in wn:                                   # world cloud-plane parallax
        for i, v in enumerate(pos):
            wn["cam_pos"].inputs[i].default_value = v
    if "cloud_drift" in wn:                               # wind drift in metres (3.5 m/s mean)
        wn["cloud_drift"].outputs[0].default_value = 3.5 * args.frame / 24.0
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = args.device
    prefs.refresh_devices()
    used = []
    for d in prefs.devices:
        d.use = d.type == args.device
        if d.use:
            used.append(d.name)
    w, h = map(int, args.res.split("x"))
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.cycles.samples = args.samples
    sc.frame_set(args.frame)
    sc.render.filepath = str(Path(args.out).resolve())
    t = time.time()
    bpy.ops.render.render(write_still=True)
    dt = time.time() - t
    rec = {"frame": args.frame, "chapter": ch["id"], "segment": seg["id"], "pos": [round(p, 2) for p in pos], "heading": hdg, "pitch": pitch,
           "lens": lens, "res": args.res, "samples": args.samples, "device": args.device, "devices_used": used, "seconds": round(dt, 1),
           "blender": bpy.app.version_string}
    print("STILL_RESULT", json.dumps(rec))
    Path(args.out).with_suffix(".json").write_text(json.dumps(rec, indent=1), encoding="utf8")


if __name__ == "__main__":
    main()
