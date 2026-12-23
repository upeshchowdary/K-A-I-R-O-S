"""The closing still: the same grain and heap as yard.py, hours later. The sun is low behind the heap.
python evening.py OUT_DIR W H SPP [--portrait] [--draft] [ELEV AZIM EXPOSURE]"""
import sys, os
here = os.path.dirname(os.path.abspath(__file__)); flags = [a for a in sys.argv[1:] if a.startswith("--")]; a = [x for x in sys.argv[1:] if not x.startswith("--")]
elev, azim, expo = (a[4:7] + ["8", "38", "-2.35"][len(a[4:7]):])
src = open(os.path.join(here, "yard.py")).read()
def r(x, y):
    global src
    assert x in src, x; src = src.replace(x, y)
r("light.sun(sc, 33, 296)", f"light.sun(sc, {elev}, {azim})"); r("exposure=-3.05", f"exposure={expo}")
# lower and closer than the opening, so the heap stands behind the grain as a wall of gold
r("dist = math.exp(math.log(d0)", "dist = (8.6 if not portrait else 12.5) + 0 * math.exp(math.log(d0)")
r("elev = 21 + 69", "elev = 9.5 + 0"); r("yaw = 7 * (1", "yaw = -13 + 0 * (1")
r("(-.17 if not portrait else 0) * k", "(-.19 if not portrait else -.02) * k"); r("(.075 if not portrait else .26) * k", "(.10 if not portrait else .22) * k")
r(".40 * (lens / 100)", ".17 * (lens / 100)")
sys.argv = [sys.argv[0], *a[:4], "0", *flags]
exec(compile(src, os.path.join(here, "yard.py"), "exec"))
