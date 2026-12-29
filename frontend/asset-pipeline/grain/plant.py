"""One paddy hill grown by a single number: days after transplanting. MTU 1010 raised 22 days in the nursery. 1 unit = 1 cm.
python plant.py OUT_DIR W H SPP DAYS        DAYS: "0,20,45" (previews, d_020.png) or "all" (the film, 000.png...). Existing frames are skipped.
Nothing is keyed by hand: every leaf, tiller and spikelet has fixed seeds and its own clock, so no element ever pops."""
import sys, os, math, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Euler, Vector
import model as M, light

args = [a for a in sys.argv[1:] if not a.startswith("--")]; FLAGS = {a for a in sys.argv if a.startswith("--")}
OUT = os.path.abspath(args[0]); W, H, SPP = int(args[1]), int(args[2]), int(args[3]); os.makedirs(OUT, exist_ok=True)
CLEAN = "--clean" in FLAGS                                   # specimen on the page colour instead of the wet field
NF = 96
sm = M.smooth
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
lerp = lambda a, b, t: a + (b - a) * t


def film_days():
    """Frame -> day, spaced by how far the picture moves (measured, pixels a day), so every frame steps about as far as the last."""
    d = np.linspace(0, 105, 4001); rate = np.interp(d, [0, 3, 9, 14, 30, 48, 60, 66, 73, 79, 90, 105], [78, 74, 56, 54, 62, 64, 56, 48, 48, 30, 28, 24.])
    c = np.cumsum(rate); c = (c - c[0]) / (c[-1] - c[0]); return np.interp(np.linspace(0, 1, NF), c, d)


# ---- the plant's fixed plan ----------------------------------------------------------------------------------------
rng = np.random.default_rng(1010)
BLADE = np.array([29, 40, 43, 41, 36, 29, 25, 21.5, 18.5, 16, 14, 12, 10, 8.])      # cm, by rank from the flag leaf down
WIDTH = np.array([1.46, 1.36, 1.26, 1.16, 1.06, .96, .86, .76, .66, .58, .52, .47, .42, .37])
SHEATH = np.array([27, 25, 23, 21, 18.5, 16, 13.5, 11, 9.5, 9.2, 7.6, 5.6, 4.0, 2.8])
INTER = np.array([34, 20, 14.5, 9, 4.4, 1.5, .3, .2, .1, .1, .1, .1, .1, .1])           # internode above each leaf's node; [0] is the peduncle
IN_T0 = np.array([64, 58, 52, 47, 43, 39, 30, 24, 18, 12, 6, 0, 0, 0.]); IN_T1 = np.array([78, 71, 66, 59, 53, 48, 38, 32, 26, 20, 14, 8, 8, 8.])
birth = np.array([-23, -22, -21.5, 6, 7.5, 9, 11, 13, 14.5, 16.5, 18.5, 20.5, 22.5, 25, 27.5, 30.5, 35, 38.])
parent = np.array([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 1, 0, 2])
K = len(birth); bears = np.arange(K) < 16                                              # the two last tillers never bear a panicle
flag_t = np.where(birth < 0, 56, 57 + (birth.clip(0) / 38) * 6) + rng.normal(0, .7, K)
size = np.where(birth < 0, 1.0, .985 - .15 * (birth.clip(0) / 38) ** 1.3) + rng.normal(0, .015, K)
azim = np.zeros(K); lean = np.zeros(K); base = np.zeros((K, 2))
a0 = np.array([.5, 2.7, 4.6]) + rng.normal(0, .12, 3); kids = [0, 0, 0]
for k in range(K):
    p = parent[k]
    if k < 3: azim[k] = a0[k]; lean[k] = math.radians([4.0, 5.5, 3.2][k]); base[k] = .85 * np.array([math.cos(a0[k]), math.sin(a0[k])]); continue
    kids[p] += 1; azim[k] = a0[p] + (-1) ** kids[p] * (.42 + .40 * (kids[p] // 2)) + rng.normal(0, .10)
    lean[k] = math.radians(rng.uniform(7, 15)); base[k] = base[p] + (.95 + .55 * (kids[p] // 2)) * np.array([math.cos(azim[k]), math.sin(azim[k])])
plane = azim + rng.uniform(.3, 1.3, K) * rng.choice([-1, 1], K)                        # the plane its two ranks of leaves lie in

rows = []
for k in range(K):
    ph = 5.7 if birth[k] < 0 else 5.4
    n = 14 if birth[k] < 0 else max(4, int(round((flag_t[k] - birth[k]) / ph)) + 1)
    for i in range(n):
        r = n - 1 - i
        t = (0 + (i - 3.1) * (flag_t[k] / (n - 1 - 3.1))) if birth[k] < 0 else birth[k] + 2 + (flag_t[k] - birth[k] - 2) * i / (n - 1)
        young = 1.0 if birth[k] < 0 else min(1, (9 + 8.5 * i) / BLADE[r])
        rows.append((k, r, i, t, max(3.0, (flag_t[k] - birth[k]) / (n - 1) if birth[k] > 0 else 4.6), BLADE[r] * young * size[k], WIDTH[r] * (.6 + .4 * young) * size[k], SHEATH[r] * (.55 + .45 * young) * size[k], n))
rows = np.array(rows); NL = len(rows)
lk, lr, li = rows[:, 0].astype(int), rows[:, 1].astype(int), rows[:, 2].astype(int); lt, lp, lL, lW, lS = rows[:, 3], rows[:, 4], rows[:, 5], rows[:, 6], rows[:, 7]
z = lambda s=1.0: rng.normal(0, s, NL)
lL = lL * (1 + z(.055)); lW = lW * (1 + z(.05)); lS = lS * (1 + z(.02))
laz = plane[lk] + li * math.pi + z(.24)
lopen = np.radians(np.clip(np.interp(lr, [0, 1, 2, 3, 5, 9, 13], [19, 17, 20, 25, 30, 32, 24]) + z(7), 8, 58))
lstiff = np.exp(z(.24)); ltwist = z(.55) + np.where(rng.random(NL) < .16, rng.choice([-1, 1], NL) * rng.uniform(1.6, 3.0, NL), 0); lside = z(.0055)
lkink = np.where(rng.random(NL) < .13, rng.uniform(.38, .72, NL), 9.0); lrnd = rng.random(NL); lid = np.arange(NL)
crk = np.random.default_rng(77); cr_a, cr_b, cr_n = crk.uniform(0, 6.28, (NL, 4)), crk.normal(0, 1, (NL, 4)), crk.uniform(.55, 2.6, (NL, 4)); torn = crk.uniform(.0, .42, NL)
life = np.interp(lr, [0, 1, 2, 3, 4, 6, 9, 13], [37, 37, 37, 37, 37, 35, 30, 24.]) + z(1.6)                      # days a blade stays green
lsen0 = lt + life; lsenD = np.interp(lr, [0, 1, 2, 3, 8, 13], [27, 23, 21, 19, 14, 11.]) * (1 + z(.1))
dying = ~bears[lk]; lsen0[dying] = 55 + rng.uniform(0, 6, dying.sum()); lsenD[dying] = 12
prev = np.array([next((j for j in range(NL) if lk[j] == lk[q] and li[j] == li[q] - 1), -1) for q in range(NL)])
flagleaf = np.array([next(j for j in range(NL) if lk[j] == k and lr[j] == 0) for k in range(K)])


# ---- panicles: rachis, primary and secondary branches, spikelets ----------------------------------------------------
pr, se, sp = [], [], []                                                                # static plans
for k in np.where(bears)[0]:
    np_ = int(round(9.6 * size[k] + rng.normal(0, .5))); a = rng.uniform(0, 6.28)
    for j in range(np_):
        f = j / (np_ - 1); q = len(pr); ln = lerp(9.4, 3.9, f ** .85) * size[k] * (1 + rng.normal(0, .07))
        pr.append((k, .03 + .83 * f ** .92 + rng.normal(0, .008), a + j * 2.51 + rng.normal(0, .2), ln, math.radians(lerp(34, 24, f) + rng.normal(0, 4))))
        nd = 8 if ln > 6 else 6
        for m in range(nd): sp.append((k, q, -1, 1 - m * .84 / nd, m, rng.random()))
        for m in range(int(round(lerp(6.0, 1.6, f ** .8)))):
            s_ = len(se); se.append((k, q, (.07 + m * .10), (-1) ** m * (1.2 + rng.normal(0, .3)), lerp(2.7, 1.7, m / 4) * size[k] * (1 + rng.normal(0, .1))))
            for w in range(3 if m < 3 else 2): sp.append((k, q, s_, 1 - w * .33, w, rng.random()))
    q = len(pr); pr.append((k, .90, a + 9, 2.6 * size[k], .02))                             # the rachis tip carries its own spikelets
    for m in range(5): sp.append((k, q, -1, 1 - m * .19, m, rng.random()))
pr, se, sp = np.array(pr), np.array(se), np.array(sp)
pk, sk = pr[:, 0].astype(int), se[:, 0].astype(int); gk, gq, gs = sp[:, 0].astype(int), sp[:, 1].astype(int), sp[:, 2].astype(int); NG = len(sp)
rach = 21.5 * size * (1 + rng.normal(0, .035, K)); droop = np.radians(rng.uniform(88, 138, K)); daz = azim + rng.normal(0, .55, K); head_t = flag_t - flag_t[:16].mean()
# ripening runs from the tip of the panicle down; one grain in five is still green on day 105
order = pr[gq, 1] * .62 + (gs < 0) * .16 + sp[:, 3] * .14 + rng.normal(0, .13, NG) - head_t[gk] * .02
Q = np.empty(NG); Q[np.argsort(-order)] = (np.arange(NG) + .5) / NG
ripe_t = 80 + 27.3 * Q ** 1.02; bloom_t = 73.5 + head_t[gk] + 5.5 * Q + rng.normal(0, .5, NG)
print("culms", K, "leaves", NL, "spikelets a panicle", round(NG / bears.sum()), "gold on day 105", round(float((sm(ripe_t - 7, ripe_t + 7, 105) > .75).mean()), 2), flush=True)

HN = 100; HM = 150.0; hh = np.linspace(0, HM, HN); dh = hh[1]


def inter(d):
    """Length of every internode (culm x rank) on day d."""
    late = np.clip(head_t, -3, 5)[:, None]
    g = sm(IN_T0[None] + late, IN_T1[None] + late, d); L = INTER[None] * size[:, None] * g
    L[~bears] *= .12; return L


def axis(d):
    """Centre line of each culm as a function of length along it."""
    tilt = 1 + .55 * math.exp(-((d - 34) / 20) ** 2) + .22 * sm(84, 103, d)
    age = np.clip(d - birth, 0, 60)
    b0 = np.where(birth < 0, .10 + .12 * sm(8, 30, d), .78 * np.exp(-age / 26) + .26)[:, None]
    sway = .008 * np.sin(d * .37 + azim * 2) * sm(4, 30, d)
    top = np.radians(8 + 13 * (lean / .26))[:, None] * sm(80, 100, d) * bears[:, None]
    th = b0 * np.exp(-hh[None] / 4.2) + (lean * tilt + sway)[:, None] + top * np.clip((hh[None] - 30) / 52, 0, 1.3) ** 2
    ph = azim[:, None] + .10 * np.sin(hh[None] * .06 + azim[:, None] * 5)
    T = np.stack([np.sin(th) * np.cos(ph), np.sin(th) * np.sin(ph), np.cos(th)], -1)
    P = np.concatenate([np.zeros((K, 1, 3)), np.cumsum((T[:, 1:] + T[:, :-1]) * .5 * dh, 1)], 1); P[..., :2] += base[:, None]; P[..., 2] -= 1.6
    return P, T


def on(A, k, h):
    """Sample a per-culm curve at heights h (k and h broadcast together)."""
    x = np.clip(h / dh, 0, HN - 1.001); i = x.astype(int); f = (x - i)[..., None]; return A[k, i] * (1 - f) + A[k, i + 1] * f


def turn(T, w):
    return unit(T + np.cross(w, T))


NS, NU = 46, 11; UU = np.array([-1, -.86, -.62, -.36, -.11, 0, .11, .36, .62, .86, 1.0])
PV = np.array([0, .04, .14, .32, .52, .72, .88, .96, 1.0]); PW = np.array([.66, .74, .90, 1.0, .97, .78, .44, .19, .015])


def leaves(d, A, TA, IN):
    """Every blade: a tapered strip bent by its own weight, rolled while it is still inside the whorl."""
    node = np.array([IN[lk[q], lr[q] + 1:].sum() for q in range(NL)]); x = (d - lt) / lp
    gB = sm(-1.15, 1.35, x) ** 1.1; gS = sm(-.4, 1.75, x)
    late = sm(lsen0 + lsenD * 1.0, lsen0 + lsenD * 2.9, d) * np.interp(lr, [2, 3, 4, 6], [0, .50, .96, 1.0])                       # the first leaves rot away into the water
    collar = node + lS * gS + .12; L = np.maximum(lL * gB * (1 - .96 * late) * (1 - torn * sm(lsen0 + lsenD * .9, lsen0 + lsenD * 2.0, d)), .02)
    exitc = np.maximum(np.where(prev >= 0, collar[prev] + .25, 0), collar)
    sen = np.clip((d - lsen0) / lsenD, 0, 1.25); hid = exitc - collar
    f = np.linspace(0, 1, NS)[None] ** .92; s = f * L[:, None]; ds = np.diff(s, axis=1); tipq = L[:, None] - s; v = 1 - tipq / lL[:, None]
    wid = np.interp(v, PV, PW) * lW[:, None] * (1 - .16 * sm(.45, 1.1, sen))[:, None] * sm(0, .06, gB)[:, None]
    out = sm(-.8, .8, s - hid[:, None]); opn = lopen * sm(.1, 3.2, x) * (1 + .22 * np.minimum(sen, 1)) + .05 + 1.25 * sm(.85, 1.25, sen) * np.interp(lr, [1, 3, 5], [0, .6, 1])
    # bending stiffness: a keeled strip thinning to the tip, softer once it has dried
    EI = 14500 * lstiff[:, None] * (np.maximum(lW, .3)[:, None] / 1.1) ** 1.35 * (1.02 - v) ** 1.25 * (1 - .62 * sm(.35, 1.1, sen))[:, None] * (.80 + .20 * sm(.2, 1.8, x))[:, None] + 60
    EI = EI * (1 - .80 * np.exp(-((v - lkink[:, None]) / .022) ** 2) * sm(1.8, 4.5, x)[:, None])
    dryk = sm(.55, 1.2, sen); wob = (cr_b[:, None] * np.sin(s[..., None] * cr_n[:, None] + cr_a[:, None])).sum(-1) * .050 * dryk[:, None]; wob2 = (cr_b[:, None, ::-1] * np.sin(s[..., None] * cr_n[:, None] * .8 + cr_a[:, None] * 2)).sum(-1) * .030 * dryk[:, None]
    side = np.stack([-np.sin(laz), np.cos(laz), np.zeros(NL)], -1); w = np.interp(v, PV, PW) * lW[:, None]
    P0 = on(A, lk, collar); Tax = on(TA, lk[:, None], collar[:, None] + s); T = Tax.copy(); bump = np.exp(-((s - hid[:, None] - 1.5) / 1.3) ** 2); bump = bump * np.gradient(s, axis=1); bump /= np.maximum(bump.sum(1, keepdims=True), 1e-6)
    zax = np.array([0, 0, 1.0]); B = np.zeros((NL, NS, 3))
    for it in range(46):
        seg = .5 * (T[:, 1:] + T[:, :-1]) * ds[..., None]; P = np.concatenate([np.zeros((NL, 1, 3)), np.cumsum(seg, 1)], 1)
        dm = w * np.gradient(s, axis=1); m = np.cumsum(dm[:, ::-1], 1)[:, ::-1]; mr = np.cumsum((dm[..., None] * P)[:, ::-1], 1)[:, ::-1]
        lever = mr - m[..., None] * P; Mo = np.stack([-lever[..., 1], lever[..., 0], 0 * m], -1)                      # weight x lever about each station
        k_ = Mo / EI[..., None]; k_ = k_ * np.minimum(1, .42 / np.maximum(np.linalg.norm(k_, axis=-1, keepdims=True), 1e-9)); B = .68 * B + .32 * k_
        Tn = [T[:, 0]]
        for j in range(NS - 1):
            om = B[:, j] * ds[:, j, None] + side * (opn * bump[:, j])[:, None] + zax * ((lside + wob2[:, j]) * ds[:, j])[:, None] + side * (wob[:, j] * ds[:, j])[:, None]
            t1 = turn(Tn[-1], om); Tn.append(unit(Tax[:, j + 1] * (1 - out[:, j + 1, None]) + t1 * out[:, j + 1, None]))
        T = np.stack(Tn, 1)
    seg = .5 * (T[:, 1:] + T[:, :-1]) * ds[..., None]; P = np.concatenate([np.zeros((NL, 1, 3)), np.cumsum(seg, 1)], 1) + P0[:, None]
    # frame: N is the upper (stem-facing) side, S runs across the blade
    S = side[:, None] - T * (T * side[:, None]).sum(-1, keepdims=True); S = unit(S); N = np.cross(T, S); N = N * np.sign((N * np.stack([-np.cos(laz), -np.sin(laz), 0 * laz + .3], -1)[:, None]).sum(-1, keepdims=True)[:, :1] + 1e-9)
    tw = (ltwist * sm(.6, 3, x))[:, None] * sm(.18, 1.0, v) ** 1.5 * out + (.10 * np.sin(s * .33 + lrnd[:, None] * 20) + dryk[:, None] * (.9 * np.sin(s * .21 + cr_a[:, :1]) + .35 * np.sin(s * .9 + cr_a[:, 1:2]))) * out
    S, N = S * np.cos(tw)[..., None] + N * np.sin(tw)[..., None], N * np.cos(tw)[..., None] - S * np.sin(tw)[..., None]
    rad = stem_r(d, lk, collar); off = lerp(.07, rad + .03, gS) * (1 - sm(0, 4.5, s - hid[:, None]).T).T.T if False else lerp(.07, rad + .03, gS)
    P = P + np.stack([np.cos(laz), np.sin(laz), 0 * laz], -1)[:, None] * off[:, None, None]
    # cross-section: rolled in the whorl, clasping at the collar, then a shallow V that flattens; edges curl as it dries
    unroll = sm(.0, 1.5, x)[:, None] * sm(-1.0, 3.5, s - hid[:, None]); rollr = lerp(.085, rad + .05, gS)[:, None]
    wrap = np.minimum(wid / rollr, 5.2) * (1 - unroll) + (.22 + .30 * np.exp(-v * 4) + 1.7 * sm(.55, 1.05, sen)[:, None] * (.3 + .9 * lrnd[:, None])) * unroll
    fold = (.34 * np.exp(-v * 1.9) + .07 + .08 * (lrnd[:, None] - .5)) * unroll; curl = (.20 + .30 * lrnd[:, None]) * unroll
    um = (UU[1:] + UU[:-1]) / 2; du = np.diff(UU); psi = np.sign(um) * fold[..., None] + um * wrap[..., None] * .5 + curl[..., None] * um ** 5
    cx = np.concatenate([np.zeros((NL, NS, 1)), np.cumsum(np.cos(psi) * du, -1)], -1); cz = np.concatenate([np.zeros((NL, NS, 1)), np.cumsum(np.sin(psi) * du, -1)], -1); mid = NU // 2
    hw = wid[..., None] * .5; cx = (cx - cx[..., mid:mid + 1]) * hw; cz = (cz - cz[..., mid:mid + 1]) * hw
    keel = np.where(np.abs(UU) < .05, 1.0, 0) * (.050 * (1 - v) ** .8 * np.minimum(1, lW / .9)[:, None])[..., None]
    ripple = .030 * np.sin(s * 1.15 + lrnd[:, None] * 40)[..., None] * UU ** 3 * np.sin(s * .23 + lrnd[:, None] * 9)[..., None] * unroll[..., None]
    V = P[:, :, None] + S[:, :, None] * cx[..., None] + N[:, :, None] * (cz - keel + ripple)[..., None]
    shp = (NL, NS, NU); bc = lambda a: np.broadcast_to(a, shp).ravel()
    at = {"u": bc(UU[None, None]), "q": bc(tipq[..., None]), "v": bc(v[..., None]), "wd": bc(lW[:, None, None]), "sen": bc(sen[:, None, None]), "rnd": bc(lrnd[:, None, None]), "lid": bc(lid[:, None, None] * 1.0), "part": bc(0.0 * v[..., None]), "yng": bc((1 - sm(.4, 4.5, x))[:, None, None])}
    return V.reshape(-1, 3), strip(NL, NS, NU), at, collar, node, gS, sen, x


def strip(n, ns, nu, closed=False):
    i = np.arange(n * ns * nu).reshape(n, ns, nu); a = i[:, :-1]; b = i[:, 1:]
    if closed: a2, b2 = np.roll(a, -1, 2), np.roll(b, -1, 2); return np.stack([a, a2, b2, b], -1).reshape(-1, 4)
    return np.stack([a[..., :-1], a[..., 1:], b[..., 1:], b[..., :-1]], -1).reshape(-1, 4)


def stem_r(d, k, h):
    """Radius of a culm with its sheaths, thick at the foot, slim at the neck."""
    age = np.clip(d - birth[k], 0, 60); R = (.10 + .32 * sm(0, 45, age)) * size[k]; R = np.where(birth[k] < 0, (.125 + .29 * sm(2, 46, d)), R); young = 1 - sm(12, 48, d)
    return R * (1 - .54 * np.clip(h / 58, 0, 1.12)) * (1 - .52 * young * np.clip(h / (7 + .35 * d), 0, 1)) * (1 - .10 * sm(88, 105, d))


def tubes(d, A, TA, IN, collar, node, gS, sen):
    """Sheaths, each wrapped round the next, with a swollen node at the foot; then the bare neck of the panicle."""
    ns, nu = 18, 14; f = np.linspace(0, 1, ns) ** 1.0; hgt = node[:, None] + (collar - node + .02)[:, None] * f[None]
    P = on(A, lk[:, None], hgt); T = on(TA, lk[:, None], hgt); a = np.linspace(0, 2 * math.pi, nu, endpoint=False)
    e1 = unit(np.cross(T, np.array([.13, .97, .2]))); e2 = np.cross(T, e1)
    layer = .014 * np.minimum(lr, 7) * (1 - .2 * f[None].T).T if False else (.014 * np.minimum(lr, 7))[:, None]
    boot = np.where((lr == 0) & bears[lk], 1, 0)[:, None] * .26 * sm(59, 67, d - head_t[lk])[:, None] * (1 - .75 * sm(69, 77, d - head_t[lk]))[:, None] * np.exp(-((f[None] - .62) / .27) ** 2)
    r = stem_r(d, lk[:, None], hgt) + layer + boot + .055 * np.exp(-((hgt - node[:, None]) / .28) ** 2) * sm(1, 6, node)[:, None]
    r = r * (1 + .05 * sm(.85, 1, f[None])) * (1 - .30 * (1 - sm(10, 40, d)) * sm(.55, 1, f[None])); r = r * np.maximum(sm(.0, .12, gS), .02)[:, None]
    gone = sm(lsen0 + lsenD * 2.2, lsen0 + lsenD * 5, d); r = r * (1 - .12 * gone[:, None])
    flat = 1 + .16 * np.cos(2 * (a[None, None] - laz[:, None, None]))
    V = P[:, :, None] + r[..., None, None] * flat[..., None] * (e1[:, :, None] * np.cos(a)[None, None, :, None] + e2[:, :, None] * np.sin(a)[None, None, :, None])
    shp = (NL, ns, nu); bc = lambda q: np.broadcast_to(q, shp).ravel(); ssen = np.clip((d - lsen0 - 5) / (lsenD * 1.4), 0, 1.2)
    at = {"u": bc((np.arange(nu) / nu * 2 - 1)[None, None]), "q": bc((collar[:, None] - hgt)[..., None]), "v": bc(f[None, :, None]), "wd": bc(np.full((NL, 1, 1), 2.4)), "sen": bc(ssen[:, None, None]), "rnd": bc(lrnd[:, None, None]), "lid": bc(lid[:, None, None] + 500.0), "part": bc(np.ones((1, 1, 1))), "yng": bc(np.zeros((1, 1, 1)))}
    out = [(V.reshape(-1, 3), strip(NL, ns, nu, True), at)]
    # peduncle: from the flag leaf's node to the neck
    b = np.where(bears)[0]; nb = len(b); n0 = node[flagleaf[b]]; neck = n0 + IN[b, 0]; ns2 = 22; hgt = n0[:, None] + (neck - n0 + .3)[:, None] * np.linspace(0, 1, ns2)[None]
    P = on(A, b[:, None], hgt); T = on(TA, b[:, None], hgt); e1 = unit(np.cross(T, np.array([.13, .97, .2]))); e2 = np.cross(T, e1); r = np.broadcast_to(np.linspace(.13, .085, ns2)[None], (nb, ns2)) + .035 * np.exp(-((hgt - neck[:, None]) / .25) ** 2)
    V = P[:, :, None] + r[..., None, None] * (e1[:, :, None] * np.cos(a)[None, None, :, None] + e2[:, :, None] * np.sin(a)[None, None, :, None]); shp2 = (nb, ns2, nu); bc = lambda q: np.broadcast_to(q, shp2).ravel()
    out.append((V.reshape(-1, 3), strip(nb, ns2, nu, True), {"u": bc((np.arange(nu) / nu * 2 - 1)[None, None]), "q": bc((neck[:, None] - hgt)[..., None]), "v": bc(np.zeros((1, 1, 1))), "wd": bc(np.full((1, 1, 1), 1.0)), "sen": bc(.42 * sm(88, 108, d) * np.ones((1, 1, 1))), "rnd": bc(size[b][:, None, None] % .1 * 10), "lid": bc(b[:, None, None] + 900.0), "part": bc(np.full((1, 1, 1), 1.0)), "yng": bc(np.zeros((1, 1, 1)))}))
    # ligules: a thin split membrane standing against the stem where blade meets sheath
    nv, nu2 = 7, 5; g = np.linspace(0, 1, nv); uu = np.linspace(-1, 1, nu2); on_ = sm(.9, 1.0, gS) * (1 - sm(.3, .8, sen)) * np.interp(lr, [0, 1, 5, 9], [.9, 1.5, 1.2, .5]); r0 = stem_r(d, lk, collar) + .02
    P = on(A, lk[:, None], collar[:, None] + g[None] * on_[:, None]); od = np.stack([np.cos(laz), np.sin(laz), 0 * laz], -1); sd = np.stack([-np.sin(laz), np.cos(laz), 0 * laz], -1)
    half = r0[:, None, None] * 1.15 * (1 - .72 * g[None, :, None]) * uu; V = P[:, :, None] + od[:, None, None] * (r0[:, None, None] * (1.05 + .35 * g[None, :, None]) - .5 * r0[:, None, None] * uu ** 2)[..., None] + sd[:, None, None] * half[..., None] * np.minimum(1, on_ * 3)[:, None, None, None]; shp3 = (NL, nv, nu2); bc = lambda q: np.broadcast_to(q, shp3).ravel()
    out.append((V.reshape(-1, 3), strip(NL, nv, nu2), {"u": bc(uu[None, None]), "q": bc(g[None, :, None]), "v": bc(g[None, :, None]), "wd": bc(np.full((1, 1, 1), .5)), "sen": bc(np.zeros((1, 1, 1))), "rnd": bc(lrnd[:, None, None]), "lid": bc(lid[:, None, None] + 1300.0), "part": bc(np.full((1, 1, 1), 2.0)), "yng": bc(np.zeros((1, 1, 1)))}))
    return out, neck, b


def grow(P0, T0, L, n, pull, droopv=None):
    """Curves that leave P0 along T0 and sag: `pull` is how strongly each centimetre turns towards the ground."""
    T = [T0]; ds = L / (n - 1); P = [P0]; down = np.array([0, 0, -1.0])
    for j in range(n - 1):
        t = T[-1]; g = down - t * (t @ down)[:, None]; t1 = unit(t + g * (pull * ds * (1 if droopv is None else droopv[:, j]))[:, None]); P.append(P[-1] + unit(t + t1) * ds[:, None]); T.append(t1)
    return np.stack(P, 1), np.stack(T, 1)


def at_(A, i, f):
    n = A.shape[1]; x = np.clip(f, 0, 1) * (n - 1.001); j = x.astype(int); t = (x - j)[:, None]; return A[i, j] * (1 - t) + A[i, j + 1] * t


def panicles(d, A, TA, neck, b, collar):
    """The panicle climbs out of the boot, opens for flowering, then bows as the grain fills."""
    slot = np.full(K, 0); slot[b] = np.arange(len(b)); dl = d - head_t[b]; fill = sm(77, 97, dl)
    nk = neck; P0 = on(A, b, nk); T0 = on(TA, b, nk); n = 26; L = rach[b]
    # the rachis turns towards the ground in the direction the culm leans
    turnv = np.radians(3) + np.radians(9) * sm(70, 76, dl) + droop[b] * fill; out = np.stack([np.cos(daz[b]), np.sin(daz[b]), 0 * b], -1); t0 = T0; T = [t0]; P = [P0]; ds = L / (n - 1)
    fr = np.linspace(0, 1, n); dist = (1.35 - fr) ** 1.1; dist /= dist[:-1].sum(); ax = unit(np.cross(np.array([0, 0, 1.0]), out))
    for j in range(n - 1):
        t1 = turn(T[-1], ax * np.minimum(turnv * dist[j], .5)[:, None]); T.append(t1); P.append(P[-1] + unit(T[-2] + t1) * ds[:, None])
    RP, RT = np.stack(P, 1), np.stack(T, 1); fc = collar[flagleaf]
    # primaries
    s = slot[pk]; o = at_(RP, s, pr[:, 1]); t = at_(RT, s, pr[:, 1]); hts = nk[s] + pr[:, 1] * L[s]; free = sm(-1.5, 6.5, hts - fc[pk]); dk = d - head_t[pk]; fk = sm(77, 97, dk)
    e1 = unit(np.cross(t, np.array([.2, .1, 1.0]) + 1e-3)); e2 = np.cross(t, e1); rd = e1 * np.cos(pr[:, 2])[:, None] + e2 * np.sin(pr[:, 2])[:, None]
    ang = pr[:, 4] * free * (.22 + .62 * np.exp(-((dk - 78) / 4.0) ** 2)) * (1 - .45 * fk)
    PP, PT = grow(o + rd * .05, unit(t * np.cos(ang)[:, None] + rd * np.sin(ang)[:, None]), pr[:, 3], 12, .008 * free + .34 * fk)
    # secondaries
    q = se[:, 1].astype(int); o = at_(PP, q, se[:, 2]); t = at_(PT, q, se[:, 2]); e1 = unit(np.cross(t, rd[q] + np.array([0, 0, .01]))); e2 = np.cross(t, e1); r2 = e1 * np.cos(se[:, 3])[:, None] * np.sign(se[:, 3])[:, None] + e2 * np.sin(np.abs(se[:, 3]))[:, None]; a2 = .30 * free[q] + .02
    SP, ST = grow(o, unit(t * np.cos(a2)[:, None] + r2 * np.sin(a2)[:, None]), se[:, 4], 6, .01 + .34 * fk[q])
    # spikelets on short pedicels, alternating along the branch
    prim = gs < 0; j2 = np.where(prim, 0, gs); fpos = sp[:, 3]; o = np.where(prim[:, None], at_(PP, gq, fpos), at_(SP, j2, fpos)); t = np.where(prim[:, None], at_(PT, gq, fpos), at_(ST, j2, fpos)); al = np.where(sp[:, 4] % 2 == 0, 1, -1) * 1.0 + (sp[:, 5] - .5) * 1.3
    e1 = unit(np.cross(t, np.array([.37, .61, .2]))); e2 = np.cross(t, e1); sd = e1 * np.cos(al * 1.57)[:, None] + e2 * np.sin(al * 1.57)[:, None]; tip = fpos > .999; fg = free[gq]
    spread = np.where(tip, .04, .24 + .12 * sp[:, 5]) * (.35 + .65 * fg); dr = unit(t * np.cos(spread)[:, None] + sd * np.sin(spread)[:, None]); pl = np.where(tip, .10, .34 + .16 * sp[:, 5]); fkg = fk[gq]
    down = np.array([0, 0, -1.0]); dr = unit(dr + (down - dr * (dr @ down)[:, None]) * (.42 * fkg)[:, None]); foot = o; seat = o + dr * pl[:, None]
    ha = nk[slot[gk]] + (pr[gq, 1]) * L[slot[gk]] + np.where(prim, fpos * pr[gq, 3], se[j2, 2] * pr[gq, 3] + fpos * se[j2, 4]); seen = sm(-1.0, .9, ha - fc[gk]) * sm(62, 66, d - head_t[gk])
    ln = 1.0 + .06 * (sp[:, 5] - .5); fat = lerp(.74, 1, sm(76, 91, d - head_t[gk] - 4 * Q)); C = seat + dr * (.43 * ln)[:, None]
    roll = sp[:, 5] * 6.28 * 3; f1 = unit(np.cross(dr, sd + 1e-3)); f2 = np.cross(dr, f1); X = f1 * np.cos(roll)[:, None] + f2 * np.sin(roll)[:, None]; Y = np.cross(dr, X); R = np.stack([X, Y, dr], -1)
    ripe = sm(ripe_t - 7, ripe_t + 7, d); 
    lines = [(np.where((nk[:, None] + fr[None] * L[:, None] - fc[b][:, None])[..., None] > -2, RP, RP), .058 - .030 * fr, 26), (PP, np.linspace(.036, .016, 12), 12), (SP, np.linspace(.020, .013, 6), 6), (np.stack([foot, foot * .5 + seat * .5, seat], 1), np.array([.012, .013, .019]), 3)]
    return C, R, np.stack([fat, fat, ln], -1) * seen[:, None], ripe, seen, lines, dr


# ---- materials -------------------------------------------------------------------------------------------------------
class Net:
    """Small helper so shaders read like formulas."""
    def __init__(s, name): s.m = bpy.data.materials.new(name); s.t = M.nodes(s.m); s.N, s.K = s.t.nodes, s.t.links
    def attr(s, k, inst=False):
        n = s.N.new("ShaderNodeAttribute"); n.attribute_name = k; n.attribute_type = "INSTANCER" if inst else "GEOMETRY"; return n.outputs["Fac"]
    def put(s, sock, v):
        if isinstance(v, (int, float)): sock.default_value = v
        elif isinstance(v, tuple): sock.default_value = (*v, 1) if len(sock.default_value) == 4 and len(v) == 3 else v
        else: s.K.new(v, sock)
    def f(s, op, a, b=0.0, c=0.0, clamp=False):
        n = s.N.new("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp
        for i, v in enumerate((a, b, c)): s.put(n.inputs[i], v)
        return n.outputs[0]
    def vec(s, x, y, zz=0.0):
        n = s.N.new("ShaderNodeCombineXYZ"); [s.put(n.inputs[i], v) for i, v in enumerate((x, y, zz))]; return n.outputs[0]
    def noise(s, vec, scale, detail=3, rough=.55, dist=0.0):
        n = s.N.new("ShaderNodeTexNoise"); s.K.new(vec, n.inputs["Vector"]); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = rough; n.inputs["Distortion"].default_value = dist; return n.outputs[0]
    def ramp(s, fac, stops, ease=False):
        n = s.N.new("ShaderNodeValToRGB"); e = n.color_ramp.elements; n.color_ramp.interpolation = "EASE" if ease else "LINEAR"
        while len(e) < len(stops): e.new(.5)
        for el, (p, c) in zip(e, stops): el.position = p; el.color = (*c, 1) if isinstance(c, tuple) else (c, c, c, 1)
        s.put(n.inputs[0], fac); return n.outputs[0]
    def mix(s, fac, a, b, mode="MIX"):
        n = s.N.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = mode; s.put(n.inputs[0], fac); s.put(n.inputs[6], a); s.put(n.inputs[7], b); return n.outputs[2]
    def shader(s, kind, **kw):
        n = s.N.new(kind)
        for k, v in kw.items(): s.put(n.inputs[k.replace("_", " ")], v)
        return n.outputs[0]
    def blend(s, fac, a, b):
        n = s.N.new("ShaderNodeMixShader"); s.put(n.inputs[0], fac); s.K.new(a, n.inputs[1]); s.K.new(b, n.inputs[2]); return n.outputs[0]
    def bump(s, h, strength, dist, normal=None):
        n = s.N.new("ShaderNodeBump"); n.inputs["Strength"].default_value = strength; n.inputs["Distance"].default_value = dist; s.K.new(h, n.inputs["Height"])
        if normal: s.K.new(normal, n.inputs["Normal"])
        return n.outputs[0]
    def out(s, sh): o = s.N.new("ShaderNodeOutputMaterial"); s.K.new(sh, o.inputs[0]); return s.m


def leaf_material():
    """Rice blade: matt, waxy, thin enough for the sun to come through yellower than it is reflected."""
    n = Net("leaf"); u, q, v, wd, sen, rnd, idn, part, yng = (n.attr(k) for k in ("u", "q", "v", "wd", "sen", "rnd", "lid", "part", "yng"))
    across = n.f("MULTIPLY", u, wd); au = n.f("ABSOLUTE", u); sheath = n.f("GREATER_THAN", part, .5); mem = n.f("GREATER_THAN", part, 1.5); blade = n.f("SUBTRACT", 1.0, sheath)
    P = n.vec(n.f("ADD", across, n.f("MULTIPLY", idn, 7.31)), n.f("MULTIPLY", q, .16), n.f("MULTIPLY", idn, 3.17))         # stretched along the veins, fixed to the tissue
    big = n.noise(P, .9, 2); mid = n.noise(P, 3.2, 4, .65)
    # drying starts at the tip and the margins and works down
    tip = n.f("POWER", n.f("SUBTRACT", 1.0, n.f("DIVIDE", q, 34.0), clamp=True), 2.2); tipdry = n.f("MULTIPLY", n.f("SUBTRACT", 1.0, n.f("DIVIDE", q, n.f("ADD", .5, n.f("MULTIPLY", rnd, 2.4))), clamp=True), n.f("MULTIPLY", n.f("SUBTRACT", 1.0, yng), 1.5))
    s0 = n.f("MULTIPLY", sen, n.f("ADD", .72, n.f("MULTIPLY", tip, .75))); s1 = n.f("ADD", s0, n.f("MULTIPLY", n.f("MULTIPLY", n.f("POWER", au, 3.0), n.f("ADD", sen, .06)), .34))
    s2 = n.f("ADD", s1, n.f("MULTIPLY", n.f("SUBTRACT", mid, .5), n.f("ADD", .10, n.f("MULTIPLY", n.f("MINIMUM", sen, .8), .85)))); S = n.f("ADD", s2, n.f("MULTIPLY", n.f("MULTIPLY", tipdry, blade), .9), clamp=True)
    refl = n.ramp(S, [(0, (.060, .150, .034)), (.22, (.085, .185, .036)), (.42, (.235, .285, .045)), (.60, (.52, .43, .11)), (.80, (.58, .45, .22)), (1, (.47, .355, .21))])
    tran = n.ramp(S, [(0, (.085, .275, .016)), (.22, (.135, .335, .018)), (.42, (.38, .42, .030)), (.60, (.62, .48, .08)), (.80, (.58, .41, .16)), (1, (.38, .25, .12))])
    tone = n.ramp(n.f("ADD", n.f("MULTIPLY", rnd, .6), n.f("MULTIPLY", big, .5)), [(.15, (.66, .80, .80)), (.55, (1.0, 1.0, 1.0)), (.95, (1.30, 1.15, .84))])
    hunger = n.attr("hunger"); fresh = n.f("ADD", yng, hunger, clamp=True)
    def tint(c, young): c = n.mix(1.0, c, tone, "MULTIPLY"); return n.mix(n.f("MULTIPLY", fresh, .62), c, young)
    refl = tint(refl, (.175, .285, .055)); tran = tint(tran, (.27, .47, .028))
    # veins, midrib, the pale foot of the sheath, and small brown lesions on older blades
    vein = n.f("ADD", .5, n.f("MULTIPLY", n.f("SINE", n.f("MULTIPLY", across, 46.0)), .5)); refl = n.mix(n.f("MULTIPLY", vein, .16), refl, (.27, .36, .15))
    rib = n.f("MULTIPLY", n.f("MULTIPLY", n.f("SUBTRACT", 1.0, n.f("DIVIDE", au, .21), clamp=True), n.f("SUBTRACT", 1.15, n.f("MULTIPLY", v, .80))), blade); refl = n.mix(n.f("MULTIPLY", rib, .95, clamp=True), refl, (.46, .54, .30)); tran = n.mix(n.f("MULTIPLY", rib, .9, clamp=True), tran, (.10, .19, .035))
    pale = n.f("MULTIPLY", sheath, n.f("ADD", .34, n.f("MULTIPLY", n.f("SUBTRACT", 1.0, v), .46))); refl = n.mix(n.f("MULTIPLY", pale, n.f("SUBTRACT", 1.0, n.f("MULTIPLY", sen, .75), clamp=True)), refl, (.40, .50, .22)); tran = n.mix(n.f("MULTIPLY", pale, .7), tran, (.34, .46, .10))
    vo = n.N.new("ShaderNodeTexVoronoi"); n.K.new(n.vec(n.f("ADD", n.f("MULTIPLY", across, 1.0), n.f("MULTIPLY", idn, 5.7)), n.f("MULTIPLY", q, .42), idn), vo.inputs["Vector"]); vo.inputs["Scale"].default_value = 1.15; vo.inputs["Randomness"].default_value = 1
    few = n.f("GREATER_THAN", n.N.new("ShaderNodeSeparateColor").outputs[0], .5) if False else n.f("SUBTRACT", 1.0, n.f("MULTIPLY", vo.outputs["Distance"], 9.0), clamp=True)
    old = n.f("MULTIPLY", n.f("SUBTRACT", 1.0, yng), n.f("ADD", .15, n.f("MULTIPLY", sen, 1.2)), clamp=True); spot = n.f("MULTIPLY", n.f("MULTIPLY", few, old), n.f("GREATER_THAN", n.noise(P, 1.7, 1), .52)); refl = n.mix(n.f("MULTIPLY", spot, .85), refl, (.13, .060, .026)); tran = n.mix(n.f("MULTIPLY", spot, .85), tran, (.09, .035, .012))
    geo = n.N.new("ShaderNodeNewGeometry").outputs["Backfacing"]; refl = n.mix(n.f("MULTIPLY", n.f("MULTIPLY", geo, blade), .30), refl, (.20, .29, .17))
    refl = n.mix(mem, refl, (.80, .80, .70)); tran = n.mix(mem, tran, (.70, .70, .60))
    nb = n.bump(n.f("ADD", n.f("MULTIPLY", vein, .8), n.f("MULTIPLY", mid, .5)), .35, .012)
    b = n.shader("ShaderNodeBsdfPrincipled", Base_Color=refl, Roughness=n.f("ADD", .40, n.f("MULTIPLY", S, .28)), Specular_IOR_Level=.46, Normal=nb); t = n.shader("ShaderNodeBsdfTranslucent", Color=tran, Normal=nb)
    thin = n.f("MULTIPLY", n.f("SUBTRACT", .47, n.f("MULTIPLY", rib, .25)), n.f("SUBTRACT", 1.0, n.f("MULTIPLY", n.f("SUBTRACT", sheath, mem), .62))); return n.out(n.blend(thin, b, t))


def grain_material():
    """The same husk as the film, green until its own day comes."""
    m = M.husk_material(); m.name = "husk-ripening"; n = Net.__new__(Net); n.m, n.t = m, m.node_tree; n.N, n.K = n.t.nodes, n.t.links
    b = next(x for x in n.N if x.type == "BSDF_PRINCIPLED"); gold = b.inputs["Base Color"].links[0].from_socket; ripe, per = n.attr("ripe", True), n.attr("per", True); al, st, ve = n.attr("along"), n.attr("stain"), n.attr("vein")
    r = n.f("ADD", ripe, n.f("MULTIPLY", n.f("SUBTRACT", st, .5), .5), clamp=True); green = n.ramp(n.f("ADD", n.f("MULTIPLY", per, .7), n.f("MULTIPLY", st, .3)), [(0, (.21, .33, .085)), (1, (.33, .44, .13))]); green = n.mix(n.f("MULTIPLY", ve, .5), green, (.34, .43, .15))
    half = n.mix(n.f("MULTIPLY", per, .5), (.42, .42, .075), (.52, .40, .07)); c = n.mix(n.f("MULTIPLY", r, 2.0, clamp=True), green, half); c = n.mix(n.f("SUBTRACT", n.f("MULTIPLY", r, 2.0), 1.0, clamp=True), c, n.mix(.38, gold, (.86, .60, .13))); n.K.new(c, b.inputs["Base Color"])
    t = n.shader("ShaderNodeBsdfTranslucent", Color=n.mix(ripe, (.32, .48, .05), (.95, .60, .13))); o = next(x for x in n.N if x.type == "OUTPUT_MATERIAL"); n.K.new(n.blend(n.f("SUBTRACT", .30, n.f("MULTIPLY", ripe, .16)), b.outputs[0], t), o.inputs[0]); return m


def plain(name, col, rough=.5, trans=None):
    n = Net(name); b = n.shader("ShaderNodeBsdfPrincipled", Base_Color=col, Roughness=rough); return n.out(n.blend(.3, b, n.shader("ShaderNodeBsdfTranslucent", Color=trans)) if trans else b)


GY = .135                                                                                 # where the soil line sits, as a fraction of the frame from the bottom


def ground_material():
    """Puddled delta clay under a still film of water that carries the haze; it thins out to the bare page."""
    n = Net("field"); wet, dep = n.attr("wet"), n.attr("depth"); co = n.N.new("ShaderNodeTexCoord"); ob = co.outputs["Object"]
    clay = n.ramp(n.noise(ob, .16, 8, .62), [(.30, (.034, .026, .019)), (.70, (.078, .060, .044))]); silt = n.ramp(n.noise(ob, .05, 5, .6, .4), [(.3, (.050, .041, .032)), (.7, (.088, .073, .058))])
    dry = n.attr("dry"); clay = n.mix(n.f("MULTIPLY", dry, .5), clay, (.120, .094, .068))
    cv = n.N.new("ShaderNodeTexVoronoi"); cv.feature = "DISTANCE_TO_EDGE"; cv.inputs["Scale"].default_value = .17; wv = n.N.new("ShaderNodeVectorMath"); wv.operation = "MULTIPLY_ADD"; wv.inputs[1].default_value = (3.2, 3.2, 0); wn_ = n.N.new("ShaderNodeTexNoise"); wn_.inputs["Scale"].default_value = .35; wn_.inputs["Detail"].default_value = 5; n.K.new(ob, wn_.inputs["Vector"]); n.K.new(wn_.outputs["Color"], wv.inputs[0]); n.K.new(ob, wv.inputs[2]); n.K.new(wv.outputs[0], cv.inputs["Vector"])
    crack = n.f("MULTIPLY", n.f("SUBTRACT", 1.0, n.f("DIVIDE", cv.outputs["Distance"], .055), clamp=True), dry); clay = n.mix(n.f("MULTIPLY", crack, .85), clay, (.012, .009, .007)); clay = n.mix(1.0, clay, n.ramp(n.noise(ob, 2.6, 8, .72), [(.3, .62), (.7, 1.38)]), "MULTIPLY")
    mudn = n.bump(n.f("SUBTRACT", n.noise(ob, 2.2, 10, .70), n.f("MULTIPLY", crack, 1.2)), .8, .5); mud = n.shader("ShaderNodeBsdfPrincipled", Base_Color=clay, Roughness=n.f("ADD", .30, n.f("MULTIPLY", dry, .45)), Specular_IOR_Level=.5, Normal=mudn)
    body = n.mix(n.f("DIVIDE", dep, 2.4, clamp=True), clay, silt); wn = n.bump(n.noise(ob, .09, 2, .4), .10, .30)
    bed = n.shader("ShaderNodeBsdfDiffuse", Color=body); gl = n.shader("ShaderNodeBsdfGlossy", Color=(1, 1, 1), Roughness=.035, Normal=wn); fr = n.N.new("ShaderNodeFresnel"); fr.inputs[0].default_value = 1.33; n.K.new(wn, fr.inputs[1])
    field = n.blend(wet, mud, n.blend(fr.outputs[0], bed, gl)); sep = n.N.new("ShaderNodeSeparateXYZ"); n.K.new(co.outputs["Window"], sep.inputs[0])
    # the patch fades by its place in the picture, so its edge never meets the edge of the frame
    dx = n.f("DIVIDE", n.f("SUBTRACT", sep.outputs[0], .5), .495); y = n.f("SUBTRACT", sep.outputs[1], GY); dy = n.mix(n.f("GREATER_THAN", y, 0.0), n.f("DIVIDE", y, -GY * .98), n.f("DIVIDE", y, .062))
    patch = n.noise(n.vec(n.f("MULTIPLY", sep.outputs[0], 2.6), n.f("MULTIPLY", sep.outputs[1], 15.0), 3.7), 1.0, 5, .6)
    rr = n.f("ADD", n.f("POWER", n.f("ABSOLUTE", dx), 2.4), n.f("POWER", n.f("ABSOLUTE", dy), 2.4)); rr = n.f("ADD", n.f("POWER", rr, .417), n.f("MULTIPLY", n.f("SUBTRACT", patch, .5), .34))
    mask = n.ramp(rr, [(.30, 1.0), (.92, 0.0)], True); cam = n.N.new("ShaderNodeLightPath").outputs["Is Camera Ray"]; mask = n.mix(cam, (1, 1, 1), mask)
    return n.out(n.blend(mask, n.shader("ShaderNodeBsdfTransparent"), field))


# ---- scene ------------------------------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection
LEAF, HUSK, FIELD = leaf_material(), grain_material(), ground_material(); ANTHER = plain("anther", (.86, .82, .58), .6, (.8, .75, .45))
n = Net("branch"); BR = n.out(n.shader("ShaderNodeBsdfPrincipled", Base_Color=n.mix(n.attr("age"), (.21, .32, .08), (.55, .42, .15)), Roughness=.5))

lib = bpy.data.collections.new("spikelets"); VAR = 6
for k in range(VAR): lib.objects.link(M.grain(f"g{k:02d}", HUSK, 300 + k, "far"))
uu, vv = np.meshgrid(np.linspace(0, 2 * math.pi, 8), np.linspace(0, 1, 8)); av = np.stack([.032 * np.sin(vv * math.pi) ** .5 * np.cos(uu), .020 * np.sin(vv * math.pi) ** .5 * np.sin(uu), (vv - .5) * .22], -1).reshape(-1, 3)
lib.objects.link(M.to_mesh("g99", [(av, strip(1, 8, 8), {})], ANTHER))


def scatter():
    ng = bpy.data.node_groups.new("scatter", "GeometryNodeTree"); ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry"); ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    A = ng.nodes.new; gi, go = A("NodeGroupInput"), A("NodeGroupOutput"); mp, ins, ci = A("GeometryNodeMeshToPoints"), A("GeometryNodeInstanceOnPoints"), A("GeometryNodeCollectionInfo")
    ci.inputs[0].default_value = lib; ci.inputs["Separate Children"].default_value = True; ci.inputs["Reset Children"].default_value = True; ins.inputs["Pick Instance"].default_value = True
    def attr(nm, ty): a = A("GeometryNodeInputNamedAttribute"); a.data_type = ty; a.inputs[0].default_value = nm; return a.outputs[0]
    er = A("FunctionNodeEulerToRotation"); L_ = ng.links.new; L_(attr("rot", "FLOAT_VECTOR"), er.inputs[0]); L_(gi.outputs[0], mp.inputs[0]); L_(mp.outputs[0], ins.inputs["Points"]); L_(ci.outputs[0], ins.inputs["Instance"]); L_(attr("kind", "INT"), ins.inputs["Instance Index"]); L_(er.outputs[0], ins.inputs["Rotation"]); L_(attr("scl", "FLOAT_VECTOR"), ins.inputs["Scale"]); L_(ins.outputs[0], go.inputs[0]); return ng


def euler(m): return np.stack([np.arctan2(m[:, 2, 1], m[:, 2, 2]), -np.arcsin(np.clip(m[:, 2, 0], -1, 1)), np.arctan2(m[:, 1, 0], m[:, 0, 0])], -1)
GN = scatter(); live = {}


def put(name, ob):
    """Swap this day's object in and free yesterday's."""
    if name in live:
        o = live[name]; dt = o.data; bpy.data.objects.remove(o); (bpy.data.meshes if isinstance(dt, bpy.types.Mesh) else bpy.data.hair_curves).remove(dt)
    col.objects.link(ob); live[name] = ob; return ob


GX, GYY = np.meshgrid(np.concatenate([np.linspace(-150, -71, 90), np.linspace(-70, 70, 560), np.linspace(71, 150, 90)]), np.concatenate([np.linspace(-90, 60, 600), np.linspace(61, 330, 140)])); rr = np.hypot(GX, GYY)
def clods(x, y, cell, seed):
    """Rounded lumps left by puddling: the nearest of a jittered set of points, turned into a dome."""
    g = np.random.default_rng(seed).random((64, 64, 3)); i, j = np.floor(x / cell).astype(int), np.floor(y / cell).astype(int); best = np.zeros_like(x)
    for a in (-1, 0, 1):
        for b_ in (-1, 0, 1):
            q = g[(i + a) % 64, (j + b_) % 64]; dx, dy = x - (i + a + q[..., 0]) * cell, y - (j + b_ + q[..., 1]) * cell; best = np.maximum(best, (.35 + .65 * q[..., 2]) * np.sqrt(np.maximum(0, 1 - (dx * dx + dy * dy) / (cell * (.42 + .26 * q[..., 2])) ** 2)))
    return best
MUD = 1.5 * clods(GX, GYY, 6.1, 1) * sm(.42, .62, M.fbm(GX * .05 + 3, GYY * .05 + 3, 74)) + .75 * clods(GX, GYY, 2.7, 2) * sm(.36, .60, M.fbm(GX * .08 + 13, GYY * .08 + 3, 75)) + (M.fbm(GX * .045 + 20, GYY * .045 + 20, 71) - .47) * 5.2 + (M.fbm(GX * .17 + 50, GYY * .17 + 50, 72) - .47) * 2.4 + (M.fbm(GX * .55 + 9, GYY * .55 + 9, 73) - .47) * .55 - 1.35 + 2.3 * np.exp(-(rr / 5.2) ** 2) - 1.5 * sm(9, 34, rr)


def water(d): return -.15 - 3.6 * sm(94.5, 101, d) ** 1.0


def build(d):
    A, TA = axis(d); IN = inter(d); V, F, at, collar, node, gS, sen, x = leaves(d, A, TA, IN); parts, neck, b = tubes(d, A, TA, IN, collar, node, gS, sen)
    C, R, S, ripe, seen, lines, dr = panicles(d, A, TA, neck, b, collar); hunger = .55 * sm(9, 20, d) * (1 - sm(22, 33, d)) + .35 * (1 - sm(0, 14, d))
    allp = [(V, F, at)] + parts
    for v_, f_, a_ in allp: a_["hunger"] = np.full(len(v_), hunger)
    put("plant", M.to_mesh("plant", allp, LEAF))
    # anthers hang out of each spikelet for about two days while it flowers
    bl = np.exp(-((d - bloom_t) / 1.25) ** 2) * seen; r3 = np.random.default_rng(5); PA, RA, SA = [], [], []
    for j in range(3):
        jit = unit(r3.normal(0, 1, (NG, 3)) + np.array([0, 0, -1.2])); ax = unit(jit); X = unit(np.cross(ax, np.array([.3, .8, .1]))); PA.append(C + dr * (.10 + .08 * j) + jit * .19); RA.append(np.stack([X, np.cross(ax, X), ax], -1)); SA.append(np.where(bl > .05, bl, 0)[:, None] * np.ones(3))
    P = np.concatenate([C] + PA); Rm = np.concatenate([R] + RA); SC = np.concatenate([S] + SA); kind = np.concatenate([np.arange(NG) % VAR, np.full(3 * NG, VAR)]); ok = SC[:, 0] > .02; P, Rm, SC, kind = P[ok], Rm[ok], SC[ok], kind[ok]
    rp = np.concatenate([ripe, np.zeros(3 * NG)])[ok]; pe = np.concatenate([sp[:, 5]] * 4)[ok]
    if len(P) == 0: P, Rm, SC, kind, rp, pe = np.array([[0, 0, -50.]]), np.eye(3)[None], np.full((1, 3), .01), np.array([0]), np.zeros(1), np.zeros(1)
    me = bpy.data.meshes.new("pts"); me.vertices.add(len(P)); me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    for nm, ty, key, val in (("rot", "FLOAT_VECTOR", "vector", euler(Rm)), ("scl", "FLOAT_VECTOR", "vector", SC), ("kind", "INT", "value", kind), ("ripe", "FLOAT", "value", rp), ("per", "FLOAT", "value", pe)):
        a = me.attributes.new(nm, ty, "POINT"); a.data.foreach_set(key, val.astype(np.int32 if ty == "INT" else np.float32).ravel())
    put("spk", bpy.data.objects.new("spk", me)).modifiers.new("s", "NODES").node_group = GN
    if d > 60:
        cu = bpy.data.hair_curves.new("br"); pts, rad, cnt, sc_ = [], [], [], []
        for ln, r_, k_ in lines: pts.append(ln.reshape(-1, 3)); rad.append(np.broadcast_to(r_, (len(ln), k_)).ravel()); cnt += [k_] * len(ln)
        cu.add_curves(cnt); vis = np.concatenate([np.repeat(np.where(neck + 23 > collar[flagleaf[b]], 1, 1), 26)] + [np.ones(l.shape[0] * k_) for l, _, k_ in lines[1:3]] + [np.repeat(seen, 3)]); cu.points.foreach_set("position", np.concatenate(pts).astype(np.float32).ravel()); cu.points.foreach_set("radius", (np.concatenate(rad) * vis).astype(np.float32)); cu.materials.append(BR)
        a = cu.attributes.new("age", "FLOAT", "POINT"); a.data.foreach_set("value", np.full(len(cu.points), sm(84, 106, d) * .8, np.float32)); put("br", bpy.data.objects.new("br", cu))
    elif "br" in live:
        o = live.pop("br"); bpy.data.objects.remove(o)
    if not CLEAN:
        wl = water(d); mud = MUD; Z = np.maximum(mud, wl); i = np.arange(GX.size).reshape(GX.shape); f = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
        put("field", M.to_mesh("field", [(np.stack([GX, GYY, Z], -1).reshape(-1, 3), f, {"wet": sm(-.10, .02, wl - mud).ravel(), "depth": np.maximum(0, wl - mud).ravel(), "dry": (sm(97, 108, d) * sm(-.4, 1.8, mud - wl)).ravel()})], FIELD))
    # the picture's own bounds, to be sure no leaf is cut by the frame
    return np.concatenate([V, C[seen > .1]]) if (seen > .1).any() else V


def frame_height(d): return float(np.interp(d, *FH)) if FH else 60
KD = np.array([0, 12, 24, 36, 48, 58, 66, 74, 82, 92, 105.]); KF = np.array([46, 50, 61, 79, 110, 126, 135, 140, 141, 141, 141.])
g_ = np.linspace(0, 105, 421); kf = np.interp(g_, KD, KF)
for _ in range(400): kf[1:-1] = (kf[:-2] + kf[2:] + 2 * kf[1:-1]) / 4                       # a camera eases, it never corners
FH = (g_, kf); ELEV, LENS = math.radians(5.2), 100.0
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); col.objects.link(cam); sc.camera = cam; cam.data.lens = LENS; cam.data.clip_end = 3000; cam.data.dof.use_dof = True


def shoot(d, V):
    F = frame_height(d); D = F * LENS / 36.0; tgt = Vector((0, 0, F * (.5 - GY))); back = Vector((0, -math.cos(ELEV), math.sin(ELEV))); cam.location = tgt + back * D; cam.rotation_euler = Euler((math.pi / 2 - ELEV, 0, 0)); cam.data.dof.focus_distance = D - 1; cam.data.dof.aperture_fstop = .85
    q = V - np.array(cam.location); up = np.array([0, math.sin(ELEV), math.cos(ELEV)]); fw = np.array([0, math.cos(ELEV), -math.sin(ELEV)]); dp = q @ fw; X = q[:, 0] / dp * LENS / 36 * H / W + .5; Y = q @ up / dp * LENS / 36 + .5; return X.min(), X.max(), Y.max()


HAZE = (1.80, 2.50, 2.92)                                                                 # what the view transform turns into the page's #dfe8ec
# light: a low, hazy sun behind and to the left, and the bright haze itself all round
w = bpy.data.worlds.new("haze"); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes["Background"]; SUN = Vector((-.58, .62, .60)).normalized()
tc = nt.nodes.new("ShaderNodeTexCoord"); dt = nt.nodes.new("ShaderNodeVectorMath"); dt.operation = "DOT_PRODUCT"; dt.inputs[1].default_value = SUN; nt.links.new(tc.outputs["Generated"], dt.inputs[0]); rp_ = nt.nodes.new("ShaderNodeValToRGB"); mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs[1].default_value = -1; nt.links.new(dt.outputs["Value"], mr.inputs[0]); nt.links.new(mr.outputs[0], rp_.inputs[0])
e = rp_.color_ramp.elements; e[0].position, e[0].color = 0, (.62, .70, .76, 1); e[1].position, e[1].color = 1, (1.55, 1.42, 1.20, 1); e.new(.72).color = (.78, .84, .88, 1); lpath = nt.nodes.new("ShaderNodeLightPath"); hz = nt.nodes.new("ShaderNodeMix"); hz.data_type = "RGBA"; hz.inputs[7].default_value = (*HAZE, 1); sx = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Generated"], sx.inputs[0]); lo = nt.nodes.new("ShaderNodeMapRange"); lo.interpolation_type = "SMOOTHSTEP"; lo.inputs[1].default_value = .30; lo.inputs[2].default_value = .14; nt.links.new(sx.outputs[2], lo.inputs[0]); fa = nt.nodes.new("ShaderNodeMapRange"); fa.interpolation_type = "SMOOTHSTEP"; fa.inputs[1].default_value = .80; fa.inputs[2].default_value = .95; nt.links.new(sx.outputs[1], fa.inputs[0])
m1, m2 = nt.nodes.new("ShaderNodeMath"), nt.nodes.new("ShaderNodeMath"); m1.operation = m2.operation = "MULTIPLY"; nt.links.new(lo.outputs[0], m1.inputs[0]); nt.links.new(fa.outputs[0], m1.inputs[1]); nt.links.new(m1.outputs[0], m2.inputs[0]); nt.links.new(lpath.outputs["Is Glossy Ray"], m2.inputs[1]); nt.links.new(m2.outputs[0], hz.inputs[0]); nt.links.new(rp_.outputs[0], hz.inputs[6]); nt.links.new(hz.outputs[2], bg.inputs[0]); bg.inputs[1].default_value = 1.0
s = bpy.data.lights.new("sun", "SUN"); s.energy = 5.2; s.angle = math.radians(3.2); s.color = (1.0, .90, .74); so = bpy.data.objects.new("sun", s); so.rotation_euler = SUN.to_track_quat("Z", "Y").to_euler(); col.objects.link(so)
if CLEAN:
    bpy.ops.mesh.primitive_plane_add(size=900, location=(0, 0, -.2)); bpy.context.object.is_shadow_catcher = True

light.settings(sc, W, H, SPP, exposure=-.15)
r = sc.render; r.film_transparent = True; r.image_settings.color_mode = "RGBA"; r.image_settings.color_depth = "8"; sc.cycles.transparent_max_bounces = 16; sc.cycles.max_bounces = 10; sc.cycles.transmission_bounces = 8; r.use_persistent_data = False
if args[4] == "all": jobs = [(f"{i:03d}.png", float(x)) for i, x in enumerate(film_days())]; jobs = sorted(jobs, key=lambda j: next(i for i, k in enumerate((16, 8, 4, 2, 1)) if int(j[0][:3]) % k == 0)); json.dump([round(float(x), 2) for x in film_days()], open(os.path.join(OUT, "days.json"), "w"))
else: jobs = [(f"d_{float(x):05.1f}.png", float(x)) for x in args[4].split(",")]
for name, d in jobs:
    p = os.path.join(OUT, name)
    if os.path.exists(p): continue
    bx = shoot(d, build(d)); r.filepath = p
    if "--dry" in FLAGS: print(name, round(d, 1), "bounds", *[round(float(q), 3) for q in bx], flush=True); continue
    bpy.ops.render.render(write_still=True); print("day", round(d, 1), "bounds", *[round(float(q), 3) for q in bx], flush=True)
