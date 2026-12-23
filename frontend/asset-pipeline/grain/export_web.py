"""The same grain for real time: one closed low-poly body plus colour, normal and roughness maps computed from the same functions."""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np, model as M
out = os.path.abspath(sys.argv[1]); os.makedirs(out, exist_ok=True); L, W, T = M.L, M.W, M.T


def field(th, V, seed, fine=True):
    """Radius and masks at angle th (0 = lemma keel) and height V."""
    a = np.abs(np.angle(np.exp(1j * th))); lem = a < math.radians(126); c, s = np.cos(th), np.sin(th); p = M.profile(V)
    rad = (np.abs(c) ** 2.35 + np.abs(s) ** 2.35) ** (-1 / 2.35)
    U = np.where(lem, np.angle(np.exp(1j * th)) / math.radians(132), np.angle(np.exp(1j * (th - math.pi))) / math.radians(62))
    ridge = np.zeros_like(U)
    for k in (0, -.36, .36, -.74, .74): ridge += lem * np.exp(-((U - k) / .045) ** 2)
    for k in (0, -.62, .62): ridge += (~lem) * np.exp(-((U - k) / .07) ** 2)
    ridge = np.clip(ridge, 0, 1) * M.smooth(.02, .12, V)
    A = (th / (2 * math.pi) % 1) * 74; A = A + (M.fbm(U * 6 + 9, V * 20, seed) - .5) * .8; B = V * 80 + (np.floor(A) % 2) * .5
    bump = (np.sin(math.pi * (A % 1)) ** 1.4) * (np.sin(math.pi * (B % 1)) ** 1.4) * M.smooth(.03, .14, V) * (1 - .6 * M.smooth(.86, 1, V)) * (1 - .8 * ridge)
    seam = np.exp(-((a - math.radians(126)) / .05) ** 2)
    h = .0040 * ridge + (.0019 * bump if fine else 0) - .0075 * seam + np.where(lem, .002, -.006)
    return p, rad, c, s, h, ridge, bump, seam


def surface(th, V, seed, fine):
    p, rad, c, s, h, *m = field(th, V, seed, fine)
    x = p * T / 2 * rad * s + h * s; y = p * W / 2 * rad * c + h * c - .030 * M.smooth(.7, 1, V) ** 1.5; z = (V - .5) * L
    return np.stack([x, y, z], -1), m


def png(name, a):
    h, w = a.shape[:2]; im = bpy.data.images.new(name, w, h); im.colorspace_settings.name = "Non-Color"; b = np.ones((h, w, 4), np.float32); b[..., :a.shape[2]] = a; im.pixels.foreach_set(b.ravel()); im.filepath_raw = os.path.join(out, name + ".png"); im.file_format = "PNG"; im.save()

w, h = 1024, 1024; TH, V = np.meshgrid((np.arange(w) + .5) / w * 2 * math.pi, (np.arange(h) + .5) / h)
F, (ridge, bump, seam) = surface(TH, V, 3, True); G, _ = surface(TH, V, 3, False)
def nrm(P):
    du = np.roll(P, -1, 1) - np.roll(P, 1, 1); dv = np.gradient(P, axis=0); n = np.cross(du, dv); return n / np.maximum(1e-9, np.linalg.norm(n, axis=-1, keepdims=True)), du, dv
nf, _, _ = nrm(F); ng, du, dv = nrm(G); t = du / np.maximum(1e-9, np.linalg.norm(du, axis=-1, keepdims=True)); bt = np.cross(ng, t)
tn = np.stack([(nf * t).sum(-1), (nf * bt).sum(-1), (nf * ng).sum(-1)], -1); png("grain-normal", tn * .5 + .5)
stain = M.fbm(TH / math.pi * 1.5 + 2, V * 7 + 1, 7); lin = np.stack([np.interp(stain, [.20, .38, .56, .80], c) for c in ((.33, .60, .76, .84), (.150, .325, .455, .58), (.022, .046, .072, .150))], -1)
mix = lambda a, b, f: a * (1 - f[..., None]) + np.array(b) * f[..., None]
lin = mix(lin, (.88, .64, .27), ridge * .45); lin = mix(lin, (.88, .64, .27), bump * .3); lin = mix(lin, (.16, .07, .02), seam * .55)
lin = mix(lin, (.80, .66, .38), M.smooth(.20, .02, V) * (np.abs(np.cos(TH)) ** 3)); lin = mix(lin, (.30, .135, .042), M.smooth(.93, .995, V) * .6)
png("grain-color", np.where(lin <= .0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-6) ** (1 / 2.4) - .055))
for lod, (nu, nv) in {"near": (28, 34), "far": (10, 12)}.items():
    u = np.linspace(0, 1, nu + 1); v = np.linspace(0, 1, nv + 1); UU, VV = np.meshgrid(u, v); P, _ = surface(UU * 2 * math.pi, VV, 3, False); N_, _, _ = nrm(surface(UU * 2 * math.pi + 1e-6, np.clip(VV, .002, .998), 3, False)[0]); N_[:, -1] = N_[:, 0]
    i = np.arange(nv * (nu + 1)).reshape(nv, nu + 1)[:, :-1]; q = np.stack([i, i + 1, i + nu + 2, i + nu + 1], -1).reshape(-1, 4); tri = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]).astype(np.uint16)
    P = P / L                                       # length 1, long axis +Z
    outward = (N_ * np.stack([P[..., 0], P[..., 1], np.zeros_like(P[..., 0])], -1)).sum() ; N_ = N_ * np.sign(outward)
    if outward < 0: tri = tri[:, ::-1]
    blob = b"".join(a.tobytes() for a in (P.reshape(-1, 3).astype("<f4"), N_.reshape(-1, 3).astype("<f4"), np.stack([UU, VV], -1).reshape(-1, 2).astype("<f4"), tri.astype("<u2")))
    open(os.path.join(out, f"grain-{lod}.bin"), "wb").write(np.array([P.shape[0] * P.shape[1], tri.size], "<u4").tobytes() + blob); print(lod, P.shape[0] * P.shape[1], "verts", tri.shape[0], "tris", "outward", outward > 0)
