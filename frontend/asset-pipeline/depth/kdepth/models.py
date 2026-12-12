"""Model runners: MoGe-2 (geometry), LaMa big-lama (inpaint), OneFormer ADE20K (semantic masks).

Every runner loads its model, runs, and frees GPU memory before returning so that the three
models never share the 8 GB of VRAM at the same time.
"""
from __future__ import annotations

import gc
import math
import os
import pickle
import types
import zipfile
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import torch
import torch.nn.functional as F

TOOLS_HOME = Path(os.environ.get("KAIROS_DEPTH_HOME", Path.home() / "kairos-tools" / "depth"))
WEIGHTS = TOOLS_HOME / "weights"

MOGE_ID = "moge-2-vitl-normal"
MOGE_FILE = WEIGHTS / "moge-2-vitl-normal" / "model.pt"
LAMA_ID = "big-lama"
LAMA_ZIP = WEIGHTS / "big-lama" / "big-lama.zip"
LAMA_CKPT = WEIGHTS / "big-lama" / "big-lama" / "models" / "best.ckpt"
LAMA_GEN = WEIGHTS / "big-lama" / "big-lama-generator.safetensors"
DAV2_ID = "depth-anything-v2-small"
DAV2_DIR = WEIGHTS / "depth-anything-v2-small"
SEG_ID = "oneformer_ade20k_swin_large"
SEG_DIR = WEIGHTS / "oneformer_ade20k_swin_large"


def device() -> torch.device:
    if not torch.cuda.is_available():
        raise SystemExit("CUDA GPU required (torch.cuda.is_available() is False)")
    return torch.device("cuda")


def free_gpu() -> None:
    gc.collect()
    torch.cuda.empty_cache()


def peak_mb() -> float:
    return torch.cuda.max_memory_allocated() / 2**20


# ----------------------------------------------------------------------------- MoGe-2
@dataclass
class Geometry:
    depth: np.ndarray    # (h, w) float32 metres, inf = sky / invalid
    normal: np.ndarray   # (h, w, 3) float32, OpenCV camera space (x right, y down, z forward)
    valid: np.ndarray    # (h, w) bool
    fov_y_deg: float
    num_tokens: int
    backend: str


def run_moge(rgb: np.ndarray, resolution_level: int = 9, use_fp16: bool = True) -> Geometry:
    """rgb: (h, w, 3) uint8 at the depth resolution. Outputs are at that resolution."""
    from moge.model.v2 import MoGeModel

    if not MOGE_FILE.exists():
        raise SystemExit(f"MoGe-2 weights missing: {MOGE_FILE}")
    dev = device()
    model = MoGeModel.from_pretrained(str(MOGE_FILE)).to(dev).eval()
    img = torch.from_numpy(rgb).to(dev).permute(2, 0, 1).float() / 255.0
    lo, hi = model.num_tokens_range
    num_tokens = int(lo + (resolution_level / 9) * (hi - lo))
    with torch.inference_mode():
        out = model.infer(img, num_tokens=num_tokens, use_fp16=use_fp16, apply_mask=True)
    depth = out["depth"].float().cpu().numpy()
    normal = out["normal"].float().cpu().numpy()
    valid = out["mask"].cpu().numpy().astype(bool)
    # pipeline convention: OpenCV camera axes, normals facing the camera (n_z < 0 for visible surfaces)
    if valid.any() and float(np.median(normal[valid][:, 2])) > 0:
        normal = -normal
    K = out["intrinsics"].float().cpu().numpy()  # normalised: fy in units of image height
    fov_y = math.degrees(2.0 * math.atan(0.5 / float(K[1, 1])))
    del model, out, img
    free_gpu()
    return Geometry(depth=depth, normal=normal, valid=valid & np.isfinite(depth), fov_y_deg=fov_y,
                    num_tokens=num_tokens, backend=MOGE_ID)


def moge_available() -> bool:
    try:
        import moge.model.v2  # noqa: F401
    except Exception:
        return False
    return MOGE_FILE.exists()


# ----------------------------------------------------------------------------- Depth Anything V2 Small (fallback)
def normals_from_depth(depth: np.ndarray, fov_y_deg: float, smooth_px: float = 1.5) -> np.ndarray:
    """Camera-space normals (OpenCV axes, facing the camera) from a depth map and a pinhole FOV."""
    h, w = depth.shape
    fy = 0.5 * h / math.tan(math.radians(fov_y_deg) / 2)
    fx = fy
    z = cv2.GaussianBlur(depth.astype(np.float32), (0, 0), smooth_px)
    u = (np.arange(w, dtype=np.float32) - (w - 1) / 2) / fx
    v = (np.arange(h, dtype=np.float32) - (h - 1) / 2) / fy
    P = np.stack([u[None, :] * z, v[:, None] * z, z], axis=-1)
    du = np.gradient(P, axis=1)
    dv = np.gradient(P, axis=0)
    n = np.cross(du, dv)
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-8)
    flip = (n * P).sum(-1) > 0
    n[flip] *= -1
    return n.astype(np.float32)


def run_dav2(rgb: np.ndarray, sky: np.ndarray, fov_y_deg: float, near_m: float, far_m: float,
             input_short: int = 770) -> Geometry:
    """Relative (affine-invariant) disparity from Depth Anything V2 Small, mapped to a pseudo-metric depth
    range [near_m, far_m] (inverse-depth linear). Sky comes from the segmentation model."""
    from transformers import AutoModelForDepthEstimation

    if not DAV2_DIR.exists():
        raise SystemExit(f"Depth Anything V2 Small weights missing: {DAV2_DIR}")
    dev = device()
    model = AutoModelForDepthEstimation.from_pretrained(str(DAV2_DIR)).to(dev).eval()
    h, w = rgb.shape[:2]
    s = input_short / min(h, w)
    iw, ih = int(round(w * s / 14)) * 14, int(round(h * s / 14)) * 14
    x = cv2.resize(rgb, (iw, ih), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC).astype(np.float32) / 255
    x = (x - np.array([0.485, 0.456, 0.406], np.float32)) / np.array([0.229, 0.224, 0.225], np.float32)
    t = torch.from_numpy(x).permute(2, 0, 1)[None].to(dev)
    with torch.inference_mode(), torch.autocast("cuda", dtype=torch.float16):
        d0 = model(pixel_values=t).predicted_depth
        d1 = model(pixel_values=torch.flip(t, dims=[3])).predicted_depth.flip(dims=[2])
        disp = ((d0 + d1) / 2)[None].float()
        disp = F.interpolate(disp, size=(h, w), mode="bicubic", align_corners=False)[0, 0].cpu().numpy()
    del model, t
    free_gpu()
    valid = ~sky
    lo, hi = np.percentile(disp[valid], 1.0), np.percentile(disp[valid], 99.5)
    tt = np.clip((disp - lo) / max(hi - lo, 1e-6), 0.0, 1.0)
    inv = 1.0 / far_m + tt * (1.0 / near_m - 1.0 / far_m)
    depth = (1.0 / inv).astype(np.float32)
    depth[sky] = np.inf
    normal = normals_from_depth(np.where(sky, far_m, depth), fov_y_deg)
    return Geometry(depth=depth, normal=normal, valid=valid, fov_y_deg=fov_y_deg, num_tokens=0, backend=DAV2_ID)


# ----------------------------------------------------------------------------- LaMa
class _Stub(dict):
    """Inert stand-in for non-tensor objects pickled in the Lightning checkpoint (callbacks, omegaconf)."""

    def __init__(self, *a, **k):  # noqa: D401
        pass

    def __setstate__(self, state):
        pass

    def append(self, x):
        pass

    def extend(self, x):
        pass


class _RestrictedUnpickler(pickle.Unpickler):
    """Only torch / OrderedDict globals are resolved; everything else becomes an inert _Stub, so loading
    the official Lightning checkpoint can never execute foreign code."""

    def find_class(self, module, name):
        if module.startswith("torch") or (module == "collections" and name == "OrderedDict") or (
                module == "builtins" and name in ("set", "frozenset", "slice", "complex")):
            return super().find_class(module, name)
        return _Stub


def _extract_lama_generator() -> None:
    """One-off: official big-lama.zip -> generator-only safetensors (safe to load afterwards)."""
    from safetensors.torch import save_file

    if not LAMA_CKPT.exists():
        if not LAMA_ZIP.exists():
            raise SystemExit(f"big-lama weights missing: {LAMA_ZIP}")
        with zipfile.ZipFile(LAMA_ZIP) as z:
            z.extractall(LAMA_ZIP.parent)
    pm = types.ModuleType("restricted_pickle")
    pm.Unpickler = _RestrictedUnpickler  # type: ignore[attr-defined]
    pm.load = lambda f, **kw: _RestrictedUnpickler(f, **kw).load()  # type: ignore[attr-defined]
    ckpt = torch.load(str(LAMA_CKPT), map_location="cpu", weights_only=False, pickle_module=pm)
    sd = ckpt["state_dict"]
    gen = {k[len("generator."):]: v.contiguous() for k, v in sd.items() if k.startswith("generator.")}
    save_file(gen, str(LAMA_GEN))


def _load_lama(dev: torch.device):
    from safetensors.torch import load_file

    from .lama_ffc import build_big_lama

    if not LAMA_GEN.exists():
        _extract_lama_generator()
    gen = load_file(str(LAMA_GEN))
    model = build_big_lama()
    missing, unexpected = model.load_state_dict(gen, strict=False)
    if missing or unexpected:
        raise RuntimeError(f"big-lama state_dict mismatch: missing={missing[:5]} unexpected={unexpected[:5]}")
    return model.to(dev).eval()


def _lama_pass(model, dev, img: np.ndarray, mask: np.ndarray, max_side: int) -> tuple[np.ndarray, float]:
    """One LaMa pass on img (h,w,3 float 0..1) at a scale where the long side <= max_side. Returns the
    fill upscaled to (h,w) (only meaningful inside mask) and the scale."""
    ch, cw = mask.shape
    s = min(1.0, max_side / max(ch, cw))
    sw, sh = max(8, int(round(cw * s))), max(8, int(round(ch * s)))
    small = cv2.resize(img, (sw, sh), interpolation=cv2.INTER_AREA)
    smask = cv2.resize(mask.astype(np.float32), (sw, sh), interpolation=cv2.INTER_AREA) > 0.0
    pw, ph = (8 - sw % 8) % 8, (8 - sh % 8) % 8
    with torch.inference_mode():  # fp32: big-lama overflows in fp16 (black output)
        x = torch.from_numpy(np.ascontiguousarray(small)).permute(2, 0, 1)[None].to(dev)
        m = torch.from_numpy(smask.astype(np.float32))[None, None].to(dev)
        x = F.pad(x, (0, pw, 0, ph), mode="reflect")
        m = F.pad(m, (0, pw, 0, ph), mode="reflect")
        y = model(torch.cat([x * (1 - m), m], dim=1))
        y = y[0, :, :sh, :sw].permute(1, 2, 0).float().cpu().numpy()
    y = np.where(smask[..., None], y, small)
    up = cv2.resize(y, (cw, ch), interpolation=cv2.INTER_CUBIC if s < 1 else cv2.INTER_NEAREST)
    return np.clip(up, 0.0, 1.0), s


def run_lama(rgb: np.ndarray, mask: np.ndarray, max_side: int, coarse_side: int = 1024,
             band_px: int = 0) -> tuple[np.ndarray, float]:
    """Inpaint rgb (H,W,3 uint8) inside mask (H,W bool) on the mask's bounding box plus context.

    Large holes make LaMa (Fourier convolutions) repeat texture in a visible lattice. So, when band_px > 0
    and the hole is wider than 2*band_px: pass 1 fills the whole hole at a coarse scale (structure only),
    pass 2 re-fills only the outer band of the hole (band_px wide, the part a parallax move can reveal) at
    up to max_side, conditioned on the real background outside and the coarse fill inside.
    Returns (image float32 0..1 with the hole filled, scale of the pass that produced the visible band)."""
    from .imgops import erode

    H, W = mask.shape
    ys, xs = np.nonzero(mask)
    out = rgb.astype(np.float32) / 255.0
    if len(ys) == 0:
        return out, 1.0
    bh, bw = ys.max() - ys.min() + 1, xs.max() - xs.min() + 1
    margin = int(max(0.35 * max(bh, bw), 0.12 * min(H, W)))
    y0, y1 = max(0, ys.min() - margin), min(H, ys.max() + margin + 1)
    x0, x1 = max(0, xs.min() - margin), min(W, xs.max() + margin + 1)
    crop = out[y0:y1, x0:x1]
    cmask = mask[y0:y1, x0:x1]
    dev = device()
    model = _load_lama(dev)
    inner = erode(cmask, band_px) if band_px > 0 else np.zeros_like(cmask)
    if inner.any() and max(cmask.shape) > coarse_side:
        coarse, _ = _lama_pass(model, dev, crop, cmask, coarse_side)
        band = cmask & ~inner
        img2 = np.where(inner[..., None], coarse, crop)
        side = max_side
        while True:
            try:
                fine, s = _lama_pass(model, dev, img2, band, side)
                break
            except torch.OutOfMemoryError:
                free_gpu()
                if side <= 1024:
                    raise
                side = int(side * 0.8)
                print(f"LaMa: out of GPU memory, retrying the band pass at {side}px")
        # the coarse interior is never revealed by the capped camera moves; low-pass it so LaMa's lattice
        # texture cannot read as a pattern if a debug view or an extreme move ever shows it
        sig = max(2.0, 0.004 * min(cmask.shape))
        soft = cv2.GaussianBlur(coarse, (0, 0), sig)
        wi = cv2.GaussianBlur(erode(inner, int(2 * sig)).astype(np.float32), (0, 0), sig)[..., None]
        coarse = coarse * (1 - wi) + soft * wi
        if not np.isfinite(fine).all():
            raise RuntimeError("LaMa produced non-finite values")
        fill = np.where(inner[..., None], coarse, fine)
    else:
        fill, s = _lama_pass(model, dev, crop, cmask, max_side)
    del model
    free_gpu()
    out[y0:y1, x0:x1] = np.where(cmask[..., None], fill, crop)
    return out, s


# ----------------------------------------------------------------------------- OneFormer ADE20K
# ADE20K (150 classes, 0-based ids as in shi-labs/oneformer_ade20k_swin_large config.json id2label)
ADE_GROUPS: dict[str, list[str]] = {
    "sky": ["sky"],
    # G: vegetation that sways (wind) or reads as crop/grass
    "foliage": ["tree", "grass", "plant", "field", "flower", "palm", "flora"],
    # B: water surfaces (flow)
    "water": ["water", "sea", "river", "lake", "waterfall", "swimming pool", "fountain"],
    # A: rock and hard ground (no sway, no flow)
    "hard": ["rock", "mountain", "earth", "sand", "road", "sidewalk", "path", "dirt track", "land", "hill",
             "floor", "stairs", "stairway", "step", "bridge", "wall", "fence", "pier", "runway", "bulletin board",
             "building", "house", "hovel", "skyscraper", "tower", "column"],
}
FLAG_CLASSES = ["person", "car", "truck", "bus", "van", "minibike", "bicycle", "airplane", "boat", "ship",
                "signboard", "poster", "trade name", "screen", "crt screen", "television receiver"]


def _match(label: str, names: list[str]) -> bool:
    parts = [p.strip() for p in label.lower().split(",")]
    return any(n in parts for n in names)


@dataclass
class Semantic:
    groups: dict[str, np.ndarray]   # name -> (h, w) float32 probability at the requested size
    flags: dict[str, float]         # flagged class -> area fraction (argmax)
    seg_size: tuple[int, int]
    flag_map: np.ndarray | None = None  # (h, w) bool, pixels whose argmax is a flagged class


def run_oneformer(rgb: np.ndarray, out_size: tuple[int, int], short_edge: int = 640) -> Semantic:
    from transformers import OneFormerForUniversalSegmentation, OneFormerProcessor

    if not SEG_DIR.exists():
        raise SystemExit(f"OneFormer weights missing: {SEG_DIR}")
    dev = device()
    processor = OneFormerProcessor.from_pretrained(str(SEG_DIR), repo_path=str(SEG_DIR))  # class metadata local, no hub call
    model = OneFormerForUniversalSegmentation.from_pretrained(str(SEG_DIR)).to(dev).eval()
    h, w = rgb.shape[:2]
    s = short_edge / min(h, w)
    small = cv2.resize(rgb, (int(round(w * s)), int(round(h * s))), interpolation=cv2.INTER_AREA)
    inputs = processor(images=small, task_inputs=["semantic"], return_tensors="pt",
                       do_resize=False)
    inputs = {k: (v.to(dev) if hasattr(v, "to") else v) for k, v in inputs.items()}
    with torch.inference_mode():
        out = model(**inputs)
        cls = out.class_queries_logits.softmax(-1)[0, :, :-1]      # (Q, C)
        msk = out.masks_queries_logits.sigmoid()[0]                # (Q, h', w')
        sem = torch.einsum("qc,qhw->chw", cls, msk)                 # (C, h', w')
        sem = F.interpolate(sem[None], size=small.shape[:2], mode="bilinear", align_corners=False)[0]
        prob = sem / sem.sum(0, keepdim=True).clamp_min(1e-6)
        prob = F.interpolate(prob[None], size=(out_size[1], out_size[0]), mode="bilinear",
                             align_corners=False)[0]
        argmax = prob.argmax(0)
        id2label = model.config.id2label
        groups: dict[str, np.ndarray] = {}
        for name, names in ADE_GROUPS.items():
            ids = [int(i) for i, lab in id2label.items() if _match(lab, names)]
            groups[name] = prob[ids].sum(0).float().cpu().numpy() if ids else np.zeros(out_size[::-1], np.float32)
        flags: dict[str, float] = {}
        total = float(argmax.numel())
        flag_map = torch.zeros_like(argmax, dtype=torch.bool)
        for i, lab in id2label.items():
            if _match(lab, FLAG_CLASSES):
                hit = argmax == int(i)
                frac = float(hit.sum()) / total
                if frac > 0:
                    flags[lab] = frac
                    flag_map |= hit
        flag_map_np = flag_map.cpu().numpy()
    del model, out, inputs, prob, sem
    free_gpu()
    return Semantic(groups=groups, flags=flags, seg_size=(small.shape[1], small.shape[0]), flag_map=flag_map_np)
