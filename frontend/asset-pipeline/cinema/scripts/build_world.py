"""Build the canonical KAIROS valley .blend: terrain LODs + land-use attributes, terrain/water/rock materials,
granite tors, physical sky + sun, cloud/rain/haze volumes. Deterministic from world.json (seed, version).

Usage (bpy 5.2.5 LTS python):
  python -I build_world.py --out artifacts/frontend/cinema/scenes/world.blend [--phase P1_overcast_rain] [--lod preview|final]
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

import bpy  # noqa: E402  (must precede bmesh in the bpy module)
import bmesh  # noqa: E402
import numpy as np  # noqa: E402
from kw_blend import NT, collection, grid_mesh, image, instancer, link_obj, new_material, pbr_sample, ph_maps, point_attr, points_object, tex_coord_scaled  # noqa: E402
from kw_terrain import SQ2, channel_depth, dist_to_polyline, fbm, field_cells, height, smoothstep, world  # noqa: E402

LOG: list[str] = []


def log(msg: str) -> None:
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    LOG.append(line)
    print(line, flush=True)


# ----------------------------------------------------------------- land-use attributes (numpy, per vertex)
SEASON = "onset"   # set from world.json fieldSeason[phase] in main()


def landuse(X: np.ndarray, Y: np.ndarray, Z: np.ndarray, step: float) -> dict[str, np.ndarray]:
    w = world()
    seed = w["seed"]
    L = w["landmarks"]
    gy, gx = np.gradient(Z, step)
    slope = 1 - 1 / np.sqrt(1 + gx * gx + gy * gy)                       # 0 flat .. 1 vertical
    u = (X + Y) * SQ2
    v = (X - Y) * SQ2
    # context farms (shared with vegetation scatter)
    fc = field_cells(X, Y, SEASON)
    h, h2, edge_m = fc["type"] / 10.0, fc["rand"], fc["edge_m"]
    bund = 1 - smoothstep(0.35, 1.1, edge_m)
    fp = L["farmPatch"]["bounds"]
    in_farm = (X > fp[0][0] - 8) & (X < fp[1][0] + 8) & (Y > fp[0][1] - 8) & (Y < fp[1][1] + 8)
    r = L["reservoir"]
    e = ((X - r["center"][0]) / (r["size"][0] / 2)) ** 2 + ((Y - r["center"][1]) / (r["size"][1] / 2)) ** 2
    cultivable = (slope < 0.1) & (Z < 175) & (np.abs(v) < 820) & (e > 1.5)
    fieldmask = np.where(cultivable & ~in_farm, smoothstep(0.1, 0.06, slope), 0.0)
    lu_type = h                                    # FIELD_TYPES index / 10
    # our farm
    def inside(bx):
        return ((X >= bx[0][0]) & (X <= bx[1][0]) & (Y >= bx[0][1]) & (Y <= bx[1][1])).astype(float)
    farmplot = np.maximum(inside(L["plotA"]["bounds"]), inside(L["plotB"]["bounds"]))
    orchard = inside(L["orchard"]["bounds"])
    d_rd, _ = dist_to_polyline(X, Y, L["road"]["path"])
    road = 1 - smoothstep(L["road"]["width"] * 0.5 - 0.2, L["road"]["width"] * 0.5 + 0.6, d_rd)
    shoulder = (1 - smoothstep(L["road"]["width"] * 0.5, L["road"]["width"] * 0.5 + 3.5, d_rd)) * (1 - road)
    d_ch = np.minimum(dist_to_polyline(X, Y, L["channelMain"]["path"])[0], dist_to_polyline(X, Y, L["channelBranch"]["path"])[0])
    channel = 1 - smoothstep(0.3, 0.9, d_ch)
    wet = np.clip(channel + (1 - smoothstep(0.85, 1.25, e)) + 0.5 * (1 - smoothstep(2.0, 6.0, d_ch)), 0, 1)
    rock = smoothstep(0.22, 0.45, slope) * smoothstep(150, 230, Z)
    return {"slope": slope, "fieldmask": fieldmask, "lu_type": lu_type, "lu_rand": h2, "bund": bund * (fieldmask > 0),
            "farmplot": farmplot, "orchard": orchard, "road": road, "shoulder": shoulder, "channel": channel, "wet": wet, "rock": rock,
            "macro": 0.5 + 0.5 * fbm(X / 260, Y / 260, seed + 22, 4)}


def build_terrain(col, lod: str) -> list[bpy.types.Object]:
    w = world()
    far_step = 4.0 if lod == "final" else 8.0
    rects = [  # name, x0, x1, y0, y1, step   (aligned to far grid)
        ("terrain_farm", -304, 304, -256, 256, 0.5 if lod == "final" else 1.0),
        ("terrain_opening", 176, 504, 256, 600, 1.0 if lod == "final" else 2.0),
    ]
    objs = []
    o_step = 60.0 if lod == "final" else 120.0
    xs = np.arange(-9000, 9000 + o_step, o_step)
    X, Y = np.meshgrid(xs, xs)
    Z = height(X, Y)
    inner = (np.abs(X) < 1000 - o_step) & (np.abs(Y) < 1000 - o_step)
    Z = np.where((np.abs(X) <= 1000 + o_step) & (np.abs(Y) <= 1000 + o_step), Z - 3.0, Z)   # tuck under the finer tile
    cxo, cyo = (X[:-1, :-1] + X[1:, 1:]) / 2, (Y[:-1, :-1] + Y[1:, 1:]) / 2
    me = grid_mesh("terrain_outer", xs, xs, Z, ~((np.abs(cxo) < 1000 - o_step) & (np.abs(cyo) < 1000 - o_step)))
    for k, v in landuse(X, Y, Z, o_step).items():
        point_attr(me, k, v.ravel())
    objs.append(link_obj("terrain_outer", me, col))
    log(f"terrain_outer {len(me.vertices)} verts step {o_step} m (hole {inner.sum()} pts)")
    xs = np.arange(-1000, 1000 + far_step, far_step)
    ys = np.arange(-1000, 1000 + far_step, far_step)
    X, Y = np.meshgrid(xs, ys)
    Z = height(X, Y)
    cx, cy = (X[:-1, :-1] + X[1:, 1:]) / 2, (Y[:-1, :-1] + Y[1:, 1:]) / 2
    keep = np.ones(cx.shape, bool)
    for _, x0, x1, y0, y1, _s in rects:
        keep &= ~((cx > x0) & (cx < x1) & (cy > y0) & (cy < y1))
    me = grid_mesh("terrain_far", xs, ys, Z, keep)
    for k, v in landuse(X, Y, Z, far_step).items():
        point_attr(me, k, v.ravel())
    objs.append(link_obj("terrain_far", me, col))
    log(f"terrain_far {len(me.vertices)} verts")
    for name, x0, x1, y0, y1, st in rects:
        xs = np.arange(x0, x1 + st / 2, st)
        ys = np.arange(y0, y1 + st / 2, st)
        X, Y = np.meshgrid(xs, ys)
        Z = height(X, Y)
        if name == "terrain_farm":
            Z = Z - channel_depth(X, Y)
        attrs = landuse(X, Y, Z, st)
        # skirt: a 1.5 m downward lip on the border hides T-junction cracks against the coarser far mesh
        xs_p = np.concatenate([[xs[0]], xs, [xs[-1]]])
        ys_p = np.concatenate([[ys[0]], ys, [ys[-1]]])
        Zp = np.pad(Z, 1, mode="edge")
        Zp[0, :] -= 1.5; Zp[-1, :] -= 1.5; Zp[:, 0] -= 1.5; Zp[:, -1] -= 1.5
        me = grid_mesh(name, xs_p, ys_p, Zp)
        for k, v in attrs.items():
            point_attr(me, k, np.pad(v, 1, mode="edge").ravel())
        objs.append(link_obj(name, me, col))
        log(f"{name} {len(me.vertices)} verts step {st} m")
    return objs


# ----------------------------------------------------------------- materials
def terrain_material():
    m, nt = new_material("M_terrain")
    out = nt.n("ShaderNodeOutputMaterial")
    bsdf = nt.n("ShaderNodeBsdfPrincipled")
    nt.l(bsdf.outputs[0], out.inputs["Surface"])
    # texture sets (world UV in metres; Poly Haven sets ~2 m real-world tile unless noted)
    uv2 = tex_coord_scaled(nt, 1 / 2.2)
    uv3 = tex_coord_scaled(nt, 1 / 3.1, rot_deg=37)
    uvr = tex_coord_scaled(nt, 1 / 6.0, rot_deg=11)
    grass = pbr_sample(nt, "sparse_grass", uv2)
    later = pbr_sample(nt, "red_laterite_soil_stones", uv3)
    soil = pbr_sample(nt, "farm_soil", uv2)
    mud = pbr_sample(nt, "brown_mud_02", uv2)
    rock = pbr_sample(nt, "rock_boulder_dry", uvr)
    gravel = pbr_sample(nt, "gravel_road", uv2)
    A = {k: nt.attr(k).outputs["Fac"] for k in ("slope", "fieldmask", "lu_type", "lu_rand", "bund", "farmplot", "orchard", "road", "shoulder", "channel", "wet", "rock", "macro")}
    # macro colour variation breaks tiling at aerial distances (30–250 m)
    tc = nt.n("ShaderNodeTexCoord")
    mac = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.004, "Detail": 6.0, "Roughness": 0.6})
    nt.l(tc.outputs["Object"], mac.inputs["Vector"])
    mic = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.06, "Detail": 4.0})
    nt.l(tc.outputs["Object"], mic.inputs["Vector"])
    patch = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.18, "Detail": 5.0, "Roughness": 0.6}); nt.l(tc.outputs["Object"], patch.inputs["Vector"])
    pv = nt.n("ShaderNodeMapRange", inputs={1: 0.35, 2: 0.65, 3: 0.78, 4: 1.18}); nt.l(patch.outputs["Fac"], pv.inputs[0])
    # natural ground: lush post-monsoon grass, darker; bare laterite only in small eroded patches
    bare = nt.math("MULTIPLY", nt.math("SUBTRACT", mac.outputs["Fac"], 0.58), 5.0, clamp=True)
    g_lum = nt.n("ShaderNodeRGBToBW"); nt.l(grass["diff"], g_lum.inputs[0])
    g_ramp = nt.n("ShaderNodeMapRange", inputs={1: 0.05, 2: 0.45, 3: 0.0, 4: 1.0}); nt.l(g_lum.outputs[0], g_ramp.inputs[0])
    grass_tint = nt.mix(g_ramp.outputs[0], (0.022, 0.045, 0.012, 1), (0.085, 0.12, 0.035, 1))   # lush post-monsoon grass (linear albedo)
    grass_tint = nt.mix(nt.math("MULTIPLY", mac.outputs["Fac"], 0.5), grass_tint, (0.10, 0.11, 0.04, 1))
    natural = nt.mix(nt.math("MULTIPLY", bare, 0.6), grass_tint, later["diff"])
    natural = nt.mix(1.0, natural, pv.outputs[0], blend="MULTIPLY")
    # context fields by FIELD_TYPES (0 green crop, .1 young crop, .2 ploughed, .3 fallow grass, .4 grove floor, .5 green crop 2)
    lt = A["lu_type"]
    def is_t(val):
        c = nt.n("ShaderNodeMath", operation="COMPARE", inputs={1: val, 2: 0.01}); nt.l(lt, c.inputs[0]); return c.outputs[0]
    crop_green = nt.mix(A["lu_rand"], (0.035, 0.08, 0.016, 1), (0.07, 0.125, 0.025, 1))
    crop_green = nt.mix(1.0, crop_green, pv.outputs[0], blend="MULTIPLY")
    crop_rows = nt.n("ShaderNodeTexWave", wave_type="BANDS", bands_direction="DIAGONAL", inputs={"Scale": 0.45, "Distortion": 1.5})
    nt.l(tc.outputs["Object"], crop_rows.inputs["Vector"])
    young = nt.mix(nt.math("MULTIPLY", crop_rows.outputs["Fac"], 0.55), soil["diff"], crop_green)
    crop2 = nt.mix(0.5, crop_green, (0.09, 0.12, 0.035, 1))
    fld = crop_green
    fld = nt.mix(is_t(0.1), fld, young)
    ploughed = nt.mix(1.0, nt.mix(0.5, soil["diff"], later["diff"]), (0.55, 0.42, 0.36, 1), blend="MULTIPLY")
    fld = nt.mix(is_t(0.2), fld, ploughed)
    fallow = nt.mix(nt.math("MULTIPLY", patch.outputs["Fac"], 0.8), (0.13, 0.12, 0.05, 1), (0.19, 0.16, 0.08, 1))
    fld = nt.mix(is_t(0.3), fld, fallow)
    fld = nt.mix(is_t(0.4), fld, nt.mix(0.5, grass_tint, (0.04, 0.05, 0.025, 1)))
    fld = nt.mix(is_t(0.5), fld, nt.mix(1.0, (0.06, 0.13, 0.025, 1), pv.outputs[0], blend="MULTIPLY"))
    fld = nt.mix(A["bund"], fld, grass_tint)
    col = nt.mix(A["fieldmask"], natural, fld)
    # our farm: plots = tilled soil, orchard floor = soil/grass litter mix
    col = nt.mix(A["farmplot"], col, soil["diff"])
    col = nt.mix(nt.math("MULTIPLY", A["orchard"], 0.6), col, later["diff"])
    col = nt.mix(A["shoulder"], col, later["diff"])
    col = nt.mix(A["road"], col, gravel["diff"])
    # distant scrub/tree cover where geometry scatter ends (>~900 m): world-space crowns, darker shaded centres
    cam = nt.n("ShaderNodeCameraData")
    far_w = nt.n("ShaderNodeMapRange", inputs={1: 700.0, 2: 1300.0, 3: 0.0, 4: 1.0}, interpolation_type="SMOOTHSTEP"); nt.l(cam.outputs["View Distance"], far_w.inputs[0])
    vor = nt.n("ShaderNodeTexVoronoi", inputs={"Scale": 1 / 7.0, "Randomness": 1.0}); nt.l(tc.outputs["Object"], vor.inputs["Vector"])
    crown = nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", vor.outputs["Distance"], 0.42, clamp=True))
    dens_n = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.012, "Detail": 4.0}); nt.l(tc.outputs["Object"], dens_n.inputs["Vector"])
    dens = nt.math("MULTIPLY", nt.math("SUBTRACT", dens_n.outputs["Fac"], 0.38), 3.5, clamp=True)
    rc = nt.n("ShaderNodeSeparateColor"); nt.l(vor.outputs["Color"], rc.inputs[0])
    present = nt.math("LESS_THAN", rc.outputs[0], dens)
    canopy = nt.math("MULTIPLY", nt.math("MULTIPLY", nt.math("POWER", crown, 1.6), present), nt.math("SUBTRACT", 1.0, A["fieldmask"]))
    canopy = nt.math("MAXIMUM", canopy, nt.math("MULTIPLY", nt.math("MULTIPLY", nt.math("POWER", crown, 1.6), present), nt.math("MULTIPLY", A["bund"], 1.0)))
    tree_col = nt.mix(nt.math("POWER", crown, 2.0), (0.012, 0.022, 0.008, 1), (0.035, 0.06, 0.018, 1))
    col = nt.mix(nt.math("MULTIPLY", canopy, far_w.outputs[0]), col, tree_col)
    # hill vegetation mosaic at 60–300 m scale: dark dry-deciduous scrub forest vs lighter grass, granite outcrops
    hn = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.0045, "Detail": 7.0, "Roughness": 0.62}); nt.l(tc.outputs["Object"], hn.inputs["Vector"])
    forest = nt.math("MULTIPLY", nt.math("SUBTRACT", hn.outputs["Fac"], 0.46), 5.0, clamp=True)
    hill = nt.math("MULTIPLY", nt.math("SUBTRACT", 1.0, A["fieldmask"]), nt.math("SUBTRACT", 1.0, A["farmplot"]))
    forest_col = nt.mix(nt.math("POWER", crown, 1.5), (0.010, 0.018, 0.007, 1), (0.030, 0.048, 0.016, 1))
    col = nt.mix(nt.math("MULTIPLY", nt.math("MULTIPLY", forest, hill), nt.math("ADD", 0.35, nt.math("MULTIPLY", far_w.outputs[0], 0.6))), col, forest_col)
    on = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.011, "Detail": 6.0}); nt.l(tc.outputs["Object"], on.inputs["Vector"])
    outcrop = nt.math("MULTIPLY", nt.math("MULTIPLY", nt.math("SUBTRACT", on.outputs["Fac"], 0.64), 8.0, clamp=True), nt.math("MULTIPLY", A["slope"], 6.0, clamp=True))
    col = nt.mix(nt.math("MULTIPLY", outcrop, hill), col, nt.mix(0.5, rock["diff"], (0.20, 0.19, 0.18, 1)))
    col = nt.mix(A["rock"], col, rock["diff"])
    col = nt.mix(A["channel"], col, mud["diff"])
    # gentle macro value variation
    mv = nt.n("ShaderNodeMapRange", inputs={1: 0.3, 2: 0.7, 3: 0.82, 4: 1.12}); nt.l(mac.outputs["Fac"], mv.inputs[0])
    col = nt.mix(1.0, col, mv.outputs[0], blend="MULTIPLY")
    # wetness: darker diffuse + lower roughness, varied (no mirror coat)
    wet = nt.n("ShaderNodeValue", label="wetness_global"); wet.name = "wetness_global"; wet.outputs[0].default_value = 0.6
    wetf = nt.math("MULTIPLY", nt.math("ADD", A["wet"], nt.math("MULTIPLY", wet.outputs[0], nt.math("MULTIPLY", mic.outputs["Fac"], 0.9))), wet.outputs[0], clamp=True)
    col = nt.mix(nt.math("MULTIPLY", wetf, 0.55), col, nt.mix(1.0, col, col, blend="MULTIPLY"))
    nt.l(col, bsdf.inputs["Base Color"])
    rough = nt.mix(A["rock"], grass["rough"], rock["rough"], data_type="FLOAT")
    rough = nt.mix(A["road"], rough, gravel["rough"], data_type="FLOAT")
    # wet soil/grass stay fairly rough (0.45+); only standing water in channels goes specular
    rough = nt.math("SUBTRACT", rough, nt.math("MULTIPLY", wetf, 0.18))
    rough = nt.math("MAXIMUM", rough, 0.45)
    rough = nt.mix(A["channel"], rough, 0.08, data_type="FLOAT")
    nt.l(rough, bsdf.inputs["Roughness"])
    # vegetated ground: canopy micro-shadowing -> very low effective specular; bare soil/rock/road keep some
    veg_cover = nt.math("MULTIPLY", nt.math("SUBTRACT", 1.0, nt.math("MAXIMUM", nt.math("MAXIMUM", A["road"], A["rock"]), A["farmplot"])), nt.math("SUBTRACT", 1.0, A["channel"]))
    nt.l(nt.mix(veg_cover, 0.35, 0.06, data_type="FLOAT"), bsdf.inputs["Specular IOR Level"])
    nt.l(nt.mix(veg_cover, 0.0, 0.6, data_type="FLOAT"), bsdf.inputs["Diffuse Roughness"])
    # normals: blend tangent-space maps (approximation adequate at terrain scale)
    ncol = nt.mix(A["rock"], grass["nor"], rock["nor"])
    ncol = nt.mix(A["farmplot"], ncol, soil["nor"])
    ncol = nt.mix(A["road"], ncol, gravel["nor"])
    nmap = nt.n("ShaderNodeNormalMap", inputs={"Strength": 0.8}, uv_map="UVMap")
    nt.l(ncol, nmap.inputs["Color"])
    nt.l(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def water_material():
    m, nt = new_material("M_water")
    out = nt.n("ShaderNodeOutputMaterial")
    bsdf = nt.n("ShaderNodeBsdfPrincipled", inputs={"Base Color": (0.035, 0.045, 0.035, 1), "Roughness": 0.09, "IOR": 1.333, "Transmission Weight": 0.0, "Specular IOR Level": 0.5})
    nt.l(bsdf.outputs[0], out.inputs["Surface"])
    tc = nt.n("ShaderNodeTexCoord")
    rip = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.35, "Detail": 8.0, "Roughness": 0.55})
    nt.l(tc.outputs["Object"], rip.inputs["Vector"])
    bump = nt.n("ShaderNodeBump", inputs={"Strength": 0.08, "Distance": 0.05})
    nt.l(rip.outputs["Fac"], bump.inputs["Height"])
    nt.l(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def rock_material():
    m, nt = new_material("M_granite")
    out = nt.n("ShaderNodeOutputMaterial")
    bsdf = nt.n("ShaderNodeBsdfPrincipled")
    nt.l(bsdf.outputs[0], out.inputs["Surface"])
    tc = nt.n("ShaderNodeTexCoord")
    mp = nt.n("ShaderNodeMapping", inputs={"Scale": (0.35, 0.35, 0.35)})
    nt.l(tc.outputs["Object"], mp.inputs["Vector"])
    r = pbr_sample(nt, "rock_boulder_dry", mp.outputs["Vector"], projection="BOX")
    # lichen/weathering streaks and per-instance tone, never baked lighting
    ri = nt.n("ShaderNodeObjectInfo")
    tone = nt.mix(ri.outputs["Random"], (0.62, 0.62, 0.64, 1), (0.74, 0.68, 0.66, 1))
    streak = nt.n("ShaderNodeTexNoise", inputs={"Scale": 1.2, "Detail": 6.0})
    nt.l(tc.outputs["Object"], streak.inputs["Vector"])
    col = nt.mix(1.0, r["diff"], tone, blend="MULTIPLY")
    col = nt.mix(nt.math("MULTIPLY", nt.math("SUBTRACT", streak.outputs["Fac"], 0.55), 2.5, clamp=True), col, (0.10, 0.10, 0.085, 1), blend="MULTIPLY")
    nt.l(col, bsdf.inputs["Base Color"])
    nt.l(r["rough"], bsdf.inputs["Roughness"])
    nm = nt.n("ShaderNodeNormalMap", inputs={"Strength": 1.0})
    nt.l(r["nor"], nm.inputs["Color"])
    nt.l(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return m


# ----------------------------------------------------------------- granite tors
def boulder_mesh(name: str, rng: np.random.Generator, subdiv: int = 5) -> bpy.types.Mesh:
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    co = np.array([v.co[:] for v in bm.verts])
    sx, sy, sz = rng.uniform(0.8, 1.3), rng.uniform(0.7, 1.1), rng.uniform(0.45, 0.8)  # exfoliated, flattened domes
    n = co / np.linalg.norm(co, axis=1, keepdims=True)
    s = int(rng.integers(1e6))
    disp = 0.10 * fbm(n[:, 0] * 2.2 + n[:, 2], n[:, 1] * 2.2 - n[:, 2], s, 5) + 0.03 * fbm(n[:, 0] * 9, n[:, 1] * 9 + n[:, 2] * 3, s + 1, 4)
    sheet = 0.04 * np.round(np.clip(n[:, 2], 0, 1) * 4) / 4                    # subtle exfoliation steps
    co = n * (1 + disp + sheet)[:, None] * np.array([sx, sy, sz])
    co[:, 2] = np.maximum(co[:, 2], -0.25 * sz)                                 # flat base buried in soil
    for v, c in zip(bm.verts, co):
        v.co = c
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return me


def hero_rock_material():
    """Close-range granite: scan textures (box-projected) + true displacement, crustose lichen, rain streaks."""
    m, nt = new_material("M_granite_hero")
    m.displacement_method = "BOTH"
    out = nt.n("ShaderNodeOutputMaterial")
    bsdf = nt.n("ShaderNodeBsdfPrincipled")
    nt.l(bsdf.outputs[0], out.inputs["Surface"])
    tc = nt.n("ShaderNodeTexCoord")
    mp = nt.n("ShaderNodeMapping", inputs={"Scale": (0.42, 0.42, 0.42)})
    nt.l(tc.outputs["Object"], mp.inputs["Vector"])
    r = pbr_sample(nt, "rock_boulder_dry", mp.outputs["Vector"], projection="BOX")
    ri = nt.n("ShaderNodeObjectInfo")
    r_lum = nt.n("ShaderNodeRGBToBW"); nt.l(r["diff"], r_lum.inputs[0])
    grey = nt.mix(ri.outputs["Random"], (0.30, 0.29, 0.29, 1), (0.36, 0.32, 0.30, 1))            # grey / pinkish-grey granite
    col = nt.mix(1.0, grey, nt.mix(0.0, r_lum.outputs[0], r_lum.outputs[0]), blend="MULTIPLY")
    col = nt.mix(0.6, col, nt.mix(1.0, col, (2.2, 2.2, 2.2, 1), blend="MULTIPLY"))
    # crustose lichen: pale grey-green and rust-orange specks on upward faces
    geo = nt.n("ShaderNodeNewGeometry")
    up = nt.n("ShaderNodeSeparateXYZ"); nt.l(geo.outputs["Normal"], up.inputs[0])
    lv = nt.n("ShaderNodeTexVoronoi", inputs={"Scale": 3.5, "Randomness": 1.0}); nt.l(tc.outputs["Object"], lv.inputs["Vector"])
    ln = nt.n("ShaderNodeTexNoise", inputs={"Scale": 1.8, "Detail": 8.0, "Roughness": 0.65}); nt.l(tc.outputs["Object"], ln.inputs["Vector"])
    lich = nt.math("MULTIPLY", nt.math("MULTIPLY", nt.math("SUBTRACT", ln.outputs["Fac"], 0.52), 6.0, clamp=True), nt.math("MULTIPLY", nt.math("ADD", up.outputs["Z"], 0.2), 1.5, clamp=True))
    lcol = nt.mix(nt.math("GREATER_THAN", lv.outputs["Distance"], 0.42), (0.36, 0.38, 0.30, 1), (0.42, 0.24, 0.10, 1))
    col = nt.mix(nt.math("MULTIPLY", lich, 0.75), col, lcol)
    # dark rain/water streaks running down (stretched in z)
    sm = nt.n("ShaderNodeMapping", inputs={"Scale": (6.0, 6.0, 0.35)}); nt.l(tc.outputs["Object"], sm.inputs["Vector"])
    st = nt.n("ShaderNodeTexNoise", inputs={"Scale": 1.0, "Detail": 4.0}); nt.l(sm.outputs["Vector"], st.inputs["Vector"])
    streak = nt.math("MULTIPLY", nt.math("SUBTRACT", st.outputs["Fac"], 0.55), 4.0, clamp=True)
    col = nt.mix(nt.math("MULTIPLY", streak, 0.6), col, (0.05, 0.05, 0.045, 1), blend="MULTIPLY")
    wet = nt.n("ShaderNodeValue"); wet.name = "rock_wet"; wet.outputs[0].default_value = 0.5
    col = nt.mix(nt.math("MULTIPLY", wet.outputs[0], 0.5), col, nt.mix(1.0, col, col, blend="MULTIPLY"))
    nt.l(col, bsdf.inputs["Base Color"])
    nt.l(nt.math("SUBTRACT", r["rough"], nt.math("MULTIPLY", wet.outputs[0], 0.25)), bsdf.inputs["Roughness"])
    nm = nt.n("ShaderNodeNormalMap", inputs={"Strength": 1.0}); nt.l(r["nor"], nm.inputs["Color"]); nt.l(nm.outputs["Normal"], bsdf.inputs["Normal"])
    disp = nt.n("ShaderNodeDisplacement", inputs={"Midlevel": 0.5, "Scale": 0.12})
    nt.l(r["disp"], disp.inputs["Height"]); nt.l(disp.outputs[0], out.inputs["Displacement"])
    return m


def build_hero_tor(col):
    """heroTor: bedrock dome + leaning/stacked exfoliated boulders; separate high-detail objects (not instanced)."""
    w = world()
    ht = w["landmarks"]["heroTor"]
    rng = np.random.default_rng(w["seed"] + 140)
    mat = hero_rock_material()
    cx, cy = ht["center"]
    parts = [((cx, cy), (11.0, 9.0, 3.2), 0.0)]                                  # bedrock dome
    for i in range(ht["boulders"] - 1):
        a = rng.uniform(0, 2 * np.pi); rr = rng.uniform(2.0, 9.0)
        sz = rng.uniform(*ht["sizeM"]) * (0.55 if i > 4 else 1.0) / 2
        parts.append(((cx + rr * np.cos(a), cy + rr * np.sin(a)), (sz, sz * rng.uniform(0.7, 1.0), sz * rng.uniform(0.55, 0.85)), rng.uniform(0, 2 * np.pi)))
    for i, ((x, y), (sx, sy, sz), yaw) in enumerate(parts):
        me = boulder_mesh(f"herotor_{i}", rng, subdiv=6)
        me.materials.append(mat)
        ob = link_obj(f"herotor_{i}", me, col)
        z = float(height(np.array([x]), np.array([y]))[0])
        ob.location = (x, y, z + sz * (0.15 if i else -0.35))
        ob.rotation_euler = (rng.normal(0, 0.15 if i else 0.04), rng.normal(0, 0.15 if i else 0.04), yaw)
        ob.scale = (sx, sy, sz)
        sub = ob.modifiers.new("subdiv", "SUBSURF"); sub.levels = 0; sub.render_levels = 2
    log(f"heroTor: {len(parts)} parts at {ht['center']}")


def build_tors(col, proto_col):
    w = world()
    rng = np.random.default_rng(w["seed"] + 100)
    mat = bpy.data.materials["M_granite"]
    for i in range(10):
        me = boulder_mesh(f"boulder_{i:02d}", rng)
        me.materials.append(mat)
        ob = link_obj(f"proto_boulder_{i:02d}", me, proto_col)
        ob.location = (0, 0, 0)
    # cluster centres along ridge/spur crests and steep slopes
    L = w["landmarks"]
    centers = []
    for key, n in (("ridgeNE", 46), ("spur", 14)):
        pts = np.asarray(L[key]["crest"], float)
        t = rng.uniform(0, 1, n)
        seg = np.interp(t * (len(pts) - 1), np.arange(len(pts)), np.arange(len(pts)))
        i0 = np.minimum(seg.astype(int), len(pts) - 2)
        f = seg - i0
        c = pts[i0] * (1 - f)[:, None] + pts[i0 + 1] * f[:, None]
        c += rng.normal(0, 45 if key == "ridgeNE" else 18, c.shape)
        centers.append(c)
    centers.append(rng.uniform([150, 150], [900, 900], (60, 2)))               # scattered apron tors
    centers = np.concatenate(centers)
    pos, proto, rot, scale = [], [], [], []
    for c in centers:
        k = rng.integers(3, 18)
        base = rng.uniform(2.0, 9.0)
        p = c + rng.normal(0, base * 1.6, (k, 2))
        z = height(p[:, 0], p[:, 1])
        sizes = base * rng.lognormal(0, 0.45, k)
        for (x, y), zz, sz in zip(p, z, sizes):
            if (x + y) * SQ2 < 160:             # keep the cultivated valley floor clear
                continue
            pos.append((x, y, zz - 0.22 * sz))
            proto.append(rng.integers(0, 10))
            rot.append((rng.normal(0, 0.12), rng.normal(0, 0.12), rng.uniform(0, 2 * math.pi)))
            scale.append((sz, sz * rng.uniform(0.8, 1.2), sz * rng.uniform(0.8, 1.15)))
    ob = points_object("tors_points", np.array(pos), np.array(proto), np.array(rot), np.array(scale), col)
    instancer("GN_tors", ob, proto_col)
    log(f"tors: {len(pos)} boulders in {len(centers)} clusters")


# ----------------------------------------------------------------- sky, sun, atmosphere
def build_sky(phase: str):
    w = world()
    ph = w["lightingPhases"][phase]
    sc = bpy.context.scene
    wd = bpy.data.worlds.get("W_valley") or bpy.data.worlds.new("W_valley")
    sc.world = wd
    wd.use_nodes = True
    nt = NT(wd.node_tree)
    wd.node_tree.nodes.clear()
    out = nt.n("ShaderNodeOutputWorld")
    sky = nt.n("ShaderNodeTexSky", sky_type="MULTIPLE_SCATTERING")
    sky.sun_disc = False
    sky.sun_elevation = math.radians(ph["sunElDeg"])
    sky.sun_rotation = math.radians(90 - ph["sunAzDeg"])  # verified visually at lookdev (glow side = sun side)
    sky.altitude = 120.0
    sky.air_density = 1.0
    sky.aerosol_density = 2.2 + 2.0 * ph["cloudCover"]  # humid monsoon aerosol
    # high cloud layer projected on a plane at 1.55 km; camera position (node 'cam_pos', driven per frame)
    # gives true parallax; fades into the horizon; acts as the soft overcast light source.
    cover = ph["cloudCover"]
    tc = nt.n("ShaderNodeTexCoord")
    d = nt.n("ShaderNodeVectorMath", operation="NORMALIZE")
    nt.l(tc.outputs["Generated"], d.inputs[0])
    sep = nt.n("ShaderNodeSeparateXYZ")
    nt.l(d.outputs["Vector"], sep.inputs[0])
    cam = nt.n("ShaderNodeCombineXYZ"); cam.name = "cam_pos"; cam.label = "cam_pos"
    cam_sep = nt.n("ShaderNodeSeparateXYZ"); nt.l(cam.outputs[0], cam_sep.inputs[0])
    dz = nt.math("MAXIMUM", sep.outputs["Z"], 0.015)
    tdist = nt.math("DIVIDE", nt.math("SUBTRACT", 1550.0, cam_sep.outputs["Z"]), dz)
    px = nt.math("ADD", cam_sep.outputs["X"], nt.math("MULTIPLY", sep.outputs["X"], tdist))
    py = nt.math("ADD", cam_sep.outputs["Y"], nt.math("MULTIPLY", sep.outputs["Y"], tdist))
    pv = nt.n("ShaderNodeCombineXYZ"); nt.l(px, pv.inputs[0]); nt.l(py, pv.inputs[1])
    drift = nt.n("ShaderNodeValue"); drift.name = "cloud_drift"; drift.outputs[0].default_value = 0.0
    pv2 = nt.n("ShaderNodeVectorMath", operation="ADD"); nt.l(pv.outputs[0], pv2.inputs[0])
    to = math.radians(w["wind"]["fromBearingDeg"] + 180)                    # drift goes downwind
    dv = nt.n("ShaderNodeCombineXYZ"); nt.l(nt.math("MULTIPLY", drift.outputs[0], math.sin(to)), dv.inputs[0]); nt.l(nt.math("MULTIPLY", drift.outputs[0], math.cos(to)), dv.inputs[1])
    nt.l(dv.outputs[0], pv2.inputs[1])                                         # world.json wind (m of drift)
    sc_ = nt.n("ShaderNodeVectorMath", operation="SCALE", inputs={"Scale": 1 / 2600})
    nt.l(pv2.outputs[0], sc_.inputs[0])
    warp = nt.n("ShaderNodeTexNoise", inputs={"Scale": 0.7, "Detail": 3.0}); nt.l(sc_.outputs[0], warp.inputs["Vector"])
    wv_ = nt.mix(0.35, sc_.outputs[0], warp.outputs["Color"], data_type="VECTOR")
    cn = nt.n("ShaderNodeTexNoise", inputs={"Scale": 3.0, "Detail": 10.0, "Roughness": 0.62}); nt.l(wv_, cn.inputs["Vector"])
    thr = 0.5 + (0.5 - cover) * 0.42
    dens = nt.n("ShaderNodeMapRange", inputs={1: thr - 0.04, 2: thr + 0.20, 3: 0.0, 4: 1.0}, interpolation_type="SMOOTHSTEP")
    nt.l(cn.outputs["Fac"], dens.inputs[0])
    horizon = nt.n("ShaderNodeMapRange", inputs={1: 0.0, 2: 0.10, 3: 0.55, 4: 1.0}, interpolation_type="SMOOTHSTEP")
    nt.l(sep.outputs["Z"], horizon.inputs[0])
    D = nt.math("MULTIPLY", dens.outputs[0], horizon.outputs[0])
    # cloud shading: bright tops show through thin parts, dense rain bases darker; slight sun-side lift
    base_col = (0.52, 0.52, 0.52, 1) if cover > 0.6 else (0.80, 0.80, 0.80, 1)
    thick = nt.math("POWER", dens.outputs[0], 2.0)
    ccol = nt.mix(thick, (0.95, 0.95, 0.94, 1), base_col)
    lum = nt.n("ShaderNodeMix", data_type="RGBA"); nt.l(D, lum.inputs[0]); nt.l(sky.outputs["Color"], lum.inputs[6])
    sky_lum = nt.n("ShaderNodeRGBToBW"); nt.l(sky.outputs["Color"], sky_lum.inputs[0])
    cl_scale = nt.n("ShaderNodeVectorMath", operation="SCALE"); nt.l(ccol, cl_scale.inputs[0])
    nt.l(nt.math("ADD", nt.math("MULTIPLY", sky_lum.outputs[0], 1.6), 0.05), cl_scale.inputs["Scale"])
    nt.l(cl_scale.outputs[0], lum.inputs[7])
    bg = nt.n("ShaderNodeBackground", inputs={"Strength": 0.42})
    nt.l(lum.outputs[2], bg.inputs["Color"])
    nt.l(bg.outputs[0], out.inputs["Surface"])
    sun_data = bpy.data.lights.get("L_sun") or bpy.data.lights.new("L_sun", "SUN")
    # overcast: the sun disc is hidden, light is diffused -> wide, weak sun; clear: crisp 0.53 deg disc
    sun_data.angle = math.radians(0.53 + 25 * max(0.0, ph["cloudCover"] - 0.5))
    sun_data.energy = 4.0 * (1 - 0.85 * ph["cloudCover"] ** 1.5)
    sun_data.color = (1.0, 0.97, 0.92) if ph["sunElDeg"] > 15 else (1.0, 0.78, 0.55)
    sun = bpy.data.objects.get("L_sun") or link_obj("L_sun", sun_data, collection("Sky"))
    az, el = math.radians(ph["sunAzDeg"]), math.radians(ph["sunElDeg"])
    d = np.array([math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)])   # toward the sun
    sun.rotation_euler = (math.atan2(math.hypot(d[0], d[1]), d[2]), 0, math.atan2(d[0], -d[1]) + math.pi)
    log(f"sky {phase}: sun az {ph['sunAzDeg']} el {ph['sunElDeg']} cover {ph['cloudCover']}")
    return ph


def volume_box(name: str, center, size, col) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = link_obj(name, me, col)
    ob.location = center
    ob.scale = size
    return ob


def cloud_material(name: str, scale: float, coverage: float, density: float, stretch_z: float = 1.0, base_fade: bool = True, radial: bool = False):
    m, nt = new_material(name)
    out = nt.n("ShaderNodeOutputMaterial")
    vol = nt.n("ShaderNodeVolumePrincipled", inputs={"Color": (0.93, 0.94, 0.96, 1), "Anisotropy": 0.45})
    nt.l(vol.outputs[0], out.inputs["Volume"])
    tc = nt.n("ShaderNodeTexCoord")
    mp = nt.n("ShaderNodeMapping", inputs={"Scale": (1.0, 1.0, stretch_z)})
    nt.l(tc.outputs["Object"], mp.inputs["Vector"])
    warp = nt.n("ShaderNodeTexNoise", inputs={"Scale": scale * 0.5, "Detail": 2.0})
    nt.l(mp.outputs["Vector"], warp.inputs["Vector"])
    vec = nt.mix(0.25, mp.outputs["Vector"], warp.outputs["Color"], data_type="VECTOR")
    nz = nt.n("ShaderNodeTexNoise", inputs={"Scale": scale, "Detail": 8.0, "Roughness": 0.58})
    nt.l(vec, nz.inputs["Vector"])
    thr = 0.5 + (0.5 - coverage) * 0.42                     # noise Fac ~N(0.5, 0.12): coverage -> threshold
    mr = nt.n("ShaderNodeMapRange", inputs={1: thr, 2: thr + 0.16, 3: 0.0, 4: density}, interpolation_type="SMOOTHSTEP")
    nt.l(nz.outputs["Fac"], mr.inputs[0])
    dens = mr.outputs[0]
    if base_fade:  # soft top/bottom in object space (-0.5..0.5 after cube scale -> object coords -1..1)
        sep = nt.n("ShaderNodeSeparateXYZ")
        nt.l(tc.outputs["Object"], sep.inputs[0])
        prof = nt.n("ShaderNodeMapRange", inputs={1: -1.0, 2: 1.0, 3: 0.0, 4: 1.0}, interpolation_type="SMOOTHSTEP")
        nt.l(sep.outputs["Z"], prof.inputs[0])
        bell = nt.math("MULTIPLY", nt.math("SINE", nt.math("MULTIPLY", prof.outputs[0], math.pi)), 1.0)
        dens = nt.math("MULTIPLY", dens, bell)
    if radial:  # soft elliptical edge in object space: no visible box sides
        sep2 = nt.n("ShaderNodeSeparateXYZ"); nt.l(tc.outputs["Object"], sep2.inputs[0])
        rr = nt.math("SQRT", nt.math("ADD", nt.math("POWER", sep2.outputs["X"], 2.0), nt.math("POWER", sep2.outputs["Y"], 2.0)))
        edge = nt.n("ShaderNodeMapRange", inputs={1: 0.95, 2: 0.25, 3: 0.0, 4: 1.0}, interpolation_type="SMOOTHSTEP"); nt.l(rr, edge.inputs[0])
        dens = nt.math("MULTIPLY", dens, edge.outputs[0])
    nt.l(dens, vol.inputs["Density"])
    return m


def build_atmosphere(ph: dict, col):
    cover = ph["cloudCover"]
    if ph.get("rain") and ph["rain"] != "none":
        low = volume_box("vol_scud", (260, 300, 520), (900, 900, 120), col)
        low.data.materials.append(cloud_material("M_scud", 2.2, 0.22, 0.012))
        # sparse curtains 2–6 km out to the SW, under the deck; vertical streak structure
        rain = volume_box("vol_rain_curtains", (-2600, -2600, 760), (3000, 3000, 760), col)
        rain.data.materials.append(cloud_material("M_rain_curtain", 0.9, 0.12, 0.00018, stretch_z=0.06))
        # one readable rain shaft ~1.4 km out over the valley (brief ch01: rain visible in the mid-ground first)
        shaft = volume_box("vol_rain_shaft", (-700, -760, 820), (1500, 1000, 1460), col)   # hangs from the cloud base
        to = math.radians(world()["wind"]["fromBearingDeg"] + 180)
        shaft.rotation_euler = (-0.11 * math.cos(to), 0.11 * math.sin(to), 0.6)   # top leans downwind
        m = cloud_material("M_rain_shaft", 1.3, 0.7, 0.0016, stretch_z=0.05, radial=True)
        m.node_tree.nodes["Principled Volume"].inputs["Color"].default_value = (0.55, 0.57, 0.6, 1)
        shaft.data.materials.append(m)
    haze = volume_box("vol_haze", (0, 0, 420), (24000, 24000, 640), col)
    m, nt = new_material("M_haze")
    out = nt.n("ShaderNodeOutputMaterial")
    vol = nt.n("ShaderNodeVolumePrincipled", inputs={"Color": (0.80, 0.85, 0.90, 1), "Anisotropy": 0.55})
    nt.l(vol.outputs[0], out.inputs["Volume"])
    tc = nt.n("ShaderNodeTexCoord")
    sep = nt.n("ShaderNodeSeparateXYZ")
    nt.l(tc.outputs["Object"], sep.inputs[0])            # object z in -1..1 over 100..740 m
    fall = nt.math("EXPONENT", nt.math("MULTIPLY", nt.math("ADD", sep.outputs["Z"], 1.0), -1.6))
    nt.l(nt.math("MULTIPLY", fall, 0.00004 + 0.00006 * cover), vol.inputs["Density"])
    haze.data.materials.append(m)


def build_water(col):
    r = world()["landmarks"]["reservoir"]
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1.0)
    me = bpy.data.meshes.new("reservoir")
    bm.to_mesh(me)
    bm.free()
    ob = link_obj("reservoir", me, col)
    ob.location = (r["center"][0], r["center"][1], r["waterZ"])
    ob.scale = (r["size"][0] * 1.4, r["size"][1] * 1.6, 1)
    me.materials.append(bpy.data.materials["M_water"])


def render_defaults():
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.unit_settings.system = "METRIC"
    sc.view_settings.view_transform = "AgX"
    for look in ("AgX - Medium High Contrast", "Medium High Contrast"):
        try:
            sc.view_settings.look = look
            log(f"look {look}")
            break
        except TypeError:
            continue
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02
    sc.cycles.samples = 128
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 8
    sc.cycles.transparent_max_bounces = 16
    sc.cycles.volume_bounces = 1
    sc.cycles.volume_step_rate = 4.0
    sc.render.fps = 24
    sc.render.film_transparent = False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--phase", default="P1_overcast_rain")
    ap.add_argument("--lod", default="preview", choices=["preview", "final"])
    args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    w = world()
    global SEASON
    SEASON = w["fieldSeason"][args.phase]
    log(f"world v{w['version']} seed {w['seed']} lod {args.lod} phase {args.phase}")
    root = collection("KAIROS_world")
    c_ter, c_rock, c_sky, c_vol, c_water = (collection(n, root) for n in ("Terrain", "Rocks", "Sky", "Atmosphere", "Water"))
    protos = collection("_prototypes", root)
    protos.hide_render = True
    protos.hide_viewport = True
    tm = terrain_material()
    for ob in build_terrain(c_ter, args.lod):
        ob.data.materials.append(tm)
    water_material()
    rock_material()
    build_tors(c_rock, collection("_proto_boulders", protos))
    build_hero_tor(c_rock)
    ph = build_sky(args.phase)
    build_atmosphere(ph, c_vol)
    build_water(c_water)
    render_defaults()
    # exposure per light phase (camera exposure, not a grade): bright overcast dome needs ~-2.2 EV
    bpy.context.scene.view_settings.exposure = {"P1_overcast_rain": -1.9, "P2_clearing": -1.8, "P3_cleared": -1.2, "P4_late_golden": -0.6}[args.phase]
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.scene["kairos_world"] = json.dumps({"version": w["version"], "seed": w["seed"], "phase": args.phase, "lod": args.lod})
    bpy.ops.wm.save_as_mainfile(filepath=str(out), compress=True, relative_remap=True)
    log(f"saved {out} in {time.time() - t0:.1f}s")
    out.with_suffix(".build.log").write_text("\n".join(LOG), encoding="utf8")


if __name__ == "__main__":
    main()
