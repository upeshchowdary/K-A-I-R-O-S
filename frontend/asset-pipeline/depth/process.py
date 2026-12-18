"""KAIROS 2.5D scene builder: one photo -> one scene folder (docs/frontend/overview/SCENE_ASSET_CONTRACT.md v1).

usage: python process.py --photo <path> --shot <shotId> --out <dir> [--config shots/<shotId>.json]
                         --meta <json with url/author/licence[/attribution]> [--report <json>]
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import re
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageOps

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from kdepth import encode, layers, models, skyplates  # noqa: E402
from kdepth.imgops import dilate, erode, guided_filter, resize  # noqa: E402

CONTRACT = 1
ALLOWED_LICENCES = {"pexels": "Pexels", "unsplash": "Unsplash", "pexels license": "Pexels",
                    "unsplash license": "Unsplash", "pexels licence": "Pexels", "unsplash licence": "Unsplash", "cc0": "CC0", "cc-by-4.0": "CC-BY-4.0",
                    "cc-by-3.0": "CC-BY-3.0"}
MASTER_MAX = 6144
TIERS = (3840, 2560, 1600)
BUDGET = {3840: 9.0e6, 2560: 3.0e6, 1600: 1.8e6}  # contract v1.2, bytes, sky plates excluded
POSTER_W = 1920

DEFAULTS: dict = {
    "fg": {
        "enabled": True,
        "maxDepthM": None,              # null = auto (autoMaxDepthPercentile of finite depth)
        "autoMaxDepthPercentile": 50,
        "edgeRatio": 1.35,              # far/near depth ratio that counts as an occlusion edge
        "edgeWindowFrac": 0.006,        # edge search radius, fraction of the depth-map short side
        "minEdgeFrac": 0.10,            # share of a component's outline that must be occlusion edge
        "minAreaFrac": 0.002,
        "groundDot": 0.8,               # normal·up above this = ground (never foreground)
        "upVector": [0.0, -1.0, 0.0],   # OpenCV camera space; change for strongly tilted cameras
        "holeFillFrac": 0.01,
        "growFactor": 1.8,              # hysteresis: extend along continuous surfaces up to this x cap
        "growPxFrac": 0.1,              # max geodesic growth, fraction of the depth-map short side
        "growMaxRatio": 1.6,            # reject a part's growth if it more than this x its area (leak)
        "include": [],                  # [[u, v], ...] UV points (0..1, top-left) forcing a component in
        "exclude": [],                  # [[u, v], ...] UV points forcing a component out
        "guideRadiusFrac": 0.004,
        "guideEps": 1e-4,
        "alphaLow": 0.3,
        "alphaHigh": 0.7,
        "featherPx": 3.0,
        "maxFoliageShare": 0.6,         # components mostly tree/grass/plant stay in bg (no clean matte)
        "diffMatte": {"enabled": False, "bandFrac": 0.025, "t0": 0.03, "t1": 0.08, "holeFillFrac": 0.002},
    },
    "inpaint": {"dilateFrac": 0.015, "maxSide": 2048, "coarseSide": 768,
                "revealBandFrac": 0.06,   # outer band of the hole re-filled at high res (parallax-visible)
                "grain": True},
    "geometry": {"backend": "auto",      # auto | moge | dav2 (auto = MoGe-2 when installed)
                 "fovYDeg": None,        # dav2 only: null = EXIF 35 mm focal, else defaultFovYDeg
                 "defaultFovYDeg": 50.0,
                 "nearM": 1.5, "farM": 400.0,  # dav2 only: pseudo-metric range for relative depth
                 "inputShort": 770},     # dav2 inference short side (multiple of 14 is enforced)
    "moge": {"resolutionLevel": 9, "fp16": True},
    "seg": {"shortEdge": 640, "guideRadiusFrac": 0.003, "guideEps": 1e-3, "failOnFlags": True,
            "flagAreaFrac": 0.0005},
    "avif": {"qMax3840": 94, "qMax": 90, "qMin": 60, "qStep": 4, "budgetFill": 0.97, "yuv444All": True,
             "alphaQ": 95, "speed": 4, "posterQ": 70, "skyQ3840": 76, "skyQ": 66},  # libavif quality 0..100
    "masks": {"drops": {"enabled": False, "rMinFrac": 0.006, "rMaxFrac": 0.06, "canny": 60, "acc": 22,
                        "texRatio": 1.6, "specular": 40}},  # macro water-drop heuristic -> mask B
    "export": {"depthDropBits": 3, "normalsBlurPx": 1.0, "normalsQ": 90, "masksQ": 85},
    "sky": {"calm": "auto",              # auto = build the calm plate when the scene sky >= minSkyFrac
            "minSkyFrac": 0.02,
            "landDilateFrac": 0.006,     # land mask grown into the sky before inpainting (skyline fringe)
            "horizonMarginFrac": 0.01,   # foreign plates: cut this much above the plate's own horizon
            "maxSide": 2048, "coarseSide": 768, "bandFrac": 0.10, "flagFracMax": 0.0002,
            "plateRetouch": [],
            "denoise": {"enabled": True, "hLuma": 6.0, "hChroma": 5.0, "darkLum": 0.25, "brightLum": 0.65,
                        "baseMix": 0.35}},          # [[u, v, rFrac]] spots to inpaint on the foreign plate
    "focusHints": [],
}


def merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in over.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = merge(out[k], v)
        else:
            out[k] = v
    return out


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def check_licence(meta: dict) -> str:
    lic = str(meta.get("licence") or meta.get("license") or "").strip()
    norm = ALLOWED_LICENCES.get(lic.lower())
    if not norm:
        raise SystemExit(f"REFUSED: licence '{lic}' is not allowed (allowed: {sorted(ALLOWED_LICENCES.values())})")
    for k in ("url", "author"):
        if not str(meta.get(k, "")).strip():
            raise SystemExit(f"REFUSED: --meta needs a non-empty '{k}'")
    if norm.startswith("CC-BY") and not str(meta.get("attribution", "")).strip():
        raise SystemExit("REFUSED: CC-BY sources need an 'attribution' string")
    return norm


def load_master(path: Path) -> np.ndarray:
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    icc = im.info.get("icc_profile")
    if icc:
        try:
            src = ImageCms.ImageCmsProfile(__import__("io").BytesIO(icc))
            if "srgb" not in (ImageCms.getProfileDescription(src) or "").lower():
                im = ImageCms.profileToProfile(im.convert("RGB"), src, ImageCms.createProfile("sRGB"),
                                               renderingIntent=ImageCms.Intent.PERCEPTUAL, outputMode="RGB")
        except Exception as exc:  # corrupt profile: treat as sRGB, but say so
            print(f"warning: ICC profile ignored ({exc})")
    im = im.convert("RGB")
    w, h = im.size
    if max(w, h) > MASTER_MAX:
        s = MASTER_MAX / max(w, h)
        im = im.resize((round(w * s), round(h * s)), Image.Resampling.LANCZOS)
    return np.asarray(im, dtype=np.uint8)


def exif_fov_y(path: Path, w: int, h: int) -> float | None:
    """Vertical FOV from the EXIF 35 mm-equivalent focal length (diagonal-matched), if present."""
    try:
        exif = Image.open(path).getexif().get_ifd(0x8769)
        f35 = float(exif.get(0xA405) or 0)
    except Exception:
        return None
    if f35 <= 0:
        return None
    h_mm = 43.2666 * h / math.hypot(w, h)
    return math.degrees(2 * math.atan(h_mm / 2 / f35))


def add_grain(bg: np.ndarray, orig: np.ndarray, hole: np.ndarray, scale: float, short: int,
              band: np.ndarray | None = None) -> np.ndarray:
    """When LaMa ran below master resolution, the filled area lacks the photo's fine grain. Re-inject
    luminance grain matched to the high-frequency energy of the surrounding photo (inside the hole only)."""
    if scale >= 0.95 or not hole.any():
        return bg
    sigma = 0.6 / scale
    lum = orig.mean(axis=2)
    hp = lum - cv2.GaussianBlur(lum, (0, 0), sigma)
    ring = dilate(hole, 0.03 * short) & ~hole
    if ring.sum() < 100:
        return bg
    target = float(np.std(hp[ring]))
    rng = np.random.default_rng(12345)
    noise = rng.standard_normal(hole.shape).astype(np.float32)
    noise = noise - cv2.GaussianBlur(noise, (0, 0), sigma)
    noise *= target / max(float(np.std(noise)), 1e-6)
    lum_bg = bg.mean(axis=2)
    region = band if band is not None and band.any() else hole
    existing = float(np.std((lum_bg - cv2.GaussianBlur(lum_bg, (0, 0), sigma))[region]))
    gain = max(0.0, (target**2 - existing**2)) ** 0.5 / max(target, 1e-6)
    w = cv2.GaussianBlur(erode(hole, 2).astype(np.float32), (0, 0), 2.0)
    return np.clip(bg + (noise * gain * w)[..., None], 0, 1).astype(np.float32)


def smooth_normals(n: np.ndarray, sigma: float) -> np.ndarray:
    if sigma <= 0:
        return n
    b = cv2.GaussianBlur(n.astype(np.float32), (0, 0), sigma)
    return (b / np.maximum(np.linalg.norm(b, axis=-1, keepdims=True), 1e-6)).astype(np.float32)


def lite_size(w: int, h: int) -> tuple[int, int]:
    """Contract v1.2 lite geometry: a quarter of the master, long side capped at 1280."""
    s = min(0.25, 1280.0 / max(w, h))
    return max(1, round(w * s)), max(1, round(h * s))


def tier_size(w: int, h: int, tier: int) -> tuple[int, int]:
    tw = min(tier, w)
    return tw, max(1, round(h * tw / w))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--photo", required=True, type=Path)
    ap.add_argument("--shot", required=True)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--config", type=Path)
    ap.add_argument("--meta", type=Path, required=True, help="JSON: url, author, licence[, attribution]")
    ap.add_argument("--report", type=Path, help="pipeline report JSON (default: <out>/../_reports/<shot>.json)")
    ap.add_argument("--sky-plate", type=Path, help="photo whose sky becomes an extra sky plate (v1.1)")
    ap.add_argument("--sky-plate-name", default="storm", help="plate name in scene.json skyPlates (not 'calm')")
    ap.add_argument("--sky-plate-meta", type=Path, help="JSON: url, author, licence[, attribution] of the plate")
    ap.add_argument("--allow-flagged", action="store_true",
                    help="continue although people/vehicles/signage were detected (records the override)")
    args = ap.parse_args()

    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    licence = check_licence(meta)
    plate_meta = plate_licence = None
    if args.sky_plate:
        if not args.sky_plate_meta:
            raise SystemExit("REFUSED: --sky-plate needs --sky-plate-meta")
        if args.sky_plate_name == "calm" or not re.fullmatch(r"[a-z][a-z0-9-]*", args.sky_plate_name):
            raise SystemExit("--sky-plate-name must be kebab-case and not 'calm'")
        plate_meta = json.loads(args.sky_plate_meta.read_text(encoding="utf-8"))
        plate_licence = check_licence(plate_meta)
    cfg = merge(DEFAULTS, json.loads(args.config.read_text(encoding="utf-8")) if args.config else {})
    args.out.mkdir(parents=True, exist_ok=True)
    import torch

    t_start = time.perf_counter()
    timings: dict[str, float] = {}
    vram: dict[str, float] = {}

    def lap(name: str, t0: float) -> float:
        timings[name] = round(time.perf_counter() - t0, 2)
        return time.perf_counter()

    t = time.perf_counter()
    master_u8 = load_master(args.photo)
    H, W = master_u8.shape[:2]
    short = min(H, W)
    master = master_u8.astype(np.float32) / 255.0
    dw, dh = max(1, round(W / 2)), max(1, round(H / 2))
    half_u8 = resize(master_u8, (dw, dh))
    half = half_u8.astype(np.float32) / 255.0
    t = lap("load", t)

    # ---- semantic segmentation first (flags people/vehicles early; gives sky for the fallback backend)
    torch.cuda.reset_peak_memory_stats()
    sem = models.run_oneformer(half_u8, (dw, dh), cfg["seg"]["shortEdge"])
    vram["oneformer"] = round(models.peak_mb(), 1)
    t = lap("segmentation", t)
    flagged = {k: v for k, v in sem.flags.items() if v >= cfg["seg"]["flagAreaFrac"]}
    if flagged and cfg["seg"]["failOnFlags"] and not args.allow_flagged:
        raise SystemExit(f"REFUSED: possible people/vehicles/signage detected {flagged}. Retouch or crop the "
                         "photo, or rerun with --allow-flagged after checking it by eye.")

    # ---- geometry
    gcfg = cfg["geometry"]
    backend = gcfg["backend"]
    if backend == "auto":
        backend = "moge" if models.moge_available() else "dav2"
    torch.cuda.reset_peak_memory_stats()
    if backend == "moge":
        geo = models.run_moge(half_u8, cfg["moge"]["resolutionLevel"], cfg["moge"]["fp16"])
    elif backend == "dav2":
        print("NOTE: MoGe-2 not available -> fallback Depth Anything V2 Small (relative depth, no metric scale)")
        fov = gcfg.get("fovYDeg") or exif_fov_y(args.photo, W, H) or gcfg["defaultFovYDeg"]
        sky_hard = sem.groups["sky"] > 0.5
        geo = models.run_dav2(half_u8, sky_hard, float(fov), gcfg["nearM"], gcfg["farM"], gcfg["inputShort"])
    else:
        raise SystemExit(f"unknown geometry backend {backend}")
    vram["geometry"] = round(models.peak_mb(), 1)
    t = lap("geometry", t)
    depth, normal, valid = geo.depth, geo.normal, geo.valid
    sky = ~valid
    fin = depth[valid]
    if fin.size < 0.01 * depth.size:
        raise SystemExit("geometry model returned (almost) no valid depth")
    near = float(f"{np.percentile(fin, 0.5):.4g}")
    far = float(f"{np.percentile(fin, 99.5):.4g}")
    if far <= near * 1.01:
        far = near * 1.5

    # ---- foreground layer
    fg_lo = np.zeros((dh, dw), bool)
    fg_rep = layers.FgReport()
    if cfg["fg"]["enabled"]:
        fg_lo, fg_rep = layers.select_foreground(depth, normal, valid, cfg["fg"], sem.groups["foliage"])
    has_fg = bool(fg_lo.any())
    alpha = None
    if has_fg:
        alpha = layers.refine_alpha(master, fg_lo, cfg["fg"])
        has_fg = bool((alpha > 0.5).any())
    t = lap("foreground", t)

    # ---- background inpaint (colour) + depth/normal fill
    lama_scale = 1.0
    if has_fg:
        hole = dilate(alpha > 0.01, cfg["inpaint"]["dilateFrac"] * short)
        torch.cuda.reset_peak_memory_stats()
        bg, lama_scale = models.run_lama(master_u8, hole, cfg["inpaint"]["maxSide"], cfg["inpaint"]["coarseSide"],
                                         int(cfg["inpaint"]["revealBandFrac"] * short))
        vram["lama"] = round(models.peak_mb(), 1)
        if cfg["fg"]["diffMatte"]["enabled"]:
            alpha = layers.diff_matte(master, bg, alpha, {**cfg["fg"]["diffMatte"], "featherPx": cfg["fg"]["featherPx"]})
            has_fg = bool((alpha > 0.5).any())
        if cfg["inpaint"]["grain"]:
            band = hole & ~erode(hole, int(cfg["inpaint"]["revealBandFrac"] * short))
            bg = add_grain(bg, master, hole, lama_scale, short, band)
        hole_lo = cv2.resize(hole.astype(np.uint8), (dw, dh), interpolation=cv2.INTER_AREA) > 0
        fg_depth, fg_normal = layers.fill_fg_depth(depth, normal, fg_lo)
        bg_depth, bg_normal, bg_sky = layers.fill_bg_depth(depth, normal, valid, hole_lo, fg_depth)
    else:
        bg = master
        bg_depth, bg_normal, bg_sky = depth, normal, sky
        hole = None
    bg_normal = np.where(bg_sky[..., None], np.array([0, 0, -1], np.float32), bg_normal)
    t = lap("inpaint", t)

    # ---- packed masks (half resolution, soft edges snapped to colour edges)
    gr = max(2, round(cfg["seg"]["guideRadiusFrac"] * min(dw, dh)))
    geps = float(cfg["seg"]["guideEps"])
    sky_soft = np.clip(guided_filter(half, sky.astype(np.float32), gr, geps), 0, 1)
    chans = [sky_soft]
    for name in ("foliage", "water", "hard"):
        g = np.clip(guided_filter(half, sem.groups[name], gr, geps), 0, 1) * (1.0 - sky_soft)
        chans.append(g)
    masks = np.stack(chans, axis=-1)
    drop_circles: list = []
    dcfg = cfg["masks"]["drops"]
    if dcfg["enabled"] and has_fg:
        from kdepth import drops
        a_half = resize(alpha, (dw, dh))
        dm, drop_circles = drops.drop_mask(half, a_half, dcfg)
        masks[..., 2] = np.maximum(masks[..., 2], dm * (1.0 - masks[..., 0]))
        dbg = (half * 255).astype(np.uint8).copy()
        for x, y, r in drop_circles:
            cv2.circle(dbg, (x, y), r, (255, 40, 40), 2)
        drop_debug = dbg
    else:
        drop_debug = None
    t = lap("masks", t)

    # ---- sky plates (contract v1.1)
    plates: dict[str, dict] = {}
    plate_imgs: dict[str, np.ndarray] = {}
    plate_rep: dict[str, dict] = {}
    scfg = cfg["sky"]
    sky_frac = float(sky.mean())
    if scfg["calm"] is True or (scfg["calm"] == "auto" and (sky_frac >= scfg["minSkyFrac"] or args.sky_plate)):
        if sky_frac < 0.002:
            raise SystemExit("calm sky plate requested but the scene has (almost) no sky")
        sky_master = cv2.resize(sky.astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST) > 0
        torch.cuda.reset_peak_memory_stats()
        plate_imgs["calm"], s_calm = skyplates.calm_plate(bg, sky_master, scfg)
        vram["skyCalm"] = round(models.peak_mb(), 1)
        plates["calm"] = {"color": {}, "source": "self"}
        plate_rep["calm"] = {"lamaScale": s_calm, "skyFrac": sky_frac}
    if args.sky_plate:
        pu8 = load_master(args.sky_plate)
        torch.cuda.reset_peak_memory_stats()
        img, horizon_v, rep_p = skyplates.foreign_plate(pu8, (W, H), scfg, scfg["flagFracMax"])
        vram["skyPlate"] = round(models.peak_mb(), 1)
        name = args.sky_plate_name
        plate_imgs[name] = img
        plates[name] = {"color": {}, "source": {
            "file": args.sky_plate.name, "url": plate_meta["url"], "author": plate_meta["author"],
            "licence": plate_licence,
            "attribution": plate_meta.get("attribution") or f"Photo by {plate_meta['author']} ({plate_licence})",
            "sha256": sha256(args.sky_plate)}, "horizonV": round(horizon_v, 4)}
        plate_rep[name] = rep_p
    if plates:
        t = lap("skyPlates", t)

    # ---- export (contract v1.2: lossy normals, quarter-res lossy masks, per-layer lite geometry)
    files: dict[str, int] = {}
    av = cfg["avif"]
    ex = cfg["export"]
    lite_wh = lite_size(W, H)
    for name, img in plate_imgs.items():
        plates[name]["color"] = {}
        top = resize(img, tier_size(W, H, 3840))
        if name != "calm":  # foreign plates carry their photographer's grain; calm matches the scene photo
            top = skyplates.denoise_plate(top, scfg["denoise"])
        for tier in (3840, 2560):
            fn = f"sky_{name}_{tier}.avif"
            files[fn] = encode.write_avif(args.out / fn, top if tier == 3840 else resize(top, tier_size(W, H, tier)),
                                          av["skyQ3840"] if tier == 3840 else av["skyQ"], tier == 3840,
                                          speed=av["speed"])
        plates[name]["color"] = {"3840": f"sky_{name}_3840.avif", "2560": f"sky_{name}_2560.avif",
                                 "1600": f"sky_{name}_2560.avif"}

    def write_geometry(prefix: str, d: np.ndarray, n: np.ndarray, sky_mask: np.ndarray) -> dict:
        codes = encode.encode_depth(d, near, far, sky_mask, ex["depthDropBits"])
        n_gl = encode.normals_to_gl(smooth_normals(n, ex["normalsBlurPx"]))
        files[f"{prefix}_depth.png"] = encode.write_depth_png(args.out / f"{prefix}_depth.png", codes)
        files[f"{prefix}_normals.webp"] = encode.write_normals_webp(args.out / f"{prefix}_normals.webp", n_gl,
                                                                    ex["normalsQ"])
        # lite: point-sampled depth codes (no mixed depths across edges; the engine upsamples joint-bilaterally)
        lite_codes = cv2.resize(codes, lite_wh, interpolation=cv2.INTER_NEAREST)
        n_lite = cv2.resize(n_gl, lite_wh, interpolation=cv2.INTER_AREA)
        n_lite /= np.maximum(np.linalg.norm(n_lite, axis=-1, keepdims=True), 1e-6)
        files[f"{prefix}_depth_lite.png"] = encode.write_depth_png(args.out / f"{prefix}_depth_lite.png", lite_codes)
        files[f"{prefix}_normals_lite.webp"] = encode.write_normals_webp(
            args.out / f"{prefix}_normals_lite.webp", n_lite, ex["normalsQ"])
        return {"depth": f"{prefix}_depth_lite.png", "normals": f"{prefix}_normals_lite.webp"}

    bg_lite = write_geometry("bg", bg_depth, bg_normal, bg_sky)
    fg_lite = None
    fg_rgba = None
    if has_fg:
        fg_rgb = layers.decontaminate(master, alpha)
        fg_rgba = np.concatenate([fg_rgb, alpha[..., None]], axis=-1)
        fg_lite = write_geometry("fg", fg_depth, fg_normal, np.zeros_like(sky))
    masks_q = resize(masks.astype(np.float32), (max(1, round(W / 4)), max(1, round(H / 4))))
    files["masks.webp"], mask_err = encode.write_masks_webp(args.out / "masks.webp", masks_q, ex["masksQ"])
    # colour tiers: the highest AVIF quality that keeps each tier inside its contract budget
    # (colour of all layers + that tier's geometry + masks), from qMax down in qStep steps
    geo_names = {"3840": ["bg_depth.png", "bg_normals.webp"] + (["fg_depth.png", "fg_normals.webp"] if has_fg else []),
                 "lite": ["bg_depth_lite.png", "bg_normals_lite.webp"]
                 + (["fg_depth_lite.png", "fg_normals_lite.webp"] if has_fg else [])}
    tier_q: dict[str, int] = {}
    for tier in TIERS:
        size = tier_size(W, H, tier)
        geo_b = sum(files[n] for n in geo_names["3840" if tier == 3840 else "lite"]) + files["masks.webp"]
        limit = BUDGET[tier] * av["budgetFill"]
        q = av["qMax3840"] if tier == 3840 else av["qMax"]
        bg_t = resize(bg, size)
        fg_t = resize(fg_rgba, size) if has_fg else None
        while True:
            yuv444 = tier == 3840 or av["yuv444All"]
            nb = encode.write_avif(args.out / f"bg_{tier}.avif", bg_t, q, yuv444, speed=av["speed"])
            nf = encode.write_avif(args.out / f"fg_{tier}.avif", fg_t, q, yuv444, alpha_quality=av["alphaQ"],
                                   speed=av["speed"]) if has_fg else 0
            if geo_b + nb + nf <= limit or q - av["qStep"] < av["qMin"]:
                break
            q -= av["qStep"]
        files[f"bg_{tier}.avif"] = nb
        if has_fg:
            files[f"fg_{tier}.avif"] = nf
        tier_q[str(tier)] = q
        if geo_b + nb + nf > BUDGET[tier]:
            print(f"WARNING: tier {tier} is {(geo_b + nb + nf) / 1e6:.2f} MB even at q{q} (budget {BUDGET[tier] / 1e6} MB)")
    files["poster.avif"] = encode.write_avif(args.out / "poster.avif", resize(master, tier_size(W, H, POSTER_W)),
                                             av["posterQ"], False, speed=av["speed"])
    t = lap("export", t)
    total_s = round(time.perf_counter() - t_start, 1)

    def tier_map(prefix: str) -> dict:
        return {str(tt): f"{prefix}_{tt}.avif" for tt in TIERS}

    layer_list = [{"id": "bg", "color": tier_map("bg"), "depth": "bg_depth.png", "normals": "bg_normals.webp",
                   "lite": bg_lite}]
    if has_fg:
        layer_list.append({"id": "fg", "color": tier_map("fg"), "depth": "fg_depth.png",
                           "normals": "fg_normals.webp", "alpha": "in-color", "lite": fg_lite})
    scene = {
        "contract": CONTRACT,
        "shotId": args.shot,
        "source": {"file": args.photo.name, "url": meta["url"], "author": meta["author"], "licence": licence,
                   "attribution": meta.get("attribution") or f"Photo by {meta['author']} ({licence})",
                   "sha256": sha256(args.photo)},
        "width": W, "height": H,
        "fovYDeg": round(geo.fov_y_deg, 2),
        "depth": {"encoding": "log-u16", "nearM": near, "farM": far},
        "layers": layer_list,
        "masks": "masks.webp",
        "poster": "poster.avif",
        "focusHints": cfg.get("focusHints", []),
        **({"skyPlates": plates} if plates else {}),
        "stats": {"moge": geo.backend, "inpaint": models.LAMA_ID if has_fg else "none", "seconds": total_s},
    }
    (args.out / "scene.json").write_text(json.dumps(scene, indent=2) + "\n", encoding="utf-8")

    report = {
        "shotId": args.shot, "photo": str(args.photo), "master": [W, H], "depthRes": [dw, dh],
        "timingsS": timings, "totalS": total_s, "peakVramMB": vram,
        "geometry": {"backend": geo.backend, "numTokens": geo.num_tokens, "fovYDeg": geo.fov_y_deg,
                     "validFrac": float(valid.mean())},
        "fg": {"present": has_fg, "areaFrac": fg_rep.area_frac, "maxDepthM": fg_rep.max_depth_m,
               "components": fg_rep.components},
        "masksMeanAbsErr": mask_err, "tierQuality": tier_q, "dropCircles": drop_circles, "lamaScale": lama_scale, "skyPlates": plate_rep, "segModel": models.SEG_ID, "segFlags": sem.flags,
        "allowFlagged": bool(args.allow_flagged and flagged),
        "files": files, "config": cfg,
        "normalsConvention": "OpenGL view space: +x right, +y up, +z toward the viewer; encoded n*0.5+0.5",
    }
    rp = args.report or (args.out.parent / "_reports" / f"{args.shot}.json")
    rp.parent.mkdir(parents=True, exist_ok=True)
    if drop_debug is not None:
        Image.fromarray(drop_debug).save(rp.with_name(f"{args.shot}_drops_debug.png"))
    if fg_rep.labels is not None:  # debug: candidate components (dim) and the selected foreground (bright)
        lab = fg_rep.labels
        rng = np.random.default_rng(7)
        pal = (rng.random((int(lab.max()) + 1, 3)) * 200 + 55).astype(np.uint8)
        pal[0] = 0
        vis = (pal[lab] * 0.45 + half_u8 * 0.25).astype(np.uint8)
        vis[fg_lo] = (pal[lab][fg_lo] * 0.6 + 100).clip(0, 255).astype(np.uint8)
        for c in fg_rep.components:
            ys, xs = np.nonzero(lab == c["label"])
            if len(ys) and c["areaFrac"] > 0.003:
                cv2.putText(vis, f"{c['label']}:{c['edgeFrac']:.2f}", (int(xs.mean()), int(ys.mean())),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
        Image.fromarray(vis).save(rp.with_name(f"{args.shot}_fg_debug.png"))
    rp.write_text(json.dumps(report, indent=2, default=float) + "\n", encoding="utf-8")
    print(json.dumps({"shot": args.shot, "seconds": total_s, "timings": timings, "peakVramMB": vram,
                      "fg": has_fg, "fgArea": round(fg_rep.area_frac, 4), "near": near, "far": far,
                      "fovY": scene["fovYDeg"], "flags": sem.flags, "report": str(rp)}, indent=1))


if __name__ == "__main__":
    main()
