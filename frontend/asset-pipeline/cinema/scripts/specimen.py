"""Lookdev specimen: tree/plant prototypes on a ground plane under a physical sky.

Usage: python -I specimen.py --species guava,mango --out specimen.png [--res 960x540] [--samples 96] [--seed 7] [--view wide|close]
"""
from __future__ import annotations

import argparse
import math
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "lib"))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from kw_blend import NT, camera_rotation, collection, link_obj, new_material, pbr_sample, tex_coord_scaled  # noqa: E402
from kw_veg import SPECIES, bark_material, build_species_prototypes  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--species", default="guava,mango")
    ap.add_argument("--out", required=True)
    ap.add_argument("--res", default="960x540")
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--view", default="wide")
    args = ap.parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rng = np.random.default_rng(args.seed)
    root = collection("specimen")
    protos = collection("_protos", root); protos.hide_render = True
    names = args.species.split(",")
    for k, sp in enumerate(names):
        tcol = build_species_prototypes(sp, rng, protos, 1, 0)
        src = tcol.objects[0]
        inst = bpy.data.objects.new(f"show_{sp}", src.data)
        for md in src.modifiers:
            m = inst.modifiers.new(md.name, md.type); m.node_group = md.node_group
        root.objects.link(inst)
        inst.location = ((k - (len(names) - 1) / 2) * 9.0, 0, 0)
    # ground
    me = bpy.data.meshes.new("ground")
    me.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(); [setattr(d, "uv", (v[0] / 2.2, v[1] / 2.2)) for d, v in zip(uv.data, [(-60, -60), (60, -60), (60, 60), (-60, 60)])]
    m, nt = new_material("M_ground")
    out = nt.n("ShaderNodeOutputMaterial"); b = nt.n("ShaderNodeBsdfPrincipled"); nt.l(b.outputs[0], out.inputs["Surface"])
    t = pbr_sample(nt, "red_laterite_soil_stones", tex_coord_scaled(nt, 1 / 2.2))
    nt.l(t["diff"], b.inputs["Base Color"]); nt.l(t["rough"], b.inputs["Roughness"])
    me.materials.append(m)
    link_obj("ground", me, root)
    # sky + sun (P3 cleared)
    sc = bpy.context.scene
    wd = bpy.data.worlds.new("W"); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes.clear(); wn = NT(wd.node_tree)
    sky = wn.n("ShaderNodeTexSky", sky_type="MULTIPLE_SCATTERING"); sky.sun_disc = False; sky.sun_elevation = math.radians(42); sky.sun_rotation = math.radians(90 - 118)
    bg = wn.n("ShaderNodeBackground", inputs={"Strength": 0.35}); wn.l(sky.outputs[0], bg.inputs[0]); wo = wn.n("ShaderNodeOutputWorld"); wn.l(bg.outputs[0], wo.inputs[0])
    sd = bpy.data.lights.new("sun", "SUN"); sd.energy = 4.0; sd.angle = math.radians(0.53)
    so = link_obj("sun", sd, root)
    az, el = math.radians(118), math.radians(42)
    d = np.array([math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)])
    so.rotation_euler = (math.atan2(math.hypot(d[0], d[1]), d[2]), 0, math.atan2(d[0], -d[1]) + math.pi)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); root.objects.link(cam); sc.camera = cam
    if args.view == "close":
        cam.location = (-4.0, -3.2, 2.6); cam.rotation_euler = camera_rotation(25, -4); cam.data.lens = 50
    else:
        cam.location = (0, -19, 3.2); cam.rotation_euler = camera_rotation(0, 3); cam.data.lens = 35
    sc.render.engine = "CYCLES"; sc.cycles.device = "GPU"; sc.view_settings.view_transform = "AgX"
    prefs = bpy.context.preferences.addons["cycles"].preferences; prefs.compute_device_type = "CUDA"; prefs.refresh_devices()
    for dv in prefs.devices: dv.use = dv.type == "CUDA"
    w, h = map(int, args.res.split("x")); sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.cycles.samples = args.samples; sc.cycles.use_denoising = True; sc.cycles.use_adaptive_sampling = True
    sc.render.filepath = str(Path(args.out).resolve())
    t0 = time.time(); bpy.ops.render.render(write_still=True)
    clusters = {o.name: o.get("leaf_clusters") for o in bpy.data.objects if o.get("leaf_clusters")}
    print("SPECIMEN", f"{time.time() - t0:.1f}s", clusters)


if __name__ == "__main__":
    main()
