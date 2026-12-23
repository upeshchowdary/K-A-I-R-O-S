"""Single ripe culms of the season plant, set apart in a row, for the price field of the market scene.
python stalk.py OUT_DIR W H SPP SEED      writes d_104.0.png: three culms on transparency. stalk_web.mjs cuts them out."""
import sys, os
here = os.path.dirname(os.path.abspath(__file__)); a = sys.argv[1:]; seed = a[4]
src = open(os.path.join(here, "plant.py")).read()
def r(x, y):
    global src
    assert x in src, x; src = src.replace(x, y)
r("rng = np.random.default_rng(1010)", f"rng = np.random.default_rng({seed})")
r("birth = np.array([-23, -22, -21.5, 6, 7.5, 9, 11, 13, 14.5, 16.5, 18.5, 20.5, 22.5, 25, 27.5, 30.5, 35, 38.])", "birth = np.array([-23, -22, -21.5])")
r("parent = np.array([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 1, 0, 2])", "parent = np.array([0, 1, 2])")
r("plane = azim +", "base = np.array([[-37., 0], [0, 0], [37., 0]]); lean = np.radians([1.6, 2.2, 1.2]); azim = np.zeros(3) + rng.normal(0, .25, K)\nplane = azim +")
# only the flag leaf and the one below it are kept: in a row of forty, more would hide the ears
r("prev = np.array([next(", "lL[lr >= 2] = 1.2; lL[lr < 2] *= .40; lsen0 += 5\nprev = np.array([next(")
r("; head_t = flag_t", "; droop = np.radians(rng.uniform(140, 160, K)); daz = rng.normal(-.25, .38, K); head_t = flag_t")
r("def frame_height(d): return float(np.interp(d, *FH)) if FH else 60", "def frame_height(d): return 124.0")
sys.argv = [sys.argv[0], *a[:4], "104", "--clean"]
exec(compile(src, os.path.join(here, "plant.py"), "exec"))
