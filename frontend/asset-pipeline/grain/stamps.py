"""The plants of the farm view (Today, My farm), cut out on transparency: clumps of the season plant while it grows and when it is ripe, stubble, and the palms.
python stamps.py OUT_DIR SPP WHAT        WHAT: any of growing,ready,rest,palm,soil. Seen from 35.5 degrees above, as inside/desk/farm.ts looks at the land.
Light: the overview's own, a low warm sun from the upper left and a thin cool sky. pack-stamps.mjs lays the pictures out in one sheet per crop."""
import sys, os, math, re
here = os.path.dirname(os.path.abspath(__file__)); a = sys.argv[1:]; OUT_, SPP_, WANT = os.path.abspath(a[0]), int(a[1]), a[2].split(","); os.makedirs(OUT_, exist_ok=True)
DAYS = {"growing": 47.0, "ready": 104.0}
src = open(os.path.join(here, "plant.py")).read(); src = src[:src.index("HAZE = (1.80")]
field = open(os.path.join(here, "field.py")).read()
def one(t, x, y): assert x in t, x[:80]; return t.replace(x, y, 1)
hills = {}; first = True
for crop, day in DAYS.items():
    if crop not in WANT and not (first and crop == "ready"): continue
    for seed in (1010, 23, 57):
        sys.argv = [sys.argv[0], OUT_, "64", "64", str(SPP_), str(day), "--clean"]; s_ = one(src, "np.random.default_rng(1010)", f"np.random.default_rng({seed})")
        if not first: s_ = one(s_, "bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection", "sc = bpy.context.scene; col = sc.collection")
        exec(compile(s_, os.path.join(here, "plant.py"), "exec")); first = False; build(day)
        c = bpy.data.collections.new(f"{crop}{seed}")
        for o in list(live.values()): col.objects.unlink(o); c.objects.link(o)
        live.clear(); hills.setdefault(crop, []).append(c)
for o in list(bpy.data.objects):
    if o.type in ("LIGHT", "CAMERA") or o.name.startswith("Plane"): bpy.data.objects.remove(o)
# bark, fronds and the palm itself are the ones on the horizon of field.py
exec(field[field.index("def noise_mat("):field.index("wet = noise_mat(")]); bark = noise_mat("bark", (.085, .070, .055), (.21, .18, .14), .02)
exec(field[field.index("def palm("):field.index("trunks, fronds = [], []")])

ELEV = math.asin(.58); light.settings(sc, 64, 64, SPP_, exposure=.35)
r = sc.render; r.film_transparent = True; r.image_settings.color_mode = "RGBA"; r.image_settings.color_depth = "8"; r.use_persistent_data = False
sc.cycles.transparent_max_bounces = 16; sc.cycles.transmission_bounces = 8; sc.cycles.adaptive_threshold = .01
w = bpy.data.worlds.new("sky"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.60, .74, .92, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .85
SUN = Vector((-.66, .36, .60)).normalized(); s = bpy.data.lights.new("sun", "SUN"); s.energy = 9.0; s.angle = math.radians(1.6); s.color = (1.0, .87, .68); so = bpy.data.objects.new("sun", s); so.rotation_euler = SUN.to_track_quat("Z", "Y").to_euler(); col.objects.link(so)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam; cam.data.type = "ORTHO"; cam.data.clip_end = 60000
r4 = np.random.default_rng(12); made = []
def clear():
    for o in made: bpy.data.objects.remove(o)
    made.clear()
def shot(name, px, py, wide, base):
    """`wide` cm across the picture; the ground point (0, 0) stands `base` of the height above its lower edge."""
    r.resolution_x, r.resolution_y = px, py; m = max(px, py); cam.data.ortho_scale = wide * m / px; tall = wide * py / px; up = (.5 - base) * tall
    v = Vector((0, -math.cos(ELEV), math.sin(ELEV))); u = Vector((0, math.sin(ELEV), math.cos(ELEV))); cam.location = v * 9000 + u * up; cam.rotation_euler = Euler((math.pi / 2 - ELEV, 0, 0)); r.filepath = os.path.join(OUT_, name + ".png")
    bpy.ops.render.render(write_still=True); print("made", name, flush=True)

for crop in ("growing", "ready"):
    if crop not in WANT: continue
    for k in range(4):
        clear(); n = 6 if crop == "growing" else 5; turn = r4.uniform(0, 6.283)
        for i in range(n):
            e = bpy.data.objects.new("h", None); e.instance_type = "COLLECTION"; e.instance_collection = hills[crop][(i + k) % 3]; col.objects.link(e); made.append(e); q = 0 if i == 0 else 25 + r4.normal(0, 2.5); t = turn + i * 6.283 / (n - 1); z = r4.uniform(.84, 1.08)
            e.location = (q * 1.15 * math.cos(t), q * math.sin(t), 0); e.rotation_euler = (r4.normal(0, .05), r4.normal(0, .05), r4.uniform(0, 6.283)); e.scale = (z, z, z * r4.uniform(.94, 1.06))
        shot(f"{crop}-{k}", 640, 640, 190 if crop == "growing" else 215, .16)
if "rest" in WANT:
    straw = noise_mat("straw", (.30, .22, .11), (.62, .50, .29), .35, rough=.7, bump=.2, dist=.3)
    for k in range(4):
        clear(); q = np.random.default_rng(90 + k); parts = []; u = np.linspace(0, 2 * math.pi, 6, endpoint=False)
        def stem(p, d, L, rad):
            t = np.linspace(0, 1, 4); ax = np.array(d) / np.linalg.norm(d); x_ = np.cross(ax, [0.2, .1, 1.0]); x_ /= np.linalg.norm(x_); y_ = np.cross(ax, x_); c_ = np.array(p)[None] + t[:, None] * L * ax + (t ** 2)[:, None] * x_ * L * .10
            V = (c_[:, None] + rad * (np.cos(u)[None, :, None] * x_ + np.sin(u)[None, :, None] * y_)).reshape(-1, 3); parts.append((V, np.array([[i * 6 + j, i * 6 + (j + 1) % 6, (i + 1) * 6 + (j + 1) % 6, (i + 1) * 6 + j] for i in range(3) for j in range(6)]), {}))
        for h in range(5):
            cx, cy = (0, 0) if h == 0 else (24 * math.cos(h * 1.57 + k), 22 * math.sin(h * 1.57 + k))
            for _ in range(17): f = q.uniform(0, 6.283); g = q.uniform(0, 3.6); stem((cx + g * math.cos(f), cy + g * math.sin(f), 0), (.22 * math.cos(f) + q.normal(0, .08), .22 * math.sin(f) + q.normal(0, .08), 1), q.uniform(8, 17), q.uniform(.24, .40))
        for _ in range(9): f = q.uniform(0, 6.283); stem((q.uniform(-34, 34), q.uniform(-30, 30), .5), (math.cos(f), math.sin(f), q.uniform(.0, .10)), q.uniform(16, 34), .22)
        o = M.to_mesh("stub", parts, straw); col.objects.link(o); made.append(o); shot(f"rest-{k}", 384, 384, 96, .34)
if "palm" in WANT:
    frond = noise_mat("frond", (.075, .135, .028), (.170, .240, .060), .01, rough=.42, bump=0); nt = frond.node_tree; b = nt.nodes["Principled BSDF"]; b.inputs["Specular IOR Level"].default_value = .45
    tl = nt.nodes.new("ShaderNodeBsdfTranslucent"); tl.inputs[0].default_value = (.30, .44, .07, 1); mx = nt.nodes.new("ShaderNodeMixShader"); mx.inputs[0].default_value = .30; nt.links.new(b.outputs[0], mx.inputs[1]); nt.links.new(tl.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], nt.nodes["Material Output"].inputs[0])
    for k, (H_, lean_) in enumerate([(1180, 90), (1290, -70), (1090, 40)]):
        clear(); t_, f_ = palm(0, 0, H_, lean_, 140 + k)
        for n_, pt, mt in (("trunk", [t_], bark), ("frond", f_, frond)): o = M.to_mesh(n_, pt, mt); col.objects.link(o); made.append(o)
        shot(f"palm-{k}", 768, 1024, 1180, .06)
if "soil" in WANT:
    # twelve metres of ground from above, three ways: dry and broken after harvest, wet mud, and mud under two fingers of water
    n = 900; g = np.linspace(-700, 700, n); X, Y = np.meshgrid(g, g); f = lambda s, k, seed: M.fbm(X * s + 3 + seed, Y * s + 7 + seed, 60 + k) - .5
    clod = 15 * f(.021, 1, 0) + 9 * f(.055, 2, 5) + 6.5 * np.abs(f(.12, 3, 9)) + 2.6 * f(.36, 4, 2); rows_ = 3.4 * np.sin(Y / 11.5 + 2.2 * f(.01, 5, 4)); q = np.array([[0, 1, n + 1, n]]) + (np.arange(n - 1)[:, None] * n + np.arange(n - 1)[None]).reshape(-1, 1)
    dry = noise_mat("dry", (.20, .135, .078), (.40, .29, .175), .018, rough=.95, bump=.5, dist=1.2); mud = noise_mat("mud", (.050, .036, .022), (.115, .082, .050), .016, rough=.42, bump=.35, dist=.8); mud.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = .5
    wat = bpy.data.materials.new("water"); wat.use_nodes = True; b = wat.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (.060, .085, .078, 1); b.inputs["Roughness"].default_value = .06; b.inputs["Alpha"].default_value = .72; b.inputs["Specular IOR Level"].default_value = .8
    bu = wat.node_tree.nodes.new("ShaderNodeBump"); tx = wat.node_tree.nodes.new("ShaderNodeTexNoise"); tx.inputs["Scale"].default_value = .05; bu.inputs["Strength"].default_value = .10; bu.inputs["Distance"].default_value = 2; tc_ = wat.node_tree.nodes.new("ShaderNodeTexCoord"); wat.node_tree.links.new(tc_.outputs["Object"], tx.inputs["Vector"]); wat.node_tree.links.new(tx.outputs[0], bu.inputs["Height"]); wat.node_tree.links.new(bu.outputs[0], b.inputs["Normal"])
    for name, mat, z_ in (("dry", dry, clod + rows_), ("mud", mud, clod * .55), ("water", mud, clod * .42)):
        clear(); o = M.to_mesh("soil", [(np.stack([X, Y, z_], -1).reshape(-1, 3), q, {})], mat); col.objects.link(o); made.append(o)
        if name == "water": bpy.ops.mesh.primitive_plane_add(size=1400, location=(0, 0, 1.4)); p_ = bpy.context.object; p_.data.materials.append(wat); made.append(p_)
        shot(f"soil-{name}", 1024, 640, 1180, .5)
