"""Plates for the real-time scenes, in the film's own materials and light. 1 unit = 1 cm.
python tarp.py sheet OUT.png W H SPP WIDTH_CM     the empty drying sheet from straight above, in the evening light of pour.py
python tarp.py crest OUT.png W H SPP              the settled heap from the side, on transparency, for the camera of winnow/engine.ts
"""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Matrix, Vector
import model as M, light

mode, OUT, W, H, SPP = sys.argv[1], os.path.abspath(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam; cam.data.clip_start = .1; cam.data.clip_end = 5000


def grid(name, x0, x1, y0, y1, nx, ny, zf, mat):
    X, Y = np.meshgrid(np.linspace(x0, x1, nx), np.linspace(y0, y1, ny))
    v = np.stack([X, Y, zf(X, Y)], -1).reshape(-1, 3); i = np.arange((ny - 1) * nx).reshape(ny - 1, nx)[:, :-1]
    ob = M.to_mesh(name, [(v, np.stack([i, i + 1, i + nx + 1, i + nx], -1).reshape(-1, 4), {})], mat); col.objects.link(ob); return ob


def sheet_plate():
    """A quiet part of the sheet: the soft folds of yard.py and one crease from the way it was stored, low and to the right."""
    cx, cy, wide = -30.0, -96.0, float(sys.argv[6]); tall = wide * H / W; r = math.hypot(wide, tall) * .75
    def z(x, y):
        X, Y = x + cx, y + cy
        f = (M.fbm(X * .035 + 40, Y * .035 + 40, 31) - .47) * 2.6 + (M.fbm(X * .11 + 60, Y * .11 + 60, 32) - .47) * .8 + (M.fbm(X * .30 + 10, Y * .30 + 90, 33) - .47) * .10
        d = (x * .26 + y * .966) + tall * .30; return f * .55 + .16 * np.exp(-(d / .42) ** 2) - .05 * np.exp(-((d + .9) / .7) ** 2)
    M.weave_images.__defaults__ = (4096, 16); mat = M.tarp_material(tapes=48)                     # from straight above a short repeat would show, and the tapes' tones must stay quiet under text
    im = bpy.data.images["weave_t"]; px = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(px); px = .5 + (px - .5) * .42; px[3::4] = 1; im.pixels.foreach_set(px); im.pack()
    ob = grid("tarp", -r, r, -r, r, 900, 900, z, mat); ob.data.transform(Matrix.Translation((cx, cy, 0))); ob.location = (-cx, -cy, 0)
    dist = 120.0; cam.location = (0, 0, dist); cam.data.sensor_width = 36; cam.data.sensor_fit = "HORIZONTAL"; cam.data.lens = 36 * dist / wide
    # evening, as in pour.py: a pool of low warm sun from the upper left, a cool sliver from the right, almost no sky. The key keeps the direction of SUN in grain/lib/grains.ts.
    w = bpy.data.worlds.new("dusk"); sc.world = w; w.use_nodes = True; b = w.node_tree.nodes["Background"]; b.inputs[0].default_value = (.010, .026, .070, 1); b.inputs[1].default_value = .50
    def pool(frm, look, reach, power, color, soft):
        l = bpy.data.lights.new("pool", "SPOT"); D = 900.; l.energy = power * D * D * 39.5; l.color = color; l.shadow_soft_size = D * math.tan(math.radians(soft / 2)); l.spot_size = 2 * math.atan(reach / D); l.spot_blend = 1.0; v = Vector(frm).normalized(); o = bpy.data.objects.new("pool", l); o.location = Vector(look) + v * D; o.rotation_euler = v.to_track_quat("Z", "Y").to_euler(); col.objects.link(o)
    big = max(wide, tall); pool((-.754, .368, .545), (wide * .17, tall * .04, 0), big * .66, 12.5, (1, .86, .66), 3.2); pool((.86, .30, .40), (wide * .1, 0, 0), big * .8, 1.6, (.55, .74, 1), 6)
    light.settings(sc, W, H, SPP, exposure=0)


G = M.L                                                  # winnow/engine.ts counts in grain lengths
def crest_y(x, d):
    """Top of the settled heap at x and distance d from the lens, in grain lengths. Keep in step with `crest` in winnow/engine.ts."""
    return -5.55 + (1.15 + .34 * np.sin(x * .15 + .9) + .16 * np.sin(x * .37 + 2.1) + .022 * x) * np.exp(-((d - 23 - .8 * np.sin(x * .21)) / 5.2) ** 2) + .07 * np.sin(x * .9 + d * .55) + .05 * np.sin(x * .5 - d * 1.1)


def crest_plate():
    """Only the lower band of the view is drawn: from 0.30 half heights below the axis to the bottom edge, 2.4 heights wide."""
    rng = np.random.default_rng(12); husk = M.husk_material(); VAR = 12; TAN = math.tan(math.radians(17.5))
    lib = bpy.data.collections.new("grains")
    for k in range(VAR): lib.objects.link(M.grain(f"g{k:02d}", husk, 300 + k, "mid"))
    P, R = [], []
    for layer in range(4):
        step = .40; X, D = np.meshgrid(np.arange(-27, 27, step), np.arange(12.5, 33, step)); n = X.size; X = X.ravel() + rng.uniform(-.5, .5, n) * step; D = D.ravel() + rng.uniform(-.5, .5, n) * step
        e = .3; nx = -(crest_y(X + e, D) - crest_y(X - e, D)) / (2 * e); ny = -(crest_y(X, D + e) - crest_y(X, D - e)) / (2 * e); L = np.sqrt(nx**2 + ny**2 + 1); N = np.stack([nx / L, ny / L, 1 / L], -1)
        P.append(np.stack([X, D, crest_y(X, D)], -1) + N * (-.12 + layer * .135 + rng.normal(0, .04, n))[:, None])
        yaw = rng.uniform(0, 2 * math.pi, n); t = np.stack([np.cos(yaw), np.sin(yaw), np.zeros(n)], -1); t -= N * (t * N).sum(1, keepdims=True); t /= np.linalg.norm(t, axis=1, keepdims=True)
        tilt = rng.normal(0, .30 if layer < 3 else .20, n); ax = t * np.cos(tilt)[:, None] + N * np.sin(tilt)[:, None]; s = np.cross(N, ax); s /= np.linalg.norm(s, axis=1, keepdims=True); u = np.cross(ax, s)
        roll = rng.uniform(0, 2 * math.pi, n); e1 = s * np.cos(roll)[:, None] + u * np.sin(roll)[:, None]; R.append(np.stack([np.cross(ax, e1), e1, ax], -1))
        if layer == 3:                                   # the last thrown handful lies loose, not everywhere
            keep = rng.random(n) < .45; P[-1], R[-1] = P[-1][keep], R[-1][keep]
    P, R = np.concatenate(P) * G, np.concatenate(R); n = len(P); print("grains", n, flush=True)
    me = bpy.data.meshes.new("pts"); me.vertices.add(n); me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    eul = np.stack([np.arctan2(R[:, 2, 1], R[:, 2, 2]), -np.arcsin(np.clip(R[:, 2, 0], -1, 1)), np.arctan2(R[:, 1, 0], R[:, 0, 0])], -1)
    for nm, ty, key, val in (("rot", "FLOAT_VECTOR", "vector", eul), ("scl", "FLOAT", "value", rng.normal(1, .055, n).clip(.82, 1.14)), ("kind", "INT", "value", rng.integers(0, VAR, n))):
        me.attributes.new(nm, ty, "POINT").data.foreach_set(key, val.astype(np.int32 if ty == "INT" else np.float32).ravel())
    pts = bpy.data.objects.new("grains-on-crest", me); col.objects.link(pts)
    ng = bpy.data.node_groups.new("scatter", "GeometryNodeTree"); ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry"); ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    A = ng.nodes.new; gi, go, mp, ins, ci = A("NodeGroupInput"), A("NodeGroupOutput"), A("GeometryNodeMeshToPoints"), A("GeometryNodeInstanceOnPoints"), A("GeometryNodeCollectionInfo")
    ci.inputs[0].default_value = lib; ci.inputs["Separate Children"].default_value = True; ci.inputs["Reset Children"].default_value = True; ins.inputs["Pick Instance"].default_value = True
    def attr(nm, ty):
        a = A("GeometryNodeInputNamedAttribute"); a.data_type = ty; a.inputs[0].default_value = nm; return a.outputs[0]
    er = A("FunctionNodeEulerToRotation"); K = ng.links.new; K(attr("rot", "FLOAT_VECTOR"), er.inputs[0]); K(gi.outputs[0], mp.inputs[0]); K(mp.outputs[0], ins.inputs["Points"]); K(ci.outputs[0], ins.inputs["Instance"])
    K(attr("kind", "INT"), ins.inputs["Instance Index"]); K(er.outputs[0], ins.inputs["Rotation"]); K(attr("scl", "FLOAT"), ins.inputs["Scale"]); K(ins.outputs[0], go.inputs[0]); pts.modifiers.new("scatter", "NODES").node_group = ng
    grid("core", -30 * G, 30 * G, 11 * G, 36 * G, 300, 140, lambda x, y: (crest_y(x / G, y / G) - .30) * G, husk)
    # broken straw, as in any yard
    straw = bpy.data.materials.new("straw"); straw.use_nodes = True; q = straw.node_tree.nodes["Principled BSDF"]; q.inputs["Base Color"].default_value = (.62, .46, .20, 1); q.inputs["Roughness"].default_value = .5
    k, m = 4, 46; x, d, a, ln = rng.uniform(-24, 24, m), rng.uniform(14.5, 24, m), rng.uniform(0, 6.283, m), rng.gamma(3, .7, m).clip(.6, 4); t = np.linspace(-.5, .5, k)
    px, py = x[:, None] + ln[:, None] * np.cos(a)[:, None] * t, d[:, None] + ln[:, None] * np.sin(a)[:, None] * t; pz = crest_y(px, py) + .30 + .10 * np.cos(t * 3)
    cu = bpy.data.hair_curves.new("straw"); cu.add_curves([k] * m); cu.points.foreach_set("position", (np.stack([px, py, pz], -1) * G).astype(np.float32).ravel()); cu.points.foreach_set("radius", np.repeat(rng.uniform(.02, .045, m), k).astype(np.float32)); cu.materials.append(straw); col.objects.link(bpy.data.objects.new("straw", cu))
    # the lens of the real-time scene (35 degrees tall, level), of which this plate is the lower band
    band, wide = .70, 2.4; full = H / (band / 2)                                    # pixels the whole picture would be tall
    assert abs(W / full - wide) < .02, f"make W {round(full * wide)}"
    cam.matrix_world = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))); cam.data.sensor_fit = "HORIZONTAL"; cam.data.sensor_width = 36
    cam.data.lens = 36 / (2 * TAN * W / full); cam.data.shift_y = -(1 - band / 2) / 2 * full / W; cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 20.5 * G; cam.data.dof.aperture_fstop = cam.data.lens * .001 / (.34 * G)
    light.sun(sc, 21.6, 234.1); light.settings(sc, W, H, SPP, exposure=-3.05); sc.render.film_transparent = True; sc.render.image_settings.color_mode = "RGBA"


{"sheet": sheet_plate, "crest": crest_plate}[mode]()
sc.render.filepath = OUT; bpy.ops.render.render(write_still=True); print("wrote", OUT, flush=True)
