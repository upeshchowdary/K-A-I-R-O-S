import time
def mendeley_zip(ds, ver, dest, tries=40):
    """Mendeley's zip service sometimes answers 502 (JSON, not a zip): wait and retry, then check the zip."""
    for i in range(tries):
        subprocess.run(["wget", "-q", "-O", str(dest), f"https://data.mendeley.com/public-api/zip/{ds}/download/{ver}"])
        if Path(dest).exists() and Path(dest).stat().st_size > 1_000_000 and open(dest, "rb").read(2) == b"PK":
            return True
        print(f"Mendeley {ds} not ready (try {i + 1}); waiting 90 s"); time.sleep(90)
    return False
from collections import Counter
model.to(DEVICE)  # the export step moved it to the CPU
EXTERNAL = {  # name -> (Mendeley id, version)
    "bd5": ("sjkptpgv79", 1),            # RiceLeafDisease-BD5, field smartphone photos
    "dhanshomadhan": ("znsxdctwtt", 1),  # Dhan-Shomadhan, field + white background
    "riceleafbd": ("kx9rx8p2mz", 1),     # RiceLeafBD, Sylhet and Dhaka fields
    "riceleaf06": ("4sdw6gstgs", 1),     # RiceLeaf-06-2777
    "bactfungal": ("hx6f852hw4", 2),     # Rice Leaf Bacterial and Fungal Disease Dataset
}
EXT_ALIASES = {  # normalised folder name -> canonical label; anything else is reported and skipped
    "blast": "blast", "leaf_blast": "blast", "rice_blast": "blast", "riceblast": "blast",
    "brown_spot": "brown_spot", "brownspot": "brown_spot", "brown_spots": "brown_spot",
    "narrow_brown_spot": "narrow_brown_spot", "narrow_brown_leaf_spot": "narrow_brown_spot",
    "sheath_blight": "sheath_blight", "steath_blight": "sheath_blight", "sheath_blight_rhizoctonia_solani": "sheath_blight",
    "tungro": "tungro", "rice_tungro": "tungro", "rice_turngo": "tungro", "turngo": "tungro",
    "leaf_scald": "leaf_scald", "leaf_scaled": "leaf_scald",
    "bacterial_leaf_blight": "bacterial_leaf_blight", "bacterial_blight": "bacterial_leaf_blight", "blb": "bacterial_leaf_blight",
    "bacterialblight": "bacterial_leaf_blight",
    "healthy": "healthy", "normal": "healthy", "normal_leaf": "healthy", "healthy_leaf": "healthy",
    "healthy_rice_leaf": "healthy", "leaf_smut": "leaf_smut", "hispa": "hispa", "rice_hispa": "hispa",
}
EXT = Path("/content/external")
if not EXT.exists():
    EXT.mkdir()
    for name, (ds, ver) in EXTERNAL.items():
        z = EXT / f"{name}.zip"
        if not mendeley_zip(ds, ver, z):
            print("download failed:", name); continue
        (EXT / name).mkdir()
        subprocess.run(["7z", "x", "-y", "-bd", f"-o{EXT / name}", str(z)], stdout=subprocess.DEVNULL)
        z.unlink()
    for _ in range(3):
        for inner in [*EXT.rglob("*.zip"), *EXT.rglob("*.7z"), *EXT.rglob("*.rar")]:
            subprocess.run(["7z", "x", "-y", "-bd", f"-o{inner.parent}", str(inner)], stdout=subprocess.DEVNULL)
            inner.unlink()

ext_files, skipped = [], {}
for p in EXT.rglob("*"):
    if p.suffix.lower() not in IMG_EXT or any(norm(x) in EXCLUDE_FOLDERS for x in p.parts):
        continue
    lab = EXT_ALIASES.get(norm(p.parent.name)) or next((EXT_ALIASES[norm(x)] for x in reversed(p.parts[:-1]) if norm(x) in EXT_ALIASES), None)
    if lab is None or lab not in CLASSES:
        key = f"{p.relative_to(EXT).parts[0]}/{norm(p.parent.name)}"
        skipped[key] = skipped.get(key, 0) + 1
        continue
    ext_files.append((p, lab, p.relative_to(EXT).parts[0]))
print("external images by source:", {s: sum(1 for _, _, x in ext_files if x == s) for s in EXTERNAL})
print("skipped folders (not a class this model has):", skipped)

def ext_inspect(item):
    p, lab, src = item
    try:
        im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
    except Exception:
        return None
    th = im.copy(); th.thumbnail((256, 256))
    return {"path": str(p), "label": lab, "source": src, "phash": int(str(imagehash.phash(th)), 16),
            "u8": letterbox(im)}
with ThreadPoolExecutor(8) as ex:
    ext = [r for r in ex.map(ext_inspect, ext_files) if r]
# drop near-copies of anything the model was trained, calibrated or tested on
EH = np.array([r["phash"] for r in ext], dtype=np.uint64)
near = np.zeros(len(ext), bool)
for s0 in range(0, len(ext), 64):
    x = (EH[s0:s0 + 64, None, None] ^ H8[None, :, :]).view(np.uint8).reshape(-1, N, 8, 8)
    near[s0:s0 + 64] = (POP[x].sum(-1).min(-1) <= NEAR_DUP_BITS).any(1)
print("external photos that copy training photos (removed):", int(near.sum()), "of", len(ext))
ext = [r for r, n_ in zip(ext, near) if not n_]

ze = np.concatenate([run_np(np.stack([to_input(r["u8"]) for r in ext[i:i + 64]])) for i in range(0, len(ext), 64)])
pe, ee = softmax(ze / TEMP, 1), -TEMP * logsumexp(ze / TEMP, 1)
ye = np.array([CLASSES.index(r["label"]) for r in ext]); pred_e = pe.argmax(1)
dec_e = [decide(a, b)[0] for a, b in zip(pe, ee)]
acc_e = np.array([d_ == "ACCEPTED_TRIAGE" for d_ in dec_e])
present = sorted(set(ye))
ext_report = {
    "n": int(len(ye)), "removed_near_copies": int(near.sum()),
    "top1_accuracy": float((pred_e == ye).mean()),
    "macro_f1_present_classes": float(f1_score(ye, pred_e, labels=present, average="macro")),
    "accepted_coverage": float(acc_e.mean()),
    "accepted_precision": float((pred_e[acc_e] == ye[acc_e]).mean()) if acc_e.any() else None,
    "unsupported_rate": float(np.mean([d_ == "UNSUPPORTED" for d_ in dec_e])),
    "per_source": {}, "per_class": {},
}
for s in sorted({r["source"] for r in ext}):
    m = np.array([r["source"] == s for r in ext])
    ext_report["per_source"][s] = {"n": int(m.sum()), "top1": float((pred_e[m] == ye[m]).mean()),
                                   "accepted_coverage": float(acc_e[m].mean()),
                                   "accepted_precision": float((pred_e[m & acc_e] == ye[m & acc_e]).mean()) if (m & acc_e).any() else None}
for c in present:
    m = ye == c
    ext_report["per_class"][CLASSES[c]] = {"n": int(m.sum()), "recall": float((pred_e[m] == c).mean()),
                                           "accepted_precision": float((pred_e[m & acc_e] == c).mean()) if (m & acc_e).any() else None,
                                           "top_confusions": {CLASSES[k]: int(v) for k, v in
                                                              sorted(Counter(pred_e[m][pred_e[m] != c]).items(), key=lambda kv: -kv[1])[:3]}}
print(json.dumps({k: v for k, v in ext_report.items() if k not in ("per_class",)}, indent=1))
print(json.dumps(ext_report["per_class"], indent=1))
Path(OUT_DIR, "m04_external_eval.json").write_text(json.dumps(ext_report, indent=1))
with zipfile.ZipFile(Path(OUT_DIR) / "m04_bundle.zip", "a", zipfile.ZIP_DEFLATED) as z:
    z.write(Path(OUT_DIR) / "m04_external_eval.json", "m04_external_eval.json")
