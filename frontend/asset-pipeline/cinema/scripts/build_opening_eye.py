"""ch01 opening, human-eye version (DECISIONS D-OV-010): eye height on the granite tor above the valley,
photographed overcast sky (CC0 HDRI), scanned granite + ground cover in the foreground, procedural valley beyond.

Usage: python -I build_opening_eye.py --world world_P1_veg.blend --out opening.blend
       [--render still.png --res 1920x1080 --samples 128 --lens 35 --border x0,y0,x1,y1]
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
import mathutils  # noqa: E402
import numpy as np  # noqa: E402
from kw_blend import ASSETS, NT, camera_rotation, collection, grid_mesh, link_obj, new_material, pbr_sample, tex_coord_scaled  # noqa: E402
from kw_scans import append_model, scatter_scans  # noqa: E402
from kw_terrain import fbm, height, world  # noqa: E402

CAM_XY = (414.0, 501.0)       # on the tor's upper slab, behind its SW edge
EYE = 1.65


def hdri_world(hdr: Path, rot_deg: float, strength: float, sky_strength: float):
    """Photographed sky for both light and background; background can be balanced separately (Light Path)."""
    sc = bpy.context.scene
    wd = bpy.data.worlds.new("W_hdri"); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes.clear(); wn = NT(wd.node_tree)
    tc = wn.n("ShaderNodeTexCoord"); mp = wn.n("ShaderNodeMapping", inputs={"Rotation": (0, 0, math.radians(rot_deg))}); wn.l(tc.outputs["Generated"], mp.inputs["Vector"])
    env = wn.n("ShaderNodeTexEnvironment"); env.image = bpy.data.images.load(str(hdr), check_existing=True); wn.l(mp.outputs["Vector"], env.inputs["Vector"])
    lp = wn.n("ShaderNodeLightPath")
    strength_mix = wn.n("ShaderNodeMix", data_type="FLOAT"); wn.l(lp.outputs["Is Camera Ray"], strength_mix.inputs[0])
    strength_mix.inputs[2].default_value = strength; strength_mix.inputs[3].default_value = sky_strength
    bg = wn.n("ShaderNodeBackground"); wn.l(env.outputs["Color"], bg.inputs["Color"]); wn.l(strength_mix.outputs[0], bg.inputs["Strength"])
    wo = wn.n("ShaderNodeOutputWorld"); wn.l(bg.outputs[0], wo.inputs["Surface"])


def near_ground(col):
    """80 x 80 m patch at 10 cm around the camera: follows the canonical height + 2 cm micro relief; real textures."""
    w = world()
    xs = np.arange(CAM_XY[0] - 50, CAM_XY[0] + 30.05, 0.1)
    ys = np.arange(CAM_XY[1] - 50, CAM_XY[1] + 30.05, 0.1)
    X, Y = np.meshgrid(xs, ys)
    Z = height(X, Y) + 0.06 + 0.04 * fbm(X / 0.9, Y / 0.9, w["seed"] + 300, 4) + 0.015 * fbm(X / 0.2, Y / 0.2, w["seed"] + 301, 3)
    me = grid_mesh("near_ground", xs, ys, Z)
    m, nt = new_material("M_near_ground")
    out = nt.n("ShaderNodeOutputMaterial"); b = nt.n("ShaderNodeBsdfPrincipled"); nt.l(b.outputs[0], out.inputs["Surface"])
    later = pbr_sample(nt, "red_laterite_soil_stones", tex_coord_scaled(nt, 1 / 2.2))
    grass = pbr_sample(nt, "sparse_grass", tex_coord_scaled(nt, 1 / 1.6, rot_deg=31))
    rock = pbr_sample(nt, "rock_boulder_dry", tex_coord_scaled(nt, 1 / 3.0, rot_deg=12))
    tc = nt.n("ShaderNodeTexCoord"); nz = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.35, "Detail": 6.0}); nt.l(tc.outputs["Object"], nz.inputs["Vector"])
    r2 = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.12, "Detail": 5.0}); nt.l(tc.outputs["Object"], r2.inputs["Vector"])
    mask_g = nt.math("MULTIPLY", nt.math("SUBTRACT", nz.outputs["Fac"], 0.42), 5.0, clamp=True)
    mask_r = nt.math("MULTIPLY", nt.math("SUBTRACT", r2.outputs["Fac"], 0.6), 6.0, clamp=True)
    later_d = nt.mix(1.0, later["diff"], (0.62, 0.55, 0.5, 1), blend="MULTIPLY")
    col_ = nt.mix(mask_g, later_d, nt.mix(1.0, grass["diff"], (0.55, 0.7, 0.4, 1), blend="MULTIPLY"))
    col_ = nt.mix(mask_r, col_, nt.mix(1.0, rock["diff"], (0.62, 0.6, 0.6, 1), blend="MULTIPLY"))
    nt.l(col_, b.inputs["Base Color"])
    nt.l(nt.mix(mask_r, nt.mix(mask_g, later["rough"], grass["rough"]), rock["rough"]), b.inputs["Roughness"])
    nm = nt.n("ShaderNodeNormalMap", inputs={"Strength": 1.0}, uv_map="UVMap"); nt.l(nt.mix(mask_g, later["nor"], grass["nor"]), nm.inputs["Color"]); nt.l(nm.outputs["Normal"], b.inputs["Normal"])
    m.displacement_method = "BOTH"
    disp = nt.n("ShaderNodeDisplacement", inputs={"Midlevel": 0.5, "Scale": 0.03}); nt.l(later["disp"], disp.inputs["Height"]); nt.l(disp.outputs[0], out.inputs["Displacement"])
    me.materials.append(m)
    ob = link_obj("near_ground", me, col)
    return ob


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--render", default="")
    ap.add_argument("--res", default="1920x1080")
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--lens", type=float, default=35.0)
    ap.add_argument("--heading", type=float, default=225.0)
    ap.add_argument("--pitch", type=float, default=-4.0)
    ap.add_argument("--border", default="")
    ap.add_argument("--hdri", default="kloofendal_overcast_puresky_16k.hdr")
    ap.add_argument("--hdri-rot", type=float, default=0.0)
    ap.add_argument("--exposure", type=float, default=0.0)
    ap.add_argument("--texture-limit", default="8192", help="8192 for 8 GB local previews; OFF on 16 GB workers")
    args = ap.parse_args()
    t0 = time.time()
    bpy.ops.wm.open_mainfile(filepath=args.world)
    w = world()
    rng = np.random.default_rng(w["seed"] + 900)
    root = bpy.data.collections["KAIROS_world"]
    protos = bpy.data.collections["_prototypes"]
    near = collection("Near_eye", root)
    scans = collection("_scans", protos)
    # photographed sky replaces the procedural dome; the sun lamp is off under overcast (the HDRI carries the light)
    hdri_world(ASSETS / "polyhaven_hdri" / args.hdri, args.hdri_rot, 1.0, 1.0)
    if "L_sun" in bpy.data.objects:
        bpy.data.objects["L_sun"].hide_render = True
    # remove the procedural hero tor; replace with scanned granite at tor scale
    for ob in [o for o in bpy.data.objects if o.name.startswith("herotor_")]:
        bpy.data.objects.remove(ob, do_unlink=True)
    near_ground(near)
    # near field is carried by scans: drop full-LOD procedural scrub here (millions of leaf polys, 8 GB budget)
    for ob in [o for o in bpy.data.objects if o.name.endswith("_full") and o.name.startswith(("scrub_", "groves_", "orchard_"))]:
        bpy.data.objects.remove(ob, do_unlink=True)
    boulders = [append_model(a, scans) for a in ("namaqualand_boulder_02", "namaqualand_boulder_03", "namaqualand_boulder_05", "namaqualand_boulders_01")]
    cx, cy = CAM_XY
    hero_spots = [(-6.0, -7.0, 3.2), (-1.5, -9.5, 2.4), (-9.5, -3.0, 2.8), (-12.0, -10.0, 3.6), (3.0, -6.0, 1.6), (-4.0, -14.0, 2.2), (6.5, -11.0, 2.6)]
    for k, (dx, dy, sc_) in enumerate(hero_spots):
        src_col = boulders[k % len(boulders)]
        for src in src_col.objects:
            inst = bpy.data.objects.new(f"tor_scan_{k}_{src.name}", src.data)
            near.objects.link(inst)
            x, y = cx + dx, cy + dy
            inst.location = (x, y, float(height(np.array([x]), np.array([y]))[0]) - 0.25 * sc_)
            inst.rotation_euler = (rng.normal(0, 0.05), rng.normal(0, 0.05), rng.uniform(0, 6.28))
            inst.scale = (sc_, sc_, sc_ * rng.uniform(0.85, 1.1))
    # scanned ground cover within ~45 m of the eye, clumped, thinning onto rock
    gx, gy = np.meshgrid(np.arange(cx - 45, cx + 20, 0.3), np.arange(cy - 45, cy + 20, 0.3))
    gx = gx.ravel() + rng.uniform(-0.14, 0.14, gx.size); gy = gy.ravel() + rng.uniform(-0.14, 0.14, gy.size)
    gz = height(gx, gy) + 0.05
    clump = fbm(gx / 2.5, gy / 2.5, w["seed"] + 310, 4)
    near_cam = np.hypot(gx - cx, gy - cy) < 1.2
    for aid, prob, scl in (("grass_medium_01", 0.28, (0.8, 1.3)), ("grass_medium_02", 0.28, (0.8, 1.3)), ("grass_bermuda_01", 0.25, (0.9, 1.5)),
                           ("weed_plant_02", 0.03, (0.8, 1.2)), ("periwinkle_plant", 0.015, (0.8, 1.1)), ("rock_moss_set_01", 0.02, (0.6, 1.4))):
        try:
            pc_ = append_model(aid, scans)
        except Exception as exc:
            print(f"SCAN_SKIP {aid}: {exc}")
            continue
        pick = (rng.uniform(size=gx.size) < prob * np.clip(0.3 + 1.5 * clump, 0.05, 1.0)) & ~near_cam
        scatter_scans(f"eye_{aid}", pc_, np.stack([gx[pick], gy[pick], gz[pick]], 1), rng, near, scl)
        print(f"SCAN {aid}: {int(pick.sum())}")
    for aid in ("shrub_01", "shrub_02", "shrub_03", "shrub_04", "searsia_lucida"):
        try:
            pc_ = append_model(aid, scans)
        except Exception as exc:
            print(f"SCAN_SKIP {aid}: {exc}")
            continue
        n = 40
        px = cx + rng.uniform(-60, 15, n); py = cy + rng.uniform(-60, 10, n)
        keep = np.hypot(px - cx, py - cy) > 6
        scatter_scans(f"eye_{aid}", pc_, np.stack([px[keep], py[keep], height(px[keep], py[keep])], 1), rng, near, (0.8, 1.6))
    # camera at eye height
    sc = bpy.context.scene
    cam = bpy.data.objects.get("CAM_eye") or bpy.data.objects.new("CAM_eye", bpy.data.cameras.new("CAM_eye"))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    cam.location = (cx, cy, float(height(np.array([cx]), np.array([cy]))[0]) + EYE)
    cam.rotation_euler = camera_rotation(args.heading, args.pitch)
    cam.data.lens = args.lens; cam.data.sensor_width = 36.0; cam.data.clip_start = 0.05; cam.data.clip_end = 20000
    sc.camera = cam
    sc.view_settings.exposure = args.exposure
    sc.cycles.texture_limit_render = args.texture_limit
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.out).resolve()), compress=True)
    print(f"EYE built {time.time() - t0:.1f}s cam {tuple(round(c, 1) for c in cam.location)}")
    if args.render:
        prefs = bpy.context.preferences.addons["cycles"].preferences; prefs.compute_device_type = "CUDA"; prefs.refresh_devices()
        for dv in prefs.devices:
            dv.use = dv.type == "CUDA"
        wpx, hpx = map(int, args.res.split("x")); sc.render.resolution_x, sc.render.resolution_y = wpx, hpx
        sc.cycles.samples = args.samples
        sc.render.filepath = str(Path(args.render).resolve())
        if args.border:
            bx = [float(c) for c in args.border.split(",")]
            sc.render.use_border, sc.render.use_crop_to_border = True, True
            sc.render.border_min_x, sc.render.border_min_y, sc.render.border_max_x, sc.render.border_max_y = bx
        t1 = time.time(); bpy.ops.render.render(write_still=True)
        print(f"EYE_RENDER {time.time() - t1:.1f}s {args.res} spp {args.samples}")


if __name__ == "__main__":
    main()
