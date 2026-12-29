"""Paddy spikelet and tarpaulin, built from measurements. Units: 1 Blender unit = 1 cm.

Lemma and palea are separate shells (as on the plant) so the seam between them is a real overlap with a real shadow.
"""
import bpy, numpy as np, math

L, W, T = 0.86, 0.252, 0.200   # length, width (lemma keel to palea keel), thickness, in cm: a long slender grain


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def fbm(x, y, seed, octaves=4):
    """Cheap value noise on arrays, periodic enough for a grain."""
    rng = np.random.default_rng(seed)
    out = np.zeros_like(x); amp = 0.5
    for o in range(octaves):
        g = rng.random((67, 67)); f = 2 ** o
        xi, yi = x * f, y * f
        x0, y0 = np.floor(xi).astype(int), np.floor(yi).astype(int)
        fx, fy = xi - x0, yi - y0
        fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        s = lambda a, b: g[a % 67, b % 67]
        out += amp * ((s(x0, y0) * (1 - fx) + s(x0 + 1, y0) * fx) * (1 - fy) + (s(x0, y0 + 1) * (1 - fx) + s(x0 + 1, y0 + 1) * fx) * fy)
        amp *= 0.5
    return out


def profile(v):
    """Half-width along the grain, 0..1: blunt at the base, fullest just past the middle, drawn to a beak at the tip."""
    xs = np.array([0, .02, .06, .13, .24, .38, .52, .66, .78, .87, .93, .97, 1.0])
    ys = np.array([.13, .22, .39, .62, .85, .975, 1.0, .925, .745, .525, .345, .205, .05])
    # Catmull-Rom through the points, no scipy in this Python
    i = np.clip(np.searchsorted(xs, v, side="right") - 1, 0, len(xs) - 2)
    m = np.gradient(ys, xs)
    h = xs[i + 1] - xs[i]; t = (v - xs[i]) / h
    return ((2*t**3 - 3*t**2 + 1) * ys[i] + (t**3 - 2*t**2 + t) * h * m[i] + (-2*t**3 + 3*t**2) * ys[i+1] + (t**3 - t**2) * h * m[i+1])


def shell(kind, nu, nv, seed, detail=1.0):
    """One husk. u runs across it, v from base to tip. Returns verts, faces and per-vertex masks."""
    lemma = kind == "lemma"
    span = math.radians(132 if lemma else 62)       # half-angle each husk covers
    centre = 0.0 if lemma else math.pi
    u = np.linspace(-1, 1, nu); v = np.linspace(0, 1, nv) ** 1.0
    U, V = np.meshgrid(u, v)
    th = centre + U * span
    p = profile(V)
    # cross-section: the lemma side is keeled, the flanks are flat
    c, s = np.cos(th), np.sin(th)
    n = 2.35
    rad = (np.abs(c) ** n + np.abs(s) ** n) ** (-1 / n)
    keel = 1 + 0.055 * np.exp(-(np.angle(np.exp(1j * (th - centre))) / 0.20) ** 2)
    # veins: five on the lemma, three on the palea
    veins = np.array([0, -.36, .36, -.74, .74]) if lemma else np.array([0, -.62, .62])
    ridge = sum(np.exp(-((U - k) / (0.032 if k else 0.045)) ** 2) * (1 if k == 0 else .8) for k in veins)
    ridge = ridge * smooth(0.02, .12, V) * (1 - smooth(.93, 1, V) * .5)
    groove = sum(np.exp(-((np.abs(U - k) - 0.085) / 0.045) ** 2) for k in veins) * .5
    # tubercles: the pebbled rows between the veins
    arc = span * 0.115                                # cm, half-arc
    rows = 2 * arc / 0.0092
    along = L / 0.0105
    jx = fbm(U * 9 + 11, V * 24, seed + 1) - .5; jy = fbm(U * 9, V * 24 + 7, seed + 2) - .5
    a = (U * .5 + .5) * rows + jx * .9
    b = V * along + (np.floor(a) % 2) * .5 + jy * 1.4
    bump = (np.sin(math.pi * (a % 1)) ** 1.4) * (np.sin(math.pi * (b % 1)) ** 1.4)
    keep = .55 + .9 * fbm(U * 5, V * 16, seed + 3)
    bump = bump * keep * smooth(.03, .14, V) * (1 - .65 * smooth(.86, 1, V)) * (1 - .8 * np.clip(ridge, 0, 1))
    # large irregularities: no two grains are the same
    lump = (fbm(U * 1.6 + 3, V * 4 + 5, seed + 4) - .47)
    dry = (fbm(U * 4 + 9, V * 3, seed + 5) - .47)     # shallow lengthwise shrinkage
    h = detail * (0.0034 * ridge - 0.0016 * groove + 0.0019 * bump) + 0.012 * lump * np.sin(math.pi * V) + 0.0035 * dry
    # the lemma's margin hooks over the palea
    edge = np.abs(U)
    if lemma:
        h = h + 0.0042 * smooth(.80, .95, edge) - 0.010 * smooth(.955, 1, edge)
        base = 1.0
    else:
        h = h - 0.0065 - 0.012 * smooth(.86, 1, edge)
        base = .985
    r = base * rad * keel
    y = p * (W / 2) * r * c + h * c
    x = p * (T / 2) * r * s + h * s
    z = (V - .5) * L
    # the tip leans towards the palea and the lemma reaches a little further
    y = y - 0.030 * smooth(.70, 1.0, V) ** 1.5 + 0.006 * np.sin(V * math.pi)
    if lemma:
        z = z + 0.018 * smooth(.9, 1, V) * (1 - edge * .7)
    verts = np.stack([x, y, z], -1).reshape(-1, 3)
    i = np.arange((nv - 1) * nu).reshape(nv - 1, nu)[:, :-1]
    faces = np.stack([i, i + 1, i + nu + 1, i + nu], -1).reshape(-1, 4)
    masks = {"vein": np.clip(ridge, 0, 1).ravel(), "bump": np.clip(bump, 0, 1).ravel(), "along": V.ravel(),
             "stain": fbm(U * 3 + 2, V * 7 + 1, seed + 6).ravel()}
    return verts, faces, masks


def sterile(side, seed):
    """The two small sterile lemmas that clasp the base: narrow, pale, a quarter of the length."""
    nu, nv = 24, 60
    U, V = np.meshgrid(np.linspace(-1, 1, nu), np.linspace(0, 1, nv))
    wid = 0.024 * np.sin(math.pi * np.clip(V * .90 + .10, 0, 1)) ** .8
    z = -L / 2 - .012 + V * 0.205
    prof = np.interp(V.ravel() * .225, np.linspace(0, 1, 200), profile(np.linspace(0, 1, 200))).reshape(V.shape)
    y = side * (prof * W / 2 + 0.0045 + 0.012 * V ** 2) - side * 0.016 * U ** 2
    x = U * wid
    y = y + 0.0012 * np.sin(U * 12) + 0.003 * (fbm(U * 2, V * 3, seed) - .5)
    verts = np.stack([x, y, z], -1).reshape(-1, 3)
    i = np.arange((nv - 1) * nu).reshape(nv - 1, nu)[:, :-1]
    faces = np.stack([i, i + 1, i + nu + 1, i + nu], -1).reshape(-1, 4)
    n = verts.shape[0]
    return verts, faces, {"vein": (np.abs(U) < .1).astype(float).ravel(), "bump": np.zeros(n), "along": np.full(n, .02), "stain": np.full(n, .7)}


def pedicel(seed):
    nu, nv = 20, 24
    A, V = np.meshgrid(np.linspace(0, 2 * math.pi, nu), np.linspace(0, 1, nv))
    r = (0.0105 + 0.0075 * np.exp(-((V - .80) / .16) ** 2)) * (1 + .22 * np.sin(A * 3 + 1) + .10 * np.sin(A * 7)) * smooth(-.04, .10, V)
    x = r * np.cos(A) + .012 * (1 - V) ** 2; y = r * np.sin(A); z = -L / 2 - .030 - .010 * np.sin(A * 2 + .6) * (1 - V) + V * .05
    verts = np.stack([x, y, z], -1).reshape(-1, 3)
    i = np.arange((nv - 1) * nu).reshape(nv - 1, nu)[:, :-1]
    faces = np.stack([i, i + 1, i + nu + 1, i + nu], -1).reshape(-1, 4)
    n = verts.shape[0]
    return verts, faces, {"vein": np.zeros(n), "bump": np.zeros(n), "along": np.zeros(n), "stain": np.full(n, .2)}


def to_mesh(name, parts, mat):
    vs, fs, ms, o = [], [], {}, 0
    for v, f, m in parts:
        vs.append(v); fs.append(f + o); o += len(v)
        for k, a in m.items(): ms.setdefault(k, []).append(a)
    v = np.concatenate(vs).astype(np.float32); f = np.concatenate(fs).astype(np.int32)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(v)); me.vertices.foreach_set("co", v.ravel())
    me.loops.add(f.size); me.loops.foreach_set("vertex_index", f.ravel())
    me.polygons.add(len(f)); me.polygons.foreach_set("loop_start", np.arange(0, f.size, 4, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", np.ones(len(f), bool))
    me.update(calc_edges=True)
    for k, a in ms.items():
        at = me.attributes.new(k, "FLOAT", "POINT"); at.data.foreach_set("value", np.concatenate(a).astype(np.float32))
    me.materials.append(mat)
    return bpy.data.objects.new(name, me)


def grain(name, mat, seed=1, lod="hero"):
    nu, nv, d = {"hero": (900, 1500, 1.0), "mid": (150, 220, 1.0), "far": (34, 40, .6), "web": (26, 30, 0.0)}[lod]
    parts = [shell("lemma", nu, nv, seed, d), shell("palea", max(12, int(nu * .5)), nv, seed + 40, d)]
    if lod != "web":
        parts += [sterile(1, seed + 80), sterile(-1, seed + 81), pedicel(seed)]
    return to_mesh(name, parts, mat)


def hairs(ob, count, mat, seed=5):
    """Trichomes: fine silica hairs, thickest along the keel and towards the tip, leaning forward."""
    rng = np.random.default_rng(seed)
    me = ob.data; n = len(me.vertices)
    co = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    no = np.empty(n * 3, np.float32); me.vertex_normals.foreach_get("vector", no); no = no.reshape(-1, 3)
    al = np.empty(n, np.float32); me.attributes["along"].data.foreach_get("value", al)
    ve = np.empty(n, np.float32); me.attributes["vein"].data.foreach_get("value", ve)
    outward = np.sign((no[:, :2] * co[:, :2]).sum(1)); no = no * np.where(outward == 0, 1, outward)[:, None]
    w = (0.09 + 1.1 * ve * (.35 + al) + .75 * np.clip((al - .72) / .28, 0, 1) ** 1.3) * (al > .06)
    idx = rng.choice(n, count, p=w / w.sum())
    cu = bpy.data.hair_curves.new("trichomes")
    k = 5
    cu.add_curves([k] * count)
    ln = rng.gamma(4, .0030, count).clip(.004, .034) * (0.7 + .7 * al[idx])
    lean = np.stack([rng.normal(0, .35, count), rng.normal(0, .35, count), rng.normal(1.15, .3, count)], -1)
    t = np.linspace(0, 1, k)[None, :, None]
    pts = co[idx][:, None] + ln[:, None, None] * (no[idx][:, None] * (t - .25 * t ** 2) + lean[:, None] * (.35 * t + .5 * t ** 2))
    cu.points.foreach_set("position", pts.astype(np.float32).ravel())
    rad = (0.00055 * (1 - np.linspace(0, 1, k) * .85))[None].repeat(count, 0).ravel().astype(np.float32)
    cu.points.foreach_set("radius", rad)
    cu.materials.append(mat)
    h = bpy.data.objects.new("trichomes", cu); h.parent = ob
    return h


# ---- materials ---------------------------------------------------------------------------------------------------
def nodes(mat):
    mat.use_nodes = True; nt = mat.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    return nt


def husk_material():
    """Ripe husk: straw gold, paler on the veins, browner where it has been rubbed and at the tip. Slightly translucent."""
    m = bpy.data.materials.new("husk"); nt = nodes(m); N, K = nt.nodes, nt.links
    out = N.new("ShaderNodeOutputMaterial"); b = N.new("ShaderNodeBsdfPrincipled"); K.new(b.outputs[0], out.inputs[0])
    at = lambda k: (lambda n: (setattr(n, "attribute_name", k), n.outputs["Fac"])[1])(N.new("ShaderNodeAttribute"))
    info = N.new("ShaderNodeObjectInfo")
    def ramp(fac, stops):
        r = N.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
        while len(e) < len(stops): e.new(.5)
        for el, (p, c) in zip(e, stops): el.position = p; el.color = (*c, 1)
        K.new(fac, r.inputs[0]); return r.outputs[0]
    def mix(fac, a, bcol, mode="MIX"):
        n = N.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = mode
        if isinstance(fac, float): n.inputs[0].default_value = fac
        else: K.new(fac, n.inputs[0])
        for s, val in ((6, a), (7, bcol)):
            if isinstance(val, tuple): n.inputs[s].default_value = (*val, 1)
            else: K.new(val, n.inputs[s])
        return n.outputs[2]
    def math_(op, a, bval=0.0):
        n = N.new("ShaderNodeMath"); n.operation = op; n.use_clamp = op != "POWER"
        for s, val in ((0, a), (1, bval)):
            if isinstance(val, (int, float)): n.inputs[s].default_value = val
            else: K.new(val, n.inputs[s])
        return n.outputs[0]
    base = ramp(at("stain"), [(.20, (.33, .142, .016)), (.38, (.62, .312, .030)), (.56, (.80, .445, .050)), (.80, (.88, .56, .105))])
    per = ramp(info.outputs["Random"], [(0, (.86, .92, .62)), (.3, (1, 1, 1)), (.75, (1.0, .97, .90)), (.93, (.92, .80, .66)), (1, (.60, .46, .32))])
    c = mix(1.0, base, per, "MULTIPLY")
    c = mix(math_("MULTIPLY", at("vein"), .45), c, (.88, .64, .27))
    c = mix(math_("MULTIPLY", at("bump"), .28), c, (.88, .64, .27))
    tip = ramp(at("along"), [(0, (.35, .35, .35)), (.04, (0, 0, 0)), (.93, (0, 0, 0)), (.99, (.62, .62, .62))])
    c = mix(tip, c, (.30, .135, .042))
    K.new(c, b.inputs["Base Color"])
    rough = N.new("ShaderNodeMapRange"); K.new(at("stain"), rough.inputs[0]); rough.inputs[3].default_value = .40; rough.inputs[4].default_value = .60
    K.new(rough.outputs[0], b.inputs["Roughness"])
    b.inputs["Specular IOR Level"].default_value = .42
    b.inputs["Subsurface Weight"].default_value = .22
    b.inputs["Subsurface Radius"].default_value = (.055, .028, .010); b.inputs["Subsurface Scale"].default_value = 1.0
    b.inputs["Sheen Weight"].default_value = .12; b.inputs["Sheen Roughness"].default_value = .4
    return m


def hair_material():
    m = bpy.data.materials.new("trichome"); nt = nodes(m); N, K = nt.nodes, nt.links
    out = N.new("ShaderNodeOutputMaterial"); b = N.new("ShaderNodeBsdfPrincipled")
    b.inputs["Base Color"].default_value = (.93, .84, .66, 1); b.inputs["Roughness"].default_value = .28
    b.inputs["Transmission Weight"].default_value = .55; b.inputs["IOR"].default_value = 1.4
    K.new(b.outputs[0], out.inputs[0]); return m


def weave_images(px=2048, tapes=16):
    """Tileable maps of laminated HDPE plain weave: height, plus a mask that tints each tape. One tile = `tapes` tapes."""
    rng = np.random.default_rng(3)
    g = (np.arange(px) + .5) / px * tapes
    X, Y = np.meshgrid(g, g); ix, iy = np.floor(X).astype(int), np.floor(Y).astype(int); fx, fy = X - ix - .5, Y - iy - .5
    wob = rng.normal(0, .025, (tapes, 2))
    over = (ix + iy) % 2 == 0                       # warp on top here
    gap = .46
    warp = np.clip(1 - (np.abs(fx + wob[ix % tapes, 0]) / gap) ** 10, 0, 1); weft = np.clip(1 - (np.abs(fy + wob[iy % tapes, 1]) / gap) ** 10, 0, 1)
    arch = lambda f: np.cos(f * math.pi) ** .55
    hw = np.where(over, .55 + .45 * arch(np.clip(fy, -.5, .5)), .55 - .42 * arch(np.clip(fy, -.5, .5))) * warp
    hf = np.where(~over, .55 + .45 * arch(np.clip(fx, -.5, .5)), .55 - .42 * arch(np.clip(fx, -.5, .5))) * weft
    h = np.maximum(hw, hf)
    top = hw >= hf
    stri = np.where(top, np.sin(fx * 46 + ix * 3.1) , np.sin(fy * 46 + iy * 2.3)) * .018
    tint = np.where(top, rng.random(tapes)[ix % tapes], rng.random(tapes)[iy % tapes])
    edge = np.clip(np.where(top, np.abs(fx), np.abs(fy)) * 2, 0, 1) ** 8
    out = []
    for name, a in (("weave_h", np.clip(h + stri, 0, 1)), ("weave_t", np.clip(tint * .7 + .3 * edge, 0, 1))):
        im = bpy.data.images.new(name, px, px, float_buffer=True, is_data=True)
        buf = np.ones((px, px, 4), np.float32); buf[..., :3] = a[..., None]; im.pixels.foreach_set(buf.ravel()); im.pack(); out.append(im)
    return out


def tarp_material(tape=0.21, tapes=16):
    """Sun-faded blue tarpaulin: woven tapes under a glossy film, with dust, scuffs and fold wear."""
    H, Tn = weave_images(tapes=tapes)
    m = bpy.data.materials.new("tarp"); nt = nodes(m); N, K = nt.nodes, nt.links
    out = N.new("ShaderNodeOutputMaterial"); b = N.new("ShaderNodeBsdfPrincipled"); K.new(b.outputs[0], out.inputs[0])
    co = N.new("ShaderNodeTexCoord"); mp = N.new("ShaderNodeMapping"); s = 1 / (tape * tapes); mp.inputs["Scale"].default_value = (s, s, s)
    mp.inputs["Rotation"].default_value = (0, 0, .31)
    K.new(co.outputs["Object"], mp.inputs[0])
    def img(i):
        n = N.new("ShaderNodeTexImage"); n.image = i; n.interpolation = "Cubic"; K.new(mp.outputs[0], n.inputs[0]); return n.outputs[0]
    h, t = img(H), img(Tn)
    def noise(scale, detail=6, rough=.6, dist=0.0):
        n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough; n.inputs["Distortion"].default_value = dist; K.new(co.outputs["Object"], n.inputs["Vector"]); return n.outputs[0]
    def ramp(fac, stops):
        r = N.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
        while len(e) < len(stops): e.new(.5)
        for el, (p, c) in zip(e, stops): el.position = p; el.color = (*c, 1)
        K.new(fac, r.inputs[0]); return r.outputs[0]
    def mix(fac, a, bc, mode="MIX"):
        n = N.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = mode
        (K.new(fac, n.inputs[0]) if not isinstance(fac, float) else setattr(n.inputs[0], "default_value", fac))
        for sck, val in ((6, a), (7, bc)):
            (K.new(val, n.inputs[sck]) if not isinstance(val, tuple) else setattr(n.inputs[sck], "default_value", (*val, 1)))
        return n.outputs[2]
    blue = ramp(t, [(0, (.004, .060, .235)), (.6, (.007, .092, .330)), (1, (.018, .150, .43))])
    fade = ramp(noise(.035, 3), [(.35, (.82, .86, .92)), (.65, (1.12, 1.10, 1.05))])
    c = mix(1.0, blue, fade, "MULTIPLY")
    dust = ramp(noise(.22, 9, .72), [(.52, (0, 0, 0)), (.84, (.17, .17, .17))])
    fine = ramp(noise(14, 6, .8), [(.60, (0, 0, 0)), (.90, (.08, .08, .08))])
    d = mix(1.0, dust, fine, "SCREEN")
    c = mix(d, c, (.42, .33, .22))
    K.new(c, b.inputs["Base Color"])
    r = mix(d, (.27, .27, .27), (.62, .62, .62)); K.new(r, b.inputs["Roughness"])
    b.inputs["Specular IOR Level"].default_value = .5
    b.inputs["Coat Weight"].default_value = .35; b.inputs["Coat Roughness"].default_value = .16
    b1 = N.new("ShaderNodeBump"); b1.inputs["Strength"].default_value = .55; b1.inputs["Distance"].default_value = .013; K.new(h, b1.inputs["Height"])
    b2 = N.new("ShaderNodeBump"); b2.inputs["Strength"].default_value = .5; b2.inputs["Distance"].default_value = .05
    K.new(noise(1.3, 8, .62, 1.6), b2.inputs["Height"]); K.new(b1.outputs[0], b2.inputs["Normal"])
    K.new(b2.outputs[0], b.inputs["Normal"]); K.new(b2.outputs[0], b.inputs["Coat Normal"])
    return m
