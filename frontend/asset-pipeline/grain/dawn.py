"""The closing shot: ripe paddy at first light, the morning it is ready to cut. Built from plant.py's own plant on day 104.
python dawn.py OUT_DIR W H SPP FRAMES [--portrait]     frames 0-23: the lens drifts along the ears while a breath of wind goes through them."""
import sys, os, math; here = os.path.dirname(os.path.abspath(__file__)); a = [x for x in sys.argv[1:] if not x.startswith("--")]; PORT = "--portrait" in sys.argv; WANT = a[4]
src = open(os.path.join(here, "plant.py")).read()
def r(x, y):
    global src
    assert x in src, x[:80]; src = src.replace(x, y, 1)
r("HUSK, 300 + k, \"far\")", "HUSK, 300 + k, \"mid\")"); src = src[:src.index("HAZE = (1.80")]
sys.argv = [sys.argv[0], a[0], a[1], a[2], a[3], "104", "--clean"]; full = src
def one(txt, x, y): assert x in txt, x[:80]; return txt.replace(x, y, 1)
few = one(src, "rng = np.random.default_rng(1010)", "rng = np.random.default_rng(57)"); few = one(few, "birth = np.array([-23, -22, -21.5, 6, 7.5, 9, 11, 13, 14.5, 16.5, 18.5, 20.5, 22.5, 25, 27.5, 30.5, 35, 38.])", "birth = np.linspace(-23, -21, 12)"); few = one(few, "parent = np.array([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 1, 0, 2])", "parent = np.arange(12)")
few = one(few, "a0 = np.array([.5, 2.7, 4.6]) + rng.normal(0, .12, 3); kids = [0, 0, 0]", "a0 = rng.uniform(0, 6.28, 12); kids = [0] * 12"); few = one(few, "if k < 3: azim", "if k < 12: azim"); few = one(few, "[4.0, 5.5, 3.2][k]", "3.0")
few = one(few, "plane = azim +", "base = np.array([[-4., 13.], [-5.5, 1.], [-1., 7.], [2.5, -2.5], [4., 10.], [7., 1.5], [10.5, 6.], [13.5, -1.], [17., 9.], [20., 2.], [24., 6.], [28., -2.]]); azim = np.zeros(K) + rng.normal(0, .5, K); lean = np.radians(rng.uniform(1.0, 4.4, K))\nplane = azim +"); few = one(few, "prev = np.array([next(", "lL[lr >= 3] = 1.2; lL[lr < 3] *= .56; lL[lr == 0] *= rng.uniform(.55, 1.05, int((lr == 0).sum())); lsen0 += 3\nprev = np.array([next("); few = one(few, "; head_t = flag_t", "; droop = np.radians(rng.uniform(128, 168, K)); daz = rng.normal(.05, .8, K); head_t = flag_t")
exec(compile(few, os.path.join(here, "plant.py"), "exec")); build(104.0); hero = bpy.data.collections.new("hero"); keep = list(live.values())
for o in keep: col.objects.unlink(o); hero.objects.link(o)
exec(compile(full.replace("bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection", "sc = bpy.context.scene; col = sc.collection").replace("print(\"culms\"", "(lambda *q, **w: None)(\"culms\""), os.path.join(here, "plant.py"), "exec")); build(104.0); r3 = np.random.default_rng(14); NF_ = 24
hill = bpy.data.collections.new("hill")
for o in list(live.values()): col.objects.unlink(o); hill.objects.link(o)
he = bpy.data.objects.new("hero", None); he.instance_type = "COLLECTION"; he.instance_collection = hero; col.objects.link(he)
# dew on the leaves and stems of the upper half
me = keep[0].data; nv = len(me.vertices); co = np.empty(nv * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3); no = np.empty(nv * 3, np.float32); me.vertex_normals.foreach_get("vector", no); no = no.reshape(-1, 3); no = no * np.sign(no[:, 2:3] + 1e-6)
pick = r3.choice(np.where((co[:, 2] > 55) & (no[:, 2] > .10))[0], 260, replace=False); csrc = open(os.path.join(here, "crops.py")).read(); ns = {}; exec("import numpy as np, math\nTAU=2*math.pi\nDRAFT=False\nunit=lambda v: v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-9)\n" + csrc[csrc.index("def quads("):csrc.index("def add(")] + csrc[csrc.index("def drops("):csrc.index("def seats(")], ns)
wm = bpy.data.materials.new("water"); wm.use_nodes = True; wb = wm.node_tree.nodes["Principled BSDF"]; wb.inputs["Roughness"].default_value = 0; wb.inputs["IOR"].default_value = 1.333; wb.inputs["Transmission Weight"].default_value = 1
hero.objects.link(M.to_mesh("dew", ns["drops"](co[pick], no[pick], np.exp(r3.normal(-2.95, .5, len(pick))).clip(.016, .13), 4, .86, .30, True), wm))
# the field: hills in rows, close and uneven, each leaning its own way; the lens stands in a gap between them
spots = []
for j in range(0, 34):
    y = 95 + j * 18.5 + (j * j) * .35
    for i in range(-16 - j, 17 + j):
        x = i * 18.0 + (9 if j % 2 else 0) + r3.normal(0, 1.8)
        if abs(x) > 70 + y * .55: continue
        spots.append((x, y + r3.normal(0, 1.8), r3.uniform(0, 6.283), r3.uniform(.80, .92), r3.normal(0, .035), r3.normal(0, .035), r3.uniform(0, 6.283)))
hills = []
for s in spots:
    e = bpy.data.objects.new("h", None); e.instance_type = "COLLECTION"; e.instance_collection = hill; col.objects.link(e); hills.append(e)
def wind(t):
    """A slow wave that crosses the field from the left; ears nod by a degree or two."""
    for e, (x, y, z, s, lx, ly, ph) in zip(hills, spots):
        g = math.sin(t * 2.1 - x * .016 - y * .010) * .55 + math.sin(t * 3.7 - x * .03 + ph) * .18; e.location = (x, y, 0); e.scale = (s, s, s); e.rotation_euler = Euler((lx, ly + .020 * g, 0)).to_matrix().to_4x4().to_euler() if False else (Euler((0, 0, z)).to_matrix() @ Euler((lx * math.cos(z), 0, 0)).to_matrix()).to_euler(); q = Euler((ly * .4, lx * .3 + .030 * g, 0)).to_matrix() @ e.rotation_euler.to_matrix(); e.rotation_euler = q.to_euler()
    he.rotation_euler = (.006 * math.sin(t * 3.1), .012 * math.sin(t * 2.1 + .4) + .006 * math.sin(t * 4.3), 0)
def flat(name, c, rough=.9): m = bpy.data.materials.new(name); m.use_nodes = True; q = m.node_tree.nodes["Principled BSDF"]; q.inputs["Base Color"].default_value = (*c, 1); q.inputs["Roughness"].default_value = rough; return m
bpy.ops.mesh.primitive_plane_add(size=60000, location=(0, 0, 0)); bpy.context.object.data.materials.append(flat("mud", (.030, .024, .015)))
# beyond the modelled rows: more crop, a dark line of palms and trees, all far out of focus
gy = np.linspace(980, 26000, 60); gx = np.linspace(-1, 1, 120); GX_, GY_ = np.meshgrid(gx, gy); X_ = GX_ * (900 + GY_ * .8); far = M.to_mesh("far", [(np.stack([X_, GY_, 78 + 9 * M.fbm(X_ * .02 + 9, GY_ * .02 + 9, 5)], -1).reshape(-1, 3), np.array([[j * 120 + i, j * 120 + i + 1, (j + 1) * 120 + i + 1, (j + 1) * 120 + i] for j in range(59) for i in range(119)]), {})], flat("crop", (.150, .115, .030))); col.objects.link(far)
tx = np.linspace(-26000, 26000, 700); th = 520 + 620 * M.fbm(tx * .0006 + 3, tx * 0 + 7, 8) + 420 * np.clip(M.fbm(tx * .004 + 3, tx * 0 + 2, 9) - .5, 0, 1); tv = np.concatenate([np.stack([tx, tx * 0 + 26000, tx * 0], -1), np.stack([tx, tx * 0 + 26000, th], -1)]); col.objects.link(M.to_mesh("trees", [(tv, np.array([[i, i + 1, 700 + i + 1, 700 + i] for i in range(699)]), {})], flat("trees", (.012, .018, .014))))
# first light: the sun a hand above the trees, behind the crop and to the right; the sky still blue on the left
SUNV = Vector((.62, .77, .170)).normalized(); wd = bpy.data.worlds.new("dawn"); sc.world = wd; wd.use_nodes = True; nt = wd.node_tree; bg = nt.nodes["Background"]; K_ = nt.links.new; Nn = nt.nodes.new
tc = Nn("ShaderNodeTexCoord"); sp_ = Nn("ShaderNodeSeparateXYZ"); K_(tc.outputs["Generated"], sp_.inputs[0]); up = Nn("ShaderNodeValToRGB"); el = up.color_ramp.elements; el[0].position, el[0].color = 0.0, (1.05, .47, .15, 1); el[1].position, el[1].color = .60, (.016, .036, .078, 1)
for p, c in ((.028, (.82, .40, .17)), (.062, (.36, .245, .20)), (.105, (.120, .135, .180)), (.22, (.040, .066, .115))): q = el.new(p); q.color = (*c, 1)
K_(sp_.outputs[2], up.inputs[0]); dt_ = Nn("ShaderNodeVectorMath"); dt_.operation = "DOT_PRODUCT"; dt_.inputs[1].default_value = SUNV; K_(tc.outputs["Generated"], dt_.inputs[0]); gl = Nn("ShaderNodeValToRGB"); ge = gl.color_ramp.elements; ge[0].position, ge[0].color = .55, (.34, .42, .60, 1); ge[1].position, ge[1].color = 1.0, (5.2, 3.5, 1.9, 1)
for p, c in ((.80, (.62, .64, .72)), (.90, (1.35, 1.05, .82)), (.985, (2.4, 1.8, 1.15))): q = ge.new(p); q.color = (*c, 1)
K_(dt_.outputs["Value"], gl.inputs[0]); mx = Nn("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs[0].default_value = 1; K_(up.outputs[0], mx.inputs[6]); K_(gl.outputs[0], mx.inputs[7]); K_(mx.outputs[2], bg.inputs[0]); bg.inputs[1].default_value = .85
# the sun comes through a gap in the clouds: full on the ears, fading over the field to the left, where the words are
l = bpy.data.lights.new("sun", "SPOT"); D_ = 5200.; REACH = 165. if not PORT else 230.; l.energy = 11.5 * D_ * D_ * 39.5; l.color = (1, .68, .37); l.shadow_soft_size = D_ * math.tan(math.radians(.8)); l.spot_size = 2 * math.atan(REACH / D_); l.spot_blend = 1.0; so = bpy.data.objects.new("sun", l); so.location = Vector((74 if not PORT else 20, 40, 80)) + SUNV * D_; so.rotation_euler = SUNV.to_track_quat("Z", "Y").to_euler(); col.objects.link(so)
bounce = bpy.data.lights.new("bounce", "AREA"); bounce.shape = "RECTANGLE"; bounce.size, bounce.size_y = 150, 90; bounce.energy = 82000; bounce.color = (1, .82, .50); bo = bpy.data.objects.new("bounce", bounce); col.objects.link(bo); bo.location = (-90, -120, 130); bo.rotation_euler = (Vector((6, 2, 82)) - bo.location).to_track_quat("-Z", "Y").to_euler(); bo.visible_glossy = False                # the lit field behind the lens gives this much back
light.settings(sc, W, H, SPP, exposure=.22); sc.render.film_transparent = False; sc.render.image_settings.color_mode = "RGB"; sc.render.image_settings.color_depth = "16"; sc.cycles.transparent_max_bounces = 16; sc.cycles.max_bounces = 9; sc.cycles.transmission_bounces = 6; cam.data.lens = 85; cam.data.dof.aperture_blades = 9; cam.data.clip_end = 90000; cam.data.sensor_width = 36
def fr(s): p = s.split("-"); return range(int(p[0]), int(p[-1]) + 1)
for f in [k for q in WANT.split(",") for k in fr(q)]:
    p = os.path.join(OUT, f"{f:03d}.png")
    if os.path.exists(p): continue
    t = f / (NF_ - 1); e = t * t * (3 - 2 * t); wind(t * 1.5); wide = 43.0 if not PORT else 58.0; d = wide * 85 / 36; tgt = Vector((lerp(6.4, 3.8, e), 2, lerp(80.8, 82.4, e))); el_ = math.radians(lerp(1.0, -1.5, e)); cam.location = tgt + Vector((0, -math.cos(el_), math.sin(el_))) * d; cam.rotation_euler = (math.pi / 2 - el_, 0, 0); k = max(W, H)
    cam.data.shift_x = (-.205 if not PORT else -.02) * W / k; cam.data.shift_y = (.05 if not PORT else .12) * H / k; cam.data.dof.focus_distance = d; cam.data.dof.aperture_fstop = .085 / 2.6; sc.render.filepath = p; bpy.ops.render.render(write_still=True); print("frame", f, flush=True)
