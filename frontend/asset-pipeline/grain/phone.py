"""The phone, seen straight on, with its screen cut out so live HTML can sit under the glass. python phone.py OUT.png W H SPP   (7.4 x 15.4 cm; the picture adds 3 % all round)"""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np, light
out, W, H, SPP = os.path.abspath(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection
def rounded(w, h, r, n=24): a = np.concatenate([np.linspace(k * math.pi / 2, (k + 1) * math.pi / 2, n) for k in range(4)]); c = np.repeat([(1, 1), (-1, 1), (-1, -1), (1, -1)], n, 0) * [w / 2 - r, h / 2 - r]; e = 2.5; x, y = np.cos(a), np.sin(a); k = (np.abs(x) ** e + np.abs(y) ** e) ** (-1 / e); return c + np.stack([x * k, y * k], -1) * r
def lathe(name, rings, mat, cap=None):
    """Stack of outlines (width, height, radius, z) joined into a skin."""
    V = np.concatenate([np.c_[rounded(w, h, r), np.full(96, z)] for w, h, r, z in rings]); m = len(rings); f = [[i * 96 + j, i * 96 + (j + 1) % 96, (i + 1) * 96 + (j + 1) % 96, (i + 1) * 96 + j] for i in range(m - 1) for j in range(96)]
    if cap is not None: f.append([cap * 96 + j for j in range(96)])
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], f); [setattr(p, "use_smooth", True) for p in me.polygons]; me.materials.append(mat); o = bpy.data.objects.new(name, me); col.objects.link(o); return o
def mat(name, **k):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    for a, v in k.items(): b.inputs[a.replace("_", " ")].default_value = v
    return m
steel = mat("frame", Base_Color=(.30, .30, .31, 1), Metallic=1., Roughness=.24); glass = mat("bezel", Base_Color=(.004, .004, .005, 1), Roughness=.05, Coat_Weight=1.)
w, h, r = 7.4, 15.4, 1.22; th = [(q, .18 * (1 - math.cos(q)), .18 * math.sin(q)) for q in np.linspace(0, math.pi / 2, 9)]
lathe("frame", [(w, h, r, -.6)] + [(w, h, r, -.1)] + [(w - 2 * dx, h - 2 * dx, r - dx, -.1 + dz * .55) for _, dx, dz in th], steel)
iw, ih, ir = w - .34, h - .34, r - .17; sw, sh, sr = w - .72, h - .72, r - .36
lathe("bezel", [(iw + .05, ih + .05, ir, -.02), (iw, ih, ir, .012), (iw - .05, ih - .05, ir - .025, .020), (sw, sh, sr, .020)], glass)
lathe("camera", [(1.9, .52, .259, .021), (1.86, .48, .239, .024)], glass, 1).location = (0, h / 2 - .92, 0)
lens = mat("lens", Base_Color=(.01, .016, .05, 1), Roughness=.02, Coat_Weight=1.); o = lathe("lens", [(.27, .27, .134, .026), (.22, .22, .109, .022), (.03, .03, .014, .018)], lens, 2); o.location = (.62, h / 2 - .92, 0)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam; cam.data.type = "ORTHO"; cam.data.ortho_scale = h * 1.06; cam.location = (0, 0, 40)
wd = bpy.data.worlds.new("w"); sc.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes["Background"]; bg.inputs[0].default_value = (.35, .45, .42, 1); bg.inputs[1].default_value = .35
def box(p, s, e, c):
    l = bpy.data.lights.new("a", "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = s; l.energy = e; l.color = c; q = bpy.data.objects.new("a", l); q.location = p; from mathutils import Vector; q.rotation_euler = (-Vector(p)).to_track_quat("-Z", "Y").to_euler(); col.objects.link(q)
box((-16, 12, 12), (8, 14), 5200, (1, .93, .82)); box((14, -10, 9), (3, 18), 1300, (.86, .95, 1))
light.settings(sc, W, H, SPP, exposure=0); sc.render.film_transparent = True; sc.render.image_settings.color_mode = "RGBA"; sc.render.filepath = out; bpy.ops.render.render(write_still=True)
