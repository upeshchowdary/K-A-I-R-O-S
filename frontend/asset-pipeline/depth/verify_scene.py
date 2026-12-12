"""Validate a scene folder against docs/frontend/overview/SCENE_ASSET_CONTRACT.md (v1, v1.1 sky plates,
v1.2 lite geometry + byte budget).

usage: python verify_scene.py <sceneDir>
Exit code 1 on any contract error, including a tier over its byte budget (sky plates excluded):
3840 <= 9 MB, 2560 <= 3 MB, 1600 <= 1.8 MB (MB = 10^6 bytes). The 3840 tier counts the full geometry,
the 2560/1600 tiers count `lite` geometry when a layer has it.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

TIERS = ("3840", "2560", "1600")
LICENCES = {"Pexels", "Unsplash", "CC0", "CC-BY-4.0", "CC-BY-3.0"}
SKY = 65535
BUDGET = {"3840": 9.0e6, "2560": 3.0e6, "1600": 1.8e6}


def lite_dims(w: int, h: int) -> tuple[int, int]:
    s = min(0.25, 1280.0 / max(w, h))
    return round(w * s), round(h * s)


def check_depth_png(c: "Check", f: Path, shape: tuple[int, int], is_fg: bool) -> np.ndarray | None:
    if not c.need(f.exists(), f"missing {f.name}"):
        return None
    im = Image.open(f)
    arr = np.asarray(im)
    c.need(im.mode in ("I;16", "I;16B", "I") and arr.dtype in (np.uint16, np.int32), f"{f.name}: not 16-bit greyscale")
    c.need(abs(arr.shape[0] - shape[0]) <= 1 and abs(arr.shape[1] - shape[1]) <= 1,
           f"{f.name}: shape {arr.shape} != {shape}")
    fin = arr[arr != SKY]
    if c.need(fin.size > 0, f"{f.name}: no finite depth"):
        span = (int(np.percentile(fin, 99)) - int(np.percentile(fin, 1))) / 65535
        c.need(span > 0.05 or is_fg, f"{f.name}: depth range collapsed (span {span:.3f})")
        if np.unique(fin).size < 256 and not is_fg:
            c.warn(f"{f.name}: only {np.unique(fin).size} distinct depth codes (posterised?)")
    if is_fg:
        c.need(not (arr == SKY).any(), f"{f.name}: fg depth must not contain sky codes")
    return arr


def check_normals(c: "Check", f: Path, size: tuple[int, int]) -> None:
    if not c.need(f.exists(), f"missing {f.name}"):
        return
    im = Image.open(f)
    c.need(im.format == "WEBP" and abs(im.size[0] - size[0]) <= 1 and abs(im.size[1] - size[1]) <= 1,
           f"{f.name}: must be WebP {size}, got {im.format} {im.size}")
    n = np.asarray(im.convert("RGB")).astype(np.float32) / 255 * 2 - 1
    med = float(np.median(np.linalg.norm(n, axis=-1)))
    c.need(abs(med - 1) < 0.06, f"{f.name}: normals not unit length (median {med:.3f})")


class Check:
    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []

    def err(self, msg: str) -> None:
        self.errors.append(msg)

    def warn(self, msg: str) -> None:
        self.warnings.append(msg)

    def need(self, cond: bool, msg: str) -> bool:
        if not cond:
            self.err(msg)
        return cond


def tier_dims(w: int, h: int, tier: int) -> tuple[int, int]:
    tw = min(tier, w)
    return tw, round(h * tw / w)


def check_source(c: Check, src: dict, where: str) -> None:
    for k in ("file", "url", "author", "licence", "sha256"):
        c.need(isinstance(src.get(k), str) and src[k].strip() != "", f"{where}.{k} missing")
    c.need(src.get("licence") in LICENCES, f"{where}.licence '{src.get('licence')}' not allowed")
    c.need(bool(re.fullmatch(r"[0-9a-f]{64}", str(src.get("sha256", "")))), f"{where}.sha256 not a sha256 hex")
    if str(src.get("licence", "")).startswith("CC-BY"):
        c.need(bool(src.get("attribution")), f"{where}.attribution required for CC-BY")


def check_avif_tiers(c: Check, d: Path, colors: dict, w: int, h: int, alpha: bool, name: str) -> dict[str, int]:
    sizes: dict[str, int] = {}
    if not c.need(isinstance(colors, dict) and set(colors) == set(TIERS), f"{name}.color must have tiers {TIERS}"):
        return sizes
    for t in TIERS:
        f = d / colors[t]
        if not c.need(f.exists(), f"missing {f.name}"):
            continue
        sizes[t] = f.stat().st_size
        im = Image.open(f)
        ew, eh = tier_dims(w, h, int(t))
        c.need(abs(im.size[0] - ew) <= 1 and abs(im.size[1] - eh) <= 1,
               f"{f.name}: size {im.size} != expected ({ew}, {eh})")
        if alpha:
            if c.need(im.mode == "RGBA", f"{f.name}: no alpha channel (mode {im.mode})"):
                a = np.asarray(im.getchannel("A"))
                c.need(a.min() == 0 and a.max() == 255, f"{f.name}: alpha does not span 0..255")
                soft = float(((a > 8) & (a < 247)).mean())
                c.need(soft > 0, f"{f.name}: alpha has no soft edge")
        else:
            if im.mode == "RGBA":
                c.need(np.asarray(im.getchannel("A")).min() == 255, f"{f.name}: unexpected transparency")
    return sizes


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("scene", type=Path)
    args = ap.parse_args()
    d: Path = args.scene
    c = Check()
    sj = d / "scene.json"
    if not sj.exists():
        print(f"FAIL: {sj} missing")
        sys.exit(1)
    sc = json.loads(sj.read_text(encoding="utf-8"))

    c.need(sc.get("contract") == 1, "contract must be 1")
    c.need(isinstance(sc.get("shotId"), str) and bool(re.fullmatch(r"[a-z0-9][a-z0-9-]*", sc.get("shotId", ""))),
           "shotId must be kebab-case")
    check_source(c, sc.get("source", {}), "source")
    w, h = sc.get("width"), sc.get("height")
    c.need(isinstance(w, int) and isinstance(h, int) and 0 < max(w, h) <= 6144, "width/height invalid (long side <= 6144)")
    fov = sc.get("fovYDeg")
    c.need(isinstance(fov, (int, float)) and 5 < fov < 150, "fovYDeg out of range")
    dep = sc.get("depth", {})
    c.need(dep.get("encoding") == "log-u16", "depth.encoding must be log-u16")
    near, far = dep.get("nearM", 0), dep.get("farM", 0)
    c.need(isinstance(near, (int, float)) and isinstance(far, (int, float)) and 0 < near < far, "depth near/far invalid")
    for k in ("masks", "poster"):
        c.need((d / str(sc.get(k, ""))).exists(), f"{k} file missing")
    hint_ok = all(isinstance(x, dict) and {"id", "u", "v"} <= set(x) and 0 <= x["u"] <= 1 and 0 <= x["v"] <= 1
                  for x in sc.get("focusHints", []))
    c.need(isinstance(sc.get("focusHints", []), list) and hint_ok, "focusHints must be [{id,u,v in 0..1}]")
    st = sc.get("stats", {})
    c.need({"moge", "inpaint", "seconds"} <= set(st), "stats needs moge, inpaint, seconds")
    if st.get("moge") != "moge-2-vitl-normal":
        c.warn(f"stats.moge = '{st.get('moge')}' (fallback depth model, not MoGe-2)")

    layers = sc.get("layers", [])
    ids = [l.get("id") for l in layers]
    c.need(ids in (["bg"], ["bg", "fg"]), f"layers must be [bg] or [bg, fg], got {ids}")
    dw, dh = round(w / 2), round(h / 2)
    tier_bytes = {t: 0 for t in TIERS}
    geo_bytes = {t: 0 for t in TIERS}
    shared = 0
    bg_depth = fg_alpha = fg_depth = None
    for layer in layers:
        lid = layer.get("id")
        is_fg = lid == "fg"
        if is_fg:
            c.need(layer.get("alpha") == "in-color", "fg.alpha must be 'in-color'")
        sizes = check_avif_tiers(c, d, layer.get("color"), w, h, is_fg, lid)
        for t, n in sizes.items():
            tier_bytes[t] += n
        dp, npth = d / str(layer.get("depth")), d / str(layer.get("normals"))
        c.need((dw <= 3072 and dh <= 3072), "full geometry long side must be <= 3072")
        arr = check_depth_png(c, dp, (dh, dw), is_fg)
        check_normals(c, npth, (dw, dh))
        full_geo = sum(x.stat().st_size for x in (dp, npth) if x.exists())
        lite = layer.get("lite")
        lite_geo = full_geo
        if lite is not None:
            lw, lh = lite_dims(w, h)
            ldp, lnp = d / str(lite.get("depth")), d / str(lite.get("normals"))
            check_depth_png(c, ldp, (lh, lw), is_fg)
            check_normals(c, lnp, (lw, lh))
            lite_geo = sum(x.stat().st_size for x in (ldp, lnp) if x.exists())
        else:
            c.warn(f"layer {lid}: no lite geometry (v1.2); 2560/1600 tiers count full geometry")
        geo_bytes["3840"] += full_geo
        geo_bytes["2560"] += lite_geo
        geo_bytes["1600"] += lite_geo
        if arr is not None:
            if is_fg:
                fg_depth = arr
            else:
                bg_depth = arr
        if is_fg and "3840" in (layer.get("color") or {}):
            a = Image.open(d / layer["color"]["3840"]).getchannel("A").resize((dw, dh), Image.Resampling.BOX)
            fg_alpha = np.asarray(a)
    mp = d / str(sc.get("masks"))
    if mp.exists():
        shared += mp.stat().st_size
        im = Image.open(mp)
        mw, mh = round(w / 4), round(h / 4)
        c.need(im.format == "WEBP" and im.mode == "RGBA" and abs(im.size[0] - mw) <= 1 and abs(im.size[1] - mh) <= 1,
               f"masks.webp must be RGBA WebP {mw}x{mh} (quarter res), got {im.mode} {im.size}")
    pp = d / str(sc.get("poster"))
    if pp.exists():
        pw = Image.open(pp).size[0]
        c.need(pw == min(1920, w), f"poster width {pw} != {min(1920, w)}")
    if bg_depth is not None and fg_depth is not None and fg_alpha is not None:
        inside = fg_alpha > 200
        if inside.any():
            behind = float((bg_depth[inside] >= fg_depth[inside]).mean())
            c.need(behind > 0.98, f"bg depth must lie behind fg inside the fg ({behind:.3f} of pixels do)")

    sky_bytes = {t: 0 for t in TIERS}
    plates = sc.get("skyPlates")
    if plates is not None:
        c.need(isinstance(plates, dict) and len(plates) > 0, "skyPlates must be a non-empty object")
        for name, pl in plates.items():
            cols = pl.get("color", {})
            if c.need(isinstance(cols, dict) and set(cols) == set(TIERS), f"skyPlates.{name}.color needs tiers"):
                for t in TIERS:
                    f = d / cols[t]
                    if c.need(f.exists(), f"missing {f.name}"):
                        sky_bytes[t] += f.stat().st_size
                        pw_ = Image.open(f).size[0]
                        want = min(3840 if t == "3840" else 2560, w)
                        c.need(abs(pw_ - want) <= 1, f"sky plate {f.name} for tier {t}: width {pw_} != {want}")
            src = pl.get("source")
            if src == "self":
                pass
            elif isinstance(src, dict):
                check_source(c, src, f"skyPlates.{name}.source")
                hv = pl.get("horizonV")
                c.need(isinstance(hv, (int, float)) and 0 < hv <= 1, f"skyPlates.{name}.horizonV must be in (0,1]")
            else:
                c.err(f"skyPlates.{name}.source must be 'self' or a source object")

    print(f"scene {sc.get('shotId')}  {w}x{h}  depth {dw}x{dh}  near {near} far {far}  fovY {fov}  "
          f"geometry {st.get('moge')}")
    print(f"masks {shared / 1e6:.3f} MB")
    for t in TIERS:
        total = tier_bytes[t] + geo_bytes[t] + shared
        extra = f"  (+ sky plates {sky_bytes[t] / 1e6:.2f} MB, excluded)" if plates else ""
        verdict = "ok" if total <= BUDGET[t] else "OVER"
        print(f"tier {t}: colour {tier_bytes[t] / 1e6:.2f} + geometry {geo_bytes[t] / 1e6:.2f} + masks "
              f"{shared / 1e6:.2f} = {total / 1e6:.2f} MB / budget {BUDGET[t] / 1e6:.1f} MB  {verdict}{extra}")
        if total > BUDGET[t]:
            c.err(f"tier {t} is {total / 1e6:.2f} MB, over its {BUDGET[t] / 1e6:.1f} MB budget")
    for wmsg in c.warnings:
        print("WARN:", wmsg)
    for e in c.errors:
        print("FAIL:", e)
    print("OK" if not c.errors else f"{len(c.errors)} error(s)")
    sys.exit(1 if c.errors else 0)


if __name__ == "__main__":
    main()
