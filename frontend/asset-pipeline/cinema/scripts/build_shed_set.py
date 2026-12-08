"""ch07/ch08 shed set: timber-and-sheet storage shed interior, workbench, sealed demo jar with the fictional
label (assets/label), plain kraft seed packet. Local set coordinates (floor z=0, east = +x); placed at
world.json shed.center by build_shots. Brief §04 ch07: no handling, no spray, label square-on, sharp, grounded.

Usage: python -I build_shed_set.py --out shed.blend [--render still.png --res 1920x1080 --samples 256 --border ...]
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
import bmesh  # noqa: E402
import mathutils  # noqa: E402
import numpy as np  # noqa: E402
from kw_blend import ASSETS, NT, collection, image, link_obj, new_material, pbr_sample  # noqa: E402
from kw_terrain import world  # noqa: E402
from kw_veg import MeshAcc  # noqa: E402

BENCH_H = 0.88
JAR_R, JAR_H, LABEL_H, LABEL_Z0 = 0.0382, 0.128, 0.100, 0.012     # 240 mm wrap = 2*pi*38.2 mm


def box(name, size, loc, mat, col, bevel=0.004):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(mat)
    # UVs by box projection in metres (so tiling textures keep real-world scale)
    uv = me.uv_layers.new()
    for poly in me.polygons:
        n = poly.normal
        ax = int(np.argmax(np.abs([n.x, n.y, n.z])))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = [(co.y, co.z), (co.x, co.z), (co.x, co.y)][ax]
    ob = link_obj(name, me, col)
    ob.location = loc
    if bevel:
        b = ob.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = 2
    return ob


def pbr_mat(name, asset, scale=1.0, tint=None, rough_add=0.0):
    m, nt = new_material(name)
    out = nt.n("ShaderNodeOutputMaterial"); b = nt.n("ShaderNodeBsdfPrincipled"); nt.l(b.outputs[0], out.inputs["Surface"])
    uvn = nt.n("ShaderNodeUVMap"); mp = nt.n("ShaderNodeMapping", inputs={"Scale": (scale, scale, scale)}); nt.l(uvn.outputs[0], mp.inputs["Vector"])
    t = pbr_sample(nt, asset, mp.outputs["Vector"])
    c = t["diff"] if tint is None else nt.mix(1.0, t["diff"], tint, blend="MULTIPLY")
    nt.l(c, b.inputs["Base Color"]); nt.l(nt.math("ADD", t["rough"], rough_add), b.inputs["Roughness"])
    nm = nt.n("ShaderNodeNormalMap", inputs={"Strength": 1.0}); nt.l(t["nor"], nm.inputs["Color"]); nt.l(nm.outputs["Normal"], b.inputs["Normal"])
    return m


def corrugated(name, w, h, mat, col, amp=0.009, pitch=0.076, rows=None):
    """Corrugated sheet in local XZ (width w along x, height h along z), sine profile in y."""
    nx = int(w / pitch * 12) + 1; nz = 4
    xs = np.linspace(0, w, nx); zs = np.linspace(0, h, nz)
    X, Z = np.meshgrid(xs, zs); Y = amp * np.sin(X / pitch * 2 * np.pi)
    acc = MeshAcc()
    idx = np.arange(nz * nx).reshape(nz, nx)
    f = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    acc.add(np.stack([X, Y, Z], -1).reshape(-1, 3), f, np.stack([X, Z], -1).reshape(-1, 2))
    me = acc.build(name); me.materials.append(mat)
    ob = link_obj(name, me, col)
    s = ob.modifiers.new("solid", "SOLIDIFY"); s.thickness = 0.0006
    return ob


def jar(col, label_png: Path):
    """Sealed HDPE jar: lathe body with shoulder, ribbed screw cap + tamper band, wrap label (UV = label image)."""
    # body profile (r, z) in metres
    prof = [(0.0, 0.0), (0.035, 0.0), (0.0378, 0.002), (0.0382, 0.006), (0.0382, 0.114), (0.0372, 0.120), (0.033, 0.126),
            (0.0285, 0.128), (0.0282, 0.134)]
    seg = 160
    acc = MeshAcc()
    P = []
    for r, z in prof:
        a = np.linspace(0, 2 * np.pi, seg, endpoint=False)
        P.append(np.stack([r * np.cos(a), r * np.sin(a), np.full(seg, z)], -1))
    V = np.concatenate(P)
    idx = np.arange(len(prof) * seg).reshape(len(prof), seg)
    F = np.stack([idx[:-1], np.roll(idx[:-1], -1, 1), np.roll(idx[1:], -1, 1), idx[1:]], -1).reshape(-1, 4)
    acc.add(V, F, np.zeros((len(V), 2)))
    body = acc.build("jar_body")
    m_hdpe, nt = new_material("M_hdpe")
    out = nt.n("ShaderNodeOutputMaterial")
    b = nt.n("ShaderNodeBsdfPrincipled", inputs={"Base Color": (0.80, 0.79, 0.74, 1), "Roughness": 0.38, "Subsurface Weight": 0.35,
                                                  "Subsurface Radius": (0.004, 0.004, 0.003), "Specular IOR Level": 0.45})
    tc = nt.n("ShaderNodeTexCoord"); scr = nt.n("ShaderNodeTexNoise", inputs={"Scale": 900.0, "Detail": 2.0}); nt.l(tc.outputs["Object"], scr.inputs["Vector"])
    nt.l(nt.math("ADD", 0.34, nt.math("MULTIPLY", scr.outputs["Fac"], 0.12)), b.inputs["Roughness"])       # handling micro-scuffs
    nt.l(b.outputs[0], out.inputs["Surface"])
    body.materials.append(m_hdpe)
    for p in body.polygons:
        p.use_smooth = True
    ob_body = link_obj("jar_body", body, col)
    # cap: ribbed cylinder (knurl), slightly larger than the neck, plus tamper ring
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=180, radius1=0.0315, radius2=0.0315, depth=0.024)
    for v in bm.verts:
        a = math.atan2(v.co.y, v.co.x); k = 1 + 0.018 * max(0.0, math.cos(a * 90))
        if abs(v.co.z) < 0.0119:
            v.co.x *= k; v.co.y *= k
    me = bpy.data.meshes.new("jar_cap"); bm.to_mesh(me); bm.free()
    m_cap, nt = new_material("M_cap")
    out = nt.n("ShaderNodeOutputMaterial"); b = nt.n("ShaderNodeBsdfPrincipled", inputs={"Base Color": (0.035, 0.12, 0.06, 1), "Roughness": 0.45}); nt.l(b.outputs[0], out.inputs["Surface"])
    me.materials.append(m_cap)
    cap = link_obj("jar_cap", me, col); cap.location = (0, 0, 0.134 + 0.012)
    bv = cap.modifiers.new("bevel", "BEVEL"); bv.width = 0.0008; bv.segments = 2
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=False, segments=180, radius1=0.0300, radius2=0.0300, depth=0.004)
    me = bpy.data.meshes.new("tamper_band"); bm.to_mesh(me); bm.free(); me.materials.append(m_cap)
    tb = link_obj("tamper_band", me, col); tb.location = (0, 0, 0.1335)
    sb = tb.modifiers.new("solid", "SOLIDIFY"); sb.thickness = 0.0008
    # wrap label: cylinder band slightly proud of the body, UV u around (seam at the back), v up
    seg_l, nz = 256, 24
    a = np.linspace(0, 2 * np.pi, seg_l + 1)
    zz = np.linspace(LABEL_Z0, LABEL_Z0 + LABEL_H, nz)
    A, Zl = np.meshgrid(a, zz)
    r = JAR_R + 0.00025
    # front of the label (u=0.5) faces -x (the camera); seam at +x
    Vl = np.stack([-r * np.cos(A), -r * np.sin(A), Zl], -1).reshape(-1, 3)        # u increases to camera-right
    idx = np.arange(nz * (seg_l + 1)).reshape(nz, seg_l + 1)
    Fl = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    U = (A / (2 * np.pi) + 0.5) % 1.0
    U[:, -1] = np.where(U[:, -1] == U[:, 0], U[:, -1] + 1e-6, U[:, -1])
    UVl = np.stack([(A / (2 * np.pi) + 0.5), (Zl - LABEL_Z0) / LABEL_H], -1).reshape(-1, 2)
    acc = MeshAcc(); acc.add(Vl, Fl, UVl)
    lme = acc.build("label")
    m_lab, nt = new_material("M_label_paper")
    out = nt.n("ShaderNodeOutputMaterial")
    b = nt.n("ShaderNodeBsdfPrincipled", inputs={"Roughness": 0.62, "Specular IOR Level": 0.4, "Sheen Weight": 0.15})
    uvn = nt.n("ShaderNodeUVMap"); mp = nt.n("ShaderNodeMapping"); nt.l(uvn.outputs[0], mp.inputs["Vector"])
    tex = nt.n("ShaderNodeTexImage", image=image(label_png, False), extension="REPEAT", interpolation="Cubic"); nt.l(mp.outputs["Vector"], tex.inputs["Vector"])
    nt.l(tex.outputs["Color"], b.inputs["Base Color"])
    fib = nt.n("ShaderNodeTexNoise", inputs={"Scale": 2500.0, "Detail": 3.0}); tco = nt.n("ShaderNodeTexCoord"); nt.l(tco.outputs["Object"], fib.inputs["Vector"])
    bump = nt.n("ShaderNodeBump", inputs={"Strength": 0.06, "Distance": 0.00005}); nt.l(fib.outputs["Fac"], bump.inputs["Height"]); nt.l(bump.outputs["Normal"], b.inputs["Normal"])
    nt.l(b.outputs[0], out.inputs["Surface"])
    lme.materials.append(m_lab)
    for p in lme.polygons:
        p.use_smooth = True
    lab = link_obj("jar_label", lme, col)
    return [ob_body, cap, tb, lab]


def seed_packet(col):
    """Plain kraft paper pouch, folded top, no print (honest prop)."""
    nu, nv = 40, 60
    u = np.linspace(-1, 1, nu); v = np.linspace(0, 1, nv)
    U, Vv = np.meshgrid(u, v)
    w, h, d = 0.085, 0.14, 0.012
    x = U * w / 2; z = Vv * h
    y = d * np.sqrt(np.clip(1 - U ** 2, 0, 1)) * (1 - Vv ** 3) + 0.0012 * np.sin(Vv * 37 + U * 5) * (1 - np.abs(U))
    acc = MeshAcc()
    idx = np.arange(nv * nu).reshape(nv, nu)
    F = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    for sgn in (1, -1):
        acc.add(np.stack([x, sgn * y, z], -1).reshape(-1, 3), F if sgn > 0 else F[:, ::-1], np.stack([(U + 1) / 2, Vv], -1).reshape(-1, 2))
    me = acc.build("seed_packet")
    m, nt = new_material("M_kraft")
    out = nt.n("ShaderNodeOutputMaterial"); b = nt.n("ShaderNodeBsdfPrincipled", inputs={"Roughness": 0.78, "Sheen Weight": 0.2}); nt.l(b.outputs[0], out.inputs["Surface"])
    tco = nt.n("ShaderNodeTexCoord"); n1 = nt.n("ShaderNodeTexNoise", inputs={"Scale": 800.0, "Detail": 6.0}); nt.l(tco.outputs["Object"], n1.inputs["Vector"])
    nt.l(nt.mix(n1.outputs["Fac"], (0.36, 0.24, 0.13, 1), (0.47, 0.33, 0.19, 1)), b.inputs["Base Color"])
    bump = nt.n("ShaderNodeBump", inputs={"Strength": 0.12, "Distance": 0.0001}); nt.l(n1.outputs["Fac"], bump.inputs["Height"]); nt.l(bump.outputs["Normal"], b.inputs["Normal"])
    nt.l(b.outputs[0], out.inputs["Surface"])
    me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    return link_obj("seed_packet", me, col)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--render", default="")
    ap.add_argument("--res", default="1920x1080")
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--border", default="")
    ap.add_argument("--label", default=str(ASSETS / "label" / "label_8192.png"))
    args = ap.parse_args()
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    w = world()
    col = collection("Shed_set")
    m_conc = pbr_mat("M_concrete", "concrete_floor_worn_001", 1 / 1.8)
    m_wood = pbr_mat("M_bench", "wood_table_worn", 1 / 1.2)
    m_post = pbr_mat("M_timber", "weathered_planks", 1 / 1.5, tint=(0.75, 0.68, 0.6, 1))
    m_sheet = pbr_mat("M_sheet", "corrugated_iron_02", 1 / 1.4)
    sx, sy, sz = w["landmarks"]["shed"]["size"]                       # 8 x 6 x 3.4 m; opening faces west (-x)
    box("floor", (sx + 1, sy + 1, 0.12), (0, 0, -0.06), m_conc, col, bevel=0)
    for i, (x, y) in enumerate([(-sx / 2, -sy / 2), (-sx / 2, sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, 0), (sx / 2, 0)]):
        box(f"post_{i}", (0.12, 0.12, sz), (x, y, sz / 2), m_post, col, bevel=0.01)
    box("beam_w", (0.1, sy + 0.3, 0.14), (-sx / 2, 0, sz), m_post, col, bevel=0.008)
    box("beam_e", (0.1, sy + 0.3, 0.14), (sx / 2, 0, sz), m_post, col, bevel=0.008)
    for k in range(5):
        box(f"rafter_{k}", (sx + 0.4, 0.08, 0.1), (0, -sy / 2 + k * sy / 4, sz + 0.1), m_post, col, bevel=0.006)
    roof = corrugated("roof", sx + 0.6, sy + 0.6, m_sheet, col)
    roof.rotation_euler = (math.radians(-90 + 4), 0, 0); roof.location = (-(sx + 0.6) / 2, -(sy + 0.6) / 2 - 0.05, sz + 0.17)
    # east wall (behind the bench) with a 14 cm eave gap: a motivated slit of sun; side walls; west = open doorway
    ew = corrugated("wall_e", sy, sz - 0.14, m_sheet, col); ew.rotation_euler = (0, 0, math.radians(90)); ew.location = (sx / 2 + 0.07, -sy / 2, 0)
    nw = corrugated("wall_n", sx, sz, m_sheet, col); nw.location = (-sx / 2, sy / 2 + 0.07, 0)
    swl = corrugated("wall_s", sx, sz, m_sheet, col); swl.location = (-sx / 2, -sy / 2 - 0.07, 0)
    # workbench against the east wall
    bx = sx / 2 - 0.45
    box("bench_top", (0.72, 2.1, 0.05), (bx, 0, BENCH_H - 0.025), m_wood, col, bevel=0.004)
    for i, (dx, dy) in enumerate([(-0.3, -0.98), (-0.3, 0.98), (0.3, -0.98), (0.3, 0.98)]):
        box(f"bench_leg_{i}", (0.07, 0.07, BENCH_H - 0.05), (bx + dx, dy, (BENCH_H - 0.05) / 2), m_post, col, bevel=0.005)
    # props on the bench: jar square to the camera (label front faces -x), kraft packet leaning beside it
    jar_parts = jar(col, Path(args.label))
    jx, jy = bx - 0.12, 0.0
    for o in jar_parts:
        o.location = (o.location[0] + jx, o.location[1] + jy, o.location[2] + BENCH_H)
    pk = seed_packet(col); pk.location = (bx + 0.12, -0.13, BENCH_H); pk.rotation_euler = (0, math.radians(-10), math.radians(-105))
    # world + sun (P3 cleared, mid-morning from the east: lights the eave slit, skylight through the west doorway)
    ph = w["lightingPhases"]["P3_cleared"]
    sc = bpy.context.scene
    wd = bpy.data.worlds.new("W_shed"); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes.clear(); wn = NT(wd.node_tree)
    sky = wn.n("ShaderNodeTexSky", sky_type="MULTIPLE_SCATTERING"); sky.sun_disc = False
    sky.sun_elevation = math.radians(ph["sunElDeg"]); sky.sun_rotation = math.radians(90 - ph["sunAzDeg"])
    bg = wn.n("ShaderNodeBackground", inputs={"Strength": 0.35}); wn.l(sky.outputs[0], bg.inputs[0]); wo = wn.n("ShaderNodeOutputWorld"); wn.l(bg.outputs[0], wo.inputs[0])
    sd = bpy.data.lights.new("sun", "SUN"); sd.energy = 4.0; sd.angle = math.radians(0.53)
    so = link_obj("sun", sd, col)
    az, el = math.radians(ph["sunAzDeg"]), math.radians(ph["sunElDeg"])
    dv = np.array([math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)])
    so.rotation_euler = (math.atan2(math.hypot(dv[0], dv[1]), dv[2]), 0, math.atan2(dv[0], -dv[1]) + math.pi)
    # camera: ch07 hold, 90 mm, square-on, label centre height, f/8 focused on the label front plane
    lab_c = mathutils.Vector((jx - JAR_R, jy, BENCH_H + LABEL_Z0 + LABEL_H * 0.55))
    cam = bpy.data.objects.new("CAM_label", bpy.data.cameras.new("CAM_label")); col.objects.link(cam); sc.camera = cam
    cam.data.lens = 90.0; cam.data.sensor_width = 36.0; cam.data.clip_start = 0.01
    # square-on (optical axis parallel to the label normal), jar on the right third: camera shifted to +y (its left)
    cam.location = lab_c + mathutils.Vector((-0.62, 0.064, 0.0))
    cam.rotation_euler = (math.radians(90 - 0.5), 0, math.radians(-90))
    cam.data.dof.use_dof = True; cam.data.dof.focus_distance = (lab_c - cam.location).length; cam.data.dof.aperture_fstop = 8.0
    sc.render.engine = "CYCLES"; sc.cycles.device = "GPU"; sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    sc.view_settings.exposure = 0.85
    sc.cycles.samples = args.samples; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = 0.01; sc.cycles.use_denoising = True
    sc["kairos_set"] = json.dumps({"set": "shed", "label": Path(args.label).name, "jar_front_center_local": list(lab_c)})
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.out).resolve()), compress=True)
    print(f"SHED built {time.time() - t0:.1f}s")
    if args.render:
        prefs = bpy.context.preferences.addons["cycles"].preferences; prefs.compute_device_type = "CUDA"; prefs.refresh_devices()
        for d in prefs.devices:
            d.use = d.type == "CUDA"
        wpx, hpx = map(int, args.res.split("x")); sc.render.resolution_x, sc.render.resolution_y = wpx, hpx
        sc.render.filepath = str(Path(args.render).resolve())
        if args.border:
            bxx = [float(c) for c in args.border.split(",")]
            sc.render.use_border, sc.render.use_crop_to_border = True, True
            sc.render.border_min_x, sc.render.border_min_y, sc.render.border_max_x, sc.render.border_max_y = bxx
        t1 = time.time(); bpy.ops.render.render(write_still=True)
        print(f"SHED_RENDER {time.time() - t1:.1f}s {args.res} spp {args.samples}")


if __name__ == "__main__":
    main()
