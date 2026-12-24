"""Sixteen single paddy grains from straight above, on transparency, in the warm low light of the money sheet: a 4 x 4 sprite for counting rupees.
python grains.py OUT.png PX SPP"""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Vector
import model as M, light
OUT, PX, SPP = os.path.abspath(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection; r = np.random.default_rng(80); C = M.L * 1.16; mat = M.husk_material()
for k in range(16):
    o = M.grain(f"g{k}", mat, seed=20 + k, lod="hero")
    if o.name not in col.objects: col.objects.link(o)
    me = o.data; co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3); ax = int(np.argmax(np.ptp(co, axis=0))); c = (co.max(0) + co.min(0)) / 2; me.transform(__import__("mathutils").Matrix.Translation(-Vector(c))); base = {0: 0.0, 1: -math.pi / 2, 2: 0.0}[ax]
    o.rotation_mode = "ZYX" if ax == 2 else "XYZ"; roll = r.uniform(0, 6.283); yaw = math.radians(-24) + r.normal(0, .20)
    if ax == 2: from mathutils import Euler; o.rotation_mode = "XYZ"; m = Euler((0, 0, yaw)).to_matrix() @ Euler((0, math.pi / 2, 0)).to_matrix() @ Euler((0, 0, roll)).to_matrix(); o.rotation_euler = m.to_euler()
    else: from mathutils import Euler; m = Euler((0, 0, yaw)).to_matrix() @ Euler((roll, 0, 0)).to_matrix() @ Euler((0, 0, base)).to_matrix(); o.rotation_euler = m.to_euler()
    o.location = ((k % 4 - 1.5) * C, (1.5 - k // 4) * C, 0)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam; cam.data.type = "ORTHO"; cam.data.ortho_scale = 4 * C; cam.location = (0, 0, 40); cam.data.clip_end = 200
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; b = w.node_tree.nodes["Background"]; b.inputs[0].default_value = (.42, .52, .70, 1); b.inputs[1].default_value = .62
for v, e, c in (((-.72, .42, .62), 5.2, (1, .90, .74)), ((.8, -.2, .5), .9, (.7, .84, 1))): l = bpy.data.lights.new("s", "SUN"); l.energy = e; l.color = c; l.angle = math.radians(3); so = bpy.data.objects.new("s", l); col.objects.link(so); so.rotation_euler = Vector(v).to_track_quat("Z", "Y").to_euler()
light.settings(sc, PX, PX, SPP, exposure=-.1); sc.render.film_transparent = True; sc.render.image_settings.color_mode = "RGBA"; sc.render.filepath = OUT; bpy.ops.render.render(write_still=True); print("done")
