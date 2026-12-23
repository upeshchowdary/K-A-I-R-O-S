"""The two other crops of the opening: a ripe tomato on wet red earth, and a green chilli on a dark banana leaf that reddens. 1 unit = 1 cm.
python crops.py tomato|chilli|together OUT_DIR W H SPP FRAMES [--portrait] [--draft]     FRAMES: 0-63 or 0,20,40. Existing frames are skipped."""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Euler, Matrix, Vector
import model as M, light

A = [a for a in sys.argv[1:] if not a.startswith("--")]; PORT = "--portrait" in sys.argv; DRAFT = "--draft" in sys.argv
KIND, OUT, W, H, SPP = A[0], os.path.abspath(A[1]), int(A[2]), int(A[3]), int(A[4]); os.makedirs(OUT, exist_ok=True); N = 64
FR = list(range(*(lambda a: (int(a[0]), int(a[1]) + 1))(A[5].split("-")))) if "-" in A[5] else [int(x) for x in A[5].split(",")]
FR.sort(key=lambda f: next((i for i, k in enumerate((16, 8, 4, 2, 1)) if f % k == 0 or f == N - 1)))
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection; rng = np.random.default_rng(7)
sm = M.smooth; fbm = M.fbm; TAU = 2 * math.pi
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
ease = lambda x: x * x * (3 - 2 * x); cl = lambda x: max(0.0, min(1.0, x)); seg = lambda t, a, b: ease(cl((t - a) / (b - a))); mix = lambda a, b, t: a + (b - a) * t


# ---- small node helpers --------------------------------------------------------------------------------------------
class Nodes:
    def __init__(s, name): s.m = bpy.data.materials.new(name); s.nt = M.nodes(s.m); s.N = s.nt.nodes; s.K = s.nt.links; s.o = s.N.new("ShaderNodeOutputMaterial"); s.b = s.N.new("ShaderNodeBsdfPrincipled"); s.K.new(s.b.outputs[0], s.o.inputs[0]); s.co = s.N.new("ShaderNodeTexCoord")
    def set(s, **k):
        for a, v in k.items():
            i = s.b.inputs[a.replace("_", " ")]
            if hasattr(v, "node"): s.K.new(v, i)
            else: i.default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 and i.type == "RGBA" else v
        return s
    def attr(s, k): n = s.N.new("ShaderNodeAttribute"); n.attribute_name = k; return n.outputs["Fac"]
    def noise(s, scale, detail=6, rough=.6, dist=0.0, stretch=None):
        n = s.N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = rough; n.inputs["Distortion"].default_value = dist; v = s.co.outputs["Object"]
        if stretch: mp = s.N.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch; s.K.new(v, mp.inputs[0]); v = mp.outputs[0]
        s.K.new(v, n.inputs["Vector"]); return n.outputs[0]
    def ramp(s, fac, stops):
        r = s.N.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
        while len(e) < len(stops): e.new(.5)
        for el, (p, c) in zip(e, stops): el.position = p; el.color = (*c, 1) if isinstance(c, tuple) else (c, c, c, 1)
        s.K.new(fac, r.inputs[0]); return r.outputs[0]
    def mix(s, fac, a, b, mode="MIX"):
        n = s.N.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = mode
        for k, v in ((0, fac), (6, a), (7, b)):
            if hasattr(v, "node"): s.K.new(v, n.inputs[k])
            elif k: n.inputs[k].default_value = (*v, 1)
            else: n.inputs[k].default_value = v
        return n.outputs[2]
    def bump(s, h, strength, dist, prev=None):
        n = s.N.new("ShaderNodeBump"); n.inputs["Strength"].default_value = strength; n.inputs["Distance"].default_value = dist; s.K.new(h, n.inputs["Height"]); prev and s.K.new(prev, n.inputs["Normal"]); return n.outputs[0]


def water():
    n = Nodes("water"); n.set(Base_Color=(1., 1., 1.), Roughness=.0, IOR=1.333, Transmission_Weight=1.0); return n.m


def quads(nv, nu): i = np.arange((nv - 1) * nu).reshape(nv - 1, nu)[:, :-1]; return np.stack([i, i + 1, i + nu + 1, i + nu], -1).reshape(-1, 4)


def add(name, parts, mat, parent=None):
    ob = M.to_mesh(name, parts, mat); col.objects.link(ob)
    if parent: ob.parent = parent
    return ob


def drops(P, Nn, R, seed, flat=.74, seat=.16, fine=False):
    """Water on skin: small beads are round, big ones flatten, wander from a circle and lean downhill. Each is a closed lens."""
    r = np.random.default_rng(seed); nu, nv = (9, 6) if fine else (30, 16) if not DRAFT else (14, 9); U, V = np.meshgrid(np.linspace(0, TAU, nu), np.linspace(0, math.pi, nv)); parts = []; F = quads(nv, nu)
    for p, n, a in zip(P, Nn, R):
        g = np.array([0, 0, -1.]) + n * n[2]; gl = np.linalg.norm(g); t = g / gl if gl > .08 else unit(np.cross(n, [.3, .9, .2])); b = np.cross(n, t); big = float(np.clip((a - .045) / .12, 0, 1)); ph = r.uniform(0, TAU, 4)
        w = 1 + (.05 + .13 * big) * np.sin(2 * U + ph[0]) + (.03 + .10 * big) * np.sin(3 * U + ph[1]) + .06 * big * np.sin(5 * U + ph[2]); h = (flat - .26 * big) * r.uniform(.88, 1.08); long_ = 1 + big * min(gl * 1.4, 1) * r.uniform(.05, .60)
        x, y, z = a * w * long_ * np.sin(V) * np.cos(U), a * w / long_ ** .4 * np.sin(V) * np.sin(U), a * h * np.cos(V) * (1 + .30 * big * min(gl, 1) * np.cos(U) * np.sin(V))
        q = p + n * (a * h * seat) + x[..., None] * t + y[..., None] * b + z[..., None] * n; parts.append((q.reshape(-1, 3), F, {}))
    return parts


def seats(co, no, want, sizes, keep, gap=1.12, seed=3):
    """Spread bead positions over a surface without overlaps, big ones first."""
    r = np.random.default_rng(seed); w = keep / keep.sum(); idx = r.choice(len(co), min(want * 5, 20000), p=w); sz = np.sort(sizes(r, len(idx)))[::-1]; P, Nn, R = [], [], []
    for i, a in zip(idx, sz):
        p = co[i]
        if P and (np.linalg.norm(np.array(P) - p, axis=1) < (np.array(R) + a) * gap).any(): continue
        P.append(p); Nn.append(no[i]); R.append(a)
        if len(P) >= want: break
    return np.array(P), np.array(Nn), np.array(R)


def normals(V, nv, nu):
    G = V.reshape(nv, nu, 3); du = np.gradient(G, axis=1); dv = np.gradient(G, axis=0); return unit(np.cross(du, dv).reshape(-1, 3))


def hairs(P, D, L, rad, mat, parent=None, seed=1):
    r = np.random.default_rng(seed); n = len(P); k = 4; t = np.linspace(0, 1, k)[None, :, None]; b = r.normal(0, .35, (n, 3))
    pts = P[:, None] + L[:, None, None] * (D[:, None] * t + b[:, None] * t ** 2 * .5); cu = bpy.data.hair_curves.new("hair"); cu.add_curves([k] * n); cu.points.foreach_set("position", pts.astype(np.float32).ravel()); cu.points.foreach_set("radius", np.tile(rad * (1 - np.linspace(0, .85, k)), n).astype(np.float32)); cu.materials.append(mat)
    ob = bpy.data.objects.new("hair", cu); col.objects.link(ob); ob.parent = parent; return ob


def scatter(name, objs, P, rot, scl, kind):
    lib = bpy.data.collections.new(name); [lib.objects.link(o) for o in objs]; me = bpy.data.meshes.new(name); me.vertices.add(len(P)); me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    for nm, ty, key, val in (("rot", "FLOAT_VECTOR", "vector", rot), ("scl", "FLOAT_VECTOR", "vector", scl), ("kind", "INT", "value", kind)):
        me.attributes.new(nm, ty, "POINT").data.foreach_set(key, val.astype(np.int32 if ty == "INT" else np.float32).ravel())
    ob = bpy.data.objects.new(name, me); col.objects.link(ob); ng = bpy.data.node_groups.new(name, "GeometryNodeTree"); ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry"); ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    Q = ng.nodes.new; gi, go, mp, ins, ci, er = Q("NodeGroupInput"), Q("NodeGroupOutput"), Q("GeometryNodeMeshToPoints"), Q("GeometryNodeInstanceOnPoints"), Q("GeometryNodeCollectionInfo"), Q("FunctionNodeEulerToRotation"); K = ng.links.new
    ci.inputs[0].default_value = lib; ci.inputs["Separate Children"].default_value = True; ci.inputs["Reset Children"].default_value = True; ins.inputs["Pick Instance"].default_value = True
    def at(nm, ty): a = Q("GeometryNodeInputNamedAttribute"); a.data_type = ty; a.inputs[0].default_value = nm; return a.outputs[0]
    K(at("rot", "FLOAT_VECTOR"), er.inputs[0]); K(gi.outputs[0], mp.inputs[0]); K(mp.outputs[0], ins.inputs["Points"]); K(ci.outputs[0], ins.inputs["Instance"]); K(at("kind", "INT"), ins.inputs["Instance Index"]); K(er.outputs[0], ins.inputs["Rotation"]); K(at("scl", "FLOAT_VECTOR"), ins.inputs["Scale"]); K(ins.outputs[0], go.inputs[0]); ob.modifiers.new("s", "NODES").node_group = ng; return ob


def softbox(name, pos, look, w, h, power, color, spread=120, seen=True):
    l = bpy.data.lights.new(name, "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = w, h; l.energy = power; l.color = color; l.spread = math.radians(spread); o = bpy.data.objects.new(name, l); col.objects.link(o); o.location = pos; o.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat("-Z", "Y").to_euler(); o.visible_glossy = seen
    if seen:
        l.use_nodes = True; nt = l.node_tree; em = next(n for n in nt.nodes if n.type == "EMISSION"); ge = nt.nodes.new("ShaderNodeNewGeometry"); sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(ge.outputs["Parametric"], sp.inputs[0]); hold = []
        for ax in (0, 1):
            m = nt.nodes.new("ShaderNodeMath"); m.operation = "PINGPONG"; m.inputs[1].default_value = .5; nt.links.new(sp.outputs[ax], m.inputs[0]); q = nt.nodes.new("ShaderNodeMapRange"); q.interpolation_type = "SMOOTHERSTEP"; q.inputs[1].default_value = 0; q.inputs[2].default_value = .5; nt.links.new(m.outputs[0], q.inputs[0]); hold.append(q.outputs[0])
        mu = nt.nodes.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; nt.links.new(hold[0], mu.inputs[0]); nt.links.new(hold[1], mu.inputs[1]); g2 = nt.nodes.new("ShaderNodeMath"); g2.operation = "MULTIPLY"; g2.inputs[1].default_value = 3.2; nt.links.new(mu.outputs[0], g2.inputs[0]); nt.links.new(g2.outputs[0], em.inputs["Strength"])
    return o


def room(c, s): w = bpy.data.worlds.new("room"); sc.world = w; w.use_nodes = True; b = w.node_tree.nodes["Background"]; b.inputs[0].default_value = (*c, 1); b.inputs[1].default_value = s


# ---- tomato ----------------------------------------------------------------------------------------------------------
TILT = math.radians(13)
def tomato():
    R, Hh = 2.86, 2.40; nu, nv = (1300, 900) if not DRAFT else (420, 300)
    U, V = np.meshgrid(np.linspace(0, TAU, nu), np.linspace(1e-4, math.pi, nv)); c, s = np.cos(V), np.sin(V)
    lobe = .5 + .5 * np.cos(U * 5 + .7 + .5 * np.sin(U)); shoulder = np.exp(-((V - .62) / .42) ** 2)
    r = R * s ** .93 * (1 - .030 * shoulder * (1 - lobe)) * (1 + .018 * np.sin(U + 1) + .012 * np.sin(2 * U + 2))
    z = Hh * np.sign(c) * np.abs(c) ** .90 - .62 * np.exp(-(r / .78) ** 2) * (c > 0) * (1 + .22 * (lobe - .5)) + .13 * np.exp(-(r / .5) ** 2) * (c < 0) - .10 * (1 - lobe) * np.exp(-((r - 1.3) / .7) ** 2) * (c > 0)
    big = (fbm(np.cos(U) * s * 1.3 + 6, np.sin(U) * s * 1.3 + 6 + c, 4) - .47); r = r * (1 + .022 * big)
    P = np.stack([r * np.cos(U), r * np.sin(U), z], -1).reshape(-1, 3)
    body = bpy.data.objects.new("tomato", None); col.objects.link(body)
    streak = fbm(U * 9, V * 1.1 + 3, 8) ; ring = np.exp(-(r / 1.15) ** 2) * (c > 0)
    n = Nodes("skin"); ob = add("skin", [(P, quads(nv, nu), {"ring": ring.ravel(), "streak": streak.ravel()})], n.m, body)
    # deep red skin over wet flesh, paler where it was shaded by the calyx, with the fine gold flecks ripe fruit has
    base = n.ramp(n.noise(.55, 4, .5), [(.3, (.245, .0030, .0030)), (.7, (.375, .0068, .0045))]); base = n.mix(n.ramp(n.attr("streak"), [(.52, 0.), (.80, .16)]), base, (.50, .034, .008)); base = n.mix(n.ramp(n.attr("ring"), [(.30, 0.), (1., .50)]), base, (.46, .075, .014))
    vo = n.N.new("ShaderNodeTexVoronoi"); vo.inputs["Scale"].default_value = 9.5; n.K.new(n.co.outputs["Object"], vo.inputs["Vector"]); base = n.mix(n.ramp(vo.outputs["Distance"], [(.035, .34), (.070, 0.)]), base, (.72, .22, .06))
    pores = n.noise(26, 3, .5); b1 = n.bump(pores, .10, .010); b2 = n.bump(n.noise(3.2, 3, .5), .10, .06, b1)
    n.set(Base_Color=base, Roughness=.30, Specular_IOR_Level=.5, Subsurface_Weight=.30, Subsurface_Radius=(.55, .06, .03), Subsurface_Scale=.45, Coat_Weight=1.0, Coat_Roughness=.045, Coat_IOR=1.45, Normal=b2, Coat_Normal=b2)
    # calyx: six hairy sepals over the shoulders and the stalk with its knuckle
    g = Nodes("calyx"); rib = g.attr("rib"); gc = g.ramp(g.noise(5, 6, .65), [(.3, (.022, .058, .008)), (.7, (.058, .118, .018))]); gc = g.mix(g.ramp(rib, [(.3, 0.), (1., .5)]), gc, (.115, .19, .048)); gc = g.mix(g.ramp(g.attr("tip"), [(.86, 0.), (1., .7)]), gc, (.14, .085, .03))
    g.set(Base_Color=gc, Roughness=.55, Specular_IOR_Level=.35, Subsurface_Weight=.15, Subsurface_Radius=(.08, .12, .03), Subsurface_Scale=.5, Sheen_Weight=.35, Sheen_Roughness=.4, Normal=g.bump(g.noise(38, 5, .7), .35, .012))
    parts, HP, HD = [], [], []; hub = -.62 + Hh + .03; k = np.random.default_rng(12); ns, nw = (110, 26) if not DRAFT else (40, 12)
    for i in range(6):
        a = i * TAU / 6 + k.normal(0, .13) + .25; L = k.uniform(2.0, 3.0); wid = k.uniform(.165, .235); s_, w_ = np.meshgrid(np.linspace(0, 1, ns), np.linspace(-1, 1, nw), indexing="ij")
        rad = .10 + L * .86 * s_ ** .95; prof = np.interp(rad, r[: nv // 2].mean(1), z[: nv // 2].mean(1))                          # follows the shoulder...
        lift = .085 + .075 * np.sin(s_ * 3.1) + k.uniform(.5, 1.9) * np.clip(s_ - .46, 0, 1) ** 2 * 2.6                                # ...then the tip leaves it
        ww = wid * (np.sin(math.pi * np.clip(s_ * .80 + .17, 0, 1)) ** .9) * (1 - s_ ** 5) + .004; twist = k.normal(0, 1.0) * s_ ** 1.6; side = k.normal(0, .55) * s_ ** 2 + .05 * np.sin(s_ * 7 + i)
        ca, sa = math.cos(a), math.sin(a); x_ = rad - .25 * np.clip(s_ - .55, 0, 1) ** 2 * 3 * k.uniform(.2, 1); y_ = w_ * ww * np.cos(twist) + side; zz = prof + lift + np.abs(w_) ** 1.6 * ww * (.45 + .25 * np.sin(s_ * 9 + i * 2)) + w_ * ww * np.sin(twist) - .035 * np.exp(-(w_ / .16) ** 2)
        q = np.stack([x_ * ca - y_ * sa, x_ * sa + y_ * ca, zz], -1).reshape(-1, 3); parts.append((q, quads(ns, nw), {"rib": np.exp(-(w_ / .13) ** 2).ravel(), "tip": s_.ravel()}))
        if i == 4: leaf = q.reshape(ns, nw, 3)[int(ns * .30), nw // 2]                                     # the sepal that faces the lens: the camera ends inside its green
        nn = normals(q, ns, nw); nn *= np.sign(nn[:, 2:3] + 1e-6); pick = k.integers(0, len(q), 1900 if not DRAFT else 120); HP.append(q[pick]); HD.append(unit(nn[pick] + k.normal(0, .4, (len(pick), 3))))
    st, sv = (60, 40) if not DRAFT else (24, 16); a_, v_ = np.meshgrid(np.linspace(0, TAU, st), np.linspace(0, 1, sv)); rs = .150 + .115 * np.exp(-(v_ / .09) ** 2) + .060 * np.exp(-((v_ - .62) / .10) ** 2) - .018 * v_; rs = rs * (1 + .06 * np.sin(a_ * 5)) * np.where(v_ > .985, .02, 1)
    cx = .42 * v_ ** 2; q = np.stack([rs * np.cos(a_) + cx, rs * np.sin(a_) - .12 * v_ ** 2, hub + v_ * 1.45], -1).reshape(-1, 3); parts.append((q, quads(sv, st), {"rib": np.full(st * sv, .25), "tip": np.where(v_ > .96, 1., 0).ravel()}))
    nn = unit(np.stack([np.cos(a_), np.sin(a_), np.zeros_like(a_)], -1).reshape(-1, 3)); pick = k.integers(0, len(q) - st * 2, 1500 if not DRAFT else 200); HP.append(q[pick]); HD.append(unit(nn[pick] + k.normal(0, .3, (len(pick), 3))))
    add("calyx", parts, g.m, body); hm = Nodes("down"); hm.set(Base_Color=(.75, .80, .62), Roughness=.35, Transmission_Weight=.4); HP, HD = np.concatenate(HP), np.concatenate(HD); hairs(HP, HD, k.gamma(4, .017, len(HP)).clip(.02, .15), .0015, hm.m, body)
    # beads of water, thick on top, none where it sits
    no = normals(P, nv, nu); no *= np.sign((no * (P - [0, 0, 0])).sum(1, keepdims=True)); rr = np.hypot(P[:, 0], P[:, 1]); keep = (np.sin(V).ravel()) * sm(-.55, .25, no[:, 2]) * (rr > .95) * np.clip(3.4 * (fbm(P[:, 0] * 1.1 + 9, P[:, 1] * 1.1 + 9 + P[:, 2] * .8, 31) - .36), .05, 1.4) ** 1.5
    vw = np.array(Euler((TILT, 0, .5)).to_matrix()).T @ np.array([0, -math.cos(math.radians(22)), math.sin(math.radians(22))]); keep = keep * np.maximum(sm(.10, .48, no @ vw), .05 + .75 * sm(.80, .97, no[:, 2]))
    dp, dn, dr = seats(P, no, 330 if not DRAFT else 200, lambda r_, m: np.exp(r_.normal(-3.25, .86, m)).clip(.010, .235), keep); W_ = water(); add("beads", drops(dp, dn, dr, 5, .70, .04), W_, body)
    mp, mn, mr = seats(P, no, 3600 if not DRAFT else 300, lambda r_, m: np.exp(r_.normal(-4.75, .42, m)).clip(.004, .022), keep ** .5 * sm(.40, .52, fbm(P[:, 0] * 1.7 + 3, P[:, 1] * 1.7 + 3 + P[:, 2], 37)), 1.05, 11); add("mist", drops(mp, mn, mr, 12, .62, .05, True), W_, body)
    body.rotation_euler = (TILT, 0, .5); low = (np.array(Euler((TILT, 0, .5)).to_matrix()) @ P.T).T[:, 2].min(); body.location = (0, 0, -low - .16); bpy.context.view_layer.update()
    if KIND == "together": return body
    # wet red earth: fine crumb and small clods, darker and shinier where it has soaked
    e = Nodes("earth"); wet = e.ramp(e.noise(.16, 7, .62), [(.40, 0.), (.64, 1.)]); ec = e.ramp(e.noise(2.2, 12, .75), [(.28, (.034, .0052, .0034)), (.55, (.078, .0115, .0062)), (.80, (.135, .025, .012))]); ec = e.mix(wet, ec, (.022, .0034, .0024)); info = e.N.new("ShaderNodeObjectInfo"); ec = e.mix(.55, ec, e.ramp(info.outputs["Random"], [(0, (.55, .5, .5)), (1, (1.5, 1.4, 1.3))]), "MULTIPLY")
    e.set(Base_Color=ec, Roughness=e.ramp(wet, [(0, .80), (1, .26)]), Specular_IOR_Level=.45, Normal=e.bump(e.noise(9, 14, .8), .9, .06))
    gn = 520 if not DRAFT else 200; g1 = np.sinh(np.linspace(-4.2, 4.2, gn)) * 3.0; X, Y = np.meshgrid(g1, g1); rr = np.hypot(X, Y); Z = (fbm(X * .22 + 20, Y * .22 + 20, 61) - .47) * 1.5 + (fbm(X * .9 + 5, Y * .9 + 5, 62) - .47) * .40 + (fbm(X * 3.1 + 5, Y * 3.1 + 9, 63) - .47) * .13; Z = Z * sm(1.0, 5, rr) - .16 * sm(3.2, .8, rr) + .12 * np.exp(-((rr - 2.5) / .5) ** 2)
    add("earth", [(np.stack([X, Y, Z], -1).reshape(-1, 3), quads(gn, gn), {})], e.m); clods = []
    for j in range(9):
        uu, vv = np.meshgrid(np.linspace(0, TAU, 30), np.linspace(0, math.pi, 18)); f = .70 + .75 * fbm(np.cos(uu) * np.sin(vv) * 1.5 + 5 + j * 2, np.sin(uu) * np.sin(vv) * 1.5 + 5 + np.cos(vv) * 1.3, 90 + j); clods.append(M.to_mesh(f"clod{j}", [(np.stack([f * np.cos(uu) * np.sin(vv), f * np.sin(uu) * np.sin(vv), .8 * f * np.cos(vv)], -1).reshape(-1, 3), quads(18, 30), {})], e.m))
    m = 90000 if not DRAFT else 9000; rad = 1.4 + 30 * rng.random(m) ** 1.7; an = rng.uniform(0, TAU, m); x, y = rad * np.cos(an), rad * np.sin(an); sz = np.exp(rng.normal(-3.55, .70, m)).clip(.010, .40); sz[(rad < 3.4)] *= .7
    zi = np.interp(np.arange(gn), np.arange(gn), g1); ix = np.clip(np.searchsorted(g1, x), 1, gn - 1); iy = np.clip(np.searchsorted(g1, y), 1, gn - 1); zz = Z[iy, ix] + sz * .30
    scatter("crumb", clods, np.stack([x, y, zz], -1), rng.uniform(0, TAU, (m, 3)), sz[:, None] * rng.uniform(.75, 1.25, (m, 3)), rng.integers(0, 9, m))
    room((.055, .0045, .004), .35)
    softbox("key", (-14, 5, 13), (0, 0, 2.2), 15, 11, 3300, (1, .90, .80)); softbox("strip", (12, 9, 6), (0, 0, 2.4), 1.6, 13, 900, (1, .62, .50)); softbox("fill", (3, -20, 9), (0, 0, 2), 16, 8, 780, (1, .50, .42), seen=False); softbox("ground", (-24, 34, 12), (0, 16, 0), 26, 6, 4200, (1, .25, .19))
    ax = np.array(Euler((TILT, 0, .5)).to_matrix()) @ np.array([0, 0, 1.]); return Vector(body.location), Vector(ax), body.matrix_world.copy(), Vector(leaf)


# ---- green chilli on a banana leaf -------------------------------------------------------------------------------------
def chilli():
    L = 9.8; nu, nv = (420, 1500) if not DRAFT else (120, 420); g = {}
    def spine(s):
        """From the calyx (s = 0, far right) to the tip (s = 1, near left): one lazy bend and a hooked tip."""
        x = 3.75 - 7.5 * s; y = 2.55 - 5.2 * s + 1.05 * np.sin(math.pi * s * 1.05) - .55 * np.clip(s - .78, 0, 1) ** 2 * 9
        z = .50 - .16 * s + .30 * np.sin(math.pi * np.clip(s * 1.02, 0, 1)) - .10 * np.clip(s - .8, 0, 1) + .55 * np.clip(s - .84, 0, 1) ** 2 * 10; return np.stack([x, y, z], -1)
    def frame(s):
        e = 1e-3; T = unit(spine(s + e) - spine(s - e)); B = unit(np.cross(T, np.array([0, 0, 1.]))); return T, B, np.cross(B, T)
    s_ = np.linspace(0, 1, nv); th = np.linspace(0, TAU, nu); TH, SS = np.meshgrid(th, s_); C = spine(s_); T, B, U = frame(s_)
    r0 = np.interp(SS, [0, .02, .06, .14, .30, .50, .70, .86, .95, .985, 1], [.36, .48, .575, .620, .600, .535, .420, .268, .136, .068, .006])
    ct, st = np.cos(TH), np.sin(TH); warp = 2.2 * (fbm(SS * 2.2 + 4, SS * 0 + 3, 12) - .47)
    fold = np.sin(TH * 3 + 5 * warp) * .5 + np.sin(TH * 2 - 7 * warp + 1) * .5; r1 = r0 * (1 + .062 * fold * (.35 + 1.3 * fbm(SS * 7 + 9, ct * .8 + 5, 13)))
    r1 = r1 + r0 * (.22 * (fbm(SS * 13 + 3, ct * 1.1 + 8 + st * .6, 14) - .47) + .075 * (fbm(SS * 38 + 3, ct * 2.4 + 8 + st * 2, 15) - .47)) * (.25 + .75 * sm(0, .12, SS)) - .022 * np.exp(-((SS - .02) / .025) ** 2) * np.cos(TH * 5)
    P = (C[:, None] + (r1 * ct)[..., None] * B[:, None] + (r1 * st)[..., None] * U[:, None]).reshape(-1, 3)
    # it reddens from the shoulder down, the tip last, patch by patch through a near-black brown: this field says when each spot turns
    g["when"] = (.66 * SS + .70 * (fbm(SS * 5 + 2, ct * 1.2 + 4 + st * .9, 16) - .47) + .16 * ct).ravel(); w_ = g["when"]; g["when"] = (w_ - w_.min()) / (w_.max() - w_.min())
    n = Nodes("pod"); g["ob"] = ob = add("pod", [(P, quads(nv, nu), {"ripe": np.zeros(len(P)), "s": SS.ravel()})], n.m)
    c = n.ramp(n.attr("ripe"), [(0, (.0190, .0860, .0070)), (.22, (.036, .044, .0060)), (.44, (.022, .0095, .0042)), (.68, (.150, .0060, .0040)), (1, (.330, .0050, .0038))])
    c = n.mix(n.ramp(n.noise(1.2, 4, .55), [(.35, 0.), (.75, .34)]), c, (.030, .108, .010), "ADD") if False else c
    c = n.mix(.55, c, n.ramp(n.noise(1.5, 5, .6), [(.3, (.62, .62, .62)), (.72, (1.5, 1.5, 1.4))]), "MULTIPLY"); c = n.mix(n.ramp(n.attr("s"), [(0, .55), (.09, 0.)]), c, (.055, .120, .014))
    b1 = n.bump(n.noise(30, 4, .55), .12, .008); b2 = n.bump(n.noise(4.5, 5, .55, .5), .30, .05, b1)
    n.set(Base_Color=c, Roughness=.27, Specular_IOR_Level=.5, Subsurface_Weight=.22, Subsurface_Radius=(.28, .22, .05), Subsurface_Scale=.35, Coat_Weight=1.0, Coat_Roughness=.05, Coat_IOR=1.45, Normal=b2, Coat_Normal=b2)
    # calyx: a ribbed cup with five blunt teeth, and a curved stalk
    k = Nodes("cap"); kc = k.ramp(k.noise(6, 6, .65), [(.3, (.030, .078, .010)), (.72, (.075, .150, .022))]); kc = k.mix(k.ramp(k.attr("tip"), [(.7, 0.), (1., .6)]), kc, (.12, .085, .03)); k.set(Base_Color=kc, Roughness=.48, Subsurface_Weight=.12, Subsurface_Radius=(.08, .12, .03), Subsurface_Scale=.4, Coat_Weight=.25, Coat_Roughness=.25, Normal=k.bump(k.noise(26, 6, .7), .35, .015))
    nc, mc = (160, 60) if not DRAFT else (60, 24); th = np.linspace(0, TAU, nc); v = np.linspace(0, 1, mc); TT, VV = np.meshgrid(th, v); edge = .20 + .055 * np.cos(TT * 5) ** 3; d = -.13 + VV * (edge + .16)            # cm along the pod from its shoulder
    rc = np.interp(d, [-.13, -.09, -.02, .06, .16, .30], [.18, .29, .42, .49, .548, .588]) + .012 * np.cos(TT * 5) * np.sin(VV * 3.1) + .005 * VV ** 6
    T0, B0, U0 = (q[0] for q in frame(np.array([.004]))); O = spine(np.array([0.]))[0]; ss = np.clip(d / L, 0, 1); Cc = np.where(d[..., None] > 0, spine(ss), O + T0 * d[..., None])
    parts = [((Cc + (rc * np.cos(TT))[..., None] * B0 + (rc * np.sin(TT))[..., None] * U0).reshape(-1, 3), quads(mc, nc), {"tip": VV.ravel()})]
    mp_ = 90; q_ = np.linspace(0, 1, mp_); path = O + T0 * (-.10) - T0 * (3.5 * q_)[:, None] + np.array([.25, .75, 0]) * (q_ ** 2)[:, None] + np.array([0, 0, 1.]) * (.95 * q_ ** 1.7 - .1 * q_)[:, None]; tg = unit(np.gradient(path, axis=0)); bb = unit(np.cross(tg, [0, 0, 1.])); uu = np.cross(bb, tg); th = np.linspace(0, TAU, 40)
    rp = np.interp(q_, [0, .05, .16, .5, .9, .97, 1], [.20, .165, .135, .118, .135, .165, .004]); ring = (path[:, None] + (rp[:, None] * (1 + .07 * np.cos(th * 5)) * np.cos(th))[..., None] * bb[:, None] + (rp[:, None] * (1 + .07 * np.cos(th * 5)) * np.sin(th))[..., None] * uu[:, None]).reshape(-1, 3)
    parts.append((ring, quads(mp_, 40), {"tip": np.repeat(np.clip((q_ - .93) / .07, 0, 1), 40)})); add("cap", parts, k.m)
    no = normals(P, nv, nu); cen = np.repeat(C, nu, 0); no *= np.sign((no * (P - cen)).sum(1, keepdims=True)); W_ = water()
    keep = sm(-.25, .5, no[:, 2]) * (SS.ravel() > .05) * (SS.ravel() < .97) * np.clip(3.2 * (fbm(P[:, 0] * .9 + 9, P[:, 1] * .9 + 9, 33) - .36), .04, 1.4) ** 1.5; dp, dn, dr = seats(P, no, 210 if not DRAFT else 100, lambda r_, m: np.exp(r_.normal(-3.75, .72, m)).clip(.007, .105), keep); add("beads", drops(dp, dn, dr, 6, .66, .02), W_)
    mp, mn, mr = seats(P, no, 1700 if not DRAFT else 200, lambda r_, m: np.exp(r_.normal(-4.85, .40, m)).clip(.004, .018), keep ** .5 * sm(.38, .52, fbm(P[:, 0] * 1.7 + 3, P[:, 1] * 1.7 + 3, 38)), 1.05, 12); add("mist", drops(mp, mn, mr, 13, .60, .04, True), W_)
    if KIND == "together": return g
    # the leaf: a pale channelled midrib running away to the upper left, side veins like ruled lines, wax that throws the light
    gn = 1000 if not DRAFT else 360; a = np.sinh(np.linspace(-3.4, 3.4, gn)) * 3.2; X, Y = np.meshgrid(a, a); ang = math.radians(118); m0 = (X + 6.4) * math.sin(ang) - (Y - 1.0) * math.cos(ang); al = (X + 6.4) * math.cos(ang) + (Y - 1.0) * math.sin(ang)     # across, along the midrib
    side = al + np.abs(m0) * .26 + .16 * np.sin(m0 * .35) + .10 * (fbm(m0 * .3 + 9, al * .3 + 9, 41) - .47); per = .84; ph = side / per
    Z = .055 * np.abs(np.sin(math.pi * ph)) ** .55 * sm(.5, 1.4, np.abs(m0)) + (fbm(X * .10 + 30, Y * .10 + 30, 42) - .47) * 1.4 * sm(5, 14, np.hypot(X, Y)) - .33 * np.exp(-(m0 / .42) ** 2) + .10 * np.exp(-((np.abs(m0) - .72) / .22) ** 2) - .0032 * np.clip(np.hypot(X, Y) - 9, 0, 99) ** 2 * .6
    f = Nodes("leaf"); rib = np.exp(-(m0 / .46) ** 2); vein = np.exp(-((np.abs((ph + .5) % 1 - .5)) / .035) ** 2) * sm(.4, 1., np.abs(m0)); lc = f.ramp(f.noise(.35, 6, .6), [(.3, (.0062, .0262, .0052)), (.72, (.0125, .0460, .0082))]); lc = f.mix(f.ramp(f.attr("vein"), [(0, 0.), (1, .30)]), lc, (.030, .085, .012)); lc = f.mix(f.ramp(f.attr("rib"), [(.15, 0.), (.9, .85)]), lc, (.085, .150, .030))
    mpn = f.N.new("ShaderNodeAttribute"); mpn.attribute_name = "ph"; fine = f.N.new("ShaderNodeMath"); fine.operation = "SINE"; mul = f.N.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = TAU * 9; f.K.new(mpn.outputs["Fac"], mul.inputs[0]); f.K.new(mul.outputs[0], fine.inputs[0])
    bl = f.bump(f.noise(16, 6, .6), .16, .012, f.bump(fine.outputs[0], .16, .006)); f.set(Base_Color=lc, Roughness=f.ramp(f.noise(.6, 7, .65), [(.3, .36), (.75, .54)]), Specular_IOR_Level=.34, Specular_Tint=(.55, 1., .60), Subsurface_Weight=.10, Subsurface_Radius=(.05, .12, .02), Subsurface_Scale=.4, Coat_Weight=.10, Coat_Roughness=.24, Normal=bl)
    V = np.stack([X, Y, Z], -1).reshape(-1, 3); add("leaf", [(V, quads(gn, gn), {"rib": rib.ravel(), "vein": vein.ravel(), "ph": ph.ravel()})], f.m)
    lx, ly = rng.uniform(-9, 10, 900), rng.uniform(-7, 9, 900); dist = np.min(np.hypot(lx[:, None] - C[::20, 0], ly[:, None] - C[::20, 1]), 1); ok = (dist > .75) & ((lx > -2.6) | (ly < -2.4) | PORT) & (fbm(lx * .35 + 4, ly * .35 + 4, 51) > .46); lx, ly = lx[ok], ly[ok]; ix, iy = np.clip(np.searchsorted(a, lx), 1, gn - 1), np.clip(np.searchsorted(a, ly), 1, gn - 1); nl = normals(V, gn, gn).reshape(gn, gn, 3); nl = nl * np.sign(nl[..., 2:3])
    cand = np.stack([a[ix], a[iy], Z[iy, ix]], -1); lp, ln, lr = seats(cand, nl[iy, ix], 150, lambda r_, m: np.exp(r_.normal(-3.15, .72, m)).clip(.012, .20), np.ones(len(cand)), 1.3, 8); add("dew", drops(lp, ln, lr, 9, .74, .18), W_)
    room((.0035, .020, .006), .32)
    softbox("key", (15, -3.5, 11), (1.4, .2, .4), 7, 5, 1900, (1, .95, .86), 70); softbox("rim", (7, 15, 4.2), (1, .5, .5), 9, 1.1, 460, (.90, 1, .84), 80); softbox("fill", (-6, -19, 15), (0, 0, 0), 14, 8, 300, (.55, 1, .62), seen=False); g["spine"] = spine; return g


# ---- one take for each crop: (target, yaw, elevation, picture width, how far off centre, aperture, focus offset) ------
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam; cam.data.lens = 100; cam.data.sensor_width = 36; cam.data.dof.use_dof = True; cam.data.clip_start = .05; cam.data.clip_end = 900
WIDE = 1.0 if not PORT else .60                                       # a phone sees less across: framed on the fruit, not on the row
def place(tgt, yaw, elev, width, sx, sy, blur, focus):
    d = width * 100 / 36 * (1 if W >= H else 1); rot = Euler((math.radians(90 - elev), 0, math.radians(yaw)), "XYZ"); back = rot.to_matrix() @ Vector((0, 0, 1)); cam.location = Vector(tgt) + back * d; cam.rotation_euler = rot
    k = W / max(W, H); cam.data.shift_x, cam.data.shift_y = sx * k, sy * (H / max(W, H)); cam.data.dof.focus_distance = max(.2, d + focus); cam.data.dof.aperture_fstop = .1 / blur


if KIND == "tomato":
    loc, axis, mw, leaf = tomato(); top = mw @ leaf; mid = Vector((0, 0, 2.15))
    skin = mw @ Vector((1.5 * math.cos(-2.35), 1.5 * math.sin(-2.35), 1.72))
    def shot(t):
        a, b = 1 - (1 - cl(t / .50)) ** 2.4, cl((t - .60) / .40) ** 1.7; lw = mix(math.log(1.9 if not PORT else 3.1), math.log(13.6 if not PORT else 16.6), a); lw = mix(lw, math.log(.40 if not PORT else .52), b)
        tg = skin.lerp(mid, a).lerp(top, seg(t, .58, .88)); yaw = mix(-34, 0, a) + 7 * cl((t - .40) / .3) * (1 - b); e1 = 19 if not PORT else 33; el = mix(34, e1, a) + mix(0, 90 - math.degrees(TILT) - e1, seg(t, .56, .90))
        off = a * (1 - seg(t, .60, .84)); w = math.exp(lw); return tg, yaw * (1 - seg(t, .6, .9)), el, w, (-.20 if not PORT else 0) * off, (.045 if not PORT else .13) * off, mix(.10, .66, a) * (1 - .70 * b), mix(-.05, -2.6, a) * (1 - seg(t, .60, .76)) - .8 * seg(t, .93, 1.0)
    expose = lambda t: .05 - .85 * seg(t, .86, 1.0)

elif KIND == "together":
    # the closing still: all three crops on the farm's blue sheet, late in the day, the heap glowing behind them
    husk, tarp = M.husk_material(), M.tarp_material(); before = set(bpy.data.objects); body = tomato(); body.location.x, body.location.y = 5.6, 2.4; body.location.z += .12; body.rotation_euler = (math.radians(9), math.radians(-7), 2.1)
    before = set(bpy.data.objects); chilli(); hold = bpy.data.objects.new("hold", None); col.objects.link(hold)
    for o in set(bpy.data.objects) - before - {hold}:
        if not o.parent: o.parent = hold
    hold.location = (1.7, -3.4, -.02); hold.rotation_euler = (0, 0, math.radians(-14)); hold.scale = (.94, .94, .94)
    gx = np.concatenate([np.linspace(-160, -13, 160), np.linspace(-12.9, 13, 900), np.linspace(13.1, 170, 160)]); gy = np.concatenate([np.linspace(-26, -11, 60), np.linspace(-10.9, 8, 700), np.linspace(8.1, 260, 300)]); X, Y = np.meshgrid(gx, gy)
    fold = lambda x, y: (fbm(x * .06 + 40, y * .06 + 40, 31) - .47) * 1.5 * sm(4, 16, np.hypot(x - 4, y)) + .30 * np.exp(-((x * .3 + y - 9.5) / .8) ** 2); add("sheet", [(np.stack([X, Y, fold(X, Y)], -1).reshape(-1, 3), quads(len(gy), len(gx)), {})], tarp)
    lib = [M.grain(f"g{k:02d}", husk, 100 + k, "mid") for k in range(8)]; r = np.random.default_rng(21); near = 46; x = np.concatenate([[-3.1], r.uniform(-3.4, 12.5, near)]); y = np.concatenate([[-5.6], r.uniform(-8.5, 7, near)]); ok = (np.hypot(x - 5.6, y - 2.4) > 3.1) & (np.abs((x - 1.7) * math.sin(math.radians(21)) - (y + 3.4) * math.cos(math.radians(21))) > 1.25); ok[0] = True; x, y = x[ok], y[ok]; n1 = len(x)
    # the heap, far enough back to be only light
    m = 60000 if not DRAFT else 12000; hx, hy = r.uniform(-120, 130, m), 66 + 84 * r.random(m); hh = 46 * np.clip(1 - np.hypot((hx - 14) / 112, (hy - 122) / 58), 0, 1) ** .95; q = hh > .4; hx, hy, hh = hx[q], hy[q], hh[q]
    P = np.concatenate([np.stack([x, y, fold(x, y) + .10], -1), np.stack([hx, hy, hh], -1)]); rot = np.concatenate([np.stack([np.full(n1, math.pi / 2), r.normal(0, .06, n1), r.uniform(0, TAU, n1)], -1), r.uniform(0, TAU, (len(hx), 3))]); rot[0, 2] = 1.15
    scatter("grains", lib, P, rot, np.concatenate([np.ones((n1, 3)), np.full((len(hx), 3), 1.25)]), r.integers(0, 8, len(P)))
    a_ = np.linspace(-125, 140, 200); b_ = np.linspace(60, 185, 120); HX, HY = np.meshgrid(a_, b_); add("core", [(np.stack([HX, HY, 46 * np.clip(1 - np.hypot((HX - 14) / 112, (HY - 122) / 58), 0, 1) ** .95 - .5], -1).reshape(-1, 3), quads(120, 200), {})], husk)
    room((.010, .026, .070), .40)                                                                   # the same low sun and dark yard as the pour
    def pool(name, frm, look, reach, power, color, soft):
        l = bpy.data.lights.new(name, "SPOT"); D = 900.; l.energy = power * D * D * 39.5; l.color = color; l.shadow_soft_size = D * math.tan(math.radians(soft / 2)); l.spot_size = 2 * math.atan(reach / D); l.spot_blend = 1.0; v = Vector(frm).normalized(); o = bpy.data.objects.new(name, l); o.location = Vector(look) + v * D; o.rotation_euler = v.to_track_quat("Z", "Y").to_euler(); col.objects.link(o)
    pool("key", (-.80, .46, .40), (5, -1, 1), 34, 9.0, (1, .85, .66), 5); pool("rim", (.86, .44, .26), (4, 0, 1), 28, 2.0, (.60, .78, 1), 7); softbox("lift", (4, -24, 12), (3, 0, 1), 16, 8, 900, (.75, .85, 1), seen=False); mid = Vector((2.4, -1.2, 1.35)) if not PORT else Vector((3.2, -1.4, 1.0))
    shot = lambda t: (mid, -4 if not PORT else 14, 15.5 if not PORT else 27, 23.5 if not PORT else 23.5, -.135 if not PORT else 0, .03 if not PORT else .13, .95, -1.0); expose = lambda t: 0.0
else:
    g = chilli(); sp = lambda x: Vector(g["spine"](np.array([x]))[0]); cap = sp(0) + Vector((.05, .05, .10)); mid = Vector((-.05, .15, .35)); ripe = g["ob"].data.attributes["ripe"]
    def redden(t):
        """The turn runs from the shoulder to the tip; each spot takes about a third of the way to pass through brown."""
        p = seg(t, .58, .95) * 1.40; ripe.data.foreach_set("value", np.clip((p - g["when"]) / .40, 0, 1).astype(np.float32)); g["ob"].data.update()
    def shot(t):
        a = 1 - (1 - cl(t / .52)) ** 2.2; w = math.exp(mix(math.log(.62 if not PORT else .95), math.log(14.6 if not PORT else 18.6), a)); tg = cap.lerp(sp(.30), seg(t, 0, .24)).lerp(mid, seg(t, .12, .48)); yaw = mix(38, 0 if not PORT else 62, a) - 6 * cl((t - .46) / .54); el = mix(30, 46 if not PORT else 60, a) - 5 * cl((t - .5) / .5)
        redden(t); return tg, yaw, el, w, (-.205 if not PORT else 0) * a, (.02 if not PORT else .12) * a, mix(.05, .46, a), mix(.20, -.25, a) * (1 if a < .999 else 1) + .55 * (1 - seg(t, 0, .10))
    expose = lambda t: -.10 - 2.1 * (1 - seg(t, 0, .16))

light.settings(sc, W, H, SPP); sc.render.image_settings.color_depth = "16"; sc.cycles.max_bounces = 14; sc.cycles.transmission_bounces = 10; sc.cycles.glossy_bounces = 6; sc.cycles.sample_clamp_indirect = 6; sc.cycles.caustics_refractive = True; sc.cycles.caustics_reflective = False; sc.cycles.blur_glossy = .6
for f in FR:
    p = os.path.join(OUT, f"{f:03d}.png")
    if os.path.exists(p): continue
    t = f / (N - 1); place(*shot(t)); sc.view_settings.exposure = expose(t); sc.render.filepath = p; bpy.ops.render.render(write_still=True); print("frame", f, flush=True)
