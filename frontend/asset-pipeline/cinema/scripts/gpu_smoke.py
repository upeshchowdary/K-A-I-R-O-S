"""GPU smoke test with the bpy module (same Cycles build as the render workers).

Usage: python -I gpu_smoke.py <OPTIX|CUDA> <out.png>
Renders the factory scene at 1920x1080, 64 spp adaptive (0.02), OIDN; prints SMOKE_RESULT json incl. devices used.
"""
import json
import sys
import time

import bpy

dev, out = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=False)
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = dev
prefs.refresh_devices()
used = []
for d in prefs.devices:
    d.use = d.type == dev
    if d.use:
        used.append(d.name)
s = bpy.context.scene
s.render.engine = "CYCLES"
s.cycles.device = "GPU"
s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = 1920, 1080, 100
s.cycles.samples = 64
s.cycles.use_adaptive_sampling = True
s.cycles.adaptive_threshold = 0.02
s.cycles.use_denoising = True
s.render.filepath = out
times = []
for _ in range(2):  # first = cold (kernel load/BVH), second = warm
    t = time.time()
    bpy.ops.render.render(write_still=True)
    times.append(round(time.time() - t, 2))
print("SMOKE_RESULT", json.dumps({"device": dev, "devices_used": used, "cold_s": times[0], "warm_s": times[1], "blender": bpy.app.version_string}))
