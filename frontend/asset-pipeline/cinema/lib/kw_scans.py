"""Import CC0 Poly Haven scanned models (fetched by fetch_assets.py) as hidden prototypes for instancing.

Poly Haven models are authored at real-world metric scale with relative texture paths next to the .blend.
append_model() appends every mesh object from the asset's .blend, makes texture paths absolute, and parents
nothing (instancing uses object origins). Returns the prototype collection.
"""
from __future__ import annotations

from pathlib import Path

import bpy
import numpy as np
from kw_blend import ASSETS, collection, instancer, points_object

MODELS = ASSETS / "polyhaven_models"


def append_model(aid: str, parent: bpy.types.Collection) -> bpy.types.Collection:
    col = bpy.data.collections.get(f"_scan_{aid}")
    if col:
        return col
    col = collection(f"_scan_{aid}", parent)
    d = MODELS / aid
    blends = sorted(d.glob("*.blend"))
    if not blends:
        raise FileNotFoundError(f"{aid}: run fetch_assets.py first")
    with bpy.data.libraries.load(str(blends[0]), link=False) as (src, dst):
        dst.objects = [n for n in src.objects]
    for ob in dst.objects:
        if ob is None or ob.type != "MESH":
            continue
        col.objects.link(ob)
        ob.location = (0, 0, 0) if len(dst.objects) == 1 else ob.location
    for img in bpy.data.images:                     # appended images keep '//textures/..' relative to the asset .blend
        if img.filepath.startswith("//textures"):
            img.filepath = str(d / img.filepath[2:])
    return col


def scatter_scans(name: str, proto_col, pos: np.ndarray, rng, out_col, scale=(0.8, 1.25), tilt=0.06):
    """Instance children of proto_col at pos (N,3) with random yaw/scale; one GN instancer object."""
    n = len(proto_col.objects)
    if len(pos) == 0 or n == 0:
        return None
    rot = np.stack([rng.normal(0, tilt, len(pos)), rng.normal(0, tilt, len(pos)), rng.uniform(0, 2 * np.pi, len(pos))], 1)
    s = rng.uniform(*scale, len(pos))
    ob = points_object(name, pos, rng.integers(0, n, len(pos)), rot, np.stack([s, s, s], 1), out_col)
    instancer(f"GN_{name}", ob, proto_col)
    return ob
