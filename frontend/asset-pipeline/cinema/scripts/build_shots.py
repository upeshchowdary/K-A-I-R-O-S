"""Key the film camera from SHOT_MANIFEST.json into a world .blend (one camera, every frame keyed).

Pose, lens, f-stop and focus come from kw_shots.pose() (monotone cubic runs; see lib/kw_shots.py), so the
Blender rig, stills, animatic and the web overlay matrices agree exactly. Keys are written per frame with
CONSTANT interpolation: Blender must not re-interpolate between them (it would add its own easing on top).
Also drives the world's cloud-plane parallax (cam_pos) and wind drift (cloud_drift) per frame.
Camera shake (Shakify CC0 data) is not applied yet: it is added after its LICENSE_DATA check (plan step 4).

Usage: "$PY" -I build_shots.py --blend world_blocking.blend --out world_shots.blend [--frames 0-2016]
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "lib"))
import bpy  # noqa: E402
from kw_shots import euler_xyz, manifest, pose  # noqa: E402
from kw_terrain import world  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--blend", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--frames", default="0-2016", help="inclusive start-end frame range to key")
    args = ap.parse_args()
    t0 = time.time()
    bpy.ops.wm.open_mainfile(filepath=args.blend)
    m = manifest(); w = world()
    sc = bpy.context.scene
    f_a, f_b = map(int, args.frames.split("-"))
    cam = bpy.data.objects.get("CAM_film") or bpy.data.objects.new("CAM_film", bpy.data.cameras.new("CAM_film"))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    cd = cam.data
    cd.sensor_width, cd.sensor_fit = m["sensor"]["widthMm"], "HORIZONTAL"
    cd.dof.use_dof = True
    cd.clip_end = 20000
    sc.camera = cam
    sc.render.fps = m["fps"]
    sc.frame_start, sc.frame_end = f_a, min(f_b, m["frames"] - 1)
    wn = sc.world.node_tree.nodes if sc.world and sc.world.node_tree else {}
    wind = w["wind"]["meanMs"]
    for f in range(f_a, f_b + 1):
        p = pose(f)
        cam.location = p["pos"]
        cam.rotation_euler = euler_xyz(p["headingDeg"], p["pitchDeg"])
        cd.lens = p["lensMm"]
        cd.dof.focus_distance = p["focusM"]
        cd.dof.aperture_fstop = p["fStop"]
        cd.clip_start = 0.002 if p["set"] != "world" or p["focusM"] < 1.0 else 0.05    # macro/ground/interior need a near clip
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
        for path in ("lens", "dof.focus_distance", "dof.aperture_fstop", "clip_start"):
            cd.keyframe_insert(path, frame=f)
        if "cam_pos" in wn:
            for i, v in enumerate(p["pos"]):
                wn["cam_pos"].inputs[i].default_value = v
                wn["cam_pos"].inputs[i].keyframe_insert("default_value", frame=f)
        if "cloud_drift" in wn:
            wn["cloud_drift"].outputs[0].default_value = wind * f / m["fps"]
            wn["cloud_drift"].outputs[0].keyframe_insert("default_value", frame=f)
    for ad in (cam.animation_data, cd.animation_data, sc.world.node_tree.animation_data if wn else None):
        if ad and ad.action:
            for fc in _fcurves(ad.action):
                for kp in fc.keyframe_points:
                    kp.interpolation = "CONSTANT"
    sc["kairos_shots"] = json.dumps({"manifest": m["version"], "world": w["version"], "frames": [f_a, f_b]})
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.out).resolve()), compress=True)
    print("SHOTS", json.dumps({"frames": [f_a, f_b], "manifest": m["version"], "seconds": round(time.time() - t0, 1)}))
    return 0


def _fcurves(action):
    """Blender 5 layered actions keep F-curves in channelbags; older actions expose .fcurves."""
    if hasattr(action, "layers") and action.layers:
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    yield from bag.fcurves
    else:
        yield from action.fcurves


if __name__ == "__main__":
    sys.exit(main())
