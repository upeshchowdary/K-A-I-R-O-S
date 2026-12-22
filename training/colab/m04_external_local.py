"""M04 on outside rice datasets (never trained on), run locally with the exported ONNX model.

Same preprocessing and decision rule as training/colab/m04_paddy_triage.py. Exact copies of
training photos (sha256 in splits.csv) are dropped. Usage:
  python -I m04_external_local.py <bundle_dir> <extracted_root>
"""
import csv, hashlib, json, re, sys
from collections import Counter
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

bundle_dir, root = Path(sys.argv[1]), Path(sys.argv[2])
B = json.loads((bundle_dir / "m04_bundle.json").read_text(encoding="utf-8"))
CLASSES, PP, DEC = B["classes"], B["preprocess"], B["decision"]
T = B["calibration"]["temperature"]
sess = ort.InferenceSession(str(bundle_dir / "m04_model.onnx"), providers=["CPUExecutionProvider"])
train_sha = {r["sha256"] for r in csv.DictReader(open(bundle_dir / "splits.csv", newline=""))}

ALIASES = {"blast": "blast", "leaf_blast": "blast", "rice_blast": "blast", "riceblast": "blast",
           "brown_spot": "brown_spot", "brownspot": "brown_spot", "narrow_brown_spot": "narrow_brown_spot",
           "narrow_brown_leaf_spot": "narrow_brown_spot", "sheath_blight": "sheath_blight", "steath_blight": "sheath_blight",
           "tungro": "tungro", "rice_tungro": "tungro", "rice_turngo": "tungro", "turngo": "tungro",
           "leaf_scald": "leaf_scald", "leaf_scaled": "leaf_scald", "bacterial_leaf_blight": "bacterial_leaf_blight",
           "bacterial_blight": "bacterial_leaf_blight", "blb": "bacterial_leaf_blight", "healthy": "healthy", "normal": "healthy",
           "normal_leaf": "healthy", "healthy_leaf": "healthy", "healthy_rice_leaf": "healthy", "leaf_smut": "leaf_smut",
           "hispa": "hispa", "rice_hispa": "hispa", "tungro_virus": "tungro", "browon_spot": "brown_spot", "rice_turgro": "tungro", "shath_blight": "sheath_blight"}
norm = lambda s: re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")
MEAN, STD = np.array(PP["mean"], np.float32), np.array(PP["std"], np.float32)
SIDE, LONG, FILL = PP["pad"]["square"], PP["resize"]["long_side"], tuple(PP["pad"]["fill_rgb"])

def letterbox(p):
    im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
    s = LONG / max(im.size); w, h = max(1, round(im.width * s)), max(1, round(im.height * s))
    im = im.resize((w, h), Image.BICUBIC)
    c = Image.new("RGB", (SIDE, SIDE), FILL); c.paste(im, ((SIDE - w) // 2, (SIDE - h) // 2))
    return ((np.asarray(c, np.float32) / 255 - MEAN) / STD).transpose(2, 0, 1)

rows, skipped = [], Counter()
for p in root.rglob("*"):
    if p.suffix.lower() not in {".jpg", ".jpeg", ".png", ".bmp", ".webp"}:
        continue
    src = p.relative_to(root).parts[0] + (":white_bg" if "white background" in str(p).lower() else ":field" if "field background" in str(p).lower() else "")
    lab = next((ALIASES[norm(x)] for x in reversed(p.parts[:-1]) if norm(x) in ALIASES), None)
    if lab is None:
        skipped[f"{src}/{norm(p.parent.name)}"] += 1; continue
    if hashlib.sha256(p.read_bytes()).hexdigest() in train_sha:
        skipped["exact_copy_of_training_photo"] += 1; continue
    rows.append((p, lab, src))
print("photos:", Counter(s for _, _, s in rows), "| skipped:", dict(skipped.most_common(12)))

res = []
for i in range(0, len(rows), 32):
    batch = [r for r in rows[i:i + 32]]
    xs = []
    for p, _, _ in batch:
        try: xs.append(letterbox(p))
        except Exception: xs.append(None)
    ok = [j for j, x in enumerate(xs) if x is not None]
    if not ok: continue
    z = sess.run(None, {sess.get_inputs()[0].name: np.stack([xs[j] for j in ok])})[0]
    for j, zz in zip(ok, z):
        zs = zz / T; m = zs.max(); e = np.exp(zs - m); pr = e / e.sum(); energy = -T * (m + np.log(e.sum()))
        c = int(pr.argmax()); thr = DEC["class_thresholds"][CLASSES[c]]
        d = "UNSUPPORTED" if energy > DEC["energy_threshold"] else ("ACCEPTED_TRIAGE" if thr is not None and pr[c] >= thr else "UNCERTAIN")
        p, lab, src = batch[j]
        res.append({"src": src, "truth": lab, "pred": CLASSES[c], "p": float(pr[c]), "decision": d})

def summ(rs):
    if not rs: return None
    acc = [r for r in rs if r["decision"] == "ACCEPTED_TRIAGE"]
    return {"n": len(rs), "top1": round(np.mean([r["pred"] == r["truth"] for r in rs]), 3),
            "accepted_coverage": round(len(acc) / len(rs), 3),
            "accepted_precision": round(np.mean([r["pred"] == r["truth"] for r in acc]), 3) if acc else None,
            "unsupported": round(np.mean([r["decision"] == "UNSUPPORTED" for r in rs]), 3)}
out = {"overall": summ(res), "per_source": {s: summ([r for r in res if r["src"] == s]) for s in sorted({r["src"] for r in res})},
       "per_class": {c: {**summ([r for r in res if r["truth"] == c]),
                         "confused_with": dict(Counter(r["pred"] for r in res if r["truth"] == c and r["pred"] != c).most_common(3))}
                     for c in sorted({r["truth"] for r in res})}}
print(json.dumps(out, indent=1))
Path(root / "m04_external_local.json").write_text(json.dumps(out, indent=1))
