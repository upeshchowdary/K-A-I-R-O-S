"""KAIROS — procedural illustrative Andhra-Pradesh-style paddy world (Blender 5.3, Cycles).

One scene, many shots: every cinematic plate is rendered from the SAME geometry, so
horizon, canal, bunds, palms and crop rows stay continuous across chapters.

Usage (headless):
  blender -b --factory-startup --python kairos_paddy_world.py -- \
      --shot hero --res 960x540 --samples 32 --out <dir> [--depth] [--export-plots]

Shots: hero, canopy, aerial, water, harvest, hero_portrait, harvest_portrait.
Illustrative only: no real farm, location or satellite data is represented.
Axes: +Y = east (sunrise), -Y = west (sunset), +X = north. Units: metres.
"""
from __future__ import annotations

import argparse
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

SEED = 20261207
CANAL_X0, CANAL_X1 = 0.6, 2.6  # canal channel (x) — leads the eye east/west
NEAR_X = (-110.0, 112.0)
NEAR_Y = (-30.0, 230.0)

SHOTS = {
    # sun: elevation deg, azimuth deg (0 = east/+Y, positive toward north/+X), stage, camera
    "hero": dict(elev=3.2, az=-4.0, stage="young", cam=dict(loc=(-4.5, 8.0, 1.3), look_az=-8.0, pitch=0.6, lens=24)),
    "hero_portrait": dict(elev=3.2, az=-4.0, stage="young", cam=dict(loc=(-3.0, 8.0, 1.2), look_az=-3.0, pitch=1.5, lens=20)),
    "canopy": dict(elev=6.5, az=-4.0, stage="young", cam=dict(loc=(-3.2, 12.0, 0.45), look_az=-14.0, pitch=4.0, lens=50, dof=(0.9, 2.8))),
    "aerial": dict(elev=24.0, az=-20.0, stage="young", cam=dict(ortho=True, loc=(0.0, 95.0, 400.0), scale=230.0)),
    "water": dict(elev=17.0, az=196.0, stage="flowering", exposure=-0.7, cam=dict(loc=(1.55, 200.0, 0.55), look_az=184.0, pitch=-3.5, lens=32)),
    "harvest": dict(elev=4.2, az=184.0, stage="mature", cam=dict(loc=(-1.0, 214.0, 1.6), look_az=191.0, pitch=1.4, lens=26)),
    "harvest_portrait": dict(elev=4.2, az=184.0, stage="mature", cam=dict(loc=(0.4, 214.0, 1.4), look_az=186.0, pitch=2.2, lens=22)),
}


# ----------------------------------------------------------------------------- helpers
def args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--shot", default="hero", choices=sorted(SHOTS))
    p.add_argument("--res", default="960x540")
    p.add_argument("--samples", type=int, default=32)
    p.add_argument("--out", required=True)
    p.add_argument("--depth", action="store_true")
    p.add_argument("--export-plots", action="store_true")
    p.add_argument("--density", type=float, default=None, help="rice instance density multiplier (default per stage)")
    return p.parse_args(argv)


def new_mat(name: str):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    return m, nt, out


def principled(nt, **kw):
    n = nt.nodes.new("ShaderNodeBsdfPrincipled")
    for k, v in kw.items():
        n.inputs[k].default_value = v
    return n


def link(nt, a, b):
    nt.links.new(a, b)


def mesh_obj(name: str, bm: bmesh.types.BMesh, mat=None, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for poly in me.polygons:
            poly.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


# ----------------------------------------------------------------------------- materials
def mat_water():
    m, nt, out = new_mat("water")
    bsdf = principled(nt, **{"Base Color": (0.035, 0.032, 0.022, 1), "Roughness": 0.035, "IOR": 1.333,
                             "Specular IOR Level": 0.5})
    noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 6.0
    mapn = nt.nodes.new("ShaderNodeMapping"); mapn.inputs["Scale"].default_value = (1.0, 3.5, 1.0)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.06
    link(nt, tc.outputs["Object"], mapn.inputs["Vector"]); link(nt, mapn.outputs["Vector"], noise.inputs["Vector"])
    link(nt, noise.outputs["Fac"], bump.inputs["Height"]); link(nt, bump.outputs["Normal"], bsdf.inputs["Normal"])
    link(nt, bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m


def mat_earth(name="earth", grass=0.55):
    m, nt, out = new_mat(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 1.6
    noise.inputs["Detail"].default_value = 8.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    e = ramp.color_ramp.elements
    e[0].position = 0.35; e[0].color = (0.16, 0.10, 0.055, 1)  # wet laterite earth
    e[1].position = 0.62; e[1].color = (0.09 * grass + 0.06, 0.19 * grass + 0.05, 0.045, 1)  # bund grass
    bsdf = principled(nt, **{"Roughness": 0.92, "Specular IOR Level": 0.12})
    bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.55
    fine = nt.nodes.new("ShaderNodeTexNoise"); fine.inputs["Scale"].default_value = 9.0
    fine.inputs["Detail"].default_value = 12.0; fine.inputs["Roughness"].default_value = 0.7  # clods
    link(nt, tc.outputs["Object"], noise.inputs["Vector"]); link(nt, noise.outputs["Fac"], ramp.inputs["Fac"])
    link(nt, ramp.outputs["Color"], bsdf.inputs["Base Color"])
    link(nt, tc.outputs["Object"], fine.inputs["Vector"]); link(nt, fine.outputs["Fac"], bump.inputs["Height"])
    link(nt, bump.outputs["Normal"], bsdf.inputs["Normal"]); link(nt, bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m


def mat_rice(ripeness: float):
    """Leaf material: per-instance hue variation + translucency for backlit sunrise glow."""
    m, nt, out = new_mat(f"rice_{ripeness:.2f}")
    info = nt.nodes.new("ShaderNodeObjectInfo")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    g0 = (0.10, 0.30, 0.045, 1); g1 = (0.22, 0.42, 0.06, 1)
    y0 = (0.55, 0.40, 0.09, 1); y1 = (0.72, 0.55, 0.16, 1)
    mix = lambda a, b: tuple(a[i] * (1 - ripeness) + b[i] * ripeness for i in range(4))
    ramp.color_ramp.elements[0].color = mix(g0, y0)
    ramp.color_ramp.elements[1].color = mix(g1, y1)
    link(nt, info.outputs["Random"], ramp.inputs["Fac"])
    bsdf = principled(nt, **{"Roughness": 0.42, "Specular IOR Level": 0.35})
    trans = nt.nodes.new("ShaderNodeBsdfTranslucent")
    mixs = nt.nodes.new("ShaderNodeMixShader"); mixs.inputs["Fac"].default_value = 0.32
    link(nt, ramp.outputs["Color"], bsdf.inputs["Base Color"]); link(nt, ramp.outputs["Color"], trans.inputs["Color"])
    link(nt, bsdf.outputs["BSDF"], mixs.inputs[1]); link(nt, trans.outputs["BSDF"], mixs.inputs[2])
    link(nt, mixs.outputs["Shader"], out.inputs["Surface"])
    return m


def mat_simple(name, color, rough=0.7, translucent=0.0):
    m, nt, out = new_mat(name)
    bsdf = principled(nt, **{"Base Color": color, "Roughness": rough})
    if translucent > 0:
        tr = nt.nodes.new("ShaderNodeBsdfTranslucent"); tr.inputs["Color"].default_value = color
        mx = nt.nodes.new("ShaderNodeMixShader"); mx.inputs["Fac"].default_value = translucent
        link(nt, bsdf.outputs["BSDF"], mx.inputs[1]); link(nt, tr.outputs["BSDF"], mx.inputs[2])
        link(nt, mx.outputs["Shader"], out.inputs["Surface"])
    else:
        link(nt, bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m


def mat_far_field(ripeness: float):
    """Distant plots: rows suggested by a wave texture over a reflective wet base."""
    m, nt, out = new_mat(f"farfield_{ripeness:.2f}")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    wave = nt.nodes.new("ShaderNodeTexWave"); wave.inputs["Scale"].default_value = 45.0
    wave.inputs["Distortion"].default_value = 1.5
    noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 0.08
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    green = (0.10 + 0.5 * ripeness, 0.28 + 0.18 * ripeness, 0.05 + 0.06 * ripeness, 1)
    ramp.color_ramp.elements[0].color = tuple(c * 0.75 for c in green[:3]) + (1,)
    ramp.color_ramp.elements[1].color = green
    mixc = nt.nodes.new("ShaderNodeMix"); mixc.data_type = "RGBA"
    bsdf = principled(nt, **{"Roughness": 0.55})
    link(nt, tc.outputs["Object"], wave.inputs["Vector"]); link(nt, tc.outputs["Object"], noise.inputs["Vector"])
    link(nt, noise.outputs["Fac"], ramp.inputs["Fac"])
    link(nt, wave.outputs["Fac"], mixc.inputs["Factor"])
    mixc.inputs["B"].default_value = (0.04, 0.04, 0.03, 1)
    link(nt, ramp.outputs["Color"], mixc.inputs["A"])
    link(nt, mixc.outputs["Result"], bsdf.inputs["Base Color"])
    link(nt, bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m


# ----------------------------------------------------------------------------- vegetation meshes
def rice_clump(name: str, stage: str, rng: random.Random, h_scale: float = 1.0):
    """One transplanted hill: 12–18 tillers, V-folded tapering blades, optional drooping panicles."""
    bm = bmesh.new()
    mature = stage in ("mature", "flowering")
    H = {"young": 0.58, "flowering": 0.86, "mature": 0.98}[stage] * h_scale
    blades = rng.randint(13, 18)
    for b in range(blades):
        az = rng.uniform(0, 2 * math.pi)
        lean = rng.uniform(0.15, 0.55) * (1.25 if stage == "young" else 1.0)
        h = H * rng.uniform(0.7, 1.08)
        droop = rng.uniform(0.15, 0.45)
        segs = 9
        ca, sa = math.cos(az), math.sin(az)
        px, py = -sa, ca  # blade width axis
        rows = []
        for i in range(segs + 1):
            t = i / segs
            r = math.sin(lean) * h * (t ** 1.5) + 0.012
            z = h * t * (1 - droop * t * t)
            w = 0.0065 * (1 - t ** 1.3) + 0.0008
            cx, cy = ca * r, sa * r
            fold = w * 0.45
            rows.append([
                bm.verts.new((cx - px * w, cy - py * w, z)),
                bm.verts.new((cx, cy, z + fold)),
                bm.verts.new((cx + px * w, cy + py * w, z)),
            ])
        for i in range(segs):
            a, c = rows[i], rows[i + 1]
            bm.faces.new((a[0], a[1], c[1], c[0]))
            bm.faces.new((a[1], a[2], c[2], c[1]))
    if mature:
        for p in range(rng.randint(3, 5)):
            az = rng.uniform(0, 2 * math.pi)
            ca, sa = math.cos(az), math.sin(az)
            top = H * rng.uniform(0.92, 1.05)
            grains = 26
            for g in range(grains):
                t = g / grains
                # stem rises then arcs over and droops (heavy grain heads)
                r = 0.03 + 0.20 * t
                z = top - 0.30 * (t ** 1.6) * (1.25 if stage == "mature" else 0.55)
                for side in (-1, 1):
                    off = 0.006 * side * (1 - t)
                    cx, cy = ca * r - sa * off, sa * r + ca * off
                    s = 0.0028
                    v = [bm.verts.new((cx + dx, cy + dy, z + dz)) for dx, dy, dz in
                         ((s, 0, 0), (-s, 0, 0), (0, s, 0), (0, -s, 0), (0, 0, s * 2.3), (0, 0, -s * 2.3))]
                    for f in ((0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)):
                        bm.faces.new([v[i] for i in f])
    ob = mesh_obj(name, bm, smooth=True)
    ob.hide_render = True
    ob.hide_viewport = True
    return ob


def palmyra(rng: random.Random, trunk_mat, leaf_mat, dry_mat):
    """Borassus-style fan palm — the signature silhouette of coastal Andhra paddy bunds."""
    bm = bmesh.new()
    h = rng.uniform(11.0, 17.0)
    lean = (rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04))
    ring = []
    sides = 10
    for i in range(13):
        t = i / 12
        rad = 0.26 - 0.07 * t + (0.05 if i == 0 else 0)
        cx, cy, cz = lean[0] * h * t * t, lean[1] * h * t * t, h * t
        ring.append([bm.verts.new((cx + rad * math.cos(2 * math.pi * k / sides),
                                   cy + rad * math.sin(2 * math.pi * k / sides), cz)) for k in range(sides)])
    for i in range(12):
        for k in range(sides):
            a, b = ring[i], ring[i + 1]
            bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    trunk_top = Vector((lean[0] * h, lean[1] * h, h))
    trunk = mesh_obj("palm_trunk", bm, trunk_mat, smooth=True)

    lb = bmesh.new()
    n_live = rng.randint(34, 44)
    for f in range(n_live + rng.randint(6, 10)):
        az = rng.uniform(0, 2 * math.pi)
        dead = f >= n_live
        el = rng.uniform(-1.25, -0.8) if dead else rng.uniform(-0.45, 1.25)
        d = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))
        base = trunk_top + d * rng.uniform(1.4, 2.4)  # petiole length
        up = Vector((0, 0, 1))
        side = d.cross(up).normalized() if abs(d.z) < 0.98 else Vector((1, 0, 0))
        nrm = side.cross(d).normalized()
        roll = rng.uniform(-1.1, 1.1)  # fans sit at varied rolls, not stacked plates
        side, nrm = side * math.cos(roll) + nrm * math.sin(roll), nrm * math.cos(roll) - side * math.sin(roll)
        R = rng.uniform(1.0, 1.3) if dead else rng.uniform(1.3, 1.8)
        segs, rings = 22, 4
        span = math.radians(rng.uniform(220, 280))
        grid = []
        for ri in range(rings + 1):
            rr = 0.12 + (R - 0.12) * ri / rings
            row = []
            for s in range(segs + 1):
                a = -span / 2 + span * s / segs
                pleat = (0.07 * rr / R) * (1 if s % 2 else -1)
                if ri == rings:  # split segment tips give the spiky fan silhouette
                    rr = R * (1.32 if s % 2 else 0.86) * rng.uniform(0.92, 1.08)
                p = base + (d * math.cos(a) + side * math.sin(a)) * rr + nrm * (pleat - 0.25 * (rr / R) ** 2)
                row.append(lb.verts.new(p))
            grid.append(row)
        for ri in range(rings):
            for s in range(segs):
                fc = lb.faces.new((grid[ri][s], grid[ri][s + 1], grid[ri + 1][s + 1], grid[ri + 1][s]))
                fc.material_index = 1 if dead else 0
        # petiole
        a0 = lb.verts.new(trunk_top + side * 0.04); a1 = lb.verts.new(trunk_top - side * 0.04)
        b0 = lb.verts.new(base + side * 0.03); b1 = lb.verts.new(base - side * 0.03)
        lb.faces.new((a0, a1, b1, b0)).material_index = 1 if dead else 0
    crown = mesh_obj("palm_crown", lb, leaf_mat, smooth=False)
    crown.data.materials.append(dry_mat)
    crown.parent = trunk
    return trunk


def tree_blob(rng: random.Random, mat, tex):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    ob = mesh_obj("tree", bm, mat, smooth=True)
    ob.scale = (rng.uniform(4, 8), rng.uniform(4, 8), rng.uniform(4, 7))
    mod = ob.modifiers.new("disp", "DISPLACE"); mod.texture = tex; mod.strength = 1.1
    mod.texture_coords = "GLOBAL"  # each tree gets a different slice of the noise
    return ob


# ----------------------------------------------------------------------------- geometry nodes rice field
def rice_field_group():
    ng = bpy.data.node_groups.new("RiceField", "GeometryNodeTree")
    io = ng.interface
    io.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    s_in = {n: io.new_socket(n, in_out="INPUT", socket_type=t) for n, t in (
        ("Geometry", "NodeSocketGeometry"), ("SizeX", "NodeSocketFloat"), ("SizeY", "NodeSocketFloat"),
        ("Spacing", "NodeSocketFloat"), ("Clump", "NodeSocketObject"), ("Seed", "NodeSocketInt"))}
    N = ng.nodes
    gin = N.new("NodeGroupInput"); gout = N.new("NodeGroupOutput")
    grid = N.new("GeometryNodeMeshGrid")

    def verts(size_key, factor):
        div = N.new("ShaderNodeMath"); div.operation = "DIVIDE"
        ng.links.new(gin.outputs[size_key], div.inputs[0]); ng.links.new(gin.outputs["Spacing"], div.inputs[1])
        mul = N.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = factor
        ng.links.new(div.outputs[0], mul.inputs[0])
        return mul.outputs[0]

    ng.links.new(gin.outputs["SizeX"], grid.inputs["Size X"]); ng.links.new(gin.outputs["SizeY"], grid.inputs["Size Y"])
    ng.links.new(verts("SizeX", 1.0), grid.inputs["Vertices X"])
    ng.links.new(verts("SizeY", 1.25), grid.inputs["Vertices Y"])  # rows 25% tighter than hills
    jit = N.new("FunctionNodeRandomValue"); jit.data_type = "FLOAT_VECTOR"
    jit.inputs["Min"].default_value = (-0.035, -0.03, 0.0); jit.inputs["Max"].default_value = (0.035, 0.03, 0.0)
    ng.links.new(gin.outputs["Seed"], jit.inputs["Seed"])
    setp = N.new("GeometryNodeSetPosition")
    ng.links.new(grid.outputs["Mesh"], setp.inputs["Geometry"]); ng.links.new(jit.outputs["Value"], setp.inputs["Offset"])
    rot = N.new("FunctionNodeRandomValue"); rot.data_type = "FLOAT_VECTOR"
    rot.inputs["Min"].default_value = (-0.10, -0.10, 0.0); rot.inputs["Max"].default_value = (0.10, 0.10, 6.283)
    sc = N.new("FunctionNodeRandomValue"); sc.data_type = "FLOAT"
    fmin = next(i for i in sc.inputs if i.name == "Min" and i.type == "VALUE")
    fmax = next(i for i in sc.inputs if i.name == "Max" and i.type == "VALUE")
    fmin.default_value, fmax.default_value = 0.82, 1.14
    oi = N.new("GeometryNodeObjectInfo")
    ng.links.new(gin.outputs["Clump"], oi.inputs["Object"])
    inst = N.new("GeometryNodeInstanceOnPoints")
    ng.links.new(setp.outputs["Geometry"], inst.inputs["Points"])
    ng.links.new(oi.outputs["Geometry"], inst.inputs["Instance"])
    ng.links.new(rot.outputs["Value"], inst.inputs["Rotation"])
    ng.links.new(next(o for o in sc.outputs if o.type == "VALUE"), inst.inputs["Scale"])
    ng.links.new(inst.outputs["Instances"], gout.inputs["Geometry"])
    return ng, {k: v.identifier for k, v in s_in.items()}


def scatter_group():
    """Distribute small grass tufts over bunds and canal banks (density per m²)."""
    ng = bpy.data.node_groups.new("Scatter", "GeometryNodeTree")
    io = ng.interface
    io.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    ids = {n: io.new_socket(n, in_out="INPUT", socket_type=t).identifier for n, t in (
        ("Geometry", "NodeSocketGeometry"), ("Density", "NodeSocketFloat"), ("Tuft", "NodeSocketObject"))}
    N = ng.nodes
    gin = N.new("NodeGroupInput"); gout = N.new("NodeGroupOutput")
    dist = N.new("GeometryNodeDistributePointsOnFaces")
    ng.links.new(gin.outputs["Geometry"], dist.inputs["Mesh"]); ng.links.new(gin.outputs["Density"], dist.inputs["Density"])
    oi = N.new("GeometryNodeObjectInfo"); ng.links.new(gin.outputs["Tuft"], oi.inputs["Object"])
    rot = N.new("FunctionNodeRandomValue"); rot.data_type = "FLOAT_VECTOR"
    rot.inputs["Min"].default_value = (-0.2, -0.2, 0.0); rot.inputs["Max"].default_value = (0.2, 0.2, 6.283)
    sc = N.new("FunctionNodeRandomValue"); sc.data_type = "FLOAT"
    next(i for i in sc.inputs if i.name == "Min" and i.type == "VALUE").default_value = 0.5
    next(i for i in sc.inputs if i.name == "Max" and i.type == "VALUE").default_value = 1.2
    inst = N.new("GeometryNodeInstanceOnPoints")
    ng.links.new(dist.outputs["Points"], inst.inputs["Points"]); ng.links.new(oi.outputs["Geometry"], inst.inputs["Instance"])
    ng.links.new(rot.outputs["Value"], inst.inputs["Rotation"])
    ng.links.new(next(o for o in sc.outputs if o.type == "VALUE"), inst.inputs["Scale"])
    join = N.new("GeometryNodeJoinGeometry")
    ng.links.new(gin.outputs["Geometry"], join.inputs[0]); ng.links.new(inst.outputs["Instances"], join.inputs[0])
    ng.links.new(join.outputs[0], gout.inputs["Geometry"])
    return ng, ids


def add_scatter(ob, ng, ids, density, tuft):
    mod = ob.modifiers.new("grass", "NODES"); mod.node_group = ng
    ins = mod.properties.inputs
    getattr(ins, ids["Density"]).value = float(density); getattr(ins, ids["Tuft"]).value = tuft


# ----------------------------------------------------------------------------- world build
def build(shot: str, density: float, export_plots: Path | None):
    # independent streams: geography (plots/banks), vegetation, landmarks — so palms and
    # groves stay in identical positions in every shot regardless of crop stage
    rng = random.Random(SEED)
    veg = random.Random(SEED + 1)
    land = random.Random(SEED + 2)
    cfg = SHOTS[shot]
    stage = cfg["stage"]
    ripeness = {"young": 0.0, "flowering": 0.12, "mature": 0.88}[stage]
    scn = bpy.context.scene

    m_water, m_earth, m_bed = mat_water(), mat_earth(grass=1.0), mat_earth("canal_bed", grass=0.1)
    m_rice, m_far = mat_rice(ripeness), mat_far_field(ripeness)
    m_trunk = mat_simple("palm_trunk", (0.11, 0.09, 0.075, 1), 0.9)
    m_leaf = mat_simple("palm_leaf", (0.09, 0.14, 0.05, 1), 0.5, translucent=0.25)
    m_dry = mat_simple("palm_dry", (0.20, 0.14, 0.08, 1), 0.8, translucent=0.2)
    m_grass = mat_rice(0.18)
    m_tree = mat_simple("tree", (0.05, 0.11, 0.035, 1), 0.8, translucent=0.15)

    # mud base + water sheet, split by the canal
    def rect(name, x0, x1, y0, y1, z, mat):
        b = bmesh.new()
        v = [b.verts.new(p) for p in ((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z))]
        b.faces.new(v)
        return mesh_obj(name, b, mat)

    far_y = 2600.0
    for x0, x1 in ((-2600.0, CANAL_X0 - 0.35), (CANAL_X1 + 0.35, 2600.0)):
        rect("mud", x0, x1, -400, far_y, -0.02, m_earth)
        rect("water", x0, x1, -400, far_y, 0.06, m_water)
    rect("canal_bed", CANAL_X0 - 0.4, CANAL_X1 + 0.4, -400, far_y, -0.65, m_bed)
    rect("canal_water", CANAL_X0 - 0.4, CANAL_X1 + 0.4, -400, far_y, -0.28, m_water)

    # canal banks (sloped earthen walls, slightly raised)
    bb = bmesh.new()
    for xa, xb, sgn in ((CANAL_X0 - 0.35, CANAL_X0, 1), (CANAL_X1, CANAL_X1 + 0.35, -1)):
        prof = [(xa - 0.9 * sgn if sgn > 0 else xb + 0.9, 0.02), (xa - 0.2 if sgn > 0 else xb + 0.2, 0.2),
                (xb if sgn > 0 else xa, 0.16), ((xb + 0.25) if sgn > 0 else (xa - 0.25), -0.65)]
        rows = []
        ys = [-400.0] + [-60.0 + 1.5 * k for k in range(311)] + [y for y in range(450, int(far_y) + 1, 50)]
        for y in ys:
            near = -60 <= y <= 400
            jx, jz = (0.07, 0.05) if near else (0.0, 0.0)
            rows.append([bb.verts.new((px + rng.uniform(-jx, jx), y, pz + (rng.uniform(-jz, jz) if 0 < k < 3 else 0)))
                         for k, (px, pz) in enumerate(prof)])
        for r in range(len(rows) - 1):
            for i in range(len(prof) - 1):
                bb.faces.new((rows[r][i], rows[r][i + 1], rows[r + 1][i + 1], rows[r + 1][i]))
    banks = mesh_obj("canal_banks", bb, m_earth, smooth=True)

    # plot grid (jittered) on each side of the canal
    plots = []
    bund_near, bund_far = bmesh.new(), bmesh.new()

    def add_bund(p, q, w_top=0.38, w_bot=0.95, h=0.36):
        mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
        bund = bund_near if (NEAR_X[0] - 20 < mx < NEAR_X[1] + 20 and NEAR_Y[0] - 20 < my < NEAR_Y[1] + 60) else bund_far
        d = Vector((q[0] - p[0], q[1] - p[1], 0))
        if d.length < 0.01:
            return
        n = Vector((-d.y, d.x, 0)).normalized()
        P, Q = Vector((p[0], p[1], 0)), Vector((q[0], q[1], 0))
        vs = [bund.verts.new(v) for v in (P - n * w_bot / 2, P - n * w_top / 2 + Vector((0, 0, h)), P + n * w_top / 2 + Vector((0, 0, h)), P + n * w_bot / 2,
                                          Q - n * w_bot / 2, Q - n * w_top / 2 + Vector((0, 0, h)), Q + n * w_top / 2 + Vector((0, 0, h)), Q + n * w_bot / 2)]
        for i in range(3):
            bund.faces.new((vs[i], vs[i + 1], vs[i + 5], vs[i + 4]))

    for side in (-1, 1):
        edge0 = (CANAL_X0 - 0.35) if side < 0 else (CANAL_X1 + 0.35)
        xs = [edge0]
        while abs(xs[-1]) < 1600:
            xs.append(xs[-1] + side * rng.uniform(34, 52))
        ys = [-400.0]
        while ys[-1] < far_y - 200:
            ys.append(ys[-1] + rng.uniform(24, 36))
        jitter = {}
        for i, x in enumerate(xs):
            for j, y in enumerate(ys):
                near = NEAR_X[0] < x < NEAR_X[1] and NEAR_Y[0] < y < NEAR_Y[1]
                a = 0.0 if i == 0 else (1.1 if near else 3.0)
                jitter[(i, j)] = (x + rng.uniform(-a, a), y + rng.uniform(-a, a))
        for i in range(len(xs) - 1):
            for j in range(len(ys) - 1):
                c = [jitter[(i, j)], jitter[(i + 1, j)], jitter[(i + 1, j + 1)], jitter[(i, j + 1)]]
                add_bund(c[0], c[1]); add_bund(c[1], c[2]); add_bund(c[2], c[3]); add_bund(c[3], c[0])
                plots.append((side, i, j, c))
    near_bunds = mesh_obj("bunds_near", bund_near, m_earth, smooth=True)
    mesh_obj("bunds_far", bund_far, m_earth, smooth=True)
    tuft = rice_clump("grass_tuft", "young", veg, h_scale=0.42)
    tuft.data.materials.append(m_grass)
    sng, sids = scatter_group()
    add_scatter(near_bunds, sng, sids, 14.0 * density, tuft)
    add_scatter(banks, sng, sids, 9.0 * density, tuft)

    # vegetation per plot
    # three clump/tone variants: neighbouring plots were transplanted on different days
    offs = (0.0, 0.07, 0.16) if stage != "mature" else (-0.06, 0.0, 0.07)
    clumps = []
    for k, off in enumerate(offs):
        ck = rice_clump(f"rice_clump_{k}", stage, veg, h_scale=(1.0, 0.92, 0.84)[k])
        ck.data.materials.append(mat_rice(min(1.0, max(0.0, ripeness + off))))
        clumps.append(ck)
    ng, ids = rice_field_group()
    spacing = 0.22 / max(density, 0.05) ** 0.5
    for side, i, j, c in plots:
        xs_ = [p[0] for p in c]; ys_ = [p[1] for p in c]
        cx, cy = sum(xs_) / 4, sum(ys_) / 4
        near = NEAR_X[0] < cx < NEAR_X[1] and NEAR_Y[0] < cy < NEAR_Y[1]
        fallow = land.random() < 0.05  # same plots fallow in every shot
        if fallow:
            continue  # a few unplanted/flooded plots read as authentic and break repetition
        if near:
            # inner extents of the jittered quad, inset from the bunds
            sx = (sorted(xs_)[2] - sorted(xs_)[1]) - 1.2; sy = (sorted(ys_)[2] - sorted(ys_)[1]) - 1.2
            if sx < 2 or sy < 2:
                continue
            ob = bpy.data.objects.new(f"rice_{side}_{i}_{j}", bpy.data.meshes.new("e"))
            scn.collection.objects.link(ob)
            ob.location = (cx, cy, 0.0)
            mod = ob.modifiers.new("rice", "NODES"); mod.node_group = ng
            ins = mod.properties.inputs  # Blender 5.x modifier input API
            getattr(ins, ids["SizeX"]).value = float(sx); getattr(ins, ids["SizeY"]).value = float(sy)
            getattr(ins, ids["Spacing"]).value = float(spacing); getattr(ins, ids["Clump"]).value = veg.choices(clumps, weights=(5, 3, 2))[0]
            getattr(ins, ids["Seed"]).value = i * 131 + j * 17 + side
        else:
            b = bmesh.new()
            v = [b.verts.new((p[0], p[1], 0.30 if stage != "young" else 0.22)) for p in c]
            b.faces.new(v)
            mesh_obj("far_plot", b, m_far)

    # palmyra palms along bunds, denser toward mid-distance; tree line on horizon
    for k in range(70):
        side = land.choice((-1, 1))
        x = side * land.uniform(8, 600)
        y = land.uniform(70, 1800)
        if k < 6:  # a few near the canal frame the composition
            x = side * land.uniform(5, 30); y = land.uniform(60, 170)
        palm = palmyra(land, m_trunk, m_leaf, m_dry)
        palm.location = (x, y, 0.3)
    tex = bpy.data.textures.new("treeclouds", "CLOUDS"); tex.noise_scale = 1.4; tex.noise_depth = 4
    # village/tree lines as clustered, layered groves (east y≈2000, west y≈-380)
    for y_base, n in ((2000.0, 190), (-400.0, 170)):
        for c in range(n):
            cx = land.uniform(-1700, 1700)
            cy = y_base + land.uniform(-90, 90) * (1 if y_base > 0 else 0.6)
            for b in range(land.randint(2, 7)):
                t = tree_blob(land, m_tree, tex)
                k = land.uniform(0.6, 1.6)
                t.scale = (t.scale[0] * k, t.scale[1] * k, t.scale[2] * k * land.uniform(0.8, 1.5))
                t.location = (cx + land.uniform(-14, 14), cy + land.uniform(-10, 10), t.scale[2] * land.uniform(0.6, 1.0))
            if land.random() < 0.35:  # palms rising out of groves
                palm = palmyra(land, m_trunk, m_leaf, m_dry)
                palm.location = (cx + land.uniform(-8, 8), cy, 0.3)

    if export_plots:
        near_plots = [
            dict(id=f"P{side:+d}{i:02d}{j:02d}", side=side, ring=[[round(p[0], 2), round(p[1], 2)] for p in c])
            for side, i, j, c in plots
            if NEAR_X[0] < sum(p[0] for p in c) / 4 < NEAR_X[1] and NEAR_Y[0] < sum(p[1] for p in c) / 4 < NEAR_Y[1]
        ]
        export_plots.write_text(json.dumps(dict(seed=SEED, units="m", axes="+Y east, +X north",
                                                canal=[CANAL_X0, CANAL_X1], plots=near_plots), indent=0))
    return cfg


def atmosphere(cfg, shot):
    scn = bpy.context.scene
    world = bpy.data.worlds.new("sky"); scn.world = world
    nt = world.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_disc = True
    sky.sun_size = math.radians(0.6)
    sky.sun_elevation = math.radians(cfg["elev"])
    # Verified on draft renders: rotation 0 points the sun along +Y.
    sky.sun_rotation = math.radians(-cfg["az"])
    sky.altitude = 40.0
    sky.air_density = 1.0
    sky.aerosol_density = 1.25 if cfg["elev"] < 8 else 1.0  # humid delta haze (volume adds the rest)
    sky.ozone_density = 1.0
    bg = nt.nodes.new("ShaderNodeBackground"); bg.inputs["Strength"].default_value = 0.22
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"]); nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # aerial perspective: large homogeneous volume domain (world volume would hide the sky)
    def vol_box(name, size, loc, density, color, aniso):
        b = bmesh.new(); bmesh.ops.create_cube(b, size=1.0)
        ob = mesh_obj(name, b)
        ob.scale = size; ob.location = loc
        m, mnt, mout = new_mat(name)
        pv = mnt.nodes.new("ShaderNodeVolumePrincipled")
        pv.inputs["Density"].default_value = density; pv.inputs["Color"].default_value = color
        pv.inputs["Anisotropy"].default_value = aniso
        mnt.links.new(pv.outputs["Volume"], mout.inputs["Volume"])
        ob.data.materials.append(m)
        return ob

    haze = 0.0004 if cfg["elev"] < 8 else 0.00028
    vol_box("haze", (5200, 5600, 260), (0, 900, 128), haze, (0.85, 0.82, 0.78, 1), 0.55)
    morning = -90 < cfg["az"] < 90
    if shot != "aerial":
        vol_box("ground_mist", (5200, 5000, 5.0), (0, 2560 if morning else -1700, 2.4),
                0.0032 if (morning and cfg["elev"] < 8) else 0.0005,
                (0.95, 0.93, 0.9, 1), 0.4)

    # sparse stratus streaks high up (lit warm from below at low sun)
    b = bmesh.new(); v = [b.verts.new(p) for p in ((-6000, -3000, 1400), (6000, -3000, 1400), (6000, 9000, 1400), (-6000, 9000, 1400))]
    b.faces.new(v)
    cl = mesh_obj("clouds", b)
    m, cnt, cout = new_mat("clouds")
    tc = cnt.nodes.new("ShaderNodeTexCoord"); mp = cnt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.00035, 0.0011, 1.0)
    nz = cnt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Detail"].default_value = 10; nz.inputs["Roughness"].default_value = 0.62
    rp = cnt.nodes.new("ShaderNodeValToRGB"); rp.color_ramp.elements[0].position = 0.55; rp.color_ramp.elements[1].position = 0.78
    tr = cnt.nodes.new("ShaderNodeBsdfTransparent"); dif = cnt.nodes.new("ShaderNodeBsdfTranslucent")
    dif.inputs["Color"].default_value = (1.0, 0.97, 0.94, 1)
    mx = cnt.nodes.new("ShaderNodeMixShader")
    cnt.links.new(tc.outputs["Object"], mp.inputs["Vector"]); cnt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    cnt.links.new(nz.outputs["Fac"], rp.inputs["Fac"]); cnt.links.new(rp.outputs["Color"], mx.inputs["Fac"])
    cnt.links.new(tr.outputs["BSDF"], mx.inputs[1]); cnt.links.new(dif.outputs["BSDF"], mx.inputs[2])
    cnt.links.new(mx.outputs["Shader"], cout.inputs["Surface"])
    cl.data.materials.append(m)


def camera(cfg):
    scn = bpy.context.scene
    c = cfg["cam"]
    cam = bpy.data.cameras.new("cam")
    ob = bpy.data.objects.new("cam", cam); scn.collection.objects.link(ob); scn.camera = ob
    ob.location = c["loc"]
    if c.get("ortho"):
        cam.type = "ORTHO"; cam.ortho_scale = c["scale"]; cam.clip_end = 2000
        ob.rotation_euler = Euler((0.0, 0.0, math.radians(90)))  # north (+X) up, east (+Y) right
        return
    cam.lens = c["lens"]; cam.clip_start = 0.05; cam.clip_end = 8000
    az = math.radians(c["look_az"])
    # look direction in XY: azimuth 0 = +Y (east); positive toward +X (north)
    ob.rotation_euler = Euler((math.radians(90 + c["pitch"]), 0.0, -az))
    if "dof" in c:
        cam.dof.use_dof = True; cam.dof.focus_distance = c["dof"][0]; cam.dof.aperture_fstop = c["dof"][1]


EXPOSURE = 0.0


def render_setup(res: str, samples: int):
    scn = bpy.context.scene
    w, h = (int(v) for v in res.split("x"))
    scn.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"; prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    scn.cycles.device = "GPU"
    scn.cycles.samples = samples
    scn.cycles.use_adaptive_sampling = True
    scn.cycles.use_denoising = True
    scn.cycles.max_bounces = 6; scn.cycles.volume_bounces = 1; scn.cycles.transparent_max_bounces = 8
    scn.render.resolution_x, scn.render.resolution_y, scn.render.resolution_percentage = w, h, 100
    scn.render.image_settings.file_format = "PNG"; scn.render.image_settings.color_depth = "16"
    try:
        scn.view_settings.view_transform = "AgX"
        scn.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    scn.view_settings.exposure = EXPOSURE


def depth_override(near: float = 1.2):
    """Disparity map (near/z, clamped 0..1; 0 = sky) as 16-bit grayscale — parallax shift ∝ 1/z."""
    m, nt, out = new_mat("depth")
    cd = nt.nodes.new("ShaderNodeCameraData")
    dv = nt.nodes.new("ShaderNodeMath"); dv.operation = "DIVIDE"; dv.inputs[0].default_value = near; dv.use_clamp = True
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(cd.outputs["View Z Depth"], dv.inputs[1])
    nt.links.new(dv.outputs[0], em.inputs["Color"]); nt.links.new(em.outputs[0], out.inputs["Surface"])
    scn = bpy.context.scene
    for name in ("haze", "ground_mist", "clouds"):
        if name in bpy.data.objects:
            bpy.data.objects[name].hide_render = True
    scn.view_layers[0].material_override = m
    w = scn.world.node_tree
    for n in w.nodes:
        if n.type == "BACKGROUND":
            n.inputs["Strength"].default_value = 0.0
    scn.cycles.samples = 8; scn.cycles.use_denoising = False
    for vt in ("Raw", "Standard"):
        try:
            scn.view_settings.view_transform = vt; break
        except TypeError:
            continue
    scn.view_settings.look = "None"; scn.view_settings.exposure = 0.0
    scn.render.image_settings.color_mode = "BW"; scn.render.image_settings.color_depth = "16"


def main():
    a = args()
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global EXPOSURE
    density = a.density if a.density is not None else (0.5 if SHOTS[a.shot]["stage"] == "young" else 1.0)
    cfg = build(a.shot, density, out / "plots.json" if a.export_plots else None)
    EXPOSURE = cfg.get("exposure", 0.0)
    atmosphere(cfg, a.shot)
    camera(cfg)
    render_setup(a.res, a.samples)
    tag = f"{a.shot}_{a.res}"
    bpy.context.scene.render.filepath = str(out / f"{tag}.png")
    bpy.ops.render.render(write_still=True)
    print("WROTE", out / f"{tag}.png")
    if a.depth:
        depth_override()
        bpy.context.scene.render.filepath = str(out / f"{tag}_depth.png")
        bpy.ops.render.render(write_still=True)
        print("WROTE", out / f"{tag}_depth.png")


if __name__ == "__main__":
    main()
