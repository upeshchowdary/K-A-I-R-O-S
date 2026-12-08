"""Add vegetation to a built world .blend: orchard rows (world.json), field-bund trees, hillside scrub.

Usage: python -I build_vegetation.py --blend world.blend --out world_veg.blend [--focus x,y;x,y] [--density 1.0]
LOD by distance to --focus points (shot cameras): <60 m full leaves, <350 m mid, else lite. Leaves are
realized per prototype so the scene uses single-level instancing (fast BVH, fits 8 GB VRAM). Deterministic from world.json seed.
"""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "lib"))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402
from kw_blend import collection, instancer, points_object  # noqa: E402
from kw_terrain import SQ2, dist_to_polyline, fbm, field_cells, height, world  # noqa: E402
from kw_veg import build_species_prototypes, leaf_instancer_group  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--blend", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--focus", default="420,520;46,26;0,0")
    ap.add_argument("--lod-radius", type=float, default=420.0)
    ap.add_argument("--density", type=float, default=1.0)
    args = ap.parse_args()
    t0 = time.time()
    bpy.ops.wm.open_mainfile(filepath=args.blend)
    w = world(); L = w["landmarks"]
    rng = np.random.default_rng(w["seed"] + 500)
    root = bpy.data.collections["KAIROS_world"]
    protos = bpy.data.collections["_prototypes"]
    veg = collection("Vegetation", root)
    pc = {sp: build_species_prototypes(sp, rng, protos, nm, ny) for sp, nm, ny in (("guava", 3, 2), ("mango", 3, 2), ("scrub", 5, 0))}
    foc = np.array([[float(c) for c in f.split(",")] for f in args.focus.split(";")])

    def lod_scatter(tag, P, n_proto, proto_sel, sp, scale_rng, proto_idx=None):
        """Split points by camera-focus distance: <60 m full, <350 m mid, else lite (same tree index per LOD)."""
        if len(P) == 0:
            return
        d = np.min(np.hypot(P[:, None, 0] - foc[None, :, 0], P[:, None, 1] - foc[None, :, 1]), axis=1)
        idx = proto_idx if proto_idx is not None else rng.integers(0, n_proto, len(P))
        rot = np.stack([rng.normal(0, 0.035, len(P)), rng.normal(0, 0.035, len(P)), rng.uniform(0, 2 * np.pi, len(P))], 1)
        s_ = rng.uniform(*scale_rng, len(P)); scl = np.stack([s_, s_, s_ * rng.uniform(0.92, 1.08, len(P))], 1)
        for lod, m in (("full", d < 60), ("mid", (d >= 60) & (d < 350)), ("lite", d >= 350)):
            if m.any():
                ob = points_object(f"{tag}_{lod}", P[m], idx[m], rot[m], scl[m], veg)
                instancer(f"GN_{tag}_{lod}", ob, pc[sp][lod])
                counts[f"{tag}_{lod}"] = int(m.sum())

    counts = {}
    # --- orchard rows (missing trees ~3%, sub-block age, jitter)
    for blk in L["orchard"]["blocks"]:
        sp = "mango" if "Mangifera" in blk["species"] else "guava"
        (x0, y0), (x1, y1) = blk["bounds"]
        sx, sy = blk["spacing"]
        xs = np.arange(x0 + sx / 2, x1, sx); ys = np.arange(y0 + sy / 2, y1, sy)
        X, Y = np.meshgrid(xs, ys); X = X.ravel() + rng.normal(0, 0.25, X.size); Y = Y.ravel() + rng.normal(0, 0.25, Y.size)
        keep = rng.uniform(size=X.size) > 0.03
        for ex in blk.get("exclusions", []):                                # outcrop footprint, hero-tree clearance
            o = L[ex["ref"]]; c = o.get("center", o.get("base"))
            keep &= np.hypot(X - c[0], Y - c[1]) > o.get("baseRadiusM", 0.0) + ex["marginM"]
        X, Y = X[keep], Y[keep]
        young = (fbm(X / 40, Y / 40, w["seed"] + 60, 2) > 0.12)            # a replanted sub-block of young trees
        Z = height(X, Y)
        proto = np.where(young, rng.integers(3, 5, X.size), rng.integers(0, 3, X.size))
        lod_scatter(f"orchard_{sp}", np.stack([X, Y, Z - 0.05], 1), 5, None, sp, (0.88, 1.12), proto)
    # --- candidate grid for natural vegetation
    g = np.arange(-1000, 1000, 4.5)
    X, Y = np.meshgrid(g, g); X = X.ravel() + rng.uniform(-2.2, 2.2, X.size); Y = Y.ravel() + rng.uniform(-2.2, 2.2, Y.size)
    Z = height(X, Y)
    gx = (height(X + 2, Y) - height(X - 2, Y)) / 4; gy = (height(X, Y + 2) - height(X, Y - 2)) / 4
    slope = 1 - 1 / np.sqrt(1 + gx * gx + gy * gy)
    u = (X + Y) * SQ2; v = (X - Y) * SQ2
    fp = L["farmPatch"]["bounds"]
    in_farm = (X > fp[0][0] - 6) & (X < fp[1][0] + 6) & (Y > fp[0][1] - 6) & (Y < fp[1][1] + 6)
    d_rd, _ = dist_to_polyline(X, Y, L["road"]["path"])
    r = L["reservoir"]; e = ((X - r["center"][0]) / (r["size"][0] / 2)) ** 2 + ((Y - r["center"][1]) / (r["size"][1] / 2)) ** 2
    clear = ~in_farm & (d_rd > 4) & (e > 1.3) & (Z > r["waterZ"] + 0.5)
    # hillside scrub: clumped (noise), thins on steep rock, denser in gullies
    clump = fbm(X / 70, Y / 70, w["seed"] + 61, 4)
    p_hill = np.clip(0.55 + 1.6 * clump, 0, 1) * (slope < 0.45) * (1 - np.clip((slope - 0.25) * 3, 0, 1) * 0.8) * (u > 120)
    # valley floor: trees along real bunds (field_cells edges) + occasional field trees
    fc = field_cells(X, Y)
    floor = (u <= 140) & (slope < 0.08)
    # trees line the bunds; interiors stay open; village/tank-bund clumps where the clump noise peaks
    p_floor = floor * np.where(fc["edge_m"] < 2.2, 0.6, 0.004) * np.where(fc["type"] == 4, 0.0, 1.0)
    p_floor = np.maximum(p_floor, floor * 0.55 * (clump > 0.42))
    p = (p_hill * 0.35 + p_floor) * args.density
    pick = clear & (rng.uniform(size=X.size) < p)
    P = np.stack([X[pick], Y[pick], Z[pick] - 0.08], 1)
    on_floor = ((P[:, 0] + P[:, 1]) * SQ2) <= 140
    lod_scatter("scrub_hill", P[~on_floor], 5, None, "scrub", (0.7, 1.4))
    lod_scatter("scrub_floor", P[on_floor], 5, None, "scrub", (1.6, 2.6))
    # groves: grove-type field cells planted as mango/guava orchards (8 m / 5 m grids), lite LOD beyond focus
    gg = np.arange(-1000, 1000, 8.0)
    GX, GY = np.meshgrid(gg, gg); GX = GX.ravel() + rng.normal(0, 0.4, GX.size); GY = GY.ravel() + rng.normal(0, 0.4, GY.size)
    gfc = field_cells(GX, GY)
    GZ = height(GX, GY)
    gslope = np.abs(height(GX + 2, GY) - height(GX - 2, GY)) / 4
    gu = (GX + GY) * SQ2
    g_in_farm = (GX > fp[0][0] - 6) & (GX < fp[1][0] + 6) & (GY > fp[0][1] - 6) & (GY < fp[1][1] + 6)
    gpick = (gfc["type"] == 4) & (gfc["edge_m"] > 3) & (gu <= 140) & (gslope < 0.08) & ~g_in_farm & (rng.uniform(size=GX.size) > 0.05)
    GP = np.stack([GX[gpick], GY[gpick], GZ[gpick] - 0.05], 1)
    lod_scatter("groves", GP, 3, None, "mango", (0.85, 1.1), rng.integers(0, 3, len(GP)))
    # --- heroTree: one old guava (own rng so the scatter above is unchanged by it)
    ht = L["heroTree"]
    hrng = np.random.default_rng(w["seed"] + 700)
    hcol = build_species_prototypes("guava_old", hrng, protos, 1, 0, lods=("full",))["full"]
    hz = float(height(np.array([ht["base"][0]]), np.array([ht["base"][1]]))[0])
    hob = points_object("hero_guava", np.array([[ht["base"][0], ht["base"][1], hz - 0.05]]), np.zeros(1, int),
                        np.array([[0.0, 0.0, 2.2]]), np.ones((1, 3)), veg)
    instancer("GN_hero_guava", hob, hcol)
    tree = hcol.objects[0]
    bb = np.array([tree.matrix_world @ Vector(c) for c in tree.bound_box])
    counts["hero_guava_bbox_m"] = [round(float(v), 2) for v in np.ptp(bb, axis=0)]
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.out).resolve()), compress=True)
    print("VEG", counts, f"{time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
