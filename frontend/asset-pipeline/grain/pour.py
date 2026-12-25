"""Paddy, poured. One grain drops on the blue sheet, more rain around it, and the lens pulls back to the heap under a falling stream,
all inside a quarter of a second of real time (4 ms a frame, as a high-speed camera would see it). 1 unit = 1 cm.
python pour.py OUT_DIR W H SPP FRAMES [--portrait] [--draft]     frames 0-63: the film (scroll). i0-i23: the landing (plays once on arrival)."""
import sys, os, math, json; here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, here)
import bpy, numpy as np
from mathutils import Euler, Matrix, Vector
import model as M, light
A = [a for a in sys.argv[1:] if not a.startswith("--")]; PORT = "--portrait" in sys.argv; draft = DRAFT = "--draft" in sys.argv
OUT = os.path.abspath(A[0]); W, H, SPP = int(A[1]), int(A[2]), int(A[3]); os.makedirs(OUT, exist_ok=True); N, NI, DT = 64, 24, .004
def ids(a):
    out = []
    for p in a.split(","):
        k = "i" if p.startswith("i") else ""; q = p.replace("i", "").split("-"); out += [(k, f) for f in range(int(q[0]), int(q[-1]) + 1)]
    return out
JOBS = ids(A[4])
src = open(os.path.join(here, "yard.py")).read(); HERO = np.array([-6.0, -118.0]); R, HT = 96.0, 50.0
shape = src[src.index("def rim(a):"):src.index("bpy.ops.wm.read_factory_settings")]; i0, i1 = shape.index("    # drag marks of a wooden rake"), shape.index("    slump =")
shape = shape[:i0] + "    k = np.arctan2(y, x); rake = 1.5 * (M.fbm(np.cos(k) * 5 + 9, np.sin(k) * 5 + 9 + r * .012, 23) - .47) * M.smooth(.12, .5, q) * M.smooth(1.05, .8, q) + .8 * (M.fbm(x * .16 + 3, y * .16 + 3, 24) - .47) * M.smooth(1.0, .7, q)\n" + shape[i1:]
exec(shape.replace("crown = 1 - .13", "crown = 1 - .05"))                     # rim, heap, sheet, grid: the yard's own ground
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection; rng = np.random.default_rng(11); TAU = 2 * math.pi
cl = lambda x: max(0.0, min(1.0, x)); ease = lambda x: x * x * (3 - 2 * x); seg = lambda t, a, b: ease(cl((t - a) / (b - a))); mix = lambda a, b, t: a + (b - a) * t
husk, hair, tarp = M.husk_material(), M.hair_material(), M.tarp_material()
next(n for n in tarp.node_tree.nodes if n.type == "MAPPING").inputs["Rotation"].default_value = (0, 0, 1.18)                    # the weave runs diagonally to this lens
def hgrid(name, xs, ys, zf, mat):
    X, Y = np.meshgrid(xs, ys); nx, ny = len(xs), len(ys); i = np.arange((ny - 1) * nx).reshape(ny - 1, nx)[:, :-1]; ob = M.to_mesh(name, [(np.stack([X, Y, zf(X, Y)], -1).reshape(-1, 3), np.stack([i, i + 1, i + nx + 1, i + nx], -1).reshape(-1, 4), {})], mat); col.objects.link(ob); return ob
fine = lambda c, a, b, n1, n2: np.unique(np.concatenate([np.linspace(a, c - 9, n1), np.linspace(c - 9, c + 9, n2), np.linspace(c + 9, b, n1)]))
hgrid("sheet", fine(HERO[0], -420, 420, 420, 300), fine(HERO[1], -330, 420, 420, 300), sheet, tarp)

# ---- the take ------------------------------------------------------------------------------------------------------------
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam; cam.data.lens = 85; cam.data.sensor_width = 36; cam.data.dof.use_dof = True; cam.data.clip_start = .1; cam.data.clip_end = 6000; cam.data.dof.aperture_blades = 9
APEX = np.array([10., 4.])                                                                            # where the stream lands
def shot(t):
    """(target, yaw, elevation, width of the picture in cm, off-centre x and y, aperture in cm, focus offset)"""
    a = 1 - (1 - cl(t / .86)) ** 1.7; w = math.exp(mix(math.log(2.75 if not PORT else 4.6), math.log(236. if not PORT else 330.), a)); k = seg(t, .20, .84); d = w * 85 / 36
    tg = Vector((*HERO, .12)).lerp(Vector((APEX[0] * .7, -4, 37 if not PORT else 46)), k ** 1.25); el = mix(18, 8.5, seg(t, .0, .55)) + 2.5 * seg(t, .5, 1); yaw = mix(-36, -13, a)
    return tg, yaw, el, w, mix(-.185 if not PORT else 0, -.15 if not PORT else 0, a), mix(.045 if not PORT else .17, .0 if not PORT else .07, a), mix(.17, 3.4, a ** 1.5), mix(-.12, 0, a)
def aim(s):
    tg, yaw, el, w, sx, sy, ap, fo = s; d = w * 85 / 36; rot = Euler((math.radians(90 - el), 0, math.radians(yaw)), "XYZ"); pos = Vector(tg) + rot.to_matrix() @ Vector((0, 0, 1)) * d; return pos, rot, d
def view(P, s, pad):
    pos, rot, d = aim(s); mm = np.array((Matrix.Translation(pos) @ rot.to_matrix().to_4x4()).inverted()); q = P @ mm[:3, :3].T + mm[:3, 3]; k = 36. / max(W, H); u = -q[:, 0] / q[:, 2] * 85 / (k * W); v = -q[:, 1] / q[:, 2] * 85 / (k * H); g = W / max(W, H)
    return (np.abs(u - s[4] * g * max(W, H) / W) < .5 + pad) & (np.abs(v - s[5]) < .5 + pad) & (q[:, 2] < 0)

# ---- grain at rest: the heap's skin in loose layers, thinning to single grains on the sheet ----------------------------------
frames = [f for k, f in JOBS if not k] or [0]; stations = [shot(f / (N - 1)) for f in range(min(frames), max(frames) + 1, 2)] + [shot(max(frames) / (N - 1))]
PL, RL = [], []; step = .40 if not draft else .80
for layer in range(3):
    g = np.arange(-150, 150, step); X, Y = np.meshgrid(g, g); X = X.ravel() + rng.uniform(-.5, .5, X.size) * step; Y = Y.ravel() + rng.uniform(-.5, .5, Y.size) * step; h = heap(X, Y); q = np.hypot(X, Y) / rim(np.arctan2(Y, X)); keep = h > (0.35, 1.0, 2.0)[layer] + rng.normal(0, .35, X.size)
    if layer == 0: keep |= (h <= .8) & (rng.random(X.size) < .92 * np.exp(-np.maximum(0, q - .985) / .042) + .034 * np.exp(-np.maximum(0, q - 1) / .16) * (.4 + 1.6 * M.fbm(X * .05 + 70, Y * .05 + 70, 51)) * M.smooth(150, 104, np.hypot(X, Y)))
    if layer == 0: keep &= ~((h > 3.2))                                                                   # never seen under the other two
    keep &= np.hypot(X - HERO[0], Y - HERO[1]) > 1.6; X, Y, h = X[keep], Y[keep], h[keep]; n = X.size; d = .4; flat = h <= .35
    nx, ny = -(heap(X + d, Y) - heap(X - d, Y)) / (2 * d), -(heap(X, Y + d) - heap(X, Y - d)) / (2 * d); nx[flat] = 0; ny[flat] = 0; L = np.sqrt(nx**2 + ny**2 + 1); nn = np.stack([nx / L, ny / L, 1 / L], -1); lift = np.where(flat, .095, .10 + layer * .115 + rng.normal(0, .035, n))
    PL.append(np.stack([X, Y, h + np.where(flat, sheet(X, Y), 0)], -1) + nn * lift[:, None]); yaw = rng.uniform(0, TAU, n); t1 = np.stack([np.cos(yaw), np.sin(yaw), np.zeros(n)], -1); t1 -= nn * (t1 * nn).sum(1, keepdims=True); tilt = np.where(flat, rng.normal(0, .02, n), rng.normal(0, .27, n)); ax = t1 / np.linalg.norm(t1, axis=1, keepdims=True)
    ax = ax * np.cos(tilt)[:, None] + nn * np.sin(tilt)[:, None]; s = np.cross(nn, ax); s /= np.linalg.norm(s, axis=1, keepdims=True); u = np.cross(ax, s); roll = np.where(flat, rng.choice([0, math.pi], n) + rng.normal(0, .16, n), rng.uniform(0, TAU, n)); e1 = s * np.cos(roll)[:, None] + u * np.sin(roll)[:, None]; RL.append(np.stack([np.cross(ax, e1), e1, ax], -1))
P, Rm = np.concatenate(PL), np.concatenate(RL); VAR = 12 if not draft else 5; SCL = rng.normal(1, .055, len(P)).clip(.82, 1.14); KIND = rng.integers(0, VAR, len(P)); ID = np.arange(len(P))
q0 = view(P, shot(0), .10) & (np.hypot(P[:, 0] - HERO[0], P[:, 1] - HERO[1]) < 9.5)                                            # the opening frame holds one grain; the rest are far and soft
seen = np.zeros(len(P), bool)
for s in stations: seen |= view(P, s, .14)
seen |= np.hypot(P[:, 0] - HERO[0], P[:, 1] - HERO[1]) < 26; seen &= ~q0; P, Rm, SCL, KIND, ID = P[seen], Rm[seen], SCL[seen], KIND[seen], ID[seen]; print("at rest", len(P), flush=True)
euler = lambda m: np.stack([np.arctan2(m[:, 2, 1], m[:, 2, 2]), -np.arcsin(np.clip(m[:, 2, 0], -1, 1)), np.arctan2(m[:, 1, 0], m[:, 0, 0])], -1)
lib = bpy.data.collections.new("grains")
for k in range(VAR): lib.objects.link(M.grain(f"g{k:02d}", husk, 100 + k, "mid"))
def group():
    ng = bpy.data.node_groups.new("scatter", "GeometryNodeTree"); ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry"); ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry"); Q = ng.nodes.new; K = ng.links.new
    gi, go, mp, ins, ci, er = Q("NodeGroupInput"), Q("NodeGroupOutput"), Q("GeometryNodeMeshToPoints"), Q("GeometryNodeInstanceOnPoints"), Q("GeometryNodeCollectionInfo"), Q("FunctionNodeEulerToRotation"); ci.inputs[0].default_value = lib; ci.inputs["Separate Children"].default_value = True; ci.inputs["Reset Children"].default_value = True; ins.inputs["Pick Instance"].default_value = True
    def at(nm, ty): a = Q("GeometryNodeInputNamedAttribute"); a.data_type = ty; a.inputs[0].default_value = nm; return a.outputs[0]
    K(at("rot", "FLOAT_VECTOR"), er.inputs[0]); K(gi.outputs[0], mp.inputs[0]); K(mp.outputs[0], ins.inputs["Points"]); K(ci.outputs[0], ins.inputs["Instance"]); K(at("kind", "INT"), ins.inputs["Instance Index"]); K(er.outputs[0], ins.inputs["Rotation"]); K(at("scl", "FLOAT"), ins.inputs["Scale"]); K(ins.outputs[0], go.inputs[0]); return ng
GN = group()
def cloud(name, P, E, S_, K_, I_):
    me = bpy.data.meshes.new(name); me.vertices.add(len(P)); me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    for nm, ty, key, val in (("rot", "FLOAT_VECTOR", "vector", E), ("scl", "FLOAT", "value", S_), ("kind", "INT", "value", K_), ("id", "INT", "value", I_)): me.attributes.new(nm, ty, "POINT").data.foreach_set(key, np.asarray(val).astype(np.int32 if ty == "INT" else np.float32).ravel())
    ob = bpy.data.objects.new(name, me); col.objects.link(ob); ob.modifiers.new("s", "NODES").node_group = GN; return ob
cloud("rest", P, euler(Rm), SCL, KIND, ID)
hgrid("core", np.linspace(-115, 115, 420), np.linspace(-115, 115, 420), lambda x, y: np.where(heap(x, y) > 1.6, heap(x, y) - .12, -3), husk)

# ---- grain in the air: free fall, up to three bounces off what lies beneath, then a short roll to rest --------------------------
GR = 981.0
def ground(x, y): h = heap(x, y); return np.where(h > .35, h + .16, sheet(x, y) + .10)
class Air:
    def __init__(s, x, y, z, vx, vy, vz, born, seed, spin=1.0):
        r = np.random.default_rng(seed); n = len(x); s.n = n; s.arcs = []; t = born.copy(); alive = np.ones(n, bool)
        for b in range(4):
            lo, hi = np.zeros(n), np.full(n, 1.2)                                                    # when does it meet the ground
            for _ in range(26):
                m = (lo + hi) / 2; below = z + vz * m - .5 * GR * m * m < ground(x + vx * m, y + vy * m); hi = np.where(below, m, hi); lo = np.where(below, lo, m)
            T = hi; s.arcs.append((t.copy(), t + T, x.copy(), y.copy(), z.copy(), vx.copy(), vy.copy(), vz.copy())); x, y = x + vx * T, y + vy * T; z = ground(x, y) + .004; ux, uy, uz = vx, vy, vz - GR * T; e = .5
            nx, ny = -(ground(x + e, y) - ground(x - e, y)) / (2 * e), -(ground(x, y + e) - ground(x, y - e)) / (2 * e); L = np.sqrt(nx * nx + ny * ny + 1); nx, ny, nz = nx / L, ny / L, 1 / L; vn = ux * nx + uy * ny + uz * nz; sp = np.sqrt(ux * ux + uy * uy + uz * uz); rest = r.uniform(.10, .34, n) * (.55 if b else 1); fr = r.uniform(.25, .6, n); j = r.normal(0, .16, (3, n)) * sp * (.8 if b == 0 else .4)
            vx, vy, vz = (ux - vn * nx) * fr - vn * rest * nx + j[0], (uy - vn * ny) * fr - vn * rest * ny + j[1], (uz - vn * nz) * fr - vn * rest * nz + np.abs(j[2]) * .5; t = t + T
        s.end = t; s.fin = (x, y, z); ax = r.normal(0, 1, (n, 3)); s.ax = ax / np.linalg.norm(ax, axis=1, keepdims=True); s.w = r.uniform(14, 60, n) * r.choice([-1, 1], n) * spin; s.yaw = r.uniform(0, TAU, n); s.roll = r.uniform(0, TAU, n); s.scl = r.normal(1, .055, n).clip(.82, 1.14); s.kind = r.integers(0, VAR, n)
    def at(s, T):
        x, y, z = s.fin[0].copy(), s.fin[1].copy(), s.fin[2].copy()
        for t0, t1, a, b, c, vx, vy, vz in reversed(s.arcs): m = T < t1; d = np.where(m, T - t0, 0); x = np.where(m, a + vx * d, x); y = np.where(m, b + vy * d, y); z = np.where(m, c + vz * d - .5 * GR * d * d, z)
        left = np.maximum(0, s.end - T); th = s.w * (left - .0 * left); c, q = np.cos(th), np.sin(th); a = s.ax; K = np.zeros((s.n, 3, 3)); K[:, 0, 1], K[:, 0, 2], K[:, 1, 0], K[:, 1, 2], K[:, 2, 0], K[:, 2, 1] = -a[:, 2], a[:, 1], a[:, 2], -a[:, 0], -a[:, 1], a[:, 0]
        Rr = np.eye(3)[None] + q[:, None, None] * K + (1 - c)[:, None, None] * (K @ K); cy, sy, cr, sr = np.cos(s.yaw), np.sin(s.yaw), np.cos(s.roll), np.sin(s.roll); zero, one = np.zeros(s.n), np.ones(s.n)
        ax_ = np.stack([cy, sy, zero], -1); sd = np.stack([-sy, cy, zero], -1); up = np.stack([zero, zero, one], -1); e1 = sd * cr[:, None] + up * sr[:, None]; base = np.stack([np.cross(ax_, e1), e1, ax_], -1); return np.stack([x, y, z], -1), euler(Rr @ base)
flow = 62000 if not draft else 9000; r_ = rng; a_ = r_.uniform(0, TAU, flow); q_ = 6.4 * np.sqrt(r_.random(flow)) * r_.uniform(.5, 1.25, flow)
sway = 1.6 * np.sin(np.linspace(0, 9, flow)); stream = Air(APEX[0] + q_ * np.cos(a_) + sway, APEX[1] + q_ * np.sin(a_), np.full(flow, 205. if not PORT else 350.) + r_.uniform(-4, 4, flow), r_.normal(0, 7, flow), r_.normal(0, 7, flow), r_.normal(-165, 16, flow), np.sort(r_.uniform(-1.15 if not PORT else -1.35, .30, flow)), 5, .7)
m = 520; far = 1.9 + 30 * r_.random(m) ** .7; an = r_.uniform(0, TAU, m); hx, hy = HERO[0] + far * np.cos(an), HERO[1] + far * np.sin(an) + 3; hit = r_.uniform(.006, .13, m); vz0 = r_.uniform(-210, -120, m); h0 = r_.uniform(16, 60, m)
drop = (-vz0 * 0 + (np.sqrt(vz0 ** 2 + 2 * GR * h0) + vz0) / GR); shower = Air(hx, hy, h0 + .1, r_.normal(6, 14, m), r_.normal(-10, 14, m), vz0, hit - drop, 9, .8)
clock = lambda f: f * DT if f < 0 else .0012 * f + .000042 * f * f
cid = 5_000_000; AIRS = [(stream, None), (shower, None)]
for k, (a, _) in enumerate(AIRS): p, e = a.at(0.0); AIRS[k] = (a, cloud(f"air{k}", p, e, a.scl, a.kind, np.arange(a.n) + cid * (k + 1)))

# ---- the one grain, and how it lands -------------------------------------------------------------------------------------------
hero = M.grain("hero", husk, 1, "hero" if not draft and min([f for _, f in JOBS]) < 30 else "mid"); col.objects.link(hero); hz = float(sheet(np.array([HERO[0]]), np.array([HERO[1]]))[0]) + .101
if not draft and min([f for _, f in JOBS]) < 30: col.objects.link(M.hairs(hero, 2600, hair))
REST = Euler((0, 0, math.radians(76))).to_matrix() @ Euler((math.radians(90), 0, 0)).to_matrix() @ Euler((0, 0, math.radians(62))).to_matrix(); hero.rotation_mode = "QUATERNION"
def landing(T):
    """T < 0: seconds before it lies still. Three falling arcs, each lower, then it rocks on its flank."""
    marks = [(-.098, -.066, 6.4, 0.0), (-.066, -.030, .0, 1.05), (-.030, -.011, .0, .24)]; z, x, y = 0.0, 0.0, 0.0; u = cl(-T / .098)
    if T < -.066: d = T + .098; z = 5.0 * (1 - cl((T + .098) / .032) ** 2)
    elif T < -.030: q = (T + .066) / .036; z = 4 * .95 * q * (1 - q)
    elif T < -.011: q = (T + .030) / .019; z = 4 * .20 * q * (1 - q)
    lx = cl((-T - .011) / .087); x, y = -1.7 * lx, .9 * lx; ang = 7.2 * max(0, -T - .011) / .087; rock = .34 * math.exp(-(.011 + min(0, T)) * 0) * math.sin(cl((T + .011) / .011) * math.pi * 2.0) * (1 - cl((T + .011) / .011)) if T > -.011 else 0
    spin = Matrix.Rotation(ang, 3, Vector((.55, .35, .76)).normalized()); hero.location = (HERO[0] + x, HERO[1] + y, hz + z); hero.rotation_quaternion = (spin @ Matrix.Rotation(rock, 3, "X") @ REST).to_quaternion()
def pose(scene, *a):
    f = scene.frame_current + scene.frame_subframe - 1000; T = clock(f); landing(min(0, T) if f < 0 else 0.0)
    for a_, ob in AIRS: p, e = a_.at(max(T, -.02) if f < 0 else T); ob.data.vertices.foreach_set("co", p.astype(np.float32).ravel()); ob.data.attributes["rot"].data.foreach_set("vector", e.astype(np.float32).ravel()); ob.data.update()
bpy.app.handlers.frame_change_pre.append(pose)

# ---- light: a low sun behind and to the left, a cool sliver from the right, almost no sky ----------------------------------------
w = bpy.data.worlds.new("dusk"); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = (.010, .026, .070, 1); bg.inputs[1].default_value = .34
def sunlamp(name, frm, power, color, angle):
    l = bpy.data.lights.new(name, "SUN"); l.energy = power; l.color = color; l.angle = math.radians(angle); o = bpy.data.objects.new(name, l); o.rotation_euler = Vector(frm).to_track_quat("Z", "Y").to_euler(); col.objects.link(o); return o
def pool(name, frm, look, reach, power, color, soft):
    l = bpy.data.lights.new(name, "SPOT"); D = 1600.; l.energy = power * D * D * 39.5; l.color = color; l.shadow_soft_size = D * math.tan(math.radians(soft / 2)); l.spot_size = 2 * math.atan(reach / D); l.spot_blend = 1.0; v = Vector(frm).normalized(); o = bpy.data.objects.new(name, l); o.location = Vector(look) + v * D; o.rotation_euler = v.to_track_quat("Z", "Y").to_euler(); col.objects.link(o); return o
pool("key", (-.70, .64, .34), (0, -30, 0), 265, 4.1, (1, .87, .68), 3.2); pool("rim", (.88, .40, .24), (0, -30, 20), 250, .75, (.55, .74, 1), 6); f_ = sunlamp("front", (.12, -.80, .58), .22, (.62, .76, 1), 40); f_.visible_glossy = False

light.settings(sc, W, H, SPP); sc.render.image_settings.color_depth = "16"; sc.view_settings.exposure = 0; sc.render.use_motion_blur = True; sc.render.motion_blur_shutter = .62; sc.cycles.max_bounces = 7; sc.frame_start, sc.frame_end = 900, 1100
total = 465 * .57 * 1e6 / 23 / 1000 * 1000
for k, f in JOBS:
    p = os.path.join(OUT, f"{k}{f:03d}.png")
    if os.path.exists(p): continue
    t = 0 if k else f / (N - 1); s = shot(t); pos, rot, d = aim(s); cam.location = pos; cam.rotation_euler = rot; cam.data.shift_x = s[4] * W / max(W, H); cam.data.shift_y = s[5] * H / max(W, H); cam.data.dof.focus_distance = d + s[7]; cam.data.dof.aperture_fstop = .085 / s[6]
    sc.frame_set(1000 + (f - NI if k else f)); sc.render.filepath = p; bpy.ops.render.render(write_still=True); print("frame", k, f, flush=True)
