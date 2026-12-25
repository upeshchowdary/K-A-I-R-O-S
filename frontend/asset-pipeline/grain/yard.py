"""The drying yard: one hero grain, then the whole heap on a 12 x 9 ft tarpaulin. 1 unit = 1 cm.
python yard.py OUT_DIR W H SPP FRAMES(e.g. 0,40,119 or 0-119) [--portrait]   Existing frames are skipped, so it can resume."""
import sys, os, math, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Euler, Matrix, Vector
import model as M, light

args = [a for a in sys.argv[1:] if not a.startswith("--")]; portrait = "--portrait" in sys.argv; draft = "--draft" in sys.argv
OUT = os.path.abspath(args[0]); W, H, SPP = int(args[1]), int(args[2]), int(args[3]); os.makedirs(OUT, exist_ok=True)
FR = sorted(range(*(lambda a: (int(a[0]), int(a[1]) + 1))(args[4].split("-"))), key=lambda f: next((i for i, k in enumerate((16, 8, 4, 2, 1)) if f % k == 0 or f == 119))) if "-" in args[4] else [int(x) for x in args[4].split(",")]
N = 120
R, HT = 96.0, 50.0                      # heap radius and height: a 28 degree flank flattened at the crown, foot spread by hand
HERO = np.array([-6.0, -118.0])         # where the one grain lies, on bare tarpaulin in front of the heap
rng = np.random.default_rng(11)


def rim(a):
    """Radius of the heap's foot in each direction."""
    edge = R * (1 + .085 * np.sin(a * 2 + .3) + .035 * np.sin(a * 3 + 2) + .022 * np.sin(a * 7 + 1) + .05 * (M.fbm(np.cos(a) * 3 + 8, np.sin(a) * 3 + 8, 25) - .47))
    return edge


def heap(x, y):
    """Height of the grain surface above the sheet."""
    r = np.hypot(x, y); a = np.arctan2(y, x)
    q = np.clip(r / rim(a), 0, 1.4)
    body = HT * np.maximum(0, 1 - q) ** 1.04
    crown = 1 - .13 * np.exp(-(q / .16) ** 2)
    # drag marks of a wooden rake: a few passes at different angles, half trodden out again
    d1 = x * .94 + y * .34; d2 = x * -.42 + y * .91
    p1 = M.smooth(.50, .66, M.fbm(x * .022 + 11, y * .022 + 80, 23)); p2 = M.smooth(.50, .64, M.fbm(x * .026 + 90, y * .026 + 14, 24))
    rake = (.62 * p1 * np.sin(d1 * 1.12 + 1.6 * np.sin(d2 * .06)) + .55 * p2 * np.sin(d2 * 1.05 + 1.8 * np.sin(d1 * .05))) * M.smooth(1.0, .82, q)
    # hollows where people stepped or scooped
    for hx, hy, hs, hd in ((-52, -30, 13, 3.4), (-34, -58, 11, 2.8), (44, 38, 15, 3.6), (20, -64, 12, 2.4), (-14, 62, 14, 2.6)):
        rake = rake - hd * np.exp(-(((x - hx) ** 2 + (y - hy) ** 2) / hs ** 2) ** 1.5) + .8 * np.exp(-((np.hypot(x - hx, y - hy) - hs * 1.25) / 4) ** 2)
    slump = (M.fbm(x * .05 + 30, y * .05 + 30, 21) - .47) * 13 * M.smooth(1.05, .7, q)
    foot = 1.1 * np.exp(-((q - 1.0) / .09) ** 2) * (M.fbm(x * .16 + 9, y * .16 + 9, 22))
    return np.maximum(0, body * crown + rake + slump * .45 + foot)


def sheet(x, y):
    """The tarpaulin is never flat: soft folds, a crease from the way it was stored, lifted hems."""
    f = (M.fbm(x * .035 + 40, y * .035 + 40, 31) - .47) * 2.6 + (M.fbm(x * .11 + 60, y * .11 + 60, 32) - .47) * .8
    crease = .55 * np.exp(-((x + 61) / 1.1) ** 2) + .5 * np.exp(-((x - 62) / 1.2) ** 2) + .45 * np.exp(-((y - 6) / 1.1) ** 2) - .35 * np.exp(-((y + 86) / 1.2) ** 2)
    calm = M.smooth(3, 14, np.hypot(x - HERO[0], y - HERO[1]))
    under = 1 - .8 * M.smooth(R * 1.05, R * .8, np.hypot(x, y))
    return (f * under + crease) * calm


def grid(name, w, h, nx, ny, zf, mat):
    X, Y = np.meshgrid(np.linspace(-w / 2, w / 2, nx), np.linspace(-h / 2, h / 2, ny))
    v = np.stack([X, Y, zf(X, Y)], -1).reshape(-1, 3); i = np.arange((ny - 1) * nx).reshape(ny - 1, nx)[:, :-1]
    f = np.stack([i, i + 1, i + nx + 1, i + nx], -1).reshape(-1, 4)
    ob = M.to_mesh(name, [(v, f, {})], mat); col.objects.link(ob); return ob


bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection
husk, hair, tarp = M.husk_material(), M.hair_material(), M.tarp_material()

# --- the sheet, hemmed and weighted with stones; the yard under it
TW, TH = 366.0, 290.0
grid("tarp", TW, TH, 1100, 880, sheet, tarp)
earth = bpy.data.materials.new("earth"); nt = M.nodes(earth); N_, K = nt.nodes, nt.links
o = N_.new("ShaderNodeOutputMaterial"); b = N_.new("ShaderNodeBsdfPrincipled"); K.new(b.outputs[0], o.inputs[0]); b.inputs["Roughness"].default_value = .95; b.inputs["Specular IOR Level"].default_value = .15
co = N_.new("ShaderNodeTexCoord")
def ns(scale, detail, rough=.6, dist=0):
    n = N_.new("ShaderNodeTexNoise"); K.new(co.outputs["Object"], n.inputs["Vector"]); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = rough; n.inputs["Distortion"].default_value = dist; return n.outputs[0]
r1 = N_.new("ShaderNodeValToRGB"); K.new(ns(.011, 14, .74, .15), r1.inputs[0]); e = r1.color_ramp.elements; e[0].position, e[0].color = .34, (.150, .098, .060, 1); e[1].position, e[1].color = .70, (.30, .215, .140, 1)
r2 = N_.new("ShaderNodeValToRGB"); K.new(ns(.30, 15, .88), r2.inputs[0]); e = r2.color_ramp.elements; e[0].position, e[0].color = .38, (.50, .48, .46, 1); e[1].position, e[1].color = .66, (1.36, 1.33, 1.28, 1)
vo = N_.new("ShaderNodeTexVoronoi"); vo.feature = "DISTANCE_TO_EDGE"; vo.inputs["Scale"].default_value = .055; vo.inputs["Randomness"].default_value = 1
wn = N_.new("ShaderNodeTexNoise"); wn.inputs["Scale"].default_value = .09; wn.inputs["Detail"].default_value = 8; K.new(co.outputs["Object"], wn.inputs["Vector"])
wa = N_.new("ShaderNodeVectorMath"); wa.operation = "MULTIPLY_ADD"; wa.inputs[1].default_value = (26, 26, 0); K.new(wn.outputs["Color"], wa.inputs[0]); K.new(co.outputs["Object"], wa.inputs[2]); K.new(wa.outputs[0], vo.inputs["Vector"])
cr = N_.new("ShaderNodeValToRGB"); K.new(vo.outputs["Distance"], cr.inputs[0]); e = cr.color_ramp.elements; e[0].position, e[0].color = .004, (.52, .48, .44, 1); e[1].position, e[1].color = .022, (1, 1, 1, 1)
mc = N_.new("ShaderNodeMix"); mc.data_type = "RGBA"; mc.blend_type = "MULTIPLY"; mc.inputs[0].default_value = .7; K.new(r2.outputs[0], mc.inputs[6]); K.new(cr.outputs[0], mc.inputs[7])
mx = N_.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs[0].default_value = 1; K.new(r1.outputs[0], mx.inputs[6]); K.new(mc.outputs[2], mx.inputs[7]); K.new(mx.outputs[2], b.inputs["Base Color"])
bp = N_.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .9; bp.inputs["Distance"].default_value = 1.6; K.new(ns(.16, 15, .80, .1), bp.inputs["Height"]); K.new(bp.outputs[0], b.inputs["Normal"])
grid("yard", 1700, 1300, 420, 320, lambda x, y: -4.6 + (M.fbm(x * .02 + 50, y * .02 + 50, 41) - .47) * 5, earth)
stone = bpy.data.materials.new("stone"); stone.use_nodes = True; sb = stone.node_tree.nodes["Principled BSDF"]; sb.inputs["Base Color"].default_value = (.115, .092, .070, 1); sb.inputs["Roughness"].default_value = .9
sn = stone.node_tree.nodes.new("ShaderNodeTexNoise"); sn.inputs["Scale"].default_value = 1.4; sn.inputs["Detail"].default_value = 9; sbp = stone.node_tree.nodes.new("ShaderNodeBump"); sbp.inputs["Strength"].default_value = 1; sbp.inputs["Distance"].default_value = 1.5
stone.node_tree.links.new(sn.outputs[0], sbp.inputs["Height"]); stone.node_tree.links.new(sbp.outputs[0], sb.inputs["Normal"])
for k, (x, y, s) in enumerate([(-172, -134, 8), (171, -131, 9), (-170, 133, 9.5), (173, 134, 8), (2, 139, 7), (-176, 8, 7), (176, -14, 7.5)]):
    U, V = np.meshgrid(np.linspace(0, 2 * math.pi, 70), np.linspace(0, math.pi, 40))
    n = .72 + .62 * M.fbm(np.cos(U) * np.sin(V) * 1.3 + 5 + k * 3, np.sin(U) * np.sin(V) * 1.3 + 5 + np.cos(V), 60 + k)
    v = np.stack([s * 1.25 * n * np.cos(U) * np.sin(V), s * n * np.sin(U) * np.sin(V), s * .62 * n * np.cos(V)], -1).reshape(-1, 3); i = np.arange(39 * 70).reshape(39, 70)[:, :-1]
    ob = M.to_mesh(f"stone{k}", [(v, np.stack([i, i + 1, i + 71, i + 70], -1).reshape(-1, 4), {})], stone); ob.location = (x, y, s * .42); ob.rotation_euler = (0, 0, k * 1.7); col.objects.link(ob)

# --- the wooden rake, left beside the sheet: the yard's own scale
wood = bpy.data.materials.new("wood"); wood.use_nodes = True; wb = wood.node_tree.nodes["Principled BSDF"]; wb.inputs["Base Color"].default_value = (.27, .165, .085, 1); wb.inputs["Roughness"].default_value = .6
def bar(x, y, z, l, w, h, yaw):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); ob = bpy.context.object; ob.data.transform(Matrix.Diagonal((l, w, h, 1))); ob.rotation_euler = (0, 0, yaw); bv = ob.modifiers.new("b", "BEVEL"); bv.width = .5; bv.segments = 3; ob.data.materials.append(wood)
ya = 1.38; rx, ry = 226, -22
bar(rx, ry, 1.0, 190, 3.2, 3.2, ya); bar(rx + 96 * math.cos(ya), ry + 96 * math.sin(ya), 1.2, 7, 58, 3.6, ya)

# --- grain positions: jittered grid over the heap in three loose layers, thinning to single grains on the sheet
def points(step, layer):
    g = np.arange(-150, 150, step); X, Y = np.meshgrid(g, g); X = X.ravel() + rng.uniform(-.5, .5, X.size) * step; Y = Y.ravel() + rng.uniform(-.5, .5, Y.size) * step
    h = heap(X, Y); r = np.hypot(X, Y); on = h > .35
    keep = on & (h > (0, 1.0, 2.0)[layer] + rng.normal(0, .35, X.size))
    if layer == 0:                                     # the skirt of loose grain
        a = np.arctan2(Y, X); q = r / rim(a)
        p = .92 * np.exp(-np.maximum(0, q - .985) / .042) + .030 * np.exp(-np.maximum(0, q - 1) / .20) * (.4 + 1.6 * M.fbm(X * .05 + 70, Y * .05 + 70, 51))
        keep |= (h <= .8) & (rng.random(X.size) < p)
    keep &= np.hypot(X - HERO[0], Y - HERO[1]) > 1.7
    return X[keep], Y[keep], h[keep]
P, Rm, LAYER = [], [], []
step = .62 if draft else .345
for layer in range(3):
    X, Y, h = points(step, layer); n = X.size; d = .4
    nx, ny = -(heap(X + d, Y) - heap(X - d, Y)) / (2 * d), -(heap(X, Y + d) - heap(X, Y - d)) / (2 * d)
    flat = h <= .35; nx[flat] = 0; ny[flat] = 0
    nz = np.ones(n); L = np.sqrt(nx**2 + ny**2 + 1); nx, ny, nz = nx / L, ny / L, nz / L
    lift = np.where(flat, .095, .10 + layer * .115 + rng.normal(0, .035, n)); z = h + np.where(flat, sheet(X, Y), 0)
    LAYER.append(np.full(n, layer)); P.append(np.stack([X + nx * lift, Y + ny * lift, z + nz * lift], -1))
    yaw = rng.uniform(0, 2 * math.pi, n); t1 = np.stack([np.cos(yaw), np.sin(yaw), np.zeros(n)], -1); nn = np.stack([nx, ny, nz], -1)
    t1 -= nn * (t1 * nn).sum(1, keepdims=True); tilt = np.where(flat, rng.normal(0, .02, n), rng.normal(0, .27, n)); ax = t1 / np.linalg.norm(t1, axis=1, keepdims=True)
    ax = ax * np.cos(tilt)[:, None] + nn * np.sin(tilt)[:, None]                                                    # long axis of the grain
    s = np.cross(nn, ax); s /= np.linalg.norm(s, axis=1, keepdims=True); u = np.cross(ax, s)
    roll = np.where(flat, rng.choice([0, math.pi], n) + rng.normal(0, .16, n), rng.uniform(0, 2 * math.pi, n))         # loose grains rest on a flank
    e1 = s * np.cos(roll)[:, None] + u * np.sin(roll)[:, None]; e2 = np.cross(ax, e1)
    Rm.append(np.stack([e2, e1, ax], -1))
P = np.concatenate(P); Rm = np.concatenate(Rm); LAYER = np.concatenate(LAYER); n = len(P)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam; cam.data.dof.use_dof = True; cam.data.clip_start = .1; cam.data.clip_end = 5000
ease = lambda x: x * x * (3 - 2 * x)
def shot(t):
    asp = W / H
    d0, d1 = (7.4, 880.0) if not portrait else (9.6, 1210.0)
    lens = 100 + (52 - 100) * ease(min(1, t / .55)) if not portrait else 78 + (52 - 78) * ease(min(1, t / .55))
    dist = math.exp(math.log(d0) + (math.log(d1) - math.log(d0)) * (t ** 1.06))
    elev = 21 + 69 * ease(max(0, min(1, (t - .20) / .72))); yaw = 7 * (1 - ease(min(1, t / .95)))
    m = ease(max(0, min(1, (t - .30) / .55)))
    tx, ty, tz = HERO[0] * (1 - m), HERO[1] * (1 - m), .1 * (1 - m) + 6 * m
    rot = Euler((math.radians(90 - elev), 0, math.radians(yaw)), "XYZ"); back = rot.to_matrix() @ Vector((0, 0, 1)); pos = Vector((tx, ty, tz)) + back * dist
    # the subject sits right of centre and low at first, leaving the sheet clear for the headline
    k = 1 - ease(min(1, t / .5)); cam.data.shift_x = (-.17 if not portrait else 0) * k; cam.data.shift_y = (.075 if not portrait else .26) * k
    return pos, rot, lens, dist

def view(q, lens, pad=0.0):
    k = 36.0 / max(W, H); u = -q[:, 0] / q[:, 2] * lens / (k * W); v = -q[:, 1] / q[:, 2] * lens / (k * H)
    return (np.abs(u - cam.data.shift_x * max(W, H) / W) < .5 + pad) & (np.abs(v - cam.data.shift_y * max(W, H) / H) < .5 + pad) & (q[:, 2] < 0)
hp = heap(P[:, 0], P[:, 1])
if not os.path.exists(os.path.join(OUT, "count.json")):
    frames = {}; vol = np.where(hp > .35, hp, 0).astype(float)
    for f in range(N):
        pos, rot, lens, dist = shot(f / (N - 1)); mm = np.array((Matrix.Translation(pos) @ rot.to_matrix().to_4x4()).inverted()); inside = view(P @ mm[:3, :3].T + mm[:3, 3], lens)
        frames[f] = {"frac": float((inside * vol).sum() / vol.sum()), "loose": int((inside & (hp <= .35)).sum()), "width_cm": round(36.0 / max(W, H) * W / lens * dist, 2)}
    g = np.linspace(-120, 120, 601); GX, GY = np.meshgrid(g, g); litres = float(heap(GX, GY).sum() * (g[1] - g[0]) ** 2 / 1000)
    json.dump({"litres": litres, "frames": frames}, open(os.path.join(OUT, "count.json"), "w")); print("heap litres", round(litres), "kg", round(litres * .57), flush=True)
VAR = 5 if draft else 12; SCL = rng.normal(1, .055, n).clip(.82, 1.14); KIND = rng.integers(0, VAR, n); ID = np.arange(n)      # fixed per grain, so batches of frames agree
seen = np.zeros(n, bool)
for f in range(min(FR), max(FR) + 1, 2):
    pos, rot, lens, dist = shot(f / (N - 1)); mm = np.array((Matrix.Translation(pos) @ rot.to_matrix().to_4x4()).inverted()); seen |= view(P @ mm[:3, :3].T + mm[:3, 3], lens, .12)
near = np.hypot(P[:, 0] - HERO[0], P[:, 1] - HERO[1]) < 34                       # off-screen neighbours still cast shadow and reflect
seen |= near; buried = (LAYER == 0) & (hp > 3.2)                                 # the lowest of three layers never shows through the other two
pos, rot, lens, dist = shot(0); mm = np.array((Matrix.Translation(pos) @ rot.to_matrix().to_4x4()).inverted()); q0 = P @ mm[:3, :3].T + mm[:3, 3]
alone = view(q0, lens, .16) & (hp <= .35) & (np.hypot(P[:, 0] - HERO[0], P[:, 1] - HERO[1]) < 40)            # the opening frame holds one grain only
keep = seen & ~buried & ~alone; P, Rm, SCL, KIND, ID = P[keep], Rm[keep], SCL[keep], KIND[keep], ID[keep]; n = len(P); print("kept", n, flush=True)
def euler(m): return np.stack([np.arctan2(m[:, 2, 1], m[:, 2, 2]), -np.arcsin(np.clip(m[:, 2, 0], -1, 1)), np.arctan2(m[:, 1, 0], m[:, 0, 0])], -1)
print("grains placed", n, flush=True)

lib = bpy.data.collections.new("grains")
for k in range(VAR): lib.objects.link(M.grain(f"g{k:02d}", husk, 100 + k, "mid"))
me = bpy.data.meshes.new("pts"); me.vertices.add(n); me.vertices.foreach_set("co", P.astype(np.float32).ravel())
for nm, ty, key, val in (("rot", "FLOAT_VECTOR", "vector", euler(Rm)), ("scl", "FLOAT", "value", SCL), ("kind", "INT", "value", KIND), ("id", "INT", "value", ID)):
    at = me.attributes.new(nm, ty, "POINT"); at.data.foreach_set(key, val.astype(np.int32 if ty == "INT" else np.float32).ravel())
pts = bpy.data.objects.new("heap-grains", me); col.objects.link(pts)
ng = bpy.data.node_groups.new("scatter", "GeometryNodeTree"); ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry"); ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
A = ng.nodes.new; gi, go = A("NodeGroupInput"), A("NodeGroupOutput"); mp, ins, ci = A("GeometryNodeMeshToPoints"), A("GeometryNodeInstanceOnPoints"), A("GeometryNodeCollectionInfo")
ci.inputs[0].default_value = lib; ci.inputs["Separate Children"].default_value = True; ci.inputs["Reset Children"].default_value = True; ins.inputs["Pick Instance"].default_value = True
def attr(nm, ty):
    a = A("GeometryNodeInputNamedAttribute"); a.data_type = ty; a.inputs[0].default_value = nm; return a.outputs[0]
er = A("FunctionNodeEulerToRotation"); ng.links.new(attr("rot", "FLOAT_VECTOR"), er.inputs[0])
L_ = ng.links.new; L_(gi.outputs[0], mp.inputs[0]); L_(mp.outputs[0], ins.inputs["Points"]); L_(ci.outputs[0], ins.inputs["Instance"]); L_(attr("kind", "INT"), ins.inputs["Instance Index"]); L_(er.outputs[0], ins.inputs["Rotation"]); L_(attr("scl", "FLOAT"), ins.inputs["Scale"]); L_(ins.outputs[0], go.inputs[0])
pts.modifiers.new("scatter", "NODES").node_group = ng
grid("core", 230, 230, 420, 420, lambda x, y: np.where(heap(x, y) > 1.6, heap(x, y) - .12, -3), husk)          # fills the gaps deep between grains

# --- broken straw and dust among the grain, as in any yard
straw = bpy.data.materials.new("straw"); straw.use_nodes = True; q = straw.node_tree.nodes["Principled BSDF"]; q.inputs["Base Color"].default_value = (.62, .46, .20, 1); q.inputs["Roughness"].default_value = .5
ns_, k = 3400, 4; a = rng.uniform(0, 2 * math.pi, ns_); rr = np.where(rng.random(ns_) < .42, rng.uniform(0, R, ns_), rng.uniform(R, 420, ns_)); X, Y = rr * np.cos(a), rr * np.sin(a)
far = np.hypot(X - HERO[0], Y - HERO[1]) > 4; X, Y = X[far], Y[far]; ns_ = X.size
d = rng.uniform(0, 2 * math.pi, ns_); ln = rng.gamma(3, .7, ns_).clip(.5, 6); t = np.linspace(-.5, .5, k)
bend = rng.normal(0, .12, ns_)[:, None] * (t[None] ** 2) * 4
px = X[:, None] + ln[:, None] * (np.cos(d)[:, None] * t - np.sin(d)[:, None] * bend); py = Y[:, None] + ln[:, None] * (np.sin(d)[:, None] * t + np.cos(d)[:, None] * bend)
on = (np.abs(px) < TW / 2) & (np.abs(py) < TH / 2); pz = np.where(heap(px, py) > .35, heap(px, py) + .40, np.where(on, sheet(px, py) + .05, -4.2 + (M.fbm(px * .02 + 50, py * .02 + 50, 41) - .47) * 5))
cu = bpy.data.hair_curves.new("straw"); cu.add_curves([k] * ns_); cu.points.foreach_set("position", np.stack([px, py, pz], -1).astype(np.float32).ravel()); cu.points.foreach_set("radius", np.repeat(rng.uniform(.018, .055, ns_), k).astype(np.float32)); cu.materials.append(straw); col.objects.link(bpy.data.objects.new("straw", cu))

# --- the one grain
close = min(FR) < 46
hero = M.grain("hero", husk, 1, "hero" if close and not draft else "mid"); col.objects.link(hero); hz = float(sheet(np.array([HERO[0]]), np.array([HERO[1]]))[0])
hero.location = (*HERO, hz + .101)
hero.rotation_euler = (Euler((0, 0, math.radians(76))).to_matrix() @ Euler((math.radians(90), 0, 0)).to_matrix() @ Euler((0, 0, math.radians(62))).to_matrix()).to_euler()
if close and not draft: col.objects.link(M.hairs(hero, 2600, hair))

light.sun(sc, 33, 296)

# --- one continuous move: distance grows exponentially, so the pull-back feels even at every scale
del P, Rm, seen, near, buried, LAYER
light.settings(sc, W, H, SPP, exposure=-3.05)
sc.render.image_settings.color_depth = "8"
for f in FR:
    p = os.path.join(OUT, f"{f:03d}.png")
    if os.path.exists(p): continue
    pos, rot, lens, dist = shot(f / (N - 1)); cam.location = pos; cam.rotation_euler = rot; cam.data.lens = lens
    cam.data.dof.focus_distance = dist - .10; cam.data.dof.aperture_fstop = .40 * (lens / 100) * (1 + 0.4 * (f / N))
    sc.render.filepath = p; bpy.ops.render.render(write_still=True); print("frame", f, flush=True)
