"""Quick macro still, to judge the grain and the tarpaulin before anything else. Run: python macro.py out.png [w h spp]"""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Vector, Euler
import model as M

out = sys.argv[1]; w, h, spp = (int(a) for a in (sys.argv[2:5] or (960, 540, 96)))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; col = sc.collection
husk, hair, tarp = M.husk_material(), M.hair_material(), M.tarp_material()
hero = M.grain("hero", husk, 1, "hero"); col.objects.link(hero); hh = M.hairs(hero, 2600, hair); col.objects.link(hh)
yaw, roll = (float(a) for a in (sys.argv[5:7] or (62, 78)))
hero.rotation_euler = (Euler((0, 0, math.radians(yaw))).to_matrix() @ Euler((math.radians(90), 0, 0)).to_matrix() @ Euler((0, 0, math.radians(roll))).to_matrix()).to_euler(); hero.location = (0, 0, .102)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=300, y_subdivisions=300, size=60); g = bpy.context.object
co = np.empty(len(g.data.vertices) * 3, np.float32); g.data.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
r = np.hypot(co[:, 0], co[:, 1]); co[:, 2] = (M.fbm(co[:, 0] * .12 + 20, co[:, 1] * .12 + 20, 9) - .47) * 1.4 * M.smooth(1, 8, r)
g.data.vertices.foreach_set("co", co.ravel()); g.data.polygons.foreach_set("use_smooth", np.ones(len(g.data.polygons), bool)); g.data.materials.append(tarp)
import light; light.sun(sc, *(float(a) for a in (sys.argv[7:9] or (24, 118))))
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam
cam.data.lens = 100; cam.data.sensor_width = 36; cam.location = (0.3, -3.6, 1.75)
cam.rotation_euler = (Vector((0, 0, .1)) - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.dof.use_dof = True; cam.data.dof.focus_distance = (Vector((0, -.05, .16)) - cam.location).length; cam.data.dof.aperture_fstop = float(sys.argv[9]) if len(sys.argv) > 9 else .6
light.settings(sc, w, h, spp); sc.render.filepath = os.path.abspath(out); bpy.ops.render.render(write_still=True)
