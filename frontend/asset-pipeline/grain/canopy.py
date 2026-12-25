"""A stand of paddy from straight above, some blades with rice blast: the ground the phone is held over. Built from plant.py's own leaves.
python canopy.py OUT_DIR W H SPP FRAMES [--portrait] [--plate]     frames 0-29 fall from 1.5 m wide to the last framing; --mask writes, for the last framing, where there is a blade (green) and where it is diseased (red): what the phone in Leaf.tsx reads."""
import sys, os, math; here = os.path.dirname(os.path.abspath(__file__)); a = [x for x in sys.argv[1:] if not x.startswith("--")]; PORT = "--portrait" in sys.argv; MASK = "--mask" in sys.argv; WANT = a[4]
src = open(os.path.join(here, "plant.py")).read()
def r(x, y):
    global src
    assert x in src, x[:80]; src = src.replace(x, y, 1)
r("NL = len(rows)", "NL = len(rows)"); src = src[:src.index("light.settings(sc, W, H, SPP")]; src = src[:src.index("HAZE = (1.80")]
# rice blast: a spindle along the veins, ash grey inside, a dark brown rim, a yellow halo. Only on some blades, never on the youngest.
r("    b = n.shader(\"ShaderNodeBsdfPrincipled\", Base_Color=refl, Roughness=n.f(\"ADD\", .40", """    oi = n.N.new("ShaderNodeObjectInfo").outputs["Random"]; key = n.f("ADD", n.f("MULTIPLY", idn, 3.713), n.f("MULTIPLY", oi, 97.0)); wn = n.N.new("ShaderNodeTexWhiteNoise"); wn.noise_dimensions = "1D"; n.K.new(key, wn.inputs["W"]); sick = n.f("GREATER_THAN", wn.outputs[0], .34)
    wob_ = n.f("MULTIPLY", n.f("SUBTRACT", n.noise(P, 6.5, 5, .7), .5), .42); bv = n.N.new("ShaderNodeTexVoronoi"); bv.voronoi_dimensions = "2D"; bv.distance = "MANHATTAN"; bv.inputs["Randomness"].default_value = .82; bv.inputs["Scale"].default_value = 1; n.K.new(n.vec(n.f("ADD", n.f("DIVIDE", across, .92), key), n.f("DIVIDE", q, 3.1), key), bv.inputs["Vector"])
    sc_ = n.N.new("ShaderNodeSeparateColor"); n.K.new(bv.outputs["Color"], sc_.inputs[0]); big_ = n.f("ADD", .55, n.f("MULTIPLY", sc_.outputs[1], .85)); dd = n.f("ADD", n.f("DIVIDE", bv.outputs["Distance"], big_), wob_); on_ = n.f("MULTIPLY", n.f("MULTIPLY", sick, n.f("GREATER_THAN", sc_.outputs[0], .30)), n.f("MULTIPLY", n.f("SUBTRACT", 1.0, yng), blade))
    core = n.ramp(dd, [(0, (.50, .46, .37)), (.13, (.42, .36, .26)), (.20, (.27, .15, .060)), (.265, (.085, .030, .012)), (.31, (.20, .10, .022)), (.37, (.42, .38, .050)), (.50, (.22, .28, .045))]); how = n.f("MULTIPLY", n.ramp(dd, [(0, 1.0), (.33, 1.0), (.38, .72), (.52, 0.0)]), on_)
    globals()["HOW"] = (n, how); refl = n.mix(how, refl, core); tran = n.mix(how, tran, n.ramp(dd, [(0, (.62, .50, .30)), (.16, (.44, .27, .10)), (.27, (.10, .030, .010)), (.36, (.52, .46, .04)), (.5, (.2, .4, .03))]))
    b = n.shader("ShaderNodeBsdfPrincipled", Base_Color=refl, Roughness=n.f("ADD", .40""")
sys.argv = [sys.argv[0], a[0], a[1], a[2], a[3], "44", "--clean"]; exec(compile(src, os.path.join(here, "plant.py"), "exec"))
import re
build(44.0); ob0 = live["plant"]; [bpy.data.objects.remove(o) for k_, o in list(live.items()) if k_ != "plant"]
r3 = np.random.default_rng(6); first = True
for i in range(-6, 7):
    for j in range(-5, 6):
        o = ob0 if first else bpy.data.objects.new(f"hill{i}_{j}", ob0.data)
        if not first: col.objects.link(o)
        first = False; o.location = (i * 17.0 + r3.normal(0, 1.1), j * 17.5 + (8.5 if i % 2 else 0) + r3.normal(0, 1.1), 0); o.rotation_euler = (r3.normal(0, .05), r3.normal(0, .05), r3.uniform(0, 6.283)); s_ = r3.uniform(.86, 1.10); o.scale = (s_, s_, s_)
mud = bpy.data.materials.new("wetfield"); mud.use_nodes = True; nt = mud.node_tree; b = nt.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = .06; b.inputs["Specular IOR Level"].default_value = .5
tx = nt.nodes.new("ShaderNodeTexNoise"); tx.inputs["Scale"].default_value = .09; tx.inputs["Detail"].default_value = 11; tx.inputs["Roughness"].default_value = .7; rp = nt.nodes.new("ShaderNodeValToRGB"); rp.color_ramp.elements[0].position, rp.color_ramp.elements[0].color = .36, (.006, .0055, .0040, 1); rp.color_ramp.elements[1].position, rp.color_ramp.elements[1].color = .70, (.030, .023, .014, 1); tc = nt.nodes.new("ShaderNodeTexCoord"); nt.links.new(tc.outputs["Object"], tx.inputs["Vector"]); nt.links.new(tx.outputs[0], rp.inputs[0]); nt.links.new(rp.outputs[0], b.inputs["Base Color"])
bw = nt.nodes.new("ShaderNodeTexNoise"); bw.inputs["Scale"].default_value = .22; bw.inputs["Detail"].default_value = 3; bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .12; bp.inputs["Distance"].default_value = .5; nt.links.new(tc.outputs["Object"], bw.inputs["Vector"]); nt.links.new(bw.outputs[0], bp.inputs["Height"]); nt.links.new(bp.outputs[0], b.inputs["Normal"])
bpy.ops.mesh.primitive_plane_add(size=900, location=(0, 0, 0)); bpy.context.object.data.materials.append(mud)
# dew on the upper blades
me = ob0.data; nv = len(me.vertices); co = np.empty(nv * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3); no = np.empty(nv * 3, np.float32); me.vertex_normals.foreach_get("vector", no); no = no.reshape(-1, 3); no = no * np.sign(no[:, 2:3] + 1e-6); part = np.empty(nv, np.float32); me.attributes["part"].data.foreach_get("value", part); pick = r3.choice(np.where((co[:, 2] > 16) & (no[:, 2] > .45) & (part < .5))[0], 420, replace=False)
csrc = open(os.path.join(here, "crops.py")).read(); ns = {}; exec("import numpy as np, math\nTAU=2*math.pi\nDRAFT=False\nunit=lambda v: v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-9)\n" + csrc[csrc.index("def quads("):csrc.index("def add(")] + csrc[csrc.index("def drops("):csrc.index("def seats(")], ns)
wm = bpy.data.materials.new("water"); wm.use_nodes = True; wb = wm.node_tree.nodes["Principled BSDF"]; wb.inputs["Roughness"].default_value = 0; wb.inputs["IOR"].default_value = 1.333; wb.inputs["Transmission Weight"].default_value = 1
dew = M.to_mesh("dew", ns["drops"](co[pick], no[pick], np.exp(r3.normal(-2.75, .55, len(pick))).clip(.02, .17), 4, .86, .30, True), wm)
for o in [x for x in col.objects if x.type == "MESH" and x.data is me]:
    q = bpy.data.objects.new("dew", dew.data); col.objects.link(q); q.location, q.rotation_euler, q.scale = o.location, o.rotation_euler, o.scale
for o in list(bpy.data.objects):
    if o.type == "LIGHT": bpy.data.objects.remove(o)
light.sun(sc, 24, 305, .95); NF_ = 30; cam.data.lens = 85; cam.data.dof.aperture_blades = 9; cam.data.clip_end = 5000
light.settings(sc, W, H, SPP, exposure=-2.75); sc.render.film_transparent = False; sc.cycles.max_bounces = 9; sc.cycles.transmission_bounces = 6; sc.render.image_settings.color_depth = "16"; W1 = 36.0 if not PORT else 40.0                                     # centimetres across the long side at the end
if MASK:
    net, how_ = HOW; cc = net.N.new("ShaderNodeCombineColor"); net.K.new(how_, cc.inputs[0]); cc.inputs[1].default_value = 1; em = net.N.new("ShaderNodeEmission"); net.K.new(cc.outputs[0], em.inputs[0]); net.K.new(em.outputs[0], next(q for q in net.N if q.type == "OUTPUT_MATERIAL").inputs[0])
    b.inputs["Base Color"].links and nt.links.remove(b.inputs["Base Color"].links[0]); b.inputs["Base Color"].default_value = (0, 0, 0, 1); b.inputs["Specular IOR Level"].default_value = 0; nt.nodes["Material Output"]; hold = nt.nodes.new("ShaderNodeEmission"); hold.inputs[1].default_value = 0; nt.links.new(hold.outputs[0], nt.nodes["Material Output"].inputs[0])
    for o in list(bpy.data.objects):
        if o.name.startswith("dew") or o.type == "LIGHT": bpy.data.objects.remove(o)
    sc.world = None; sc.cycles.use_denoising = False; sc.cycles.samples = 24; sc.view_settings.view_transform = "Standard"; sc.view_settings.look = "None"; sc.view_settings.exposure = 0; cam.data.dof.use_dof = False; sc.render.image_settings.color_depth = "8"
def fr(s): p = s.split("-"); return range(int(p[0]), int(p[-1]) + 1)
for f in [k for q in WANT.split(",") for k in fr(q)]:
    p = os.path.join(OUT, f"{f:03d}.png")
    if os.path.exists(p): continue
    t = f / (NF_ - 1); e = 1 - (1 - t) ** 2.6; w = math.exp((1 - e) * math.log(150.) + e * math.log(W1)); d = w * 85 / 36; top = 40.0; cam.location = (3.0 * (1 - e) + 1.5 + (8.3 if PORT else 0), -6 * (1 - e) - 1.0 - (1.7 if PORT else 0), top + d); cam.rotation_euler = (0, 0, math.radians(-26 * (1 - e) + 8)); cam.data.shift_x = cam.data.shift_y = 0
    cam.data.dof.focus_distance = d + 3.5; cam.data.dof.aperture_fstop = .085 / (1.5 + 1.2 * (1 - e)); sc.render.filepath = p; bpy.ops.render.render(write_still=True); print("frame", f, flush=True)
