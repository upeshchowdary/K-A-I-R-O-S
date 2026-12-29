"""The field behind the price row (grain/sections/market): ripe paddy out of focus, palms on the horizon, a hazy morning sky. And the nearest row, on transparency, that hides the feet of the price stalks.
python morning.py OUT_DIR SPP WHAT        WHAT: row, then field. Three thousand plants with every grain would not fit in memory, so the field is
planted with standing pictures of the row, one behind the other at their true distance, and the lens throws them out of focus."""
import sys, os
here = os.path.dirname(os.path.abspath(__file__)); a = list(sys.argv[1:]); WHAT = a[2].split(",")
src = open(os.path.join(here, "stamps.py")).read(); src = src[:src.index("for crop in (\"growing\", \"ready\"):\n    if crop not in WANT")]
sys.argv = [sys.argv[0], a[0], a[1], "ready"]; exec(compile(src, os.path.join(here, "stamps.py"), "exec"))
bpy.data.objects.remove(so); r5 = np.random.default_rng(3); H3 = hills["ready"]
def inst(c, x, y, s, z=0):
    e = bpy.data.objects.new("i", None); e.instance_type = "COLLECTION"; e.instance_collection = c; e.location = (x, y, z); e.rotation_euler = (r5.normal(0, .06), r5.normal(0, .06), r5.uniform(0, 6.283)); e.scale = (s, s, s * r5.uniform(.93, 1.08)); return e
SUN = Vector((-.62, .58, .36)).normalized(); s = bpy.data.lights.new("sun", "SUN"); s.energy = 7.5; s.angle = math.radians(2.2); s.color = (1.0, .80, .55); so = bpy.data.objects.new("sun", s); so.rotation_euler = SUN.to_track_quat("Z", "Y").to_euler(); col.objects.link(so)
w = bpy.data.worlds.new("morning"); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes["Background"]; tc = nt.nodes.new("ShaderNodeTexCoord"); sx = nt.nodes.new("ShaderNodeSeparateXYZ"); rp = nt.nodes.new("ShaderNodeValToRGB"); nt.links.new(tc.outputs["Generated"], sx.inputs[0]); nt.links.new(sx.outputs[2], rp.inputs[0]); nt.links.new(rp.outputs[0], bg.inputs[0])
e = rp.color_ramp.elements; e[0].position, e[0].color = .0, (3.8, 2.95, 1.75, 1); e[1].position, e[1].color = .40, (1.85, 2.52, 2.92, 1); e.new(.08).color = (3.45, 3.05, 2.15, 1); e.new(.20).color = (2.62, 2.88, 2.82, 1); bg.inputs[1].default_value = 1.0
if "row" in WHAT:
    for k in range(3):
        for i in range(30): col.objects.link(inst(H3[r5.integers(3)], (i - 16.5) * 20 + r5.normal(0, 4), k * 26, r5.uniform(.86, 1.06)))
    cam.data.type = "ORTHO"; cam.data.dof.use_dof = False; r.film_transparent = True; r.image_settings.color_mode = "RGBA"; r.resolution_x, r.resolution_y = 2560, 640; cam.data.ortho_scale = 560; cam.data.shift_y = 0; cam.location = (0, -3000, 70); cam.rotation_euler = (math.pi / 2, 0, 0); sc.view_settings.exposure = .1; r.filepath = os.path.join(OUT_, "row.png"); bpy.ops.render.render(write_still=True); print("made row", flush=True)
    for o in [o for o in col.objects if o.type == "EMPTY"]: bpy.data.objects.remove(o)
if "field" in WHAT:
    im = bpy.data.images.load(os.path.join(OUT_, "row.png")); cards = []
    for tone in range(3):                                                                 # the far rows are paler: morning air lies between
        m = bpy.data.materials.new(f"card{tone}"); m.use_nodes = True; n = m.node_tree; n.nodes.remove(n.nodes["Principled BSDF"]); t = n.nodes.new("ShaderNodeTexImage"); t.image = im; em = n.nodes.new("ShaderNodeEmission"); em.inputs[1].default_value = (2.0, 2.3, 2.6)[tone]; tr = n.nodes.new("ShaderNodeBsdfTransparent"); mx = n.nodes.new("ShaderNodeMixShader")
        gm = n.nodes.new("ShaderNodeGamma"); gm.inputs[1].default_value = 1.45; n.links.new(t.outputs[0], gm.inputs[0]); n.links.new(gm.outputs[0], em.inputs[0]); n.links.new(t.outputs[1], mx.inputs[0]); n.links.new(tr.outputs[0], mx.inputs[1]); n.links.new(em.outputs[0], mx.inputs[2]); n.links.new(mx.outputs[0], n.nodes["Material Output"].inputs[0]); cards.append(m)
    y = 330.0; k = 0
    while y < 9000:
        half = 260 + y * .62; x = -half + r5.uniform(-300, 0)
        while x < half + 280:
            bpy.ops.mesh.primitive_plane_add(size=1, location=(x + 280, y + r5.normal(0, y * .006), 70 + r5.normal(0, 4)), rotation=(math.pi / 2, 0, 0)); o = bpy.context.object; o.scale = (560 * r5.choice([-1, 1]), 140 * r5.uniform(.94, 1.08), 1); o.data.materials.append(cards[min(2, k // 14)]); o.visible_shadow = False; x += 545
        y *= 1.055; k += 1
    print("rows", k, flush=True)
    gold = noise_mat("gold", (.34, .235, .070), (.62, .46, .17), .004, rough=.9, bump=.6, dist=20); bpy.ops.mesh.primitive_plane_add(size=300000, location=(0, 154000, 92)); bpy.context.object.data.materials.append(gold)
    dirt = noise_mat("dirt", (.05, .036, .02), (.12, .09, .05), .02); bpy.ops.mesh.primitive_plane_add(size=9000, location=(0, 3000, 0)); bpy.context.object.data.materials.append(dirt)
    frond = noise_mat("frond", (.045, .075, .030), (.110, .150, .060), .01, rough=.5, bump=0); T_, F_ = [], []
    for k, (x, y, H_) in enumerate([(-5200, 15000, 1150), (-4650, 15800, 1320), (-6100, 17500, 1050), (4200, 17000, 1240), (6900, 16000, 1120), (7500, 17800, 1330), (900, 24000, 1200), (-12500, 24000, 1250), (13800, 25000, 1300)]): t_, f_ = palm(x, y, H_, r5.uniform(-140, 140), 60 + k); T_.append(t_); F_ += f_
    col.objects.link(M.to_mesh("T", T_, bark)); col.objects.link(M.to_mesh("F", F_, frond))
    # a village grove: crowns of loose leaves, as on the horizon of field.py
    fs = field[field.index("leafy = noise_mat("):field.index("for k in range(1500):")]; r3 = r5; exec(fs)
    for k in range(230):
        x = r5.uniform(-24000, 24000); g_ = float(M.fbm(np.array([x * .00019 + 5]), np.array([1.5]), 4)[0])
        if g_ < .44: continue
        h = r5.uniform(380, 900) * (.5 + g_); e = bpy.data.objects.new("t", None); e.instance_type = "COLLECTION"; e.instance_collection = trees_[r5.integers(7)]; col.objects.link(e); e.location = (x, r5.uniform(19000, 30000), 30); q = h * r5.uniform(.9, 1.7); e.scale = (q, q, h); e.rotation_euler = (0, 0, r5.uniform(0, 6.283))
    # morning haze lies between the lens and the trees
    vol = bpy.data.materials.new("haze"); vol.use_nodes = True; n = vol.node_tree; n.nodes.remove(n.nodes["Principled BSDF"]); em = n.nodes.new("ShaderNodeEmission"); em.inputs[0].default_value = (3.5, 2.75, 1.85, 1); tr = n.nodes.new("ShaderNodeBsdfTransparent"); mx = n.nodes.new("ShaderNodeMixShader"); mx.inputs[0].default_value = .085; n.links.new(tr.outputs[0], mx.inputs[1]); n.links.new(em.outputs[0], mx.inputs[2]); n.links.new(mx.outputs[0], n.nodes["Material Output"].inputs[0])
    for y in (7000, 11000, 14000, 20000, 23000): bpy.ops.mesh.primitive_plane_add(size=1, location=(0, y, 0), rotation=(math.pi / 2, 0, 0)); o = bpy.context.object; o.scale = (120000, 60000, 1); o.data.materials.append(vol); o.visible_shadow = False; o.visible_diffuse = False
    cam.data.type = "PERSP"; cam.data.lens = 40; cam.data.sensor_width = 36; cam.data.clip_end = 400000; cam.location = (0, 0, 158); cam.rotation_euler = (math.pi / 2, 0, 0); cam.data.shift_y = .085
    cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 175; cam.data.dof.aperture_fstop = .021; sc.cycles.transparent_max_bounces = 96; r.film_transparent = False; r.image_settings.color_mode = "RGB"; r.resolution_x, r.resolution_y = 2560, 1280; sc.view_settings.exposure = -.15; r.filepath = os.path.join(OUT_, "morning.png"); bpy.ops.render.render(write_still=True); print("made field", flush=True)
