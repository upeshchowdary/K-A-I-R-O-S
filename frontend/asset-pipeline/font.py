"""The site's one typeface, cut to what the site uses. python font.py   (needs fonttools and brotli)
Archivo's Latin file has every width from 62 to 125 and the rupee sign lives in a second file, so each visit fetched 176 KB of letters.
This keeps the widths and weights the styles name, and writes the letters and the rupee sign to public/fonts (loaded first, see app/(grain)/layout.tsx)."""
import os
from fontTools import subset
from fontTools.ttLib import TTFont

from fontTools.varLib import instancer
here = os.path.dirname(os.path.abspath(__file__)); src = os.path.join(here, "../node_modules/@fontsource-variable/archivo/files"); out = os.path.join(here, "../public/fonts"); os.makedirs(out, exist_ok=True)
WEIGHT = (330, 720)
def cut(name, ranges=(), width=(100, 116)):
    f = TTFont(os.path.join(src, name)); f.flavor = None
    f = instancer.instantiateVariableFont(f, {"wdth": width, "wght": WEIGHT})
    o = subset.Options(); o.layout_features = ["*"]; o.notdef_outline = True; o.name_IDs = ["*"]; o.hinting = False
    s = subset.Subsetter(o); s.populate(unicodes=[u for a, b in ranges for u in range(a, b + 1)]); s.subset(f); return f
LATIN = [(0x20, 0x7E), (0xA0, 0xFF), (0x2010, 0x2015), (0x2018, 0x201E), (0x2022, 0x2022), (0x2026, 0x2026), (0x202F, 0x202F), (0x2032, 0x2033), (0x2190, 0x2193), (0x2212, 0x2212), (0x2082, 0x2082)]
f = cut("archivo-latin-wdth-normal.woff2", ranges=LATIN); f.flavor = "woff2"; f.save(os.path.join(out, "archivo.woff2"))
r = cut("archivo-latin-ext-wdth-normal.woff2", ranges=[(0x20B9, 0x20B9)]); r.flavor = "woff2"; r.save(os.path.join(out, "archivo-rupee.woff2"))
n_ = cut("archivo-latin-wdth-normal.woff2", ranges=LATIN, width=(86, 100)); n_.flavor = "woff2"; n_.save(os.path.join(out, "archivo-narrow.woff2"))   # only the paper bills use it
for n in ("archivo-narrow.woff2", "archivo.woff2", "archivo-rupee.woff2"): print(n, round(os.path.getsize(os.path.join(out, n)) / 1024, 1), "KB", len(TTFont(os.path.join(out, n)).getBestCmap()), "letters")
