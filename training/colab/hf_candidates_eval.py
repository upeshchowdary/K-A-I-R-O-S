# %% [markdown]
# # Eye: honest test of pretrained Hugging Face plant-disease models (Colab)
#
# The owner asked why we fine-tune our own paddy model instead of using pretrained plant-disease
# models from the Hugging Face Hub. This notebook measures the five best Hub candidates (chosen on
# 2026-12-22 from their model cards and configs) on photos **none of them was tuned on by us**:
#
# * **PlantDoc test split** (CC BY 4.0, github.com/pratikkayal/PlantDoc-Dataset): 13 crops, field
#   photos from the web. Used for crop and disease accuracy on non-rice crops.
# * **Rice external tests** (CC BY 4.0, Mendeley Data, never used in our M04 training):
#   RiceLeafBD (sjkptpgv79 v1; field photos, Dhaka, 2024; Blast, Narrow Brown Spot, Sheath Blight,
#   Tungro, Normal Leaf) and Dhan-Shomadhan (znsxdctwtt v1; Brown Spot, Leaf Scald, Blast, Tungro,
#   Sheath Blight; "field background" and "white background" halves reported separately).
#
# Candidates (see CANDIDATE_META below for licences, data and sources):
# 1. `ixrbhii` multi-crop system: 2 crop detectors + one ConvNeXt-S disease model per crop (42 crops).
# 2. `Huyt/rice-leaf-disease-efficientnet-b0`: 17 rice classes.
# 3. `MHkhan50/plantdoc-efficientnet-b0-selective-advice`: 3-seed PlantDoc ensemble with abstention.
# 4. `imageomics/bioclip-2`: biology CLIP. Zero-shot rows plus linear probes.
# 5. `PlantNet/simdinov2-vit-large-pn22m-in1k`: plant self-supervised ViT-L. Linear probes only.
#
# **Rules of honesty built in**
# * Every model label is mapped to (crop, condition) by an explicit table in this file. A label the
#   table does not know is printed loudly and scored as wrong; nothing is fuzzy-matched.
# * "Disease accuracy" means crop AND condition are both right.
# * "Precision 90%" picks the confidence threshold on one random half and measures on the other half
#   (repeated N_SPLITS times). The oracle threshold on the full set is also given but is optimistic.
# * A model shown photos of a crop it does not cover gets an "out-of-scope false accept" rate: the
#   share of those photos it still answers above its own 90%-precision threshold.
# * Linear-probe rows learn from labelled in-domain photos (PlantDoc train, or one rice set), so they
#   are not comparable one-to-one with the ready-made classifiers. They show what each backbone could
#   give us if we trained only a small head on top.
# * Known contamination risks (stated, not measurable here): MHkhan50 was trained on PlantDoc train,
#   so its PlantDoc test score is in-distribution. ixrbhii trained on LeafNet + own photos, and Huyt on
#   an unnamed "Rice Leaf Disease Images" compilation; neither lists its sources, so either may have
#   seen PlantDoc or the Mendeley rice photos. Treat a surprisingly high score as a warning.
#
# **Before you run:** Runtime -> Change runtime type -> T4 GPU (CPU works, slower). Run all cells.
# Downloads about 3.1 GB of data (PlantDoc 0.96 GB, Dhan-Shomadhan 2.1 GB, RiceLeafBD 22 MB) and about
# 2.5 GB of weights. Results go to Drive: /content/drive/MyDrive/kairos/runs/hf-candidates/.

# %%
# ---- Configuration (edit here only) ----
RUN_NAME = "hf-candidates"
OUT_DIR = f"/content/drive/MyDrive/kairos/runs/{RUN_NAME}"
LOCAL_FALLBACK_OUT = f"/content/{RUN_NAME}-out"  # used only if Drive cannot be mounted
DATA_DIR = "/content/data"
CACHE_DIR = "/content/cache"  # downscaled copies, so each full-size photo is decoded once
PLANTDOC_ZIP = "https://github.com/pratikkayal/PlantDoc-Dataset/archive/refs/heads/master.zip"
RICE_EXTERNAL = True  # False: PlantDoc only
MENDELEY_RICE = {"bd5": ("sjkptpgv79", 1), "dhan": ("znsxdctwtt", 1)}  # CC BY 4.0, no login
CANDIDATES = [  # drop entries to skip them; the two ViT-L backbones are the slowest
    "ixrbhii_multicrop",
    "huyt_rice_effb0",
    "mhkhan50_plantdoc_effb0x3",
    "bioclip2",
    "plantnet_simdinov2_l",
]
PRECISION_TARGET = 0.90
MIN_ANSWERED = 10  # a threshold must keep at least this many photos
N_SPLITS = 50  # random calibrate/measure half splits
LATENCY_IMAGES = 32  # original full-size photos, batch 1, decode + preprocess + model
BATCH = 32
NUM_WORKERS = 2
CACHE_SHORT_SIDE = 448  # every model resizes to <= 288 px afterwards, so this loses nothing
DROP_PLANTDOC_TEST_DUPLICATES = True  # PlantDoc test contains copies of train photos
PHASH_MAX_DIST = 4  # perceptual-hash distance counted as "same photo"
QUICK = False  # True: at most 40 photos per dataset (smoke test only, numbers meaningless)
SEED = 20261222

# %%
import subprocess
import sys

subprocess.run([sys.executable, "-m", "pip", "install", "-q", "timm>=1.0.9", "open_clip_torch>=2.24",
                "transformers>=4.48", "huggingface_hub>=0.24", "safetensors", "scikit-learn",
                "imagehash", "pandas"], check=True)

# %%
import hashlib
import json
import os
import re
import shutil
import statistics
import time
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import torch
import torch.nn.functional as F
from PIL import Image, ImageOps
from torchvision import transforms as T

Image.MAX_IMAGE_PIXELS = None
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
torch.manual_seed(SEED)
IMAGENET_MEAN, IMAGENET_STD = (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)
IMG_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}

if Path("/kaggle/working").exists():  # Kaggle background job: saved outputs live in /kaggle/working
    LOCAL_FALLBACK_OUT = f"/kaggle/working/{RUN_NAME}-out"
try:
    from google.colab import drive  # type: ignore

    drive.mount("/content/drive")
    OUT = Path(OUT_DIR)
except Exception as exc:  # not on Colab, or Drive refused
    print(f"Drive not mounted ({exc}); writing to {LOCAL_FALLBACK_OUT}")
    OUT = Path(LOCAL_FALLBACK_OUT)
OUT.mkdir(parents=True, exist_ok=True)
Path(DATA_DIR).mkdir(parents=True, exist_ok=True)
Path(CACHE_DIR).mkdir(parents=True, exist_ok=True)
print("device:", DEVICE, torch.cuda.get_device_name(0) if DEVICE == "cuda" else "")


def fetch(url, dest):
    dest = Path(dest)
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    tmp = dest.with_suffix(dest.suffix + ".part")
    subprocess.run(["curl", "-fL", "--retry", "3", "-sS", "-o", str(tmp), url], check=True)
    tmp.rename(dest)
    return dest


def open_rgb(path):
    with Image.open(path) as im:
        return ImageOps.exif_transpose(im).convert("RGB")


def cached_copy(src):
    dst = Path(CACHE_DIR) / (hashlib.md5(str(src).encode()).hexdigest() + ".png")
    if not dst.exists():
        im = open_rgb(src)
        w, h = im.size
        if min(w, h) > CACHE_SHORT_SIDE:
            s = CACHE_SHORT_SIDE / min(w, h)
            im = im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
        im.save(dst)
    return str(dst)


def list_images(root):
    return sorted(p for p in Path(root).rglob("*") if p.is_file() and p.suffix.lower() in IMG_EXT)


# %% [markdown]
# ## Data: PlantDoc (field photos of 13 crops) and the two Mendeley rice sets
#
# Truth tables are written out in full. The canonical crop names are lower-case English; bell
# pepper is recorded as `capsicum` (same species as chilli). Condition names follow our M04 rice
# vocabulary where they overlap (blast = leaf blast; neck_blast is a different answer).

# %%
PLANTDOC_TRUTH = {  # PlantDoc folder -> (crop, condition)
    "Apple Scab Leaf": ("apple", "scab"),
    "Apple leaf": ("apple", "healthy"),
    "Apple rust leaf": ("apple", "rust"),  # cedar apple rust
    "Bell_pepper leaf": ("capsicum", "healthy"),
    "Bell_pepper leaf spot": ("capsicum", "bacterial_spot"),  # PlantVillage "Pepper bell Bacterial spot"
    "Blueberry leaf": ("blueberry", "healthy"),
    "Cherry leaf": ("cherry", "healthy"),
    "Corn Gray leaf spot": ("maize", "gray_leaf_spot"),
    "Corn leaf blight": ("maize", "northern_leaf_blight"),  # PlantDoc's corn blight is NLB
    "Corn rust leaf": ("maize", "common_rust"),
    "Peach leaf": ("peach", "healthy"),
    "Potato leaf early blight": ("potato", "early_blight"),
    "Potato leaf late blight": ("potato", "late_blight"),
    "Raspberry leaf": ("raspberry", "healthy"),
    "Soyabean leaf": ("soybean", "healthy"),
    "Squash Powdery mildew leaf": ("squash", "powdery_mildew"),
    "Strawberry leaf": ("strawberry", "healthy"),
    "Tomato Early blight leaf": ("tomato", "early_blight"),
    "Tomato Septoria leaf spot": ("tomato", "septoria_leaf_spot"),
    "Tomato leaf": ("tomato", "healthy"),
    "Tomato leaf bacterial spot": ("tomato", "bacterial_spot"),
    "Tomato leaf late blight": ("tomato", "late_blight"),
    "Tomato leaf mosaic virus": ("tomato", "mosaic_virus"),
    "Tomato leaf yellow virus": ("tomato", "yellow_leaf_curl_virus"),
    "Tomato mold leaf": ("tomato", "leaf_mold"),
    "Tomato two spotted spider mites leaf": ("tomato", "spider_mites"),  # train split only
    "grape leaf": ("grape", "healthy"),
    "grape leaf black rot": ("grape", "black_rot"),
}
BD5_TRUTH = {  # RiceLeafBD folder -> condition (crop is rice)
    "Blast": "blast", "Narrow_Brown_Spot": "narrow_brown_spot", "Normal_Leaf": "healthy",
    "Sheath_Blight": "sheath_blight", "Tungro": "tungro",
}
DHAN_TRUTH = {  # Dhan-Shomadhan folder (spaces collapsed, lower-case; typos are the authors') -> condition
    "browon spot": "brown_spot", "brown spot": "brown_spot", "leaf scaled": "leaf_scald",
    "rice blast": "blast", "rice turgro": "tungro", "rice tungro": "tungro",
    "sheath blight": "sheath_blight", "shath blight": "sheath_blight",
}
DHAN_BACKGROUND = {"field background": "field", "white background": "white"}
OUR_RICE_CLASSES = ["bacterial_leaf_blight", "blast", "brown_spot", "healthy", "hispa", "leaf_scald",
                    "leaf_smut", "narrow_brown_spot", "neck_blast", "sheath_blight", "tungro"]


def norm_folder(name):
    return " ".join(name.split()).lower()


def extract_zip(zpath, dest, keep=lambda n: True):
    with zipfile.ZipFile(zpath) as z:
        for m in z.infolist():
            if keep(m.filename):
                z.extract(m, dest)


def extract_rar(rar, dest):
    tries = [["unrar", "x", "-o+", "-inul", str(rar), str(dest) + "/"],
             ["7z", "x", "-y", "-bd", f"-o{dest}", str(rar)],
             ["bsdtar", "-xf", str(rar), "-C", str(dest)]]
    for attempt in range(2):
        for cmd in tries:
            if shutil.which(cmd[0]) and subprocess.run(cmd, capture_output=True).returncode == 0:
                return
        if attempt == 0:
            subprocess.run("apt-get -qq update && apt-get -qq install -y unrar libarchive-tools > /dev/null",
                           shell=True, check=False)
    raise RuntimeError(f"could not extract {rar}: install unrar, 7z (with RAR) or bsdtar")


REC = {}  # dataset key -> list of records
SKIPPED = Counter()

# PlantDoc
pd_root = Path(DATA_DIR) / "plantdoc"
if not (pd_root / "done").exists():
    z = fetch(PLANTDOC_ZIP, Path(DATA_DIR) / "plantdoc.zip")
    extract_zip(z, pd_root, keep=lambda n: "/train/" in n or "/test/" in n)
    (pd_root / "done").touch()
for split in ("train", "test"):
    split_dir = next(pd_root.glob(f"*/{split}"))
    rows = []
    for p in list_images(split_dir):
        folder = p.relative_to(split_dir).parts[0]
        if folder not in PLANTDOC_TRUTH:
            SKIPPED[f"plantdoc_{split}:unknown_folder:{folder}"] += 1
            continue
        crop, cond = PLANTDOC_TRUTH[folder]
        rows.append({"path": str(p), "crop": crop, "condition": cond, "label": folder, "group": p.stem})
    REC[f"plantdoc_{split}"] = rows

# Rice external sets
if RICE_EXTERNAL:
    bd_root = Path(DATA_DIR) / "bd5"
    if not (bd_root / "done").exists():
        ds, ver = MENDELEY_RICE["bd5"]
        z = fetch(f"https://data.mendeley.com/public-api/zip/{ds}/download/{ver}", Path(DATA_DIR) / "bd5.zip")
        extract_zip(z, bd_root)
        for rar in bd_root.rglob("*.rar"):
            extract_rar(rar, rar.parent)
        (bd_root / "done").touch()
    rows = []
    for p in list_images(bd_root):
        folder = p.parent.name
        if folder not in BD5_TRUTH:
            SKIPPED[f"rice_bd5:unknown_folder:{folder}"] += 1
            continue
        m = re.match(r"(IMG\d{12})", p.stem)  # IMG + YYYYMMDDHHMM: same-minute bursts share a group
        rows.append({"path": str(p), "crop": "rice", "condition": BD5_TRUTH[folder], "label": folder,
                     "group": f"{folder}:{m.group(1) if m else p.stem}"})
    REC["rice_bd5"] = rows

    dh_root = Path(DATA_DIR) / "dhan"
    if not (dh_root / "done").exists():
        ds, ver = MENDELEY_RICE["dhan"]
        z = fetch(f"https://data.mendeley.com/public-api/zip/{ds}/download/{ver}", Path(DATA_DIR) / "dhan.zip")
        extract_zip(z, dh_root)
        for _ in range(2):  # in case a later version nests archives
            for inner in list(dh_root.rglob("*.zip")):
                extract_zip(inner, inner.parent)
                inner.unlink()
            for rar in list(dh_root.rglob("*.rar")):
                extract_rar(rar, rar.parent)
                rar.unlink()
        (dh_root / "done").touch()
    rows = {"field": [], "white": []}
    for p in list_images(dh_root):
        cls, bg = norm_folder(p.parent.name), norm_folder(p.parent.parent.name)
        if cls not in DHAN_TRUTH or bg not in DHAN_BACKGROUND:
            SKIPPED[f"rice_dhan:unknown_folder:{p.parent.parent.name}/{p.parent.name}"] += 1
            continue
        rows[DHAN_BACKGROUND[bg]].append({"path": str(p), "crop": "rice", "condition": DHAN_TRUTH[cls],
                                          "label": f"{DHAN_BACKGROUND[bg]}/{cls}", "group": p.stem})
    REC["rice_dhan_field"], REC["rice_dhan_white"] = rows["field"], rows["white"]

if QUICK:
    rng = np.random.default_rng(SEED)
    REC = {k: [v[i] for i in sorted(rng.choice(len(v), min(40, len(v)), replace=False))] for k, v in REC.items()}

# Downscaled cache, decoded once in parallel. Unreadable files are dropped and counted, never guessed.
def safe_cache(path):
    try:
        return cached_copy(path)
    except Exception as exc:
        print(f"unreadable, skipped: {path} ({exc})")
        return None


with ThreadPoolExecutor(8) as ex:
    for key in list(REC):
        caches = list(ex.map(safe_cache, [r["path"] for r in REC[key]]))
        for r, c in zip(REC[key], caches):
            r["cache"] = c
        SKIPPED[f"{key}:unreadable"] += sum(c is None for c in caches)
        REC[key] = [r for r in REC[key] if r["cache"] is not None]
SKIPPED = Counter({k: v for k, v in SKIPPED.items() if v})

# Drop PlantDoc test photos that are copies of train photos (exact bytes or near-identical pixels)
PLANTDOC_DUPES = []
if DROP_PLANTDOC_TEST_DUPLICATES:
    import imagehash

    def md5_file(p):
        return hashlib.md5(Path(p).read_bytes()).hexdigest()

    def phash_bits(p):
        with Image.open(p) as im:
            return imagehash.phash(im).hash.flatten()

    with ThreadPoolExecutor(8) as ex:
        tr_md5 = set(ex.map(md5_file, [r["path"] for r in REC["plantdoc_train"]]))
        tr_ph = np.stack(list(ex.map(phash_bits, [r["cache"] for r in REC["plantdoc_train"]])))
        te_md5 = list(ex.map(md5_file, [r["path"] for r in REC["plantdoc_test"]]))
        te_ph = np.stack(list(ex.map(phash_bits, [r["cache"] for r in REC["plantdoc_test"]])))
    dist = (te_ph[:, None, :] != tr_ph[None, :, :]).sum(-1).min(1)
    keep = []
    for r, h, d in zip(REC["plantdoc_test"], te_md5, dist):
        if h in tr_md5 or d <= PHASH_MAX_DIST:
            PLANTDOC_DUPES.append({"path": r["path"], "label": r["label"], "exact": h in tr_md5, "phash_dist": int(d)})
        else:
            keep.append(r)
    REC["plantdoc_test"] = keep

DATASET_COUNTS = {k: {"n": len(v), "per_label": dict(Counter(r["label"] for r in v))} for k, v in REC.items()}
print(json.dumps({k: v["n"] for k, v in DATASET_COUNTS.items()}, indent=1))
print("PlantDoc test photos dropped as copies of train photos:", len(PLANTDOC_DUPES))
if SKIPPED:
    print("Skipped (unknown folders):", dict(SKIPPED))

# %% [markdown]
# ## Label mapping tables (review these)
#
# Each model label -> (crop, condition). `None` as condition means "no disease answer". Labels for
# crops that never occur in our test sets keep their own names; they are wrong by crop anyway.

# %%
# ixrbhii crop detectors: label -> canonical crop
IX_CROP_MAP = {
    "Apple": "apple", "Apricot": "apricot", "Banana": "banana", "Betel": "betel", "Bitter Gourd": "bitter_gourd",
    "Black Pepper": "black_pepper", "Bottle Gourd": "bottle_gourd", "Brinjal": "brinjal", "Cashew": "cashew",
    "Cassava": "cassava", "Cherry": "cherry", "Chrysanthemum": "chrysanthemum", "Citrus (Orange / Lemon)": "citrus",
    "Coconut": "coconut", "Coffee": "coffee", "Cucumber": "cucumber",
    "Cucurbit (Pumpkin / Melon)": "cucurbit",  # strict: not counted as PlantDoc "squash" (detector has Squash too)
    "Custard Apple": "custard_apple", "Fig": "fig", "Grape": "grape", "Guava": "guava", "Loquat": "loquat",
    "Maize": "maize", "Mango": "mango", "Mulberry": "mulberry", "Okra": "okra", "Papaya": "papaya", "Peach": "peach",
    "Pear": "pear",
    "Pepper": "capsicum",  # LeafNet "Pepper" = Capsicum (PlantVillage bell pepper); same species as chilli
    "Pomegranate": "pomegranate", "Potato": "potato", "Raspberry": "raspberry", "Rice": "rice",
    "Ridge Gourd": "ridge_gourd", "Rose": "rose", "Snake Gourd": "snake_gourd", "Sorghum": "sorghum",
    "Soybean": "soybean", "Squash": "squash", "Strawberry": "strawberry", "Sugarcane": "sugarcane", "Tea": "tea",
    "Tomato": "tomato", "Walnut": "walnut", "Watermelon": "watermelon",
}
# Detector label -> per-crop disease repo (None: no disease model; Mulberry's model tells varieties)
IX_DISEASE_REPO = {
    "Apple": "apple", "Apricot": "apricot", "Banana": "banana", "Betel": "betel", "Bitter Gourd": "bitter-gourd",
    "Black Pepper": "black-pepper", "Bottle Gourd": "bottle-gourd", "Brinjal": "brinjal", "Cashew": "cashew",
    "Cassava": "cassava", "Cherry": "cherry", "Chrysanthemum": "chrysanthemum", "Citrus (Orange / Lemon)": "citrus",
    "Coconut": "coconut", "Coffee": "coffee", "Cucumber": "cucumber", "Cucurbit (Pumpkin / Melon)": "cucurbit",
    "Custard Apple": "custard-apple", "Fig": "fig", "Grape": "grape", "Guava": "guava", "Loquat": "loquat",
    "Maize": "maize", "Mango": "mango", "Mulberry": None, "Okra": "okra", "Papaya": "papaya", "Peach": "peach",
    "Pear": "pear", "Pepper": None, "Pomegranate": "pomegranate", "Potato": "potato", "Raspberry": None,
    "Rice": "rice", "Ridge Gourd": "ridge-gourd", "Rose": "rose", "Snake Gourd": "snake-gourd", "Sorghum": None,
    "Soybean": "soybean", "Squash": None, "Strawberry": "strawberry", "Sugarcane": "sugarcane", "Tea": "tea",
    "Tomato": "tomato", "Walnut": "walnut", "Watermelon": "watermelon",
}
IX_NO_OVERRIDE = {"Apple", "Mango", "Cashew", "Cherry", "Strawberry", "Rose"}  # from the model card's flow
# Disease labels for every crop that occurs in our test sets (canonical crop -> label -> condition)
IX_DISEASE_MAP = {
    "rice": {"Bacterial Blight": "bacterial_leaf_blight", "Bacterial Leaf Streak": "bacterial_leaf_streak",
             "Bacterial Panicle Blight": "bacterial_panicle_blight", "Blast": "blast", "Brown Spot": "brown_spot",
             "Dead Heart": "dead_heart", "Downy Mildew": "downy_mildew", "Healthy": "healthy", "Hispa": "hispa",
             "Leaf Scald": "leaf_scald", "Narrow Brown Leaf Spot": "narrow_brown_spot", "Neck Blast": "neck_blast",
             "Sheath Blight": "sheath_blight", "Tungro": "tungro"},
    "tomato": {"Bacterial Spot": "bacterial_spot", "Early Blight": "early_blight", "Fusarium Wilt": "fusarium_wilt",
               "Healthy": "healthy", "Late Blight": "late_blight", "Leaf Miner": "leaf_miner", "Leaf Mold": "leaf_mold",
               "Mosaic Virus": "mosaic_virus", "Septoria Leaf Spot": "septoria_leaf_spot",
               "Spider Mites": "spider_mites", "Target Spot": "target_spot", "Verticillium Wilt": "verticillium_wilt",
               "Yellow Leaf Curl Virus": "yellow_leaf_curl_virus"},
    "maize": {"Common Rust": "common_rust", "Fall Armyworm": "fall_armyworm", "Grasshopper Damage": "grasshopper_damage",
              "Gray Leaf Spot": "gray_leaf_spot", "Healthy": "healthy", "Holcus Leaf Spot": "holcus_leaf_spot",
              "Leaf Beetle": "leaf_beetle", "Lethal Necrosis": "lethal_necrosis", "Streak Virus": "streak_virus",
              "Northern Leaf Blight": "northern_leaf_blight", "Smut": "smut"},
    "potato": {"Early Blight": "early_blight", "Healthy": "healthy", "Late Blight": "late_blight"},
    "apple": {"Apple Scab & Rust": "scab_and_rust",  # strict: matches neither "scab" nor "rust"
              "Gray Spot": "gray_spot", "Apple Scab": "scab", "Brown Spot": "brown_spot",
              "Alternaria Leaf Spot": "alternaria_leaf_spot", "Healthy": "healthy",
              "Marssonina Blotch": "marssonina_blotch", "Root Rot / Collar Rot": "root_rot"},
    "cherry": {"Leaf Scorch": "leaf_scorch", "Healthy": "healthy", "Powdery Mildew": "powdery_mildew",
               "Brown Spot": "brown_spot", "Purple Spot": "purple_spot", "Shot Hole": "shot_hole"},
    "grape": {"Anthracnose": "anthracnose", "Bacterial Rot": "bacterial_rot", "Black Rot": "black_rot",
              "Brown Spot": "brown_spot", "Downy Mildew": "downy_mildew", "Esca Black Measles": "esca",
              "Healthy": "healthy", "Leaf Blight": "leaf_blight", "Mites": "mites", "Powdery Mildew": "powdery_mildew",
              "Shot Hole": "shot_hole"},
    "peach": {"Bacterial Spot": "bacterial_spot", "Brown Rot": "brown_rot", "Healthy": "healthy",
              "Leaf Curl": "leaf_curl"},
    "soybean": {"Downy Mildew": "downy_mildew", "Frogeye Leaf Spot": "frogeye_leaf_spot", "Healthy": "healthy",
                "Mosaic Virus": "mosaic_virus", "Rust": "rust", "Septoria Brown Spot": "septoria_brown_spot"},
    "strawberry": {"Healthy": "healthy", "Leaf Scorch": "leaf_scorch", "Anthracnose": "anthracnose"},
}
HUYT_MAP = {  # all crop = rice
    "Bacterial Blight": "bacterial_leaf_blight", "Bacterial Streak": "bacterial_leaf_streak", "Bakanae": "bakanae",
    "Brown Spot": "brown_spot", "False Smut": "false_smut", "Grassy Stunt Virus": "grassy_stunt",
    "Healthy": "healthy", "Hispa": "hispa", "Leaf Blast": "blast", "Leaf Scald": "leaf_scald",
    "Narrow Brown Spot": "narrow_brown_spot", "Neck Blast": "neck_blast", "Ragged Stunt Virus": "ragged_stunt",
    "Sheath Blight": "sheath_blight", "Sheath Rot": "sheath_rot", "Stem Rot": "stem_rot", "Tungro": "tungro",
}
# MHkhan50 emits the exact PlantDoc folder names (checked against its config.json), so PLANTDOC_TRUTH
# is its mapping table; load_mhkhan() asserts every class is a key there.

MAPPING_PROBLEMS = defaultdict(set)  # model -> labels missing from its table (scored wrong)


def check_table(model, labels, table):
    missing = [l for l in labels if l not in table]
    if missing:
        MAPPING_PROBLEMS[model].update(missing)
        print(f"!!! {model}: labels missing from the mapping table (scored as wrong): {missing}")


# %% [markdown]
# ## Metrics

# %%
def selective(correct, conf, target=PRECISION_TARGET, min_n=MIN_ANSWERED):
    """Largest set of most-confident answers whose precision >= target. Cuts never split ties."""
    correct, conf = np.asarray(correct, float), np.asarray(conf, float)
    n = len(conf)
    if n == 0:
        return {"threshold": None, "coverage": 0.0, "precision": None, "n_answered": 0}
    order = np.argsort(-conf, kind="stable")
    cs, ok = conf[order], correct[order]
    prec = np.cumsum(ok) / np.arange(1, n + 1)
    for k in range(n, max(min_n, 1) - 1, -1):
        if prec[k - 1] >= target and (k == n or cs[k - 1] > cs[k]):
            return {"threshold": float(cs[k - 1]), "coverage": k / n, "precision": float(prec[k - 1]), "n_answered": k}
    return {"threshold": None, "coverage": 0.0, "precision": None, "n_answered": 0}


def split_half(correct, conf, target=PRECISION_TARGET, n_splits=N_SPLITS, seed=SEED):
    correct, conf = np.asarray(correct, float), np.asarray(conf, float)
    n = len(conf)
    if n < 4:
        return None
    rng = np.random.default_rng(seed)
    covs, precs, none = [], [], 0
    for _ in range(n_splits):
        perm = rng.permutation(n)
        a, b = perm[: n // 2], perm[n // 2:]
        cal = selective(correct[a], conf[a], target, max(MIN_ANSWERED // 2, 5))
        if cal["threshold"] is None:
            covs.append(0.0)
            none += 1
            continue
        m = conf[b] >= cal["threshold"]
        covs.append(float(m.mean()))
        if m.any():
            precs.append(float(correct[b][m].mean()))
    return {"coverage_mean": float(np.mean(covs)),
            "precision_mean": float(np.mean(precs)) if precs else None,
            "precision_p10": float(np.percentile(precs, 10)) if precs else None,
            "splits_without_threshold": none, "n_splits": n_splits}


def score(records, preds, vocab=None):
    crop_ok = np.array([p["crop"] == r["crop"] for r, p in zip(records, preds)])
    dis_ok = np.array([p["crop"] == r["crop"] and p["condition"] is not None and p["condition"] == r["condition"]
                       for r, p in zip(records, preds)])
    conf = np.array([p["conf"] for p in preds], float)
    out = {"n": len(records), "crop_acc": float(crop_ok.mean()) if len(records) else None,
           "disease_acc": float(dis_ok.mean()) if len(records) else None}
    if vocab is not None:
        cov = np.array([(r["crop"], r["condition"]) in vocab for r in records])
        out["n_covered"] = int(cov.sum())
        out["disease_acc_covered"] = float(dis_ok[cov].mean()) if cov.any() else None
        out["uncovered_truth_classes"] = sorted({r["label"] for r, c in zip(records, cov) if not c})
    out["oracle_at_target"] = selective(dis_ok, conf)
    out["split_half_at_target"] = split_half(dis_ok, conf)
    per = defaultdict(list)
    for r, ok in zip(records, dis_ok):
        per[r["label"]].append(ok)
    out["per_class_disease_acc"] = {k: {"n": len(v), "acc": float(np.mean(v))} for k, v in sorted(per.items())}
    conf_pairs = Counter((r["label"], f'{p["crop"]}/{p["condition"]}') for r, p, ok in zip(records, preds, dis_ok) if not ok)
    out["top_confusions"] = [[t, pr, c] for (t, pr), c in conf_pairs.most_common(10)]
    unm = sorted({p["raw"] for p in preds if p.get("unmapped")})
    if unm:
        out["unmapped_raw_labels"] = unm
    return out, dis_ok, conf


def out_of_scope(preds, threshold):
    conf = np.array([p["conf"] for p in preds], float)
    return {"n": len(preds), "threshold_from_in_scope": threshold,
            "false_accept_at_threshold": float((conf >= threshold).mean()) if threshold is not None and len(conf) else None,
            "share_conf_ge_0.5": float((conf >= 0.5).mean()) if len(conf) else None,
            "median_conf": float(np.median(conf)) if len(conf) else None}


# %% [markdown]
# ## Model wrappers

# %%
import timm
from huggingface_hub import hf_hub_download, snapshot_download
from safetensors.torch import load_file
from torch.utils.data import DataLoader, Dataset


class ImgDS(Dataset):
    def __init__(self, paths, tf):
        self.paths, self.tf = paths, tf

    def __len__(self):
        return len(self.paths)

    def __getitem__(self, i):
        return self.tf(open_rgb(self.paths[i]))


def batches(paths, tf):
    dl = DataLoader(ImgDS(paths, tf), batch_size=BATCH, num_workers=NUM_WORKERS, shuffle=False)
    for x in dl:
        yield x.to(DEVICE)


def hf_labels(repo):
    cfg = json.load(open(hf_hub_download(repo, "config.json")))
    return cfg.get("label_names") or cfg["pretrained_cfg"]["label_names"]


def timm_hub(repo):
    m = timm.create_model(f"hf-hub:{repo}", pretrained=True).float().eval().to(DEVICE)
    labels = hf_labels(repo)
    assert len(labels) == m.num_classes, (repo, len(labels), m.num_classes)
    return m, labels


def sync():
    if DEVICE == "cuda":
        torch.cuda.synchronize()


class IxrbhiiSystem:
    """Photo-first flow from the ixrbhii/multicrop-disease-models card: 16-crop detector; the 36-crop
    detector overrides when >= 0.80 sure of a crop outside IX_NO_OVERRIDE; then the crop's disease model.
    mode="rice_only" skips the detectors and runs the rice model (farmer already chose paddy)."""

    tf = T.Compose([T.Resize((224, 224), interpolation=T.InterpolationMode.BILINEAR), T.ToTensor(),
                    T.Normalize(IMAGENET_MEAN, IMAGENET_STD)])  # card: trained on 224x224 resizes, no crop
    _shared = {}

    def __init__(self, mode="pipeline"):
        self.mode, self.name = mode, f"ixrbhii_multicrop/{mode}"
        s = IxrbhiiSystem._shared
        if not s:
            s["det16"], s["l16"] = timm_hub("ixrbhii/leaf-crop-detector-16-convnext")
            s["det36"], s["l36"] = timm_hub("ixrbhii/leaf-crop-detector-36-convnext")
            check_table("ixrbhii detectors", s["l16"] + s["l36"], IX_CROP_MAP)
            check_table("ixrbhii detectors (repo table)", s["l16"] + s["l36"], IX_DISEASE_REPO)
            s["disease"] = {}
        self.s = s

    def disease_model(self, det_label):
        repo = IX_DISEASE_REPO.get(det_label)
        if repo is None:
            return None
        if det_label not in self.s["disease"]:
            m, labels = timm_hub(f"ixrbhii/{repo}-disease-convnext")
            crop = IX_CROP_MAP[det_label]
            if crop in IX_DISEASE_MAP:
                check_table(f"ixrbhii {repo}", labels, IX_DISEASE_MAP[crop])
            self.s["disease"][det_label] = (m, labels)
        return self.s["disease"][det_label]

    def vocab(self):
        v = set()
        for det_label, repo in IX_DISEASE_REPO.items():
            crop = IX_CROP_MAP[det_label]
            if repo and crop in IX_DISEASE_MAP and (self.mode == "pipeline" or crop == "rice"):
                v |= {(crop, c) for c in IX_DISEASE_MAP[crop].values()}
        return v

    @torch.no_grad()
    def forward(self, x):
        n = x.shape[0]
        if self.mode == "rice_only":
            det = ["Rice"] * n
            cconf = [1.0] * n
        else:
            p16, p36 = F.softmax(self.s["det16"](x), 1), F.softmax(self.s["det36"](x), 1)
            c16, i16 = p16.max(1)
            c36, i36 = p36.max(1)
            det, cconf = [], []
            for j in range(n):
                l36 = self.s["l36"][int(i36[j])]
                if l36 not in IX_NO_OVERRIDE and float(c36[j]) >= 0.80:
                    det.append(l36)
                    cconf.append(float(c36[j]))
                else:
                    det.append(self.s["l16"][int(i16[j])])
                    cconf.append(float(c16[j]))
        out = [None] * n
        groups = defaultdict(list)
        for j, d in enumerate(det):
            groups[d].append(j)
        for d, idx in groups.items():
            crop = IX_CROP_MAP.get(d, f"unmapped:{d}")
            dm = self.disease_model(d)
            if dm is None:
                for j in idx:
                    out[j] = {"crop": crop, "condition": None, "conf": 0.0, "crop_conf": cconf[j],
                              "disease_conf": None, "raw": f"{d}/(no disease model)", "has_disease_model": False}
                continue
            m, labels = dm
            pd_ = F.softmax(m(x[idx]), 1)
            dc, di = pd_.max(1)
            table = IX_DISEASE_MAP.get(crop)
            for k, j in enumerate(idx):
                lab = labels[int(di[k])]
                if table is None:  # a crop that never occurs in our test sets: wrong by crop already
                    cond, unm = f"other:{lab}", False
                else:
                    cond, unm = table.get(lab), lab not in table
                out[j] = {"crop": crop, "condition": cond, "conf": cconf[j] * float(dc[k]), "crop_conf": cconf[j],
                          "disease_conf": float(dc[k]), "raw": f"{d}/{lab}", "unmapped": unm, "has_disease_model": True}
        return out

    @staticmethod
    def card_policy(records, preds):
        """Card rule: refuse when crop detector < 0.60 or disease model < 0.45 sure."""
        ans = [p.get("has_disease_model") and p["crop_conf"] >= 0.60 and (p["disease_conf"] or 0) >= 0.45 for p in preds]
        ok = [p["crop"] == r["crop"] and p["condition"] == r["condition"] for r, p in zip(records, preds)]
        n_ans = int(sum(ans))
        return {"coverage": n_ans / len(preds) if preds else None,
                "precision": float(np.mean([o for o, a in zip(ok, ans) if a])) if n_ans else None, "n_answered": n_ans}


class HuytRice:
    name = "huyt_rice_effb0"

    def __init__(self):
        self.m, self.labels = timm_hub("Huyt/rice-leaf-disease-efficientnet-b0")
        check_table(self.name, self.labels, HUYT_MAP)
        cfg = timm.data.resolve_data_config({}, model=self.m)
        self.tf = timm.data.create_transform(**cfg)

    def vocab(self):
        return {("rice", c) for c in HUYT_MAP.values()}

    @torch.no_grad()
    def forward(self, x):
        p = F.softmax(self.m(x), 1)
        c, i = p.max(1)
        out = []
        for k in range(x.shape[0]):
            lab = self.labels[int(i[k])]
            out.append({"crop": "rice", "condition": HUYT_MAP.get(lab), "conf": float(c[k]), "raw": lab,
                        "unmapped": lab not in HUYT_MAP})
        return out


class MHkhanPlantDoc:
    name = "mhkhan50_plantdoc_effb0x3"
    tf = T.Compose([T.Resize(288), T.CenterCrop(256), T.ToTensor(), T.Normalize(IMAGENET_MEAN, IMAGENET_STD)])

    def __init__(self):
        d = snapshot_download("MHkhan50/plantdoc-efficientnet-b0-selective-advice")
        self.cfg = json.load(open(os.path.join(d, "config.json")))
        self.labels = self.cfg["classes"]
        check_table(self.name, self.labels, PLANTDOC_TRUTH)
        self.models = []
        for s in (0, 1, 2):
            m = timm.create_model("efficientnet_b0", pretrained=False, num_classes=len(self.labels))
            m.load_state_dict(load_file(os.path.join(d, f"efficientnet_b0_seed{s}.safetensors")))
            self.models.append(m.float().eval().to(DEVICE))

    def vocab(self):
        return {PLANTDOC_TRUTH[l] for l in self.labels if l in PLANTDOC_TRUTH}

    @torch.no_grad()
    def forward(self, x):
        p = torch.stack([F.softmax(m(x), 1) for m in self.models]).mean(0)
        c, i = p.max(1)
        out = []
        for k in range(x.shape[0]):
            lab = self.labels[int(i[k])]
            crop, cond = PLANTDOC_TRUTH.get(lab, (f"unmapped:{lab}", None))
            out.append({"crop": crop, "condition": cond, "conf": float(c[k]), "raw": lab, "unmapped": lab not in PLANTDOC_TRUTH})
        return out


class BioCLIP2:
    name = "bioclip2"
    repo = "imageomics/bioclip-2"

    def __init__(self):
        import open_clip

        self.m, _, self.tf = open_clip.create_model_and_transforms(f"hf-hub:{self.repo}")
        self.m = self.m.float().eval().to(DEVICE)
        self.tok = open_clip.get_tokenizer(f"hf-hub:{self.repo}")

    @torch.no_grad()
    def features(self, x):
        return F.normalize(self.m.encode_image(x).float(), dim=-1).cpu().numpy()

    @torch.no_grad()
    def text(self, prompts):
        t = F.normalize(self.m.encode_text(self.tok(prompts).to(DEVICE)).float(), dim=-1)
        return t.cpu().numpy(), float(self.m.logit_scale.exp())


class SimDINOv2:
    name = "plantnet_simdinov2_l"
    repo = "PlantNet/simdinov2-vit-large-pn22m-in1k"

    def __init__(self):
        from transformers import AutoImageProcessor, AutoModel

        proc = AutoImageProcessor.from_pretrained(self.repo)
        size = proc.size
        hw = (size["height"], size["width"]) if "height" in size else (size["shortest_edge"],) * 2
        self.tf = T.Compose([T.Resize(hw, interpolation=T.InterpolationMode.BILINEAR), T.ToTensor(),
                             T.Normalize(proc.image_mean, proc.image_std)])
        self.m = AutoModel.from_pretrained(self.repo).float().eval().to(DEVICE)
        self.n_reg = int(getattr(self.m.config, "num_register_tokens", 0))

    @torch.no_grad()
    def features(self, x):
        h = self.m(pixel_values=x).last_hidden_state
        cls, patches = h[:, 0], h[:, 1 + self.n_reg:]
        return F.normalize(torch.cat([cls, patches.mean(1)], 1).float(), dim=-1).cpu().numpy()


def latency_ms(fn, tf, paths):
    """Batch-1 wall time per photo: decode full-size file + preprocess + model (+ head)."""
    paths = paths[:LATENCY_IMAGES]
    if not paths:
        return None
    for p in paths[:3]:
        fn(tf(open_rgb(p)).unsqueeze(0).to(DEVICE))
    sync()
    ts = []
    for p in paths:
        t0 = time.perf_counter()
        fn(tf(open_rgb(p)).unsqueeze(0).to(DEVICE))
        sync()
        ts.append((time.perf_counter() - t0) * 1000)
    return {"median": statistics.median(ts), "p90": float(np.percentile(ts, 90)), "n": len(ts), "device": DEVICE}


# %% [markdown]
# ## Run

# %%
RESULTS, PRED_ROWS = {}, []
RICE_KEYS = [k for k in ("rice_bd5", "rice_dhan_field", "rice_dhan_white") if REC.get(k)]


def keep_preds(model, key, records, preds):
    for r, p in zip(records, preds):
        PRED_ROWS.append({"model": model, "dataset": key, "path": r["path"], "truth": f'{r["crop"]}/{r["condition"]}',
                          "pred": f'{p["crop"]}/{p["condition"]}', "conf": p["conf"], "raw": p.get("raw")})


def run_classifier(clf, in_scope, out_scope):
    """in_scope / out_scope: dataset keys. The 90%-precision threshold for out-of-scope false accepts
    comes from all in-scope photos pooled."""
    res, pooled_ok, pooled_conf = {"results": {}}, [], []
    for key in in_scope:
        recs = REC[key]
        preds = [p for x in batches([r["cache"] for r in recs], clf.tf) for p in clf.forward(x)]
        m, ok, conf = score(recs, preds, clf.vocab())
        if isinstance(clf, IxrbhiiSystem):
            m["card_policy"] = IxrbhiiSystem.card_policy(recs, preds)
        res["results"][key] = m
        pooled_ok += list(ok)
        pooled_conf += list(conf)
        keep_preds(clf.name, key, recs, preds)
    thr = selective(pooled_ok, pooled_conf)["threshold"]
    res["pooled_in_scope_threshold"] = thr
    for key in out_scope:
        recs = REC[key]
        preds = [p for x in batches([r["cache"] for r in recs], clf.tf) for p in clf.forward(x)]
        res["results"][f"{key} (out of scope)"] = out_of_scope(preds, thr)
        keep_preds(clf.name, key, recs, preds)
    lat_paths = [r["path"] for r in REC[in_scope[0]]]
    res["latency_ms"] = latency_ms(clf.forward, clf.tf, lat_paths)
    return res


def release_gpu():
    import gc

    gc.collect()
    if DEVICE == "cuda":
        torch.cuda.empty_cache()


if "ixrbhii_multicrop" in CANDIDATES:
    RESULTS["ixrbhii_multicrop/pipeline"] = run_classifier(IxrbhiiSystem("pipeline"), ["plantdoc_test"] + RICE_KEYS, [])
    if RICE_KEYS:
        RESULTS["ixrbhii_multicrop/rice_only"] = run_classifier(IxrbhiiSystem("rice_only"), RICE_KEYS, ["plantdoc_test"])
    IxrbhiiSystem._shared.clear()
    release_gpu()

if "huyt_rice_effb0" in CANDIDATES and RICE_KEYS:
    RESULTS["huyt_rice_effb0"] = run_classifier(HuytRice(), RICE_KEYS, ["plantdoc_test"])
    release_gpu()

if "mhkhan50_plantdoc_effb0x3" in CANDIDATES:
    RESULTS["mhkhan50_plantdoc_effb0x3"] = run_classifier(MHkhanPlantDoc(), ["plantdoc_test"], RICE_KEYS)
    release_gpu()

# %%
# Backbones: features once, then zero-shot (BioCLIP 2 only) and linear probes.
from sklearn.linear_model import LogisticRegressionCV
from sklearn.model_selection import GroupKFold

CROP_TEXT = {"capsicum": "bell pepper", "maize": "corn"}
RICE_TEXT = {"bacterial_leaf_blight": "bacterial leaf blight", "blast": "rice blast", "brown_spot": "brown spot",
             "hispa": "rice hispa damage", "leaf_scald": "leaf scald", "leaf_smut": "leaf smut",
             "narrow_brown_spot": "narrow brown leaf spot", "neck_blast": "neck blast",
             "sheath_blight": "sheath blight", "tungro": "tungro virus"}


def plantdoc_prompt(label):
    crop, cond = PLANTDOC_TRUTH[label]
    c = CROP_TEXT.get(crop, crop)
    return f"a photo of a healthy {c} leaf" if cond == "healthy" else f"a photo of a {c} leaf with {cond.replace('_', ' ')}"


def rice_prompt(cond):
    return "a photo of a healthy rice leaf" if cond == "healthy" else f"a photo of a rice leaf with {RICE_TEXT[cond]}"


def make_preds(classes, proba, to_pair):
    i = proba.argmax(1)
    return [dict(zip(("crop", "condition"), to_pair(classes[k])), conf=float(proba[j, k]), raw=str(classes[k]))
            for j, k in enumerate(i)]


def fit_probe(X, y):
    min_count = min(Counter(y).values())
    clf = LogisticRegressionCV(Cs=[0.1, 1.0, 10.0, 100.0], cv=max(2, min(3, min_count)), max_iter=4000)
    return clf.fit(X, y)


def run_backbone(bb):
    res = {"results": {}}
    keys = [k for k in ("plantdoc_train", "plantdoc_test", *RICE_KEYS) if REC.get(k)]
    feats = {k: np.concatenate([bb.features(x) for x in batches([r["cache"] for r in REC[k]], bb.tf)]) for k in keys}
    pd_pair = lambda lab: PLANTDOC_TRUTH[lab]
    rice_pair = lambda cond: ("rice", cond)

    def put(key, recs, preds, vocab):
        m, _, _ = score(recs, preds, vocab)
        res["results"][key] = m
        keep_preds(bb.name, key, recs, preds)

    # PlantDoc probe: train on PlantDoc train, test on (de-duplicated) PlantDoc test
    ytr = [r["label"] for r in REC["plantdoc_train"]]
    probe = fit_probe(feats["plantdoc_train"], ytr)
    pd_vocab = {PLANTDOC_TRUTH[l] for l in probe.classes_}
    put("plantdoc_test/probe_from_plantdoc_train", REC["plantdoc_test"],
        make_preds(probe.classes_, probe.predict_proba(feats["plantdoc_test"]), pd_pair), pd_vocab)

    if isinstance(bb, BioCLIP2):  # zero-shot: no training at all
        labels = sorted(PLANTDOC_TRUTH)
        tf_, scale = bb.text([plantdoc_prompt(l) for l in labels])
        proba = torch.softmax(torch.tensor(scale * feats["plantdoc_test"] @ tf_.T), 1).numpy()
        put("plantdoc_test/zero_shot", REC["plantdoc_test"], make_preds(labels, proba, pd_pair), pd_vocab)
        if RICE_KEYS:
            tr_, scale = bb.text([rice_prompt(c) for c in OUR_RICE_CLASSES])
            for k in RICE_KEYS:
                proba = torch.softmax(torch.tensor(scale * feats[k] @ tr_.T), 1).numpy()
                put(f"{k}/zero_shot_11cls", REC[k], make_preds(OUR_RICE_CLASSES, proba, rice_pair),
                    {("rice", c) for c in OUR_RICE_CLASSES})

    if "rice_bd5" in feats:
        # In-domain ceiling: grouped 5-fold CV on RiceLeafBD (same-minute bursts kept together)
        recs = REC["rice_bd5"]
        y = np.array([r["condition"] for r in recs])
        groups = [r["group"] for r in recs]
        preds = [None] * len(recs)
        for tr, te in GroupKFold(n_splits=5).split(feats["rice_bd5"], y, groups):
            p = fit_probe(feats["rice_bd5"][tr], y[tr])
            for j, pr in zip(te, make_preds(p.classes_, p.predict_proba(feats["rice_bd5"][te]), rice_pair)):
                preds[j] = pr
        put("rice_bd5/probe_grouped_cv5", recs, preds, {("rice", c) for c in BD5_TRUTH.values()})
        # Cross-dataset on the three shared classes: what a head trained elsewhere gives on new farms
        shared = {"blast", "sheath_blight", "tungro"}
        dh_keys = [k for k in ("rice_dhan_field", "rice_dhan_white") if k in feats]
        if dh_keys:
            sel = lambda k: [i for i, r in enumerate(REC[k]) if r["condition"] in shared]
            i_bd = sel("rice_bd5")
            p_bd = fit_probe(feats["rice_bd5"][i_bd], [REC["rice_bd5"][i]["condition"] for i in i_bd])
            for k in dh_keys:
                idx = sel(k)
                recs_k = [REC[k][i] for i in idx]
                put(f"{k}/probe_from_bd5_3cls", recs_k,
                    make_preds(p_bd.classes_, p_bd.predict_proba(feats[k][idx]), rice_pair), {("rice", c) for c in shared})
            Xd = np.concatenate([feats[k][sel(k)] for k in dh_keys])
            yd = [REC[k][i]["condition"] for k in dh_keys for i in sel(k)]
            p_dh = fit_probe(Xd, yd)
            put("rice_bd5/probe_from_dhan_3cls", [REC["rice_bd5"][i] for i in i_bd],
                make_preds(p_dh.classes_, p_dh.predict_proba(feats["rice_bd5"][i_bd]), rice_pair),
                {("rice", c) for c in shared})

    def head(x):  # latency: backbone + the PlantDoc probe head
        return probe.predict_proba(bb.features(x))

    res["latency_ms"] = latency_ms(head, bb.tf, [r["path"] for r in REC["plantdoc_test"]])
    res["note"] = "Probe rows learn from in-domain labels; zero-shot rows learn nothing. Not 1:1 comparable."
    return res


if "bioclip2" in CANDIDATES:
    RESULTS["bioclip2"] = run_backbone(BioCLIP2())
    release_gpu()

if "plantnet_simdinov2_l" in CANDIDATES:
    RESULTS["plantnet_simdinov2_l"] = run_backbone(SimDINOv2())
    release_gpu()

# %% [markdown]
# ## Summary: JSON on Drive and a compact table

# %%
CANDIDATE_META = {
    "ixrbhii_multicrop": {
        "repos": ["ixrbhii/leaf-crop-detector-16-convnext", "ixrbhii/leaf-crop-detector-36-convnext",
                  "ixrbhii/<crop>-disease-convnext (42 crops)"],
        "licence_weights": "CC BY 4.0 (model cards)",
        "training_data": "LeafNet (enalis/LeafNet) + authors' field photos; LeafNet sources not listed",
        "licence_warning": "Hub licence field of enalis/LeafNet read 2026-12-22 says cc-by-nc-4.0, while the "
                           "model cards call LeafNet CC-BY-4.0. Resolve before any commercial use.",
        "source": "https://huggingface.co/ixrbhii/multicrop-disease-models",
    },
    "huyt_rice_effb0": {
        "repos": ["Huyt/rice-leaf-disease-efficientnet-b0"], "licence_weights": "Apache-2.0",
        "training_data": "'Rice Leaf Disease Images' (~29.4k, lab+field mix, source not linked); deduplicated, group split",
        "source": "https://huggingface.co/Huyt/rice-leaf-disease-efficientnet-b0",
    },
    "mhkhan50_plantdoc_effb0x3": {
        "repos": ["MHkhan50/plantdoc-efficientnet-b0-selective-advice"], "licence_weights": "CC BY 4.0",
        "training_data": "PlantDoc train (field, CC BY 4.0): PlantDoc test is in-distribution for this model",
        "source": "https://huggingface.co/MHkhan50/plantdoc-efficientnet-b0-selective-advice",
    },
    "bioclip2": {"repos": ["imageomics/bioclip-2"], "licence_weights": "MIT",
                 "training_data": "TreeOfLife-200M (species labels, no disease labels)",
                 "source": "https://huggingface.co/imageomics/bioclip-2"},
    "plantnet_simdinov2_l": {"repos": ["PlantNet/simdinov2-vit-large-pn22m-in1k"], "licence_weights": "Apache-2.0",
                             "training_data": "Pl@ntNet 22M images + ImageNet-1k, self-supervised",
                             "source": "https://huggingface.co/PlantNet/simdinov2-vit-large-pn22m-in1k"},
}

summary = {
    "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "device": DEVICE,
    "gpu": torch.cuda.get_device_name(0) if DEVICE == "cuda" else None,
    "quick_mode": QUICK, "precision_target": PRECISION_TARGET,
    "datasets": DATASET_COUNTS, "plantdoc_test_dropped_as_train_copies": PLANTDOC_DUPES,
    "skipped_unknown_folders": dict(SKIPPED),
    "mapping_problems": {k: sorted(v) for k, v in MAPPING_PROBLEMS.items()},
    "candidates": CANDIDATE_META, "results": RESULTS,
    "how_to_read": ("disease_acc = crop and condition both right. split_half_at_target: threshold set on a random "
                    "half, measured on the other half. '(out of scope)': photos of crops the model does not cover; "
                    "false_accept_at_threshold should be ~0."),
}
(OUT / "summary.json").write_text(json.dumps(summary, indent=1, default=float))
pd.DataFrame(PRED_ROWS).to_csv(OUT / "predictions.csv", index=False)


def fmt(v, pct=True):
    if v is None:
        return "-"
    return f"{100 * v:.1f}" if pct else f"{v:.0f}"


rows = []
for model, res in RESULTS.items():
    lat = (res.get("latency_ms") or {}).get("median")
    for key, m in res["results"].items():
        sh = m.get("split_half_at_target") or {}
        rows.append({"model": model, "dataset": key, "n": m.get("n"),
                     "crop%": fmt(m.get("crop_acc")), "disease%": fmt(m.get("disease_acc")),
                     "dis%_covered": fmt(m.get("disease_acc_covered")),
                     "cov@90%": fmt(sh.get("coverage_mean")), "prec@90%": fmt(sh.get("precision_mean")),
                     "oos_false_accept%": fmt(m.get("false_accept_at_threshold")),
                     "card_policy cov/prec": (f'{fmt(m["card_policy"]["coverage"])}/{fmt(m["card_policy"]["precision"])}'
                                              if "card_policy" in m else "-"),
                     "ms/img": fmt(lat, pct=False)})
table = pd.DataFrame(rows)
pd.set_option("display.width", 220, "display.max_columns", 20, "display.max_colwidth", 48)
print(table.to_string(index=False))
table.to_csv(OUT / "table.csv", index=False)
if MAPPING_PROBLEMS:
    print("\n!!! Labels missing from mapping tables (scored wrong):", {k: sorted(v) for k, v in MAPPING_PROBLEMS.items()})
print(f"\nWrote {OUT / 'summary.json'}, {OUT / 'table.csv'}, {OUT / 'predictions.csv'}")
