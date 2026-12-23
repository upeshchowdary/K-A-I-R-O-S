"""The farm's own field for the Today page, rendered once per light so the browser can light it by the real sun and weather (grain/app/stage).
python field.py OUT_DIR W H SPP PASSES [--portrait]     PASSES: any of amb,refl,s0,s1,s2,s3,s4,map (or all). Linear light, no view transform.
amb = an even sky; refl = what the water and the leaves mirror; s0-s4 = the sun from low left, left, high ahead, right, low right (the lens looks south); map = red: how far a pixel may sway, green: distance."""
import sys, os, math, json; here = os.path.dirname(os.path.abspath(__file__)); a = [x for x in sys.argv[1:] if not x.startswith("--")]; PORT = "--portrait" in sys.argv; WANT_ = a[4]; OUT_ = os.path.abspath(a[0]); PORT_ = PORT; DAY = 27.0
src = open(os.path.join(here, "plant.py")).read(); src = src[:src.index("light.settings(sc, W, H, SPP")]; src = src[:src.index("HAZE = (1.80")]
sys.argv = [sys.argv[0], a[0], a[1], a[2], a[3], str(int(DAY)), "--clean"]; full = src
def one(txt, x, y): assert x in txt, x[:80]; return txt.replace(x, y, 1)
hills = []
for seed in (1010, 23, 57):                                                              # three different plants, so no two neighbours look alike
    s_ = one(full, "np.random.default_rng(1010)", f"np.random.default_rng({seed})")
    if hills: s_ = one(s_, "bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection", "sc = bpy.context.scene; col = sc.collection"); s_ = s_.replace("print(\"culms\"", "(lambda *q, **w: None)(\"culms\"")
    exec(compile(s_, os.path.join(here, "plant.py"), "exec")); build(DAY)
    for k_, o in list(live.items()):
        if k_ == "plant": col.objects.unlink(o); hills.append(o)
        else: bpy.data.objects.remove(o)
for o in list(bpy.data.objects):
    if o.type == "LIGHT": bpy.data.objects.remove(o)
r3 = np.random.default_rng(8); HC = 172.0                                                # the eye of someone standing on the bund, cm
cols = []
for i, o in enumerate(hills): c = bpy.data.collections.new(f"hill{i}"); c.objects.link(o); cols.append(c)
# rows run away from the lens a little to the left; every hill leans and grows its own way; a few gaps, as in any hand-set field
patch = []; P_ = 182.0
for q in range(5):
    pc = bpy.data.collections.new(f"patch{q}"); patch.append(pc)
    for i in range(7):
        for j in range(12):
            if r3.random() < .03: continue
            e = bpy.data.objects.new("h", None); e.instance_type = "COLLECTION"; e.instance_collection = cols[r3.integers(3)]; pc.objects.link(e); s = r3.uniform(.80, 1.12)
            e.location = ((i - 3) * P_ / 7 + r3.normal(0, 1.5), (j - 5.5) * P_ / 12 + r3.normal(0, 1.8), 0); e.rotation_euler = (r3.normal(0, .06), r3.normal(0, .06), r3.uniform(0, 6.283)); e.scale = (s, s, s * r3.uniform(.92, 1.08))
ROT = math.radians(-13); cr, sr = math.cos(ROT), math.sin(ROT); n = 0; hf = 46 if not PORT_ else 26; FARP = 6200.0
BUNDS = lambda x, y: (abs(y - 1900 - .06 * x) < 85) or (abs((x + 205) * .985 - (y - 0) * -.175) < 78 and y < 1900) or (abs(y - 3900 + .04 * x) < 85) or (abs(x - 1180 - .10 * y) < 70 and y > 1850)
for iy in range(0, int(FARP * 1.25 / P_)):
    for ix in range(-60, 61):
        x = ix * P_; y = -100 + iy * P_; X, Y = x * cr - y * sr, x * sr + y * cr
        if Y < 95 or Y > FARP or abs(X) > 190 + Y * math.tan(math.radians(hf)) or BUNDS(X, Y): continue
        e = bpy.data.objects.new("p", None); e.instance_type = "COLLECTION"; e.instance_collection = patch[r3.integers(5)]; col.objects.link(e); e.location = (X, Y, 0); e.rotation_euler = (0, 0, ROT + (math.pi if r3.random() < .5 else 0)); n += 1
print("patches", n, flush=True)
def noise_mat(name, c1, c2, scale, rough=.95, bump=.4, dist=2.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = rough; b.inputs["Specular IOR Level"].default_value = 0.08; tc = nt.nodes.new("ShaderNodeTexCoord"); tx = nt.nodes.new("ShaderNodeTexNoise"); tx.inputs["Scale"].default_value = scale; tx.inputs["Detail"].default_value = 12; tx.inputs["Roughness"].default_value = .68; rp = nt.nodes.new("ShaderNodeValToRGB")
    rp.color_ramp.elements[0].position, rp.color_ramp.elements[0].color = .36, (*c1, 1); rp.color_ramp.elements[1].position, rp.color_ramp.elements[1].color = .68, (*c2, 1); K_ = nt.links.new; K_(tc.outputs["Object"], tx.inputs["Vector"]); K_(tx.outputs[0], rp.inputs[0]); K_(rp.outputs[0], b.inputs["Base Color"])
    bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = dist; K_(tx.outputs[0], bp.inputs["Height"]); K_(bp.outputs[0], b.inputs["Normal"]); return m
wet = noise_mat("wet", (.010, .0085, .0055), (.040, .031, .019), .012, rough=.035, bump=.05, dist=.6); wet.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = .5
bpy.ops.mesh.primitive_plane_add(size=200000, location=(0, 0, 3.0)); bpy.context.object.data.materials.append(wet)
# the earth banks, grown over with short grass (young paddy hills, small and crowded, read as grass at this size)
earth = noise_mat("earth", (.045, .034, .020), (.115, .088, .052), .035, bump=.9, dist=5); grass = noise_mat("grass", (.020, .040, .008), (.075, .105, .022), .05, bump=.8, dist=5)
leafm = bpy.data.materials.new("blade"); leafm.use_nodes = True; nt_ = leafm.node_tree; b_ = nt_.nodes["Principled BSDF"]; b_.inputs["Roughness"].default_value = .55; oi_ = nt_.nodes.new("ShaderNodeObjectInfo"); rp_ = nt_.nodes.new("ShaderNodeValToRGB"); rp_.color_ramp.elements[0].color = (.050, .095, .014, 1); rp_.color_ramp.elements[1].color = (.185, .165, .052, 1); rp_.color_ramp.elements[1].position = .92; q_ = rp_.color_ramp.elements.new(.55); q_.color = (.085, .135, .024, 1); nt_.links.new(oi_.outputs["Random"], rp_.inputs[0]); nt_.links.new(rp_.outputs[0], b_.inputs["Base Color"])
tl_ = nt_.nodes.new("ShaderNodeBsdfTranslucent"); nt_.links.new(rp_.outputs[0], tl_.inputs[0]); ad_ = nt_.nodes.new("ShaderNodeMixShader"); ad_.inputs[0].default_value = .42; nt_.links.new(b_.outputs[0], ad_.inputs[1]); nt_.links.new(tl_.outputs[0], ad_.inputs[2]); nt_.links.new(ad_.outputs[0], nt_.nodes["Material Output"].inputs[0])
tufts = []
for k in range(6):
    q = np.random.default_rng(300 + k); nb, ns = 46, 6; t = np.linspace(0, 1, ns); parts_ = []
    for b0 in range(nb):
        az_ = q.uniform(0, 6.283); L_ = q.uniform(7, 24) * (1 + .3 * (k % 3)); ln_ = q.uniform(.15, 1.25); r0 = q.uniform(0, 5.5); d_ = np.array([math.cos(az_), math.sin(az_)]); th = ln_ * t ** 1.4 + .1; x_ = r0 + np.concatenate([[0], np.cumsum(np.sin(th[1:])) * L_ / ns]); z_ = np.concatenate([[0], np.cumsum(np.cos(th[1:])) * L_ / ns]); w_ = q.uniform(.16, .36) * (1 - t ** 2.2) + .02; sd = np.array([-d_[1], d_[0]])
        c_ = np.stack([d_[0] * x_, d_[1] * x_, z_], -1); V_ = np.concatenate([c_ - np.stack([sd[0] * w_, sd[1] * w_, 0 * w_], -1), c_ + np.stack([sd[0] * w_, sd[1] * w_, 0 * w_], -1)]); parts_.append((V_, np.array([[i, i + 1, ns + i + 1, ns + i] for i in range(ns - 1)]), {}))
    ob_ = M.to_mesh(f"tuft{k}", parts_, leafm); c_ = bpy.data.collections.new(f"tuft{k}"); c_.objects.link(ob_); tufts.append(c_)
def bank(p0, p1, w, h, seed):
    p0, p1 = np.array(p0, float), np.array(p1, float); L = np.linalg.norm(p1 - p0); d = (p1 - p0) / L; side = np.array([-d[1], d[0]]); nu, nv = int(L / (6 if L < 3000 else 12)) + 2, 41; u = np.linspace(0, L, nu); v = np.linspace(-1.5, 1.5, nv); U, V = np.meshgrid(u, v, indexing="ij"); prof = h * np.clip(1.35 - np.abs(V) ** 2.4, 0, 1) ** .8 * (1 - .13 * np.exp(-(V / .30) ** 2))
    X = p0[0] + d[0] * U + side[0] * V * w; Y = p0[1] + d[1] * U + side[1] * V * w; Z = prof * (1 + .30 * (M.fbm(X * .010 + seed, Y * .010 + 3, 4) - .5)) + (15 * (M.fbm(X * .045 + seed, Y * .045 + 9, 7) - .5) + 5 * (M.fbm(X * .21 + seed, Y * .21 + 2, 5) - .5)) * np.clip(prof / 8, 0, 1) - 1.5
    q = np.array([[i * nv + j, i * nv + j + 1, (i + 1) * nv + j + 1, (i + 1) * nv + j] for i in range(nu - 1) for j in range(nv - 1)]); col.objects.link(M.to_mesh("bank", [(np.stack([X, Y, Z], -1).reshape(-1, 3), q, {})], earth)); m_ = int(L * w / (46 if L < 3000 else 130))
    for _ in range(m_):
        t_ = r3.uniform(0, L); v_ = r3.choice([-1, 1]) * (.42 + abs(r3.normal(0, .46))); v_ = v_ if abs(v_) < 1.30 else r3.uniform(.55, 1.2) * np.sign(v_); v_ = v_ if r3.random() > .05 else r3.uniform(-.35, .35); hz = h * max(0, 1.35 - abs(v_) ** 2.4) ** .8; e = bpy.data.objects.new("g", None); e.instance_type = "COLLECTION"; e.instance_collection = tufts[r3.integers(6)]; col.objects.link(e); s = r3.uniform(.55, 1.25)
        e.location = (p0[0] + d[0] * t_ + side[0] * v_ * w, p0[1] + d[1] * t_ + side[1] * v_ * w, min(hz, h) - 2.5); e.rotation_euler = (r3.normal(0, .2), r3.normal(0, .2), r3.uniform(0, 6.283)); e.scale = (s, s, s)
bank((-3200, 1708), (3200, 2092), 44, 34, 1); bank((-190, -80), (-536, 1870), 50, 36, 21); bank((-5200, 4108), (5200, 3692), 50, 38, 5); bank((1380, 1960), (1560, 3800), 40, 32, 9)
# beyond the modelled rows: more fields in long flat strips, then palms and trees a few hundred metres away
gy = np.concatenate([np.linspace(FARP - 300, 16000, 160), np.linspace(16100, 98000, 90)]); gx = np.linspace(-1, 1, 420); GX_, GY_ = np.meshgrid(gx, gy); X_ = GX_ * (2000 + GY_ * .95); Z_ = 34 + 11 * M.fbm(X_ * .010 + 9, GY_ * .010 + 9, 6) - 24 * (np.abs(((GY_ + 900 * (M.fbm(X_ * .00012, X_ * 0 + 4, 3) - .5)) % 4200) - 2100) < 110)
strips = noise_mat("strips", (.030, .062, .010), (.095, .135, .026), .0022, bump=.9, dist=14); nx, ny = 420, len(gy); col.objects.link(M.to_mesh("far", [(np.stack([X_, GY_, Z_], -1).reshape(-1, 3), np.array([[j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i] for j in range(ny - 1) for i in range(nx - 1)]), {})], strips))
leafy = noise_mat("trees", (.045, .078, .020), (.115, .165, .046), 3.0, bump=0, dist=1)
core = noise_mat("core", (.012, .022, .007), (.030, .046, .014), .01); trees_ = []
for k in range(7):
    q = np.random.default_rng(700 + k); nc = q.integers(7, 13); cs = np.stack([q.normal(0, .30, nc), q.normal(0, .30, nc), q.uniform(.42, .86, nc)], -1); rs = q.uniform(.17, .31, nc); V_, F_ = [], []; nq = 6800
    pick_ = q.choice(nc, nq, p=rs ** 2 / (rs ** 2).sum()); d_ = q.normal(size=(nq, 3)); d_ /= np.linalg.norm(d_, axis=1, keepdims=True); p_ = cs[pick_] + d_ * rs[pick_][:, None] * (.93 + .20 * q.beta(2, 2.4, nq))[:, None] ; nrm = d_ + q.normal(size=(nq, 3)) * .8; nrm /= np.linalg.norm(nrm, axis=1, keepdims=True); t1 = np.cross(nrm, q.normal(size=(nq, 3))); t1 /= np.linalg.norm(t1, axis=1, keepdims=True); t2 = np.cross(nrm, t1); sz = q.uniform(.012, .030, nq)[:, None]
    V_ = np.stack([p_ - t1 * sz, p_ + t2 * sz * .55, p_ + t1 * sz, p_ - t2 * sz * .55], 1).reshape(-1, 3); F_ = np.arange(nq * 4).reshape(-1, 4); c_ = bpy.data.collections.new(f"tree{k}"); c_.objects.link(M.to_mesh(f"tree{k}", [(V_, F_, {})], leafy)); inner = []
    for c0, r0 in zip(cs, rs):
        u = np.linspace(0, 2 * math.pi, 14, endpoint=False); v = np.linspace(.05, math.pi - .05, 9); U, W_ = np.meshgrid(u, v, indexing="ij"); inner.append((np.stack([c0[0] + np.cos(U) * np.sin(W_) * r0 * .86, c0[1] + np.sin(U) * np.sin(W_) * r0 * .86, c0[2] + np.cos(W_) * r0 * .86], -1).reshape(-1, 3), np.array([[i * 9 + j, i * 9 + j + 1, ((i + 1) % 14) * 9 + j + 1, ((i + 1) % 14) * 9 + j] for i in range(14) for j in range(8)]), {}))
    for tr_ in range(2): x0 = q.normal(0, .05); inner.append((np.array([[x0 - .015, 0, 0], [x0 + .015, 0, 0], [x0 + .010, 0, .6], [x0 - .010, 0, .6]]), np.array([[0, 1, 2, 3]]), {}))
    c_.objects.link(M.to_mesh(f"core{k}", inner, core)); trees_.append(c_)
for k in range(1500):
    y = r3.uniform(27000, 60000) if k < 800 else r3.uniform(52000, 90000); x = r3.uniform(-1, 1) * y * .95; g_ = float(M.fbm(np.array([x * .00013 + 5]), np.array([y * .00004]), 4)[0])
    if y < 52000 and g_ < .47: continue
    h = r3.uniform(330, 1250) * (.45 + 1.1 * g_) * (1 if y < 52000 else 1.35); e = bpy.data.objects.new("t", None); e.instance_type = "COLLECTION"; e.instance_collection = trees_[r3.integers(7)]; col.objects.link(e); e.location = (x, y, -10); w_ = h * r3.uniform(.8, 1.6); e.scale = (w_, w_, h); e.rotation_euler = (0, 0, r3.uniform(0, 6.283))
bark = noise_mat("bark", (.05, .042, .034), (.13, .11, .085), .02)
def palm(x, y, H_, lean_, seed):
    q = np.random.default_rng(seed); ns, nu = 16, 7; t = np.linspace(0, 1, ns); cx = x + lean_ * t ** 2; r = 17 * (1 - .45 * t) + 12 * np.exp(-t * 14); u = np.linspace(0, 2 * math.pi, nu, endpoint=False); V = np.stack([cx[:, None] + r[:, None] * np.cos(u), y + r[:, None] * np.sin(u), np.broadcast_to((t * H_)[:, None], (ns, nu))], -1).reshape(-1, 3); F = np.array([[i * nu + j, i * nu + (j + 1) % nu, (i + 1) * nu + (j + 1) % nu, (i + 1) * nu + j] for i in range(ns - 1) for j in range(nu)]); tr = (V, F, {}); fr_ = []
    for f_ in range(30):
        az_, el_, L_ = q.uniform(0, 6.283), math.radians(q.uniform(-18, 74)), q.uniform(330, 470); s = np.linspace(0, 1, 15); th = el_ - (1.15 + .5 * math.cos(el_)) * s ** 1.4; dr = np.cumsum(np.cos(th)) * L_ / 15; dz = np.cumsum(np.sin(th)) * L_ / 15; sp_ = np.stack([cx[-1] + np.cos(az_) * dr, y + np.sin(az_) * dr, H_ + dz], -1); sd = np.array([-math.sin(az_), math.cos(az_), 0])
        for i_ in range(1, 15):
            for sg in (-1, 1):
                for w_ in (0, .5):
                    b0 = sp_[i_ - 1] * (1 - w_) + sp_[i_] * w_; ln = 92 * math.sin(math.pi * min(1, .12 + i_ / 15.5)) + 12; tip = b0 + sd * sg * ln * .80 + (sp_[i_] - sp_[i_ - 1]) * .8 + np.array([0, 0, -ln * .48]); wd_ = np.array([0, 0, 3.6]) + (sp_[i_] - sp_[i_ - 1]) * .13; fr_.append((np.array([b0 - wd_, b0 + wd_, tip + wd_ * .15, tip - wd_ * .15]), np.array([[0, 1, 2, 3]]), {}))
    return tr, fr_
trunks, fronds = [], []
for k, (x, y, H_) in enumerate([(-9800, 21500, 1150), (-9150, 22400, 1320), (-10700, 23800, 1040), (-5400, 30500, 1260), (7600, 24500, 1240), (8350, 25600, 1080), (12200, 27000, 1340), (15600, 30200, 1180), (3100, 36500, 1300), (-15800, 28800, 1220), (-2100, 41000, 1200), (19500, 34500, 1260)]):
    t_, f_ = palm(x, y, H_, r3.uniform(-160, 160), 40 + k); trunks.append(t_); fronds += f_
col.objects.link(M.to_mesh("trunks", trunks, bark)); col.objects.link(M.to_mesh("fronds", fronds, noise_mat("frond", (.022, .038, .010), (.060, .085, .022), .01)))
# lens
cam.data.lens = 26 if not PORT_ else 27; cam.data.sensor_width = 36; cam.data.clip_end = 400000; cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 560; cam.data.dof.aperture_fstop = 6.3; cam.data.dof.aperture_blades = 9
el = math.radians(6.0); cam.location = (0, 0, HC); cam.rotation_euler = (math.pi / 2 - el, 0, 0); k = max(W, H); HORIZON = .50 if not PORT_ else .56                 # share of the height above the horizon: the sky the browser draws
f_px = cam.data.lens / 36 * k; cam.data.shift_x = 0; cam.data.shift_y = (f_px * math.tan(el) + (HORIZON - .5) * H) / k
light.settings(sc, W, H, SPP, exposure=0); sc.render.film_transparent = True; sc.view_settings.view_transform = "Raw"; sc.view_settings.look = "None"; sc.view_settings.exposure = 0; sc.cycles.max_bounces = 7; sc.cycles.transmission_bounces = 5; sc.cycles.transparent_max_bounces = 12; sc.cycles.sample_clamp_indirect = 6; sc.cycles.sample_clamp_direct = 30
sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_mode = "RGBA"; sc.render.image_settings.color_depth = "16"
wd = bpy.data.worlds.new("w"); sc.world = wd; wd.use_nodes = True; nt = wd.node_tree; bg = nt.nodes["Background"]; lp = nt.nodes.new("ShaderNodeLightPath"); mth = nt.nodes.new("ShaderNodeMath"); nt.links.new(mth.outputs[0], bg.inputs[1]); nt.links.new(lp.outputs["Is Glossy Ray"], mth.inputs[0]); bg.inputs[0].default_value = (1, 1, 1, 1)
SUNS = [(-62, 7), (-48, 28), (4, 50), (48, 28), (62, 7)]                                  # degrees right of the lens (it looks south), degrees above the horizon
for name in ("amb,refl,s0,s1,s2,s3,s4,map" if WANT_ == "all" else WANT_).split(","):
    p = os.path.join(OUT_, f"{name}.exr")
    if os.path.exists(p): continue
    for o in list(bpy.data.objects):
        if o.name.startswith("sun_"): bpy.data.objects.remove(o)
    mth.operation = "MULTIPLY"; mth.inputs[1].default_value = 0
    if name == "refl": mth.inputs[1].default_value = 1
    elif name == "amb": mth.operation = "SUBTRACT"; nt.links.remove(mth.inputs[0].links[0]); mth.inputs[0].default_value = 1; nt.links.new(lp.outputs["Is Glossy Ray"], mth.inputs[1])
    elif name[0] == "s":
        az, e_ = [math.radians(v) for v in SUNS[int(name[1])]]; v = Vector((math.sin(az) * math.cos(e_), math.cos(az) * math.cos(e_), math.sin(e_))); l = bpy.data.lights.new("sun_", "SUN"); l.energy = math.pi; l.angle = math.radians(1.2); so = bpy.data.objects.new("sun_", l); col.objects.link(so); so.rotation_euler = v.to_track_quat("Z", "Y").to_euler()
    elif name == "map":
        em = bpy.data.materials.new("mapm"); em.use_nodes = True; N_ = em.node_tree; [N_.nodes.remove(q) for q in list(N_.nodes)]; ge = N_.nodes.new("ShaderNodeNewGeometry"); sx = N_.nodes.new("ShaderNodeSeparateXYZ"); N_.links.new(ge.outputs["Position"], sx.inputs[0]); cd = N_.nodes.new("ShaderNodeCameraData")
        h_ = N_.nodes.new("ShaderNodeMapRange"); h_.inputs[1].default_value = 6; h_.inputs[2].default_value = 60; N_.links.new(sx.outputs[2], h_.inputs[0]); ln = N_.nodes.new("ShaderNodeMath"); ln.operation = "LOGARITHM"; ln.inputs[1].default_value = 10; N_.links.new(cd.outputs["View Distance"], ln.inputs[0]); dm = N_.nodes.new("ShaderNodeMapRange"); dm.inputs[1].default_value = 2; dm.inputs[2].default_value = 4.9; N_.links.new(ln.outputs[0], dm.inputs[0])
        cc = N_.nodes.new("ShaderNodeCombineColor"); N_.links.new(h_.outputs[0], cc.inputs[0]); N_.links.new(dm.outputs[0], cc.inputs[1]); ee = N_.nodes.new("ShaderNodeEmission"); N_.links.new(cc.outputs[0], ee.inputs[0]); oo = N_.nodes.new("ShaderNodeOutputMaterial"); N_.links.new(ee.outputs[0], oo.inputs[0]); bpy.context.view_layer.material_override = em; sc.cycles.samples = 32; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 0
    sc.render.filepath = p; bpy.ops.render.render(write_still=True); print("pass", name, flush=True)
