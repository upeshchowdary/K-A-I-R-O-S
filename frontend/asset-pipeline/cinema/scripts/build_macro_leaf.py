"""ch02 macro set: hero guava leaf with a pendant raindrop at its tip (brief §04 ch02, §05.3 hero raindrop).

Micro detail: true displaced vein relief (midrib, lateral, reticulate tertiary), bullate lamina, cuticle sheen,
edge roll, surface water beads (spherical caps), pendant drop (IOR 1.333) with a neck. Background: real guava
foliage 0.4–3 m behind for physical depth of field. Metric units; leaf ~11 cm, drop ~3 mm.

Usage: python -I build_macro_leaf.py --out macro.blend [--render still.png --res 1920x1080 --samples 256 --drop-phase 0.6]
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
import bmesh  # noqa: E402
import numpy as np  # noqa: E402
from kw_blend import NT, camera_rotation, collection, link_obj, new_material  # noqa: E402
from kw_veg import SPECIES, MeshAcc, build_species_prototypes, leaf_material, rot_axis  # noqa: E402
from kw_terrain import world  # noqa: E402

L_LEAF, W_LEAF = 0.112, 0.052


def leaf_surface(u, v, rng_phase=0.0, L=None, W=None, droop=2.16):
    """Leaf param surface. u in [-1,1] across, v in [0,1] base->tip. Returns xyz (m). Leaf droops to tip."""
    L_LEAF_, W_LEAF_ = (L or L_LEAF), (W or W_LEAF)
    prof = np.sin(np.pi * np.clip(v, 0, 1)) ** 0.62 * (0.92 + 0.08 * v)
    prof = np.where(v > 0.9, prof * (1 - (v - 0.9) * 2.5), prof)                # slightly acute drip tip
    x = u * np.maximum(W_LEAF_ / 2 * prof, 0.00035)                              # never collapse: no pinched quads
    y = v * L_LEAF_
    z = 0.22 * np.abs(x) - droop * (y ** 2)                                         # midrib fold + droop (tip lower)
    z += 0.0012 * np.sin(v * 7.0 + rng_phase) * np.abs(u)                          # gentle wave
    z += 0.0016 * np.abs(u) ** 3                                                    # slight edge roll
    return np.stack([x, y, z], -1)


def hero_leaf_mesh(nu=61, nv=161, L=None, W=None, droop=2.16, phase=0.0, name="hero_leaf"):
    u = np.linspace(-1, 1, nu); v = np.linspace(0, 1, nv)
    U, V = np.meshgrid(u, v)
    P = leaf_surface(U, V, phase, L, W, droop)
    acc = MeshAcc()
    idx = np.arange(nv * nu).reshape(nv, nu)
    faces = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    acc.add(P.reshape(-1, 3), faces, np.stack([(U + 1) / 2, V], -1).reshape(-1, 2))
    return acc.build(name)


def hero_leaf_material(sp):
    """Guava lamina: procedural venation drives colour AND true displacement (sub-mm relief)."""
    m, nt = new_material("M_hero_leaf")
    m.displacement_method = "BOTH"
    out = nt.n("ShaderNodeOutputMaterial")
    uv = nt.n("ShaderNodeUVMap", uv_map="UVMap")
    sep = nt.n("ShaderNodeSeparateXYZ"); nt.l(uv.outputs["UV"], sep.inputs[0])
    du = nt.math("ABSOLUTE", nt.math("SUBTRACT", sep.outputs["X"], 0.5))
    tco = nt.n("ShaderNodeTexCoord")
    ob_xyz = nt.n("ShaderNodeSeparateXYZ"); nt.l(tco.outputs["Object"], ob_xyz.inputs[0])
    ax = nt.math("ABSOLUTE", ob_xyz.outputs["X"])                                        # metres from midrib
    ay = ob_xyz.outputs["Y"]                                                             # metres from base
    mr = nt.n("ShaderNodeMapRange", inputs={1: 0.0011, 2: 0.0003, 3: 0.0, 4: 1.0}, interpolation_type="SMOOTHSTEP"); nt.l(ax, mr.inputs[0])
    midrib = mr.outputs[0]
    # lateral veins: straight, parallel, ~55 deg off the midrib, 7.5 mm apart (Psidium), slight arch to the margin
    arch = nt.math("ADD", nt.math("MULTIPLY", ax, 0.72), nt.math("MULTIPLY", nt.math("POWER", nt.math("MULTIPLY", ax, 40.0), 2.0), 0.0009))
    lat = nt.math("ABSOLUTE", nt.math("SUBTRACT", nt.math("FRACT", nt.math("DIVIDE", nt.math("SUBTRACT", ay, arch), 0.0075)), 0.5))
    latr = nt.n("ShaderNodeMapRange", inputs={1: 0.425, 2: 0.5, 3: 0.0, 4: 1.0}, interpolation_type="SMOOTHSTEP"); nt.l(lat, latr.inputs[0])
    lateral = latr.outputs[0]                                                            # smooth groove, wider than a micro-polygon
    lateral = nt.math("MULTIPLY", lateral, nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", nt.math("SUBTRACT", du, 0.43), 30.0, clamp=True)))
    intramarg = nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", nt.math("ABSOLUTE", nt.math("SUBTRACT", du, 0.455)), 140.0, clamp=True))
    # reticulate tertiary/quaternary network in metres: areolae ~0.8–1.5 mm, organic (warped) not triangular
    wv = nt.n("ShaderNodeTexNoise", inputs={"Scale": 300.0, "Detail": 2.0}); nt.l(tco.outputs["Object"], wv.inputs["Vector"])
    # organic warp of the vein net: +/-0.75 mm offsets (colour 0..1 recentred and scaled to metres)
    woff = nt.n("ShaderNodeVectorMath", operation="MULTIPLY_ADD", inputs={1: (0.0015, 0.0015, 0.0015), 2: (-0.00075, -0.00075, -0.00075)})
    nt.l(wv.outputs["Color"], woff.inputs[0])
    wadd = nt.n("ShaderNodeVectorMath", operation="ADD"); nt.l(tco.outputs["Object"], wadd.inputs[0]); nt.l(woff.outputs[0], wadd.inputs[1])
    wpos = wadd.outputs[0]
    vor = nt.n("ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE", inputs={"Scale": 380.0, "Randomness": 1.0}); nt.l(wpos, vor.inputs["Vector"])
    tert = nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", vor.outputs["Distance"], 18.0, clamp=True))
    vor2 = nt.n("ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE", inputs={"Scale": 1300.0, "Randomness": 1.0}); nt.l(wpos, vor2.inputs["Vector"])
    quat = nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", vor2.outputs["Distance"], 12.0, clamp=True))
    mp = nt.n("ShaderNodeMapping"); nt.l(tco.outputs["Object"], mp.inputs["Vector"])
    veins_major = nt.math("MAXIMUM", nt.math("MAXIMUM", midrib, lateral), nt.math("MULTIPLY", intramarg, 0.7))
    veins_minor = nt.math("MULTIPLY", tert, 0.45)
    # bullate lamina: puffed areolae between veins (guava's characteristic wrinkled surface)
    bull = nt.n("ShaderNodeTexVoronoi", feature="SMOOTH_F1", inputs={"Scale": 140.0, "Randomness": 0.9, "Smoothness": 0.6}); nt.l(wpos, bull.inputs["Vector"])
    puff = nt.math("POWER", nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", bull.outputs["Distance"], 1.6, clamp=True)), 1.5)
    # colour
    c0 = sp.leaf_color
    noise = nt.n("ShaderNodeTexNoise", inputs={"Scale": 6.0, "Detail": 3.0, "Roughness": 0.4}); nt.l(uv.outputs["UV"], noise.inputs["Vector"])
    mott = nt.n("ShaderNodeTexNoise", inputs={"Scale": 60.0, "Detail": 4.0, "Roughness": 0.55}); nt.l(tco.outputs["Object"], mott.inputs["Vector"])
    mott_f = nt.n("ShaderNodeMapRange", inputs={1: 0.3, 2: 0.7, 3: 0.0, 4: 1.0}); nt.l(mott.outputs["Fac"], mott_f.inputs[0])
    base = nt.mix(noise.outputs["Fac"], (c0[0] * 0.8, c0[1] * 0.9, c0[2] * 0.75, 1), (c0[0] * 1.25, c0[1] * 1.15, c0[2] * 0.95, 1))
    base = nt.mix(nt.math("MULTIPLY", mott_f.outputs[0], 0.35), base, (c0[0] * 1.45, c0[1] * 1.3, c0[2] * 0.75, 1))   # 2–5 mm tonal mottling
    yel = nt.n("ShaderNodeTexNoise", inputs={"Scale": 2.5, "Detail": 3.0}); nt.l(uv.outputs["UV"], yel.inputs["Vector"])
    base = nt.mix(nt.math("MULTIPLY", nt.math("SUBTRACT", yel.outputs["Fac"], 0.6), 3.0, clamp=True), base, (0.20, 0.24, 0.06, 1))
    base = nt.mix(nt.math("MULTIPLY", puff, 0.10), base, (c0[0] * 1.2, c0[1] * 1.15, c0[2] * 0.9, 1))
    oi = nt.n("ShaderNodeObjectInfo")
    base = nt.mix(nt.math("MULTIPLY", oi.outputs["Random"], 0.6), base, (c0[0] * 0.75, c0[1] * 0.85, c0[2] * 0.7, 1))   # older leaves darker
    col = nt.mix(nt.math("MULTIPLY", veins_major, 0.8), base, (c0[0] * 2.4, c0[1] * 2.1, c0[2] * 1.05, 1))
    col = nt.mix(nt.math("MULTIPLY", veins_minor, 0.38), col, (c0[0] * 1.6, c0[1] * 1.5, c0[2] * 1.0, 1))
    # per-areole tone: each cell between the finest veins slightly different (organic, non-uniform lamina)
    areo = nt.n("ShaderNodeTexVoronoi", feature="SMOOTH_F1", inputs={"Scale": 380.0, "Randomness": 1.0, "Smoothness": 0.35}); nt.l(wpos, areo.inputs["Vector"])
    a_sep = nt.n("ShaderNodeSeparateColor"); nt.l(areo.outputs["Color"], a_sep.inputs[0])
    a_tone = nt.n("ShaderNodeMapRange", inputs={1: 0.0, 2: 1.0, 3: 0.93, 4: 1.07}); nt.l(a_sep.outputs[0], a_tone.inputs[0])
    col = nt.mix(1.0, col, a_tone.outputs[0], blend="MULTIPLY")

    # a few necrotic specks and a dry margin nick (natural imperfection)
    sp_n = nt.n("ShaderNodeTexNoise", inputs={"Scale": 9.0, "Detail": 3.0}); nt.l(uv.outputs["UV"], sp_n.inputs["Vector"])
    speck = nt.math("MULTIPLY", nt.math("SUBTRACT", sp_n.outputs["Fac"], 0.7), 12.0, clamp=True)
    col = nt.mix(nt.math("MULTIPLY", speck, 0.85), col, (0.11, 0.075, 0.03, 1))
    geo = nt.n("ShaderNodeNewGeometry")
    col = nt.mix(nt.math("MULTIPLY", geo.outputs["Backfacing"], 0.6), col, (c0[0] * 1.7 + 0.03, c0[1] * 1.5 + 0.03, c0[2] * 1.3 + 0.02, 1))
    wet = nt.n("ShaderNodeValue"); wet.name = "leaf_wet"; wet.outputs[0].default_value = 1.0
    bsdf = nt.n("ShaderNodeBsdfPrincipled", inputs={"Specular IOR Level": 0.42, "Coat IOR": 1.45, "Coat Roughness": 0.22})
    nt.l(nt.math("ADD", 0.5, nt.math("MULTIPLY", a_sep.outputs[1], 0.18)), bsdf.inputs["Roughness"])               # sheen varies per areole
    fine = nt.n("ShaderNodeBump", inputs={"Strength": 0.0 if __import__("os").environ.get("KW_NOFINE") else 0.6, "Distance": 0.00008}); nt.l(nt.math("MULTIPLY", veins_minor, -1.0), fine.inputs["Height"])
    nt.l(fine.outputs["Normal"], bsdf.inputs["Normal"])
    nt.l(col, bsdf.inputs["Base Color"])
    nt.l(nt.math("MULTIPLY", wet.outputs[0], 0.28), bsdf.inputs["Coat Weight"])          # thin wet film, not lacquer
    tr = nt.n("ShaderNodeBsdfTranslucent")
    nt.l(nt.mix(1.0, col, (1.4, 1.5, 0.7, 1), blend="MULTIPLY"), tr.inputs["Color"])
    mix = nt.n("ShaderNodeMixShader", inputs={0: 0.2}); nt.l(bsdf.outputs[0], mix.inputs[1]); nt.l(tr.outputs[0], mix.inputs[2])
    nt.l(mix.outputs[0], out.inputs["Surface"])
    # displacement: veins raised on the underside read as grooves on top (guava venation is impressed above)
    # displacement: low-frequency forms only (impressed major veins, soft puckering); fine net goes to bump (filtered per pixel)
    h = nt.math("ADD", nt.math("MULTIPLY", veins_major, -0.8), nt.math("MULTIPLY", puff, 1.1))
    edge_fade = nt.math("MULTIPLY", nt.math("MULTIPLY", nt.math("SUBTRACT", 0.5, du), 12.0, clamp=True), nt.math("MULTIPLY", nt.math("SUBTRACT", 1.0, sep.outputs["Y"]), 14.0, clamp=True))
    h = nt.math("MULTIPLY", h, edge_fade)
    import os
    disp = nt.n("ShaderNodeDisplacement", inputs={"Midlevel": 0.0, "Scale": 0.0 if os.environ.get("KW_NODISP") else 0.0006}); nt.l(h, disp.inputs["Height"])
    nt.l(disp.outputs[0], out.inputs["Displacement"])
    return m


def water_material():
    m, nt = new_material("M_water_drop")
    out = nt.n("ShaderNodeOutputMaterial")
    b = nt.n("ShaderNodeBsdfPrincipled", inputs={"Base Color": (1, 1, 1, 1), "Roughness": 0.0, "IOR": 1.333, "Transmission Weight": 1.0, "Specular IOR Level": 0.5})
    nt.l(b.outputs[0], out.inputs["Surface"])
    vol = nt.n("ShaderNodeVolumeAbsorption", inputs={"Color": (0.93, 0.97, 0.96, 1), "Density": 2.0}); nt.l(vol.outputs[0], out.inputs["Volume"])
    return m


def bead(radius: float, contact_deg: float, segs=64):
    """Sessile water bead: sphere (radius r) cut by the contact plane z=0 at the given contact angle, flat base
    filled, smooth curved cap. Centre at z = -r*cos(theta) so the cap meets the leaf at angle theta."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2, radius=radius)
    zc = -radius * math.cos(math.radians(contact_deg))
    for vtx in bm.verts:
        vtx.co.z += zc
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, 0), plane_no=(0, 0, 1), clear_inner=True)
    cut_edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
    base = bmesh.ops.edgeloop_fill(bm, edges=cut_edges)
    base_faces = set(base["faces"])
    for f in bm.faces:
        f.smooth = f not in base_faces
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new("bead"); bm.to_mesh(me); bm.free()
    return me


def pendant_drop(r=0.0016, phase=0.6, segs=96):
    """Pendant drop hanging from origin (tip of leaf) along -z. phase 0..1: growth (0.2 bead) -> neck thinning (0.9)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2, radius=1.0)
    grow = 0.55 + 0.45 * min(phase / 0.7, 1.0)
    rr = r * grow
    neck = 0.42 - 0.3 * max(0.0, (phase - 0.6) / 0.4)                     # neck radius fraction thins before detachment
    sag = 1.0 + 0.55 * phase                                               # gravity elongation
    for vtx in bm.verts:
        x, y, z = vtx.co                                                    # unit sphere
        t = (1 - z) / 2                                                     # 0 top .. 1 bottom
        prof = math.sqrt(max(0.0, 1 - z * z))
        # top half pinches into the neck; bottom stays round and sags
        width = prof * (neck + (1 - neck) * min(1.0, t * 2.2)) if t < 0.5 else prof
        zz = -(t * 2.0) * rr * sag
        k = width * rr / max(prof, 1e-6) if prof > 1e-6 else 0
        vtx.co = (x * k, y * k, zz)
    me = bpy.data.meshes.new("pendant_drop"); bm.to_mesh(me); bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return me


def guava_fruit(name, r, rng, col, mat):
    """Young guava: slightly obovoid green berry with a dried calyx crown at the blossom end (points down)."""
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=96, v_segments=48, radius=r)
    for vt in bm.verts:
        z = vt.co.z / r
        k = 1.0 + 0.10 * z - 0.04 * z * z                       # wider toward the stalk end (top)
        vt.co.x *= k; vt.co.y *= k; vt.co.z *= 1.06
        vt.co.x += 0.0004 * math.sin(vt.co.z * 900) * (1 - abs(z))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    ob = link_obj(name, me, col)
    # calyx: 4-5 small dark sepal remnants
    for k in range(5):
        a = 2 * math.pi * k / 5 + rng.normal(0, 0.2)
        bmc = bmesh.new(); bmesh.ops.create_cone(bmc, cap_ends=True, segments=8, radius1=0.0016, radius2=0.0002, depth=0.0045)
        mc = bpy.data.meshes.new(f"{name}_sepal{k}"); bmc.to_mesh(mc); bmc.free()
        mc.materials.append(bpy.data.materials.get("M_calyx") or calyx_material())
        sp = link_obj(f"{name}_sepal{k}", mc, col); sp.parent = ob
        sp.location = (0.0022 * math.cos(a), 0.0022 * math.sin(a), -r * 1.06 - 0.0012)
        sp.rotation_euler = (math.pi + 0.5 * math.sin(a), 0.5 * math.cos(a), a)
    return ob


def calyx_material():
    m, nt = new_material("M_calyx")
    o = nt.n("ShaderNodeOutputMaterial"); b = nt.n("ShaderNodeBsdfPrincipled", inputs={"Base Color": (0.09, 0.06, 0.03, 1), "Roughness": 0.75}); nt.l(b.outputs[0], o.inputs["Surface"])
    return m


def fruit_material():
    m, nt = new_material("M_guava_fruit")
    o = nt.n("ShaderNodeOutputMaterial")
    b = nt.n("ShaderNodeBsdfPrincipled", inputs={"Roughness": 0.36, "Subsurface Weight": 0.25, "Subsurface Radius": (0.006, 0.008, 0.003), "Coat Weight": 0.3, "Coat Roughness": 0.2})
    tc = nt.n("ShaderNodeTexCoord")
    n1 = nt.n("ShaderNodeTexNoise", inputs={"Scale": 60.0, "Detail": 6.0}); nt.l(tc.outputs["Object"], n1.inputs["Vector"])
    col = nt.mix(n1.outputs["Fac"], (0.07, 0.16, 0.03, 1), (0.13, 0.24, 0.05, 1))
    lent = nt.n("ShaderNodeTexVoronoi", inputs={"Scale": 700.0, "Randomness": 1.0}); nt.l(tc.outputs["Object"], lent.inputs["Vector"])
    dots = nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", lent.outputs["Distance"], 9.0, clamp=True))
    col = nt.mix(nt.math("MULTIPLY", dots, 0.5), col, (0.30, 0.36, 0.16, 1))          # lenticels
    nt.l(col, b.inputs["Base Color"])
    bump = nt.n("ShaderNodeBump", inputs={"Strength": 0.25, "Distance": 0.0002}); nt.l(dots, bump.inputs["Height"]); nt.l(bump.outputs["Normal"], b.inputs["Normal"])
    nt.l(b.outputs[0], o.inputs["Surface"])
    return m


def hdri_world(sc, hdr_path: Path, rot_deg: float, strength: float):
    wd = bpy.data.worlds.new("W_hdri"); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes.clear(); wn = NT(wd.node_tree)
    tc = wn.n("ShaderNodeTexCoord"); mp = wn.n("ShaderNodeMapping", inputs={"Rotation": (0, 0, math.radians(rot_deg))}); wn.l(tc.outputs["Generated"], mp.inputs["Vector"])
    env = wn.n("ShaderNodeTexEnvironment"); env.image = bpy.data.images.load(str(hdr_path), check_existing=True); wn.l(mp.outputs["Vector"], env.inputs["Vector"])
    bg = wn.n("ShaderNodeBackground", inputs={"Strength": strength}); wn.l(env.outputs["Color"], bg.inputs["Color"])
    wo = wn.n("ShaderNodeOutputWorld"); wn.l(bg.outputs[0], wo.inputs["Surface"])
    return wd


def twig_material():
    """Young guava twig: green-brown, finely flaking; scale-correct for a 2–5 mm stem."""
    m, nt = new_material("M_twig")
    o = nt.n("ShaderNodeOutputMaterial"); b = nt.n("ShaderNodeBsdfPrincipled", inputs={"Roughness": 0.6})
    tc = nt.n("ShaderNodeTexCoord"); mp = nt.n("ShaderNodeMapping", inputs={"Scale": (25.0, 400.0, 400.0)}); nt.l(tc.outputs["Object"], mp.inputs["Vector"])
    n1 = nt.n("ShaderNodeTexNoise", inputs={"Scale": 1.0, "Detail": 10.0, "Roughness": 0.7}); nt.l(mp.outputs["Vector"], n1.inputs["Vector"])
    nt.l(nt.mix(n1.outputs["Fac"], (0.055, 0.045, 0.03, 1), (0.17, 0.14, 0.10, 1)), b.inputs["Base Color"])
    bump = nt.n("ShaderNodeBump", inputs={"Strength": 0.4, "Distance": 0.0002}); nt.l(n1.outputs["Fac"], bump.inputs["Height"]); nt.l(bump.outputs["Normal"], b.inputs["Normal"])
    nt.l(b.outputs[0], o.inputs["Surface"])
    return m


def frame_from(d, up=(0, 0, 1)):
    """Rotation whose local +Y = d and local +Z = 'up' made orthogonal to d."""
    d = np.asarray(d, float); d /= np.linalg.norm(d)
    z = np.asarray(up, float) - (np.dot(up, d)) * d; z /= np.linalg.norm(z)
    x = np.cross(d, z)
    return mathutils.Matrix(np.stack([x, d, z], 1).tolist())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--render", default="")
    ap.add_argument("--res", default="1920x1080")
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--drop-phase", type=float, default=0.6)
    ap.add_argument("--fstop", type=float, default=11.0)
    ap.add_argument("--lens", type=float, default=60.0)
    ap.add_argument("--border", default="")
    ap.add_argument("--hdri", default="kloofendal_overcast_puresky_16k.hdr")
    ap.add_argument("--hdri-rot", type=float, default=0.0)
    ap.add_argument("--strength", type=float, default=1.0)
    args = ap.parse_args()
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global mathutils
    import mathutils
    w = world()
    rng = np.random.default_rng(w["seed"] + 202)
    sp = SPECIES["guava"]
    root = collection("Macro_ch02")
    protos = collection("_protos", root); protos.hide_render = True; protos.hide_viewport = True
    leaf_mat = hero_leaf_material(sp)
    wm = water_material()
    # --- twig: comes in from the left, hero leaf continues from its end toward the right
    tw = np.array([[0.0, 0.0, 0.0], [-0.06, 0.006, 0.018], [-0.13, 0.016, 0.036], [-0.21, 0.03, 0.05], [-0.32, 0.05, 0.062]])
    tt = np.linspace(0, 1, 80)
    twp = np.stack([np.interp(tt * (len(tw) - 1), np.arange(len(tw)), tw[:, k]) for k in range(3)], 1)
    acc = MeshAcc()
    from kw_veg import tube
    tube(twp, np.linspace(0.0021, 0.0042, len(twp)), 12, acc)
    tme = acc.build("twig"); tme.materials.append(twig_material())
    link_obj("twig", tme, root)
    # --- leaves: decussate pairs at three nodes + the hero leaf at the tip
    leaves = []
    nodes = [(0.30, 0.0), (0.55, math.pi / 2), (0.82, 0.0)]
    for ni, (t, roll) in enumerate(nodes):
        i = int(t * (len(twp) - 1)); pnode = twp[i]
        tdir = twp[i - 1] - twp[i]; tdir /= np.linalg.norm(tdir)                    # pointing toward the tip side
        for side in (-1, 1):
            ang = math.radians(rng.uniform(55, 72))
            perp = np.array([0.0, side * 1.0, 0.0]) if roll == 0.0 else np.array([0.0, 0.0, side * 1.0])
            d = math.cos(ang) * tdir + math.sin(ang) * perp + np.array([0, 0, -0.25])
            L = rng.uniform(0.085, 0.12); W = L * rng.uniform(0.42, 0.5)
            me = hero_leaf_mesh(41, 121, L, W, droop=rng.uniform(1.4, 2.6), phase=rng.uniform(0, 6), name=f"leaf_{ni}_{side}")
            me.materials.append(leaf_mat)
            ob = link_obj(me.name, me, root)
            ob.matrix_world = mathutils.Matrix.Translation(pnode) @ frame_from(d, (0, 0.3 * -side if roll else 0.0, 1)).to_4x4()
            sub = ob.modifiers.new("subdiv", "SUBSURF"); sub.levels = 0; sub.render_levels = 1
            leaves.append((ob, L, W))
    me = hero_leaf_mesh(121, 321, L_LEAF, W_LEAF, name="hero_leaf")              # ~0.1 mm micro-polygons after subdiv 2
    me.materials.append(leaf_mat)
    hero = link_obj("hero_leaf", me, root)
    hero.matrix_world = frame_from((1.0, -0.22, -0.12), (0.0, -0.75, 1.0)).to_4x4()   # lamina tilted toward the camera
    sub = hero.modifiers.new("subdiv", "SUBSURF"); sub.levels = 0; sub.render_levels = 2
    bpy.context.view_layer.update()
    tip = hero.matrix_world @ mathutils.Vector(leaf_surface(np.array([0.0]), np.array([1.0]))[0])
    # --- beads on the hero leaf and two neighbours
    for (ob, L, W), nb in [((hero, L_LEAF, W_LEAF), 55)] + [(lv, 14) for lv in leaves[:2]]:
        for i in range(nb):
            u, v = rng.uniform(-0.8, 0.8), rng.uniform(0.1, 0.92)
            p0 = leaf_surface(np.array([u]), np.array([v]), 0.0, L, W)[0]
            r = float(np.clip(rng.lognormal(math.log(0.0007), 0.55), 0.00015, 0.0024))
            bme = bead(r, rng.uniform(70, 95)); bme.materials.append(wm)
            bo = link_obj(f"bead_{ob.name}_{i:02d}", bme, root); bo.parent = ob; bo.location = tuple(p0 + np.array([0, 0, 0.00004]))
    # --- hero pendant drop
    dm = pendant_drop(phase=args.drop_phase); dm.materials.append(wm)
    drop = link_obj("hero_drop", dm, root); drop.location = tip + mathutils.Vector((0, 0, 0.0004))
    ds = drop.modifiers.new("subdiv", "SUBSURF"); ds.levels = 0; ds.render_levels = 2
    # --- two young guavas hanging from the middle node's axil
    fm = fruit_material()
    i = int(0.55 * (len(twp) - 1)); pn = twp[i]
    for k, (dx, dy, r) in enumerate([(-0.008, -0.012, 0.0175), (0.016, 0.014, 0.015)]):
        f = guava_fruit(f"guava_fruit_{k}", r, rng, root, fm)
        f.location = (pn[0] + dx, pn[1] + dy, pn[2] - 0.028 - r)
        f.rotation_euler = (rng.normal(0, 0.15), rng.normal(0, 0.15), rng.uniform(0, 6.28))
        ped = MeshAcc(); tube(np.array([pn, [pn[0] + dx * 0.6, pn[1] + dy * 0.6, pn[2] - 0.015], [pn[0] + dx, pn[1] + dy, pn[2] - 0.026]]), np.array([0.0013, 0.0012, 0.0011]), 8, ped)
        pm = ped.build(f"peduncle_{k}"); pm.materials.append(bpy.data.materials["M_twig"]); link_obj(pm.name, pm, root)
    # --- background orchard: real guava trees (full LOD) 1–15 m behind; ground 1.55 m below the branch
    tcols = build_species_prototypes("guava", rng, protos, 3, 1, lods=("full", "mid"))
    spots = [(-1.6, 3.2), (1.8, 4.0), (-3.6, 5.5), (3.4, 6.5), (0.2, 7.5)] + [(x + rng.normal(0, 0.3), y) for y in (11.0, 16.0) for x in np.arange(-10, 11, 5.0)]
    for k, (x, y) in enumerate(spots):
        lod = "full" if k < 5 else "mid"                      # near trees resolve leaves; far rows don't need to
        src = list(tcols[lod].objects)[k % 4]
        inst = bpy.data.objects.new(f"bg_tree_{k}", src.data)
        for md in src.modifiers:
            mm = inst.modifiers.new(md.name, md.type); mm.node_group = md.node_group
        root.objects.link(inst)
        inst.location = (x, y, -1.55); inst.rotation_euler = (0, 0, rng.uniform(0, 6.28)); inst.scale = [rng.uniform(0.9, 1.15)] * 3
    gme = bpy.data.meshes.new("ground"); gme.from_pydata([(-40, -5, 0), (40, -5, 0), (40, 60, 0), (-40, 60, 0)], [], [(0, 1, 2, 3)])
    uvl = gme.uv_layers.new()
    for dlp, (x, y) in zip(uvl.data, [(-40, -5), (40, -5), (40, 60), (-40, 60)]):
        dlp.uv = (x / 2.2, y / 2.2)
    from kw_blend import pbr_sample, tex_coord_scaled
    gm, gnt = new_material("M_ground_macro"); go = gnt.n("ShaderNodeOutputMaterial"); gb = gnt.n("ShaderNodeBsdfPrincipled"); gnt.l(gb.outputs[0], go.inputs["Surface"])
    gt = pbr_sample(gnt, "farm_soil", tex_coord_scaled(gnt, 1 / 2.2)); gnt.l(gnt.mix(1.0, gt["diff"], (0.55, 0.5, 0.45, 1), blend="MULTIPLY"), gb.inputs["Base Color"]); gnt.l(gt["rough"], gb.inputs["Roughness"])
    gme.materials.append(gm); gro = link_obj("ground", gme, root); gro.location = (0, 0, -1.55)
    # orchard floor: scanned grass / Bermuda grass / weeds / periwinkle (CC0), clumped by noise, 1–16 m behind
    from kw_scans import append_model, scatter_scans
    from kw_terrain import fbm as _fbm
    scans = collection("_scans", protos)
    gx, gy = np.meshgrid(np.arange(-9, 9, 0.22), np.arange(0.8, 18, 0.22))
    gx = gx.ravel() + rng.uniform(-0.1, 0.1, gx.size); gy = gy.ravel() + rng.uniform(-0.1, 0.1, gy.size)
    clump = _fbm(gx / 1.8, gy / 1.8, w["seed"] + 77, 4)
    for aid, prob, scl in (("grass_medium_01", 0.30, (0.8, 1.3)), ("grass_medium_02", 0.30, (0.8, 1.3)), ("grass_bermuda_01", 0.55, (0.9, 1.4)),
                           ("weed_plant_02", 0.03, (0.7, 1.1)), ("periwinkle_plant", 0.02, (0.8, 1.1))):
        try:
            pc_ = append_model(aid, scans)
        except Exception as exc:  # missing download -> skip, logged
            print(f"SCAN_SKIP {aid}: {exc}")
            continue
        pick = rng.uniform(size=gx.size) < prob * np.clip(0.35 + 1.4 * clump, 0.05, 1.0)
        scatter_scans(f"floor_{aid}", pc_, np.stack([gx[pick], gy[pick], np.full(pick.sum(), -1.55)], 1), rng, root, scl)
        print(f"SCAN {aid}: {int(pick.sum())} instances")
    # --- photographed sky + light (Poly Haven CC0 HDRI)
    sc = bpy.context.scene
    from kw_blend import ASSETS
    hdri_world(sc, ASSETS / "polyhaven_hdri" / args.hdri, args.hdri_rot, args.strength)
    # --- camera: natural 60 mm at ~33 cm; drop on the right third, branch/fruit/orchard readable
    cam = bpy.data.objects.new("CAM_macro", bpy.data.cameras.new("CAM_macro")); root.objects.link(cam); sc.camera = cam
    cam.data.lens = args.lens; cam.data.sensor_width = 36.0; cam.data.clip_start = 0.01
    aim = mathutils.Vector((tip.x - 0.048, tip.y, tip.z + 0.004))
    cam.location = aim + mathutils.Vector((0.02, -0.235, 0.012))                       # near level: canopy, not soil, behind
    cam.rotation_euler = (aim - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.dof.use_dof = True; cam.data.dof.focus_object = drop; cam.data.dof.aperture_fstop = args.fstop; cam.data.dof.aperture_blades = 7
    sc.render.engine = "CYCLES"; sc.cycles.device = "GPU"; sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    sc.view_settings.exposure = 0.5
    sc.cycles.texture_limit_render = "8192"   # 16k sky is defocused here; full-float 16k = ~2 GB VRAM
    sc.cycles.samples = args.samples; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = 0.01
    sc.cycles.use_denoising = True; sc.cycles.max_bounces = 16; sc.cycles.transmission_bounces = 16; sc.cycles.glossy_bounces = 8
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.out).resolve()), compress=True)
    print(f"MACRO built in {time.time() - t0:.1f}s; tip {tuple(round(c, 4) for c in tip)}")
    if args.render:
        prefs = bpy.context.preferences.addons["cycles"].preferences; prefs.compute_device_type = "CUDA"; prefs.refresh_devices()
        for dv in prefs.devices:
            dv.use = dv.type == "CUDA"
        wpx, hpx = map(int, args.res.split("x")); sc.render.resolution_x, sc.render.resolution_y = wpx, hpx
        sc.render.filepath = str(Path(args.render).resolve())
        if args.border:
            bx = [float(c) for c in args.border.split(",")]
            sc.render.use_border, sc.render.use_crop_to_border = True, True
            sc.render.border_min_x, sc.render.border_min_y, sc.render.border_max_x, sc.render.border_max_y = bx
        t1 = time.time(); bpy.ops.render.render(write_still=True)
        print(f"MACRO_RENDER {time.time() - t1:.1f}s {args.res} spp {args.samples}")


if __name__ == "__main__":
    main()
