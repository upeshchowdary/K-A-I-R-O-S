"""Add G0 clay blocking proxies to a built world .blend (world.json v0.3): outcropB at 0.2 m, shed with west
door, east loading opening, eave gap, bench, jar, packs and receipt; tomato stakes and plants round Pose R and
F-B3; the F-B3 puddle and the drop; the ch06 gate post; road crates; palmyras. Proxies are replaced by real
assets at G1 (plan §6); they exist so the animatic tests framing, occlusion and pacing honestly.

Usage: "$PY" -I build_blocking.py --blend world_veg.blend --out world_blocking.blend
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
import bpy  # noqa: E402  (bpy before bmesh)
import bmesh  # noqa: E402
import numpy as np  # noqa: E402
from kw_blend import collection, grid_mesh, instancer, link_obj, points_object  # noqa: E402
from kw_terrain import height, outcrop_surface, world  # noqa: E402

CLAY = {"rock": (0.46, 0.44, 0.42), "timber": (0.42, 0.30, 0.20), "tin": (0.62, 0.63, 0.64), "concrete": (0.55, 0.54, 0.52),
        "stake": (0.52, 0.42, 0.28), "plant": (0.25, 0.42, 0.18), "water": (0.30, 0.42, 0.52), "crate": (0.70, 0.35, 0.18),
        "palm": (0.30, 0.36, 0.20), "jar": (0.85, 0.85, 0.82), "paper": (0.90, 0.88, 0.80)}


def mat(name: str) -> bpy.types.Material:
    m = bpy.data.materials.get(f"CLAY_{name}") or bpy.data.materials.new(f"CLAY_{name}")
    m.diffuse_color = (*CLAY[name], 1.0)
    return m


def gz(x: float, y: float) -> float:
    return float(height(np.array([x]), np.array([y]))[0])


def box(name, center, size, rot_z, m, col):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link_obj(name, me, col)
    ob.location, ob.scale, ob.rotation_euler = center, size, (0, 0, rot_z)
    me.materials.append(mat(m))
    return ob


def cyl(name, center, r, h, m, col, segs=12):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=h)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link_obj(name, me, col); ob.location = center
    me.materials.append(mat(m))
    return ob


def sphere(name, center, r, scale, m, col):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link_obj(name, me, col); ob.location, ob.scale = center, scale
    me.materials.append(mat(m))
    return ob


def u(b):
    r = math.radians(b)
    return np.array([math.sin(r), math.cos(r)])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--blend", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    t0 = time.time()
    bpy.ops.wm.open_mainfile(filepath=args.blend)
    w = world(); L = w["landmarks"]; P = w["poses"]
    root = bpy.data.collections["KAIROS_world"]
    col = collection("Blocking_G0", root)
    protos = collection("_blocking_protos", bpy.data.collections["_prototypes"])
    n = {}

    # outcropB at 0.2 m (the 1 m preview terrain under-samples a 5 m rock)
    o = L["outcropB"]; cx, cy = o["center"]; rb = o["baseRadiusM"] * 1.15
    xs = np.arange(cx - rb, cx + rb + 0.1, 0.2); ys = np.arange(cy - rb, cy + rb + 0.1, 0.2)
    X, Y = np.meshgrid(xs, ys)
    Z = outcrop_surface(X, Y)
    inside = np.isfinite(Z)
    Z = np.where(inside, Z, height(X, Y) - 0.3)
    keep = inside[:-1, :-1] | inside[1:, 1:] | inside[:-1, 1:] | inside[1:, :-1]
    me = grid_mesh("outcropB_proxy", xs, ys, Z, keep)
    link_obj("outcropB_proxy", me, col); me.materials.append(mat("rock"))
    n["outcrop_faces"] = len(me.polygons)

    # shed: 4 walls with a west door and an east loading opening, roof with an east eave gap, slab, bench, jar
    sh = L["shed"]; scx, scy = sh["center"]; sx, sy, sz = sh["size"]
    floor = gz(scx, scy); t = 0.08
    box("shed_slab", (scx, scy, floor + 0.05), (sx, sy, 0.1), 0, "concrete", col)
    box("shed_wall_N", (scx, scy + sy / 2, floor + sz / 2), (sx, t, sz), 0, "tin", col)
    box("shed_wall_S", (scx, scy - sy / 2, floor + sz / 2), (sx, t, sz), 0, "tin", col)
    for o_ in sh["openings"]:
        xw = scx - sx / 2 if o_["wall"] == "west" else scx + sx / 2
        oc, ow, oh = scy + o_["offsetM"], o_["widthM"], o_["heightM"]
        lo, hi = scy - sy / 2, scy + sy / 2
        for nm, a, b in (("a", lo, oc - ow / 2), ("b", oc + ow / 2, hi)):
            box(f"shed_wall_{o_['wall']}_{nm}", (xw, (a + b) / 2, floor + sz / 2), (t, b - a, sz), 0, "tin", col)
        box(f"shed_wall_{o_['wall']}_lintel", (xw, oc, floor + (oh + sz) / 2), (t, ow, sz - oh), 0, "tin", col)
        for s_ in (-1, 1):                                         # timber door posts (the 07A/07B occluder)
            box(f"shed_post_{o_['wall']}_{s_}", (xw + (0.06 if o_["wall"] == "west" else -0.06), oc + s_ * (ow / 2 + 0.05), floor + oh / 2), (0.1, 0.1, oh), 0, "timber", col)
    gap = 0.18 if "east" in sh["eaveGaps"] else 0.0               # sun slits enter between wall top and roof
    box("shed_roof", (scx - 0.2, scy, floor + sz + gap + 0.03), (sx + 0.6, sy + 0.6, 0.04), math.radians(-4), "tin", col)
    be = sh["bench"]
    bx = scx + sx / 2 - t - be["depthM"] / 2; by = scy + be["offsetM"]
    box("shed_bench", (bx, by, floor + be["heightM"] - 0.03), (be["depthM"], be["lengthM"], 0.06), 0, "timber", col)
    for dy in (-be["lengthM"] / 2 + 0.1, be["lengthM"] / 2 - 0.1):
        box(f"shed_bench_leg_{dy:+.1f}", (bx, by + dy, floor + (be["heightM"] - 0.06) / 2), (be["depthM"] - 0.1, 0.06, be["heightM"] - 0.06), 0, "timber", col)
    top = floor + be["heightM"]
    cyl("shed_jar", (bx, by, top + 0.08), 0.06, 0.16, "jar", col, 24)
    box("shed_pack_a", (bx, by - 0.45, top + 0.06), (0.14, 0.09, 0.12), 0.2, "paper", col)
    box("shed_pack_b", (bx, by - 0.62, top + 0.06), (0.14, 0.09, 0.12), -0.15, "paper", col)
    box("shed_receipt", (bx - 0.12, by - 0.85, top + 0.002), (0.08, 0.18, 0.002), 0.1, "paper", col)
    box("shed_slippers", (scx - sx / 2 - 0.35, scy - 0.15, gz(scx - sx / 2 - 0.35, scy) + 0.015), (0.26, 0.2, 0.03), 0.3, "crate", col)

    # tomato stakes + young plants round Pose R and the F-B3 head (rows run 135/315 deg, 1.2 m apart, 0.6 m in row)
    pb = L["plotB"]["bounds"]
    fb = np.asarray(L["furrowHero"]["path"], float)
    pr = fb[0] + P["R"]["arcFromHeadM"] * (fb[1] - fb[0]) / np.linalg.norm(fb[1] - fb[0])
    along, across = u(135), u(225)
    pts = []
    for i in range(-10, 11):
        for j in range(-20, 21):
            q = pr + across * (i * 1.2 + 0.35) + along * (j * 0.6)
            if pb[0][0] + 0.3 <= q[0] <= pb[1][0] - 0.3 and pb[0][1] + 0.3 <= q[1] <= pb[1][1] - 0.3 and np.linalg.norm(q - pr) < 13:
                pts.append(q)
    pts = np.array(pts)
    Zs = height(pts[:, 0], pts[:, 1])
    stake_proto = cyl("proto_stake", (0, 0, 0.55), 0.012, 1.2, "stake", protos, 6)
    plant_proto = sphere("proto_plant_young", (0, 0, 0.22), 0.16, (1, 1, 1.3), "plant", protos)
    for nm, proto, dz in (("stakes", stake_proto, -0.05), ("plants", plant_proto, 0.0)):
        pc = collection(f"_blk_{nm}", protos)
        if proto.name not in pc.objects:
            pc.objects.link(proto)
        P3 = np.c_[pts[:, :2] + (0 if nm == "stakes" else 0.08) * u(45), Zs + dz]
        ob = points_object(f"blk_{nm}", P3, np.zeros(len(P3), int), np.zeros((len(P3), 3)), np.ones((len(P3), 3)), col)
        instancer(f"GN_blk_{nm}", ob, pc)
    n["stakes"] = int(len(pts))

    # F-B3 puddle and the drop
    hx, hy = fb[0]
    cyl("FB3_puddle", (hx, hy, gz(hx, hy) + 0.003), 0.22, 0.006, "water", col, 32)
    sphere("ch02_drop", (hx, hy, gz(hx, hy) + L["heroTree"]["lowBranchTipAGL"] - 0.004), 0.0018, (1, 1, 1.15), "water", col)

    # ch06 gate post: wipes the frame at the end of the pan toward the shed (06D)
    fork = np.array(L["channelBranch"]["path"][0], float)
    gp = fork + np.array([0.0, 2.2]) + 0.55 * u(148)
    box("gate_post", (gp[0], gp[1], gz(*gp) + 0.8), (0.12, 0.12, 1.6), math.radians(12), "timber", col)

    # road crates (ch09): stacks on the south shoulder
    rd = np.asarray(L["road"]["path"], float); rdir = (rd[1] - rd[0]) / np.linalg.norm(rd[1] - rd[0])
    side = np.array([rdir[1], -rdir[0]])
    for k_ in range(6):
        q = rd[0] + rdir * (3.5 + 1.1 * k_) + side * (L["road"]["width"] / 2 + 0.7)
        for lvl in range(1 + (k_ % 3)):
            box(f"crate_{k_}_{lvl}", (q[0], q[1], gz(*q) + 0.15 + 0.3 * lvl), (0.55, 0.38, 0.3), math.atan2(rdir[1], rdir[0]), "crate", col)

    # palmyras: trunk + flattened crown
    rng = np.random.default_rng(w["seed"] + 900)
    hmin, hmax = L["palmyras"]["heightM"]
    for i, (x, y) in enumerate(L["palmyras"]["positions"]):
        h = float(rng.uniform(hmin, hmax)); z0 = gz(x, y)
        cyl(f"palmyra_{i:02d}_trunk", (x, y, z0 + h / 2), 0.3, h, "palm", col, 8)
        sphere(f"palmyra_{i:02d}_crown", (x, y, z0 + h + 0.8), 2.8, (1, 1, 0.55), "palm", col)
    n["palmyras"] = len(L["palmyras"]["positions"])

    bpy.context.scene["kairos_blocking"] = json.dumps({"world": w["version"], **n})
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.out).resolve()), compress=True)
    print("BLOCKING", json.dumps(n), f"{time.time() - t0:.1f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
