"""Procedural vegetation for the KAIROS valley (bpy). Deterministic per seed.

Trees: recursive branching (species architecture, phototropism, gnarl, pipe-model taper) skinned to tapered tubes.
Leaves: authored curved leaf meshes grouped into twig clusters (guava: decussate pairs; mango: tip rosettes;
scrub: small pinnate sprays). A tree object = bark mesh + loose 'leaf points' (attribute leafpt) that a GN
modifier turns into cluster instances, so whole orchards instance cheaply in Cycles.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field, replace

import bpy
import numpy as np
from kw_blend import NT, link_obj, new_material, pbr_sample, tex_coord_scaled


# ----------------------------------------------------------------- species definitions
@dataclass
class Species:
    name: str
    height: tuple[float, float]           # m (min,max) for "mature"; young scales by age
    trunk_len: tuple[float, float]        # m before first split
    leaders: tuple[int, int]
    levels: int
    child_count: tuple[int, int]
    child_angle: tuple[float, float]      # deg from parent
    len_ratio: tuple[float, float]
    up_tropism: float
    droop: float                          # gravitropism on thin branches
    gnarl: float
    trunk_radius: float                   # m at base for mature
    crown_squash: float                   # <1 = wider than tall
    cluster_kind: str
    clusters_per_twig: tuple[int, int]
    bark: str
    leaf_color: tuple[float, float, float]
    leaf_gloss: float
    extra: dict = field(default_factory=dict)


SPECIES = {
    "guava": Species("guava", (3.2, 5.0), (0.45, 0.9), (3, 4), 4, (3, 5), (30, 55), (0.55, 0.75), 0.30, 0.22, 0.22,
                     0.10, 0.85, "guava", (3, 6), "bark_platanus", (0.105, 0.20, 0.045), 0.55, {"along": 0.16}),
    "mango": Species("mango", (6.5, 9.0), (0.9, 1.4), (5, 7), 4, (3, 6), (28, 52), (0.5, 0.68), 0.42, 0.14, 0.14,
                     0.26, 1.25, "mango", (2, 4), "bark_brown_02", (0.035, 0.085, 0.022), 0.30, {"along": 0.2, "leader_len": (0.5, 0.64)}),
    "scrub": Species("scrub", (2.6, 5.0), (0.4, 1.0), (2, 4), 4, (2, 4), (32, 58), (0.55, 0.78), 0.28, 0.22, 0.32,
                     0.08, 1.05, "scrub", (4, 7), "bark_brown_02", (0.05, 0.10, 0.025), 0.5, {"along": 0.14}),
}
# world.json heroTree: an old unpruned seedling guava (7.6-8.2 m, wide drooping crown); same leaves and bark as "guava"
SPECIES["guava_old"] = replace(SPECIES["guava"], height=(8.4, 8.8), trunk_len=(0.9, 1.4), droop=0.32, trunk_radius=0.17,
                               crown_squash=1.0)   # measured crown: r90 3.9 m, centre 5.3-5.5 m, top ~7.6 m


# ----------------------------------------------------------------- leaf + cluster meshes
def leaf_grid(length: float, width: float, kind: str, rng, nu: int = 7, nv: int = 12, res=None):
    """Curved leaf surface. Returns verts (N,3), faces (M,4), uv (N,2). Leaf points along +Y, face up +Z."""
    if res is not None:
        nu, nv = res
    v = np.linspace(0, 1, nv)
    u = np.linspace(-1, 1, nu)
    U, V = np.meshgrid(u, v)
    if kind == "mango":      # lanceolate, acuminate tip, cuneate base
        prof = (V ** 0.55) * (1 - V) ** 1.05
        prof /= prof.max()
    elif kind == "guava":    # elliptic-oblong, rounded/blunt tip
        prof = np.sin(np.pi * np.clip(V, 0, 1)) ** 0.62
        prof *= 0.92 + 0.08 * V
    else:                    # small elliptic leaflet
        prof = np.sin(np.pi * V) ** 0.8
    half = width / 2 * prof
    x = U * half
    y = V * length
    fold = rng.uniform(0.18, 0.32)                               # V-fold along midrib
    curl = rng.uniform(0.15, 0.45) / length                       # droop toward tip
    wav = (0.012 if kind == "mango" else 0.02) * width * np.sin(V * np.pi * rng.uniform(5, 9) + rng.uniform(0, 6)) * np.abs(U)
    z = fold * np.abs(x) - curl * y * y + wav
    if kind == "guava":                                           # wrinkled lamina between veins
        z += 0.004 * np.sin(V * 60) * np.abs(U) * (1 - np.abs(U))
    verts = np.stack([x, y, z], -1).reshape(-1, 3)
    idx = np.arange(nv * nu).reshape(nv, nu)
    faces = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    uvs = np.stack([(U + 1) / 2, V], -1).reshape(-1, 2)
    return verts, faces, uvs


def rot_to(vec_from, vec_to):
    a = np.asarray(vec_from, float); b = np.asarray(vec_to, float)
    a /= np.linalg.norm(a); b /= np.linalg.norm(b)
    v = np.cross(a, b); c = float(a @ b)
    if np.linalg.norm(v) < 1e-8:
        return np.eye(3) if c > 0 else np.diag([1, -1, -1])
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k * (1 / (1 + c))


def rot_axis(axis, ang):
    axis = np.asarray(axis, float); axis /= np.linalg.norm(axis)
    k = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
    return np.eye(3) + math.sin(ang) * k + (1 - math.cos(ang)) * k @ k


class MeshAcc:
    def __init__(self):
        self.v, self.f, self.uv, self.mat = [], [], [], []
        self.n = 0

    def add(self, verts, faces, uvs, mat_index=0):
        self.v.append(verts); self.f.append(faces + self.n); self.uv.append(uvs); self.mat += [mat_index] * len(faces)
        self.n += len(verts)

    def build(self, name: str) -> bpy.types.Mesh:
        V = np.concatenate(self.v).astype(np.float32)
        F = np.concatenate(self.f)
        UV = np.concatenate(self.uv)
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(V)); me.vertices.foreach_set("co", V.ravel())
        nl = F.shape[1]
        me.loops.add(F.size); me.loops.foreach_set("vertex_index", F.ravel().astype(np.int32))
        me.polygons.add(len(F))
        me.polygons.foreach_set("loop_start", np.arange(0, F.size, nl, dtype=np.int32))
        me.polygons.foreach_set("loop_total", np.full(len(F), nl, dtype=np.int32))
        me.polygons.foreach_set("use_smooth", np.ones(len(F), bool))
        me.polygons.foreach_set("material_index", np.asarray(self.mat, dtype=np.int32))
        uv = me.uv_layers.new(name="UVMap"); uv.data.foreach_set("uv", UV[F.ravel()].ravel())
        me.update(calc_edges=True)
        return me


def tube(points: np.ndarray, radii: np.ndarray, sides: int, acc: MeshAcc, v_scale: float = 1.0):
    """Skin a polyline into a tapered tube (parallel-transport frames). UV: u around, v along (metres*v_scale)."""
    n = len(points)
    t = np.gradient(points, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True)
    ref = np.array([0, 0, 1.0]) if abs(t[0][2]) < 0.9 else np.array([1.0, 0, 0])
    nrm = np.cross(t[0], ref); nrm /= np.linalg.norm(nrm)
    rings, ang = [], np.linspace(0, 2 * np.pi, sides, endpoint=False)
    for i in range(n):
        if i:
            b = np.cross(t[i - 1], t[i])
            if np.linalg.norm(b) > 1e-6:
                nrm = rot_axis(b, math.acos(np.clip(t[i - 1] @ t[i], -1, 1))) @ nrm
        bn = np.cross(t[i], nrm)
        rings.append(points[i] + radii[i] * (np.cos(ang)[:, None] * nrm + np.sin(ang)[:, None] * bn))
    verts = np.concatenate(rings)
    idx = np.arange(n * sides).reshape(n, sides)
    faces = np.stack([idx[:-1], np.roll(idx[:-1], -1, 1), np.roll(idx[1:], -1, 1), idx[1:]], -1).reshape(-1, 4)
    seglen = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    uvs = np.stack([np.tile(np.arange(sides) / sides, n), np.repeat(seglen * v_scale, sides)], -1)
    acc.add(verts, faces, uvs)


def build_cluster(kind: str, rng, variant: int, res=(7, 12)) -> MeshAcc:
    """A twig with leaves, origin at twig base, pointing +Y (outward)."""
    acc = MeshAcc()
    if kind == "guava":
        tw_len, pairs, L, W = rng.uniform(0.22, 0.34), int(rng.integers(3, 6)), (0.075, 0.12), (0.035, 0.055)
    elif kind == "mango":
        tw_len, pairs, L, W = rng.uniform(0.18, 0.3), 0, (0.16, 0.27), (0.035, 0.06)
    else:
        tw_len, pairs, L, W = rng.uniform(0.22, 0.34), int(rng.integers(7, 12)), (0.045, 0.065), (0.014, 0.022)
    pts = np.stack([rng.normal(0, 0.008, 6).cumsum(), np.linspace(0, tw_len, 6), np.linspace(0, -0.02, 6) + rng.normal(0, 0.006, 6).cumsum()], -1)
    tube(pts, np.linspace(0.004, 0.0015, 6), 4, acc)
    acc.mat[-len(acc.f[-1]):] = [1] * len(acc.f[-1])                 # twig uses bark slot
    leaves = []
    if kind in ("guava", "scrub"):
        for i in range(pairs):
            t = 0.25 + 0.75 * i / max(1, pairs - 1)
            base = np.interp(t, np.linspace(0, 1, 6), np.arange(6))
            p = pts[int(min(base, 4))] * (1 - base % 1) + pts[int(min(base, 4)) + 1] * (base % 1)
            rot = (i % 2) * (math.pi / 2) if kind == "guava" else 0.0      # decussate vs distichous
            for side in (-1, 1):
                leaves.append((p, side * math.radians(rng.uniform(50, 75)), rot, rng.uniform(*L) * (0.75 + 0.25 * t), rng.uniform(*W)))
        leaves.append((pts[-1], 0.0, 0.0, rng.uniform(*L) * 0.9, rng.uniform(*W)))
    else:                                                                    # mango rosette at the tip
        for i in range(int(rng.integers(9, 17))):
            leaves.append((pts[-1], math.radians(rng.uniform(45, 110)), i * 2.39996 + rng.normal(0, 0.2), rng.uniform(*L), rng.uniform(*W)))
    for p, splay, roll, Ll, Ww in leaves:
        v, f, uv = leaf_grid(Ll, Ww, kind, rng, res=res)
        R = rot_axis([0, 1, 0], roll) @ rot_axis([0, 0, 1], splay) @ rot_axis([1, 0, 0], math.radians(rng.uniform(-35, 10)))
        acc.add(v @ R.T + p, f, uv, 0)
    return acc


def leaf_material(name: str, sp: Species, bronze: bool = False):
    m, nt = new_material(name)
    out = nt.n("ShaderNodeOutputMaterial")
    uv = nt.n("ShaderNodeUVMap", uv_map="UVMap")
    sep = nt.n("ShaderNodeSeparateXYZ"); nt.l(uv.outputs["UV"], sep.inputs[0])
    du = nt.math("ABSOLUTE", nt.math("SUBTRACT", sep.outputs["X"], 0.5))
    midrib = nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", nt.math("SUBTRACT", du, 0.012), 60.0, clamp=True))
    n_veins = 14.0 if sp.name == "guava" else (22.0 if sp.name == "mango" else 6.0)
    lat = nt.math("FRACT", nt.math("MULTIPLY", nt.math("SUBTRACT", sep.outputs["Y"], nt.math("MULTIPLY", du, 0.9)), n_veins))
    lat = nt.math("POWER", nt.math("ABSOLUTE", nt.math("SUBTRACT", lat, 0.5)), 1.0)
    vein = nt.math("MULTIPLY", nt.math("SUBTRACT", lat, 0.44), 14.0, clamp=True)
    vein = nt.math("MULTIPLY", vein, nt.math("SUBTRACT", 1.0, nt.math("MULTIPLY", du, 1.6), clamp=True))
    veins = nt.math("MAXIMUM", midrib, vein)
    oi = nt.n("ShaderNodeObjectInfo")
    tc = nt.n("ShaderNodeTexCoord")
    mott = nt.n("ShaderNodeTexNoise", inputs={"Scale": 35.0, "Detail": 4.0}); nt.l(tc.outputs["UV"], mott.inputs["Vector"])
    c0 = sp.leaf_color
    base = nt.mix(oi.outputs["Random"], (c0[0] * 0.85, c0[1] * 0.9, c0[2] * 0.85, 1), (c0[0] * 1.2, c0[1] * 1.1, c0[2] * 1.0, 1))
    if bronze:
        base = nt.mix(0.85, base, (0.16, 0.06, 0.03, 1))
    base = nt.mix(nt.math("MULTIPLY", mott.outputs["Fac"], 0.25), base, (c0[0] * 1.5, c0[1] * 1.3, c0[2] * 0.7, 1))
    col = nt.mix(nt.math("MULTIPLY", veins, 0.45), base, (c0[0] * 1.9, c0[1] * 1.7, c0[2] * 1.2, 1))
    geo = nt.n("ShaderNodeNewGeometry")
    col = nt.mix(nt.math("MULTIPLY", geo.outputs["Backfacing"], 0.55), col, (c0[0] * 1.6 + 0.02, c0[1] * 1.45 + 0.02, c0[2] * 1.3 + 0.02, 1))
    bsdf = nt.n("ShaderNodeBsdfPrincipled", inputs={"Roughness": sp.leaf_gloss, "Specular IOR Level": 0.45})
    nt.l(col, bsdf.inputs["Base Color"])
    bump = nt.n("ShaderNodeBump", inputs={"Strength": 0.35, "Distance": 0.0008}); nt.l(veins, bump.inputs["Height"])
    nt.l(bump.outputs["Normal"], bsdf.inputs["Normal"])
    tr = nt.n("ShaderNodeBsdfTranslucent")
    nt.l(nt.mix(1.0, col, (1.35, 1.45, 0.75, 1), blend="MULTIPLY"), tr.inputs["Color"])
    mix = nt.n("ShaderNodeMixShader", inputs={0: 0.28})
    nt.l(bsdf.outputs[0], mix.inputs[1]); nt.l(tr.outputs[0], mix.inputs[2])
    nt.l(mix.outputs[0], out.inputs["Surface"])
    return m


def bark_material(name: str, asset: str):
    m, nt = new_material(name)
    out = nt.n("ShaderNodeOutputMaterial")
    bsdf = nt.n("ShaderNodeBsdfPrincipled")
    nt.l(bsdf.outputs[0], out.inputs["Surface"])
    vec = tex_coord_scaled(nt, 1.6)
    t = pbr_sample(nt, asset, vec)
    nt.l(t["diff"], bsdf.inputs["Base Color"]); nt.l(t["rough"], bsdf.inputs["Roughness"])
    nm = nt.n("ShaderNodeNormalMap", inputs={"Strength": 1.0}, uv_map="UVMap"); nt.l(t["nor"], nm.inputs["Color"]); nt.l(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return m


# ----------------------------------------------------------------- tree architecture
def grow_tree(sp: Species, rng, age: float):
    """Returns (branches: list[(points, radii, level)], twig_tips: list[(pos, dir)])."""
    H = rng.uniform(*sp.height) * (0.45 + 0.55 * age)
    branches, tips = [], []

    def grow(p0, d, length, r0, level):
        nseg = max(4, int(8 - level))
        pts, dirv = [p0], d / np.linalg.norm(d)
        for _ in range(nseg):
            dirv = dirv + rng.normal(0, sp.gnarl * (0.6 + 0.3 * level), 3) * 0.35
            dirv = dirv + np.array([0, 0, sp.up_tropism * (0.5 if level == 0 else 0.3)])
            dirv = dirv - np.array([0, 0, sp.droop * level * 0.18])
            dirv /= np.linalg.norm(dirv)
            pts.append(pts[-1] + dirv * length / nseg)
        pts = np.array(pts)
        radii = np.linspace(r0, r0 * 0.55, len(pts))
        branches.append((pts, radii, level))
        if level >= sp.levels - 1:
            seglen = np.linalg.norm(np.diff(pts, axis=0), axis=1).sum()
            for t in np.arange(0.35, 1.0, sp.extra.get("along", 0.2) / max(seglen, 1e-3)):
                i = int(t * (len(pts) - 1))
                tips.append((pts[i], dirv + rng.normal(0, 0.6, 3)))
        if level >= sp.levels:
            tips.append((pts[-1], dirv))
            for k in range(int(rng.integers(1, 3))):          # side twigs near the end
                i = len(pts) - 1 - k - 1
                tips.append((pts[max(i, 1)], dirv + rng.normal(0, 0.5, 3)))
            return
        n = int(rng.integers(*sp.child_count)) + (1 if level == 0 else 0)
        phi = rng.uniform(0, 2 * np.pi)
        for c in range(n):
            t = rng.uniform(0.35, 0.95) if level else rng.uniform(0.55, 1.0)
            idx = min(int(t * (len(pts) - 1)), len(pts) - 2)
            base = pts[idx]
            tdir = pts[idx + 1] - pts[idx]; tdir /= np.linalg.norm(tdir)
            phi += 2.39996 + rng.normal(0, 0.3)
            ang = math.radians(rng.uniform(*sp.child_angle))
            perp = np.cross(tdir, [0.0, 0.0, 1.0] if abs(tdir[2]) < 0.95 else [1.0, 0.0, 0.0]); perp /= np.linalg.norm(perp)
            perp = rot_axis(tdir, phi) @ perp
            cd = math.cos(ang) * tdir + math.sin(ang) * perp
            lr = rng.uniform(*sp.len_ratio) * (1 - 0.3 * t)
            grow(base, cd, length * lr, max(radii[idx] * lr ** 1.1 * 0.9, 0.004), level + 1)

    r0 = sp.trunk_radius * (0.35 + 0.65 * age)
    tl = rng.uniform(*sp.trunk_len) * (0.6 + 0.4 * age)
    trunk = np.array([[0, 0, -0.15], [rng.normal(0, 0.03), rng.normal(0, 0.03), tl * 0.5], [rng.normal(0, 0.06), rng.normal(0, 0.06), tl]])
    branches.append((trunk, np.array([r0 * 1.25, r0 * 1.0, r0 * 0.9]), 0))
    nl = int(rng.integers(*sp.leaders))
    crown_h = (H - tl)
    for i in range(nl):
        a = 2 * np.pi * i / nl + rng.normal(0, 0.35)
        spread = math.radians(rng.uniform(22, 42)) / sp.crown_squash
        d = np.array([math.cos(a) * math.sin(spread), math.sin(a) * math.sin(spread), math.cos(spread)])
        grow(trunk[-1], d, crown_h * rng.uniform(*sp.extra.get("leader_len", (0.62, 0.8))), r0 * 0.8 / math.sqrt(nl) * 1.3, 1)
    return branches, tips


def tree_object(name: str, sp: Species, rng, age: float, col, mats: dict, cluster_count: int):
    branches, tips = grow_tree(sp, rng, age)
    acc = MeshAcc()
    for pts, radii, level in branches:
        tube(pts, radii, 10 if level == 0 else (7 if level == 1 else 5), acc, v_scale=1.0)
    me = acc.build(name)
    me.materials.append(mats["bark"])
    # leaf points (loose verts) with cluster index / rotation / scale attributes
    per = rng.integers(*sp.clusters_per_twig, size=len(tips))
    P, D = [], []
    for (p, d), k in zip(tips, per):
        for _ in range(int(k)):
            P.append(p + rng.normal(0, 0.12 if sp.name != "scrub" else 0.08, 3)); D.append(d + rng.normal(0, 0.45, 3))
    P = np.array(P); D = np.array(D); D /= np.linalg.norm(D, axis=1, keepdims=True)
    n0 = len(me.vertices)
    me.vertices.add(len(P)); co = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3); co[n0:] = P; me.vertices.foreach_set("co", co.ravel())
    lp = me.attributes.new("leafpt", "BOOLEAN", "POINT"); flags = np.zeros(len(me.vertices), bool); flags[n0:] = True; lp.data.foreach_set("value", flags)
    ci = me.attributes.new("cl", "INT", "POINT"); idx = np.zeros(len(me.vertices), np.int32); idx[n0:] = rng.integers(0, cluster_count, len(P)); ci.data.foreach_set("value", idx)
    # euler that rotates +Y (cluster axis) onto D, with random roll
    eul = np.zeros((len(me.vertices), 3), np.float32)
    yaw = np.arctan2(-D[:, 0], D[:, 1]); pitch = np.arcsin(np.clip(D[:, 2], -1, 1))
    eul[n0:, 0] = pitch; eul[n0:, 1] = rng.uniform(-math.pi, math.pi, len(P)); eul[n0:, 2] = yaw
    ra = me.attributes.new("crot", "FLOAT_VECTOR", "POINT"); ra.data.foreach_set("vector", eul.ravel())
    sc = np.ones(len(me.vertices), np.float32); sc[n0:] = rng.uniform(0.8, 1.2, len(P)) * (0.85 + 0.15 * age)
    sa = me.attributes.new("cscale", "FLOAT", "POINT"); sa.data.foreach_set("value", sc)
    ob = link_obj(name, me, col)
    ob["leaf_clusters"] = int(len(P))
    return ob


def leaf_instancer_group(cluster_col) -> bpy.types.GeometryNodeTree:
    name = f"GN_leaves_{cluster_col.name}"
    ng = bpy.data.node_groups.get(name)
    if ng:
        return ng
    ng = bpy.data.node_groups.new(name, "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    N, Lk = ng.nodes, ng.links
    gi, go = N.new("NodeGroupInput"), N.new("NodeGroupOutput")
    sel = N.new("GeometryNodeInputNamedAttribute"); sel.data_type = "BOOLEAN"; sel.inputs["Name"].default_value = "leafpt"
    m2p = N.new("GeometryNodeMeshToPoints")
    Lk.new(gi.outputs[0], m2p.inputs["Mesh"]); Lk.new(sel.outputs["Attribute"], m2p.inputs["Selection"])
    ci = N.new("GeometryNodeCollectionInfo"); ci.inputs["Collection"].default_value = cluster_col
    ci.inputs["Separate Children"].default_value = True; ci.inputs["Reset Children"].default_value = True
    iop = N.new("GeometryNodeInstanceOnPoints"); iop.inputs["Pick Instance"].default_value = True
    a_i = N.new("GeometryNodeInputNamedAttribute"); a_i.data_type = "INT"; a_i.inputs["Name"].default_value = "cl"
    a_r = N.new("GeometryNodeInputNamedAttribute"); a_r.data_type = "FLOAT_VECTOR"; a_r.inputs["Name"].default_value = "crot"
    a_s = N.new("GeometryNodeInputNamedAttribute"); a_s.data_type = "FLOAT"; a_s.inputs["Name"].default_value = "cscale"
    e2r = N.new("FunctionNodeEulerToRotation")
    Lk.new(m2p.outputs["Points"], iop.inputs["Points"]); Lk.new(ci.outputs["Instances"], iop.inputs["Instance"])
    Lk.new(a_i.outputs["Attribute"], iop.inputs["Instance Index"]); Lk.new(a_r.outputs["Attribute"], e2r.inputs["Euler"])
    Lk.new(e2r.outputs["Rotation"], iop.inputs["Rotation"]); Lk.new(a_s.outputs["Attribute"], iop.inputs["Scale"])
    dl = N.new("GeometryNodeDeleteGeometry"); dl.domain = "POINT"
    Lk.new(gi.outputs[0], dl.inputs["Geometry"]); Lk.new(sel.outputs["Attribute"], dl.inputs["Selection"])
    rz = N.new("GeometryNodeRealizeInstances")
    Lk.new(iop.outputs["Instances"], rz.inputs["Geometry"])
    j = N.new("GeometryNodeJoinGeometry")
    Lk.new(rz.outputs["Geometry"], j.inputs[0]); Lk.new(dl.outputs["Geometry"], j.inputs[0])
    Lk.new(j.outputs[0], go.inputs[0])
    return ng


LODS = {"full": {"res": (7, 12), "keep": 1, "grow": 1.0}, "mid": {"res": (4, 6), "keep": 1, "grow": 1.0}, "lite": {"res": (3, 4), "keep": 3, "grow": 1.5}}


def build_species_prototypes(sp_name: str, rng, proto_root, n_mature: int, n_young: int, lods=("full", "mid", "lite")):
    """Cluster + tree prototypes per LOD. The same tree architecture (index i) exists in every LOD collection,
    so a scatter point can switch LOD by distance without changing the tree. Returns {lod: tree collection}."""
    from kw_blend import collection
    sp = SPECIES[sp_name]
    bark = bpy.data.materials.get(f"M_bark_{sp.bark}") or bark_material(f"M_bark_{sp.bark}", sp.bark)
    leaf = bpy.data.materials.get(f"M_leaf_{sp_name}") or leaf_material(f"M_leaf_{sp_name}", sp)
    leaf_b = (bpy.data.materials.get(f"M_leaf_{sp_name}_flush") or leaf_material(f"M_leaf_{sp_name}_flush", sp, bronze=True)) if sp_name == "mango" else None
    n_cl = 6
    seeds = rng.integers(0, 2**31, n_cl)
    tree_seeds = rng.integers(0, 2**31, n_mature + n_young)
    ages = [float(rng.uniform(0.85, 1.0)) if i < n_mature else float(rng.uniform(0.35, 0.55)) for i in range(n_mature + n_young)]
    out = {}
    for lod in lods:
        cfg = LODS[lod]
        ccol = collection(f"_clusters_{sp_name}_{lod}", proto_root)
        for i in range(n_cl):
            acc = build_cluster(sp.cluster_kind, np.random.default_rng(seeds[i]), i, res=cfg["res"])
            me = acc.build(f"cluster_{sp_name}_{lod}_{i}")
            me.materials.append(leaf_b if (leaf_b is not None and i == n_cl - 1) else leaf)
            me.materials.append(bark)
            link_obj(f"cluster_{sp_name}_{lod}_{i}", me, ccol)
        tcol = collection(f"_trees_{sp_name}_{lod}", proto_root)
        ng = leaf_instancer_group(ccol)
        for i, (ts, age) in enumerate(zip(tree_seeds, ages)):
            ob = tree_object(f"tree_{sp_name}_{lod}_{i:02d}", sp, np.random.default_rng(ts), age, tcol, {"bark": bark}, n_cl)
            if cfg["keep"] > 1:
                me = ob.data
                lp = np.zeros(len(me.vertices), bool); me.attributes["leafpt"].data.foreach_get("value", lp)
                sc = np.zeros(len(me.vertices), np.float32); me.attributes["cscale"].data.foreach_get("value", sc)
                idx = np.flatnonzero(lp); keep = idx[::cfg["keep"]]
                lp[:] = False; lp[keep] = True; sc[keep] *= cfg["grow"]
                me.attributes["leafpt"].data.foreach_set("value", lp); me.attributes["cscale"].data.foreach_set("value", sc)
            ob["age"] = age
            mod = ob.modifiers.new("leaves", "NODES"); mod.node_group = ng
        out[lod] = tcol
    return out
