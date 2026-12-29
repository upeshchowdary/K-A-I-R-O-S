"""Contact sheet: python -I scripts/sheet.py out.jpg <maxW> <cols> img1 img2 ...  (downscaled for cheap review)"""

import sys

from PIL import Image

out, maxw, cols, *files = sys.argv[1:]
maxw, cols = int(maxw), int(cols)
ims = [Image.open(f).convert("RGB") for f in files]
cw = maxw // cols
th = [int(im.height * cw / im.width) for im in ims]
rows = [max(th[i : i + cols]) for i in range(0, len(ims), cols)]
sheet = Image.new("RGB", (maxw, sum(rows) + 4 * len(rows)), "white")
y = 0
for r, h in enumerate(rows):
    for c in range(cols):
        i = r * cols + c
        if i < len(ims):
            sheet.paste(ims[i].resize((cw - 4, th[i] - 4 if th[i] > 4 else 1)), (c * cw, y))
    y += h + 4
sheet.save(out, quality=80)
print(sheet.size)
