"""Debug sheet for a scene folder: colour, depth (colourised), normals, masks, fg alpha, inpainted bg,
plus 100% crops around the foreground silhouette (original | bg inpaint | fg over checker).

usage: python preview.py <sceneDir> [--out sheet.png] [--crops N]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

TILE_W = 900


def load(path: Path, mode: str | None = None) -> np.ndarray:
    im = Image.open(path)
    if mode:
        im = im.convert(mode)
    return np.asarray(im)


def colourise_depth(v: np.ndarray) -> np.ndarray:
    sky = v == 65535
    t = (v.astype(np.float32) / 65534.0)
    rgb = cv2.applyColorMap(np.clip(t * 255, 0, 255).astype(np.uint8), cv2.COLORMAP_TURBO)[..., ::-1].copy()
    rgb[sky] = (20, 20, 20)
    return rgb


def fit(img: np.ndarray, w: int = TILE_W) -> np.ndarray:
    if img.ndim == 2:
        img = np.repeat(img[..., None], 3, axis=2)
    if img.shape[2] == 4:
        img = img[..., :3]
    h = round(img.shape[0] * w / img.shape[1])
    return cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)


def label(img: np.ndarray, text: str) -> np.ndarray:
    out = img.copy()
    cv2.rectangle(out, (0, 0), (min(out.shape[1], 12 + 11 * len(text)), 26), (0, 0, 0), -1)
    cv2.putText(out, text, (6, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1, cv2.LINE_AA)
    return out


def checker(h: int, w: int, s: int = 16) -> np.ndarray:
    y, x = np.mgrid[0:h, 0:w]
    c = (((y // s) + (x // s)) % 2).astype(np.float32)
    return (np.stack([c] * 3, -1) * 0.35 + 0.4)


def grid(tiles: list[np.ndarray], cols: int) -> np.ndarray:
    rows = []
    for i in range(0, len(tiles), cols):
        row = tiles[i:i + cols]
        h = max(t.shape[0] for t in row)
        row = [np.pad(t, ((0, h - t.shape[0]), (0, 0), (0, 0))) for t in row]
        while len(row) < cols:
            row.append(np.zeros_like(row[0]))
        rows.append(np.concatenate(row, axis=1))
    return np.concatenate(rows, axis=0)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("scene", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--crops", type=int, default=3)
    ap.add_argument("--photo", type=Path, help="original photo for the 100% crops (default: bg poster tier)")
    args = ap.parse_args()
    d = args.scene
    sc = json.loads((d / "scene.json").read_text(encoding="utf-8"))
    layers = {l["id"]: l for l in sc["layers"]}
    bg = load(d / layers["bg"]["color"]["3840"], "RGB")
    poster = load(d / sc["poster"], "RGB")
    tiles = [label(fit(poster), "poster (original)"), label(fit(bg), "bg 3840 (inpainted)"),
             label(fit(colourise_depth(load(d / layers["bg"]["depth"]))), "bg depth (log, turbo)"),
             label(fit(load(d / layers["bg"]["normals"], "RGB")), "bg normals (GL)")]
    m = load(d / sc["masks"], "RGBA")
    tiles += [label(fit(m[..., 0]), "mask R sky"), label(fit(m[..., 1]), "mask G foliage"),
              label(fit(m[..., 2]), "mask B water"), label(fit(m[..., 3]), "mask A rock/hard")]
    for name, pl in (sc.get("skyPlates") or {}).items():
        img = fit(load(d / pl["color"]["3840"], "RGB"))
        hv = pl.get("horizonV")
        if hv is not None:  # where the plate's own horizon sat
            y = int(hv * img.shape[0])
            img[max(0, y - 1):y + 1] = (255, 60, 60)
        sky = cv2.resize(m[..., 0], (img.shape[1], img.shape[0]), interpolation=cv2.INTER_LINEAR)[..., None]
        bgf = cv2.resize(bg, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_AREA)
        blend = (bgf.astype(np.float32) * (1 - sky / 255.0) + img * (sky / 255.0)).astype(np.uint8)
        tiles += [label(img, f"sky plate '{name}'" + (f" horizonV {hv}" if hv is not None else "")),
                  label(blend, f"bg + '{name}' by mask R")]
    crops = []
    if "fg" in layers:
        fg = load(d / layers["fg"]["color"]["3840"], "RGBA").astype(np.float32) / 255
        a = fg[..., 3:]
        comp = fg[..., :3] * a + (bg.astype(np.float32) / 255) * (1 - a)
        over_chk = fg[..., :3] * a + checker(*a.shape[:2]) * (1 - a)
        tiles += [label(fit(colourise_depth(load(d / layers["fg"]["depth"]))), "fg depth"),
                  label(fit((a[..., 0] * 255).astype(np.uint8)), "fg alpha"),
                  label(fit((over_chk * 255).astype(np.uint8)), "fg over checker"),
                  label(fit((comp * 255).astype(np.uint8)), "fg over bg (recomposite)")]
        # 100% crops on the silhouette (where alpha crosses 0.5), spread across the edge
        orig = load(args.photo, "RGB") if args.photo else None
        if orig is not None and orig.shape[1] != bg.shape[1]:
            orig = cv2.resize(orig, (bg.shape[1], bg.shape[0]), interpolation=cv2.INTER_AREA)
        edge = (cv2.morphologyEx((a[..., 0] > 0.5).astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3))) > 0)
        ys, xs = np.nonzero(edge)
        cs = 300
        if len(ys):
            idx = np.linspace(0, len(ys) - 1, args.crops + 2).astype(int)[1:-1]
            order = np.argsort(ys * 0 + xs)  # left->right spread
            for i in idx:
                y, x = ys[order[i]], xs[order[i]]
                y0 = int(np.clip(y - cs // 2, 0, bg.shape[0] - cs))
                x0 = int(np.clip(x - cs // 2, 0, bg.shape[1] - cs))
                sl = (slice(y0, y0 + cs), slice(x0, x0 + cs))
                row = []
                if orig is not None:
                    row.append(label(orig[sl], f"photo @{x0},{y0}"))
                row += [label(bg[sl], "bg inpaint 100%"),
                        label((over_chk[sl] * 255).astype(np.uint8), "fg/checker 100%"),
                        label((a[sl][..., 0] * 255).astype(np.uint8)[..., None].repeat(3, 2), "alpha 100%")]
                crops.append(np.concatenate(row, axis=1))
    # 100 % horizon-seam crops: each sky plate composited over bg by mask R at 3840, along the skyline
    for name, pl in (sc.get("skyPlates") or {}).items():
        plate = load(d / pl["color"]["3840"], "RGB")
        if plate.shape[:2] != bg.shape[:2]:
            plate = cv2.resize(plate, (bg.shape[1], bg.shape[0]), interpolation=cv2.INTER_LANCZOS4)
        r = cv2.resize(m[..., 0], (bg.shape[1], bg.shape[0]), interpolation=cv2.INTER_LINEAR)[..., None] / 255.0
        comp = (bg * (1 - r) + plate * r).astype(np.uint8)
        sky = r[..., 0] > 0.5
        cols = np.linspace(0.1, 0.9, args.crops) * bg.shape[1]
        cs = 300
        row = []
        for x in cols.astype(int):
            col = sky[:, x]
            y = int(np.argmin(col)) if (~col).any() else bg.shape[0] // 2  # first non-sky row
            y0 = int(np.clip(y - cs // 2, 0, bg.shape[0] - cs))
            x0 = int(np.clip(x - cs // 2, 0, bg.shape[1] - cs))
            row += [label(bg[y0:y0 + cs, x0:x0 + cs], f"bg @{x0},{y0}"),
                    label(comp[y0:y0 + cs, x0:x0 + cs], f"bg+'{name}' seam 100%")]
        crops.append(np.concatenate(row, axis=1))
    sheet = grid(tiles, 4)
    if crops:
        cw = max(c.shape[1] for c in crops)
        crops = [np.pad(c, ((4, 4), (0, cw - c.shape[1]), (0, 0))) for c in crops]
        block = np.concatenate(crops, axis=0)
        if block.shape[1] < sheet.shape[1]:
            block = np.pad(block, ((0, 0), (0, sheet.shape[1] - block.shape[1]), (0, 0)))
        else:
            sheet = np.pad(sheet, ((0, 0), (0, block.shape[1] - sheet.shape[1]), (0, 0)))
        sheet = np.concatenate([sheet, block], axis=0)
    out = args.out or (d.parent / f"_preview_{sc['shotId']}.png")
    Image.fromarray(sheet.astype(np.uint8)).save(out)
    print(out)


if __name__ == "__main__":
    main()
