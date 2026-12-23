"""EXR light passes of field.py -> 8-bit pictures the browser can mix. pack_field.py IN_DIR OUT_DIR    Writes <pass>.png (gamma 2.2, divided by the scale in scales.json) and map.png (red sway, green distance, blue where the field is)."""
import sys, os, json; import bpy, numpy as np
src, out = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]); os.makedirs(out, exist_ok=True); scales = {}
def rd(n):
    im = bpy.data.images.load(os.path.join(src, n + ".exr")); im.colorspace_settings.name = "Non-Color"; w, h = im.size; q = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(q); bpy.data.images.remove(im); return q.reshape(h, w, 4)
def wr(n, rgb):
    h, w = rgb.shape[:2]; im = bpy.data.images.new(n, w, h, alpha=False); im.colorspace_settings.name = "Non-Color"; q = np.ones((h, w, 4), np.float32); q[..., :3] = np.clip(rgb, 0, 1); im.pixels.foreach_set(q.ravel()); im.filepath_raw = os.path.join(out, n + ".png"); im.file_format = "PNG"; im.save(); bpy.data.images.remove(im)
amb = rd("amb"); A = amb[..., 3]
for n in ("amb", "refl", "s0", "s1", "s2", "s3", "s4"):
    p = os.path.join(src, n + ".exr")
    if not os.path.exists(p): continue
    q = rd(n)[..., :3]; s = float(np.percentile(q.max(-1), 99.85)); scales[n] = round(s, 4); wr(n, (np.maximum(q, 0) / s) ** (1 / 2.2))
m = rd("map"); a = np.maximum(m[..., 3:4], 1e-4); wr("map", np.concatenate([m[..., :2] / a, A[..., None]], -1)); json.dump(scales, open(os.path.join(out, "scales.json"), "w")); print(scales)
