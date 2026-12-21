# %% [markdown]
# # M04 paddy leaf photo triage: train, calibrate, export (Colab, GPU)
#
# MASTER_SPEC §10.2 and CD-P06-02/03. This notebook trains a **supported-class triage classifier
# with abstention**. It is not a diagnosis model, and it gives no treatment or dosage.
#
# **Data (DATA_SOURCE = "mendeley", default):** three rice leaf datasets from Mendeley Data, each
# licensed CC BY 4.0 (licence field read from the Mendeley public API on 2026-12-22):
# - RiceLeafDiseaseBD (86s4jzj2m4 v3): 9,769 smartphone field photos, Gazipur, Bangladesh, 2025.
#   Only "Original images" are used; the "visuals" copies have boxes drawn on them.
# - Rice Leaf Disease Image Dataset for Multi-Class Classification (n8jpkpfz5p v1): 6,758 photos.
# - Rice Leaf Disease Image Samples, Sethy et al. 2020 (fwcj7stb8r v1): 5,932 photos, Odisha, India.
# Mixing three sources, places and phones is deliberate: a model that only ever saw one farm learns
# that farm's light and camera. None of this is Andhra Pradesh data, so **no AP field claim**
# follows from these metrics; an AP field test with agronomist labels is still required before
# `ACCEPTED_TRIAGE` may be served. Paddy Doctor (IEEE DataPort) needs a paid subscription, and its
# Kaggle copy is limited to "Competition and Academic Research", so neither is used.
#
# **Before you run:** Runtime -> Change runtime type -> T4 GPU. Run all cells. Training resumes
# from Drive if Colab disconnects: run all cells again.
#
# **Out-of-distribution check:** PlantDoc (CC BY 4.0, github.com/pratikkayal/PlantDoc-Dataset),
# leaves of 13 *other* crops, measures how often the model wrongly accepts a non-rice leaf. It is
# used for evaluation only, never for training. Your own non-rice photos in `OOD_DIR` are added.
#
# **Bring back:** the file `m04_bundle.zip` from `OUT_DIR` (model, calibration, thresholds,
# metrics, model card, parity cases, split list). No secrets or private photos go in it, except
# that your OOD photos' *scores* (not the photos) are summarised in the metrics.

# %%
# ---- Configuration (edit here only) ----
RUN_NAME = "m04-paddy-2026-12"
DATA_SOURCE = "mendeley"  # "mendeley" (CC BY 4.0, default), "ieee_zip" (paid), "kaggle" (academic only)
MENDELEY = {  # source name -> (dataset id, version, origin)
    "riceleafdiseasebd": ("86s4jzj2m4", 3, "Gazipur, Bangladesh; smartphone field photos, 2025"),
    "multiclass": ("n8jpkpfz5p", 1, "not stated by the authors"),
    "sethy2020": ("fwcj7stb8r", 1, "Odisha, India (Sethy et al. 2020)"),
}
PLANTDOC_ZIP = "https://github.com/pratikkayal/PlantDoc-Dataset/archive/refs/heads/master.zip"
OOD_MAX = 800  # PlantDoc images sampled for the out-of-distribution check
IEEE_ZIP = "/content/drive/MyDrive/kairos/paddy_doctor/paddy_doctor.zip"
OOD_DIR = "/content/drive/MyDrive/kairos/ood"  # optional, your own non-paddy photos
OUT_DIR = f"/content/drive/MyDrive/kairos/runs/{RUN_NAME}"
# Champion is picked on validation macro-F1 only. DINOv2 (self-supervised ViT-B/14 with registers)
# is the challenger: on in-the-wild plant photos its features handle lesion texture better than
# ImageNet CNNs (see training/colab/README.md, "Why these models"). EfficientNet-B0 stays as the
# fast baseline. Drop the DINOv2 line on a CPU-only runtime.
ARCHS = ["efficientnet_b0.ra_in1k", "vit_base_patch14_reg4_dinov2.lvd142m"]
# Per-architecture fine-tuning: a pretrained ViT needs a far lower learning rate than a CNN, and
# lower layers move less than upper ones (layer-wise decay) so the pretrained features survive.
ARCH_CFG = {
    "efficientnet_b0.ra_in1k": {"lr": 3e-4, "layer_decay": None, "batch": 32},
    "vit_base_patch14_reg4_dinov2.lvd142m": {"lr": 6e-5, "layer_decay": 0.75, "batch": 32, "epochs": 12,
                                             "kwargs": {"dynamic_img_size": True, "dynamic_img_pad": True}},
}
IMG_SIZE = 320
BATCH = 32
MAX_EPOCHS = 25
PATIENCE = 4  # epochs without a better validation macro-F1
SEED = 20261221
TARGET_PRECISION = 0.95  # per-class precision an accepted answer must reach on the calibration split
MIN_ACCEPTED = 20  # fewest calibration answers a class threshold may rest on
NEAR_DUP_BITS = 4  # pHash Hamming distance that counts as the same photo
PAD_RGB = (124, 116, 104)  # letterbox fill, ImageNet mean in 0..255

# Folder name (normalised: lower case, non-alphanumerics -> "_") -> (canonical label, kind).
# Only names listed here are trained. An unknown folder stops the run so it is never guessed.
LABEL_MAP = {
    "bacterial_leaf_blight": ("bacterial_leaf_blight", "disease"),
    "bacterial_leaf_streak": ("bacterial_leaf_streak", "disease"),
    "bacterial_panicle_blight": ("bacterial_panicle_blight", "disease"),
    "blast": ("blast", "disease"),
    "brown_spot": ("brown_spot", "disease"),
    "dead_heart": ("dead_heart", "pest_damage"),
    "downy_mildew": ("downy_mildew", "disease"),
    "hispa": ("hispa", "pest_damage"),
    "normal": ("healthy", "healthy"),
    "tungro": ("tungro", "disease"),
    # Mendeley sources (folder names as published, normalised)
    "bacterialblight": ("bacterial_leaf_blight", "disease"),
    "leaf_blast": ("blast", "disease"),
    "brownspot": ("brown_spot", "disease"),
    "rice_tungro": ("tungro", "disease"),
    "healthy": ("healthy", "healthy"),
    "sheath_blight": ("sheath_blight", "disease"),
    "leaf_smut": ("leaf_smut", "disease"),
    "rice_hispa": ("hispa", "pest_damage"),
    "leaf_scald": ("leaf_scald", "disease"),
    "narrow_brown_spot": ("narrow_brown_spot", "disease"),
    "neck_blast": ("neck_blast", "disease"),
    # The full IEEE DataPort release has 13 classes; the Kaggle subset has the first 10.
    "black_stem_borer": ("black_stem_borer", "pest_damage"),
    "leaf_roller": ("leaf_roller", "pest_damage"),
    "white_stem_borer": ("white_stem_borer", "pest_damage"),
    "yellow_stem_borer": ("yellow_stem_borer", "pest_damage"),
}
# Kaggle's unlabelled test folder; RiceLeafDiseaseBD's box-drawn copies ("visuals").
EXCLUDE_FOLDERS = {"test_images", "visuals", "annotated_images_visual_with_labels"}
# Images whose own folder is one of these are skipped (e.g. diagrams in a dataset's root folder).
EXCLUDE_PARENTS = {"riceleafdiseasebd_a_field_based_annotated_smartpho"}

# %%
import os, sys, subprocess, json, hashlib, random, time, zipfile, re, math, platform
from pathlib import Path

ON_KAGGLE = Path("/kaggle/working").exists()
if ON_KAGGLE:  # Kaggle background job: no Drive; outputs are the notebook's saved output files
    OUT_DIR = f"/kaggle/working/{RUN_NAME}"
    Path("/content").mkdir(exist_ok=True)  # the data paths below live under /content
    # this run trains the DINOv2 challenger only (EfficientNet trained in Colab); a longer schedule fits Kaggle's 12 h
    ARCHS = ["vit_base_patch14_reg4_dinov2.lvd142m"]
    ARCH_CFG["vit_base_patch14_reg4_dinov2.lvd142m"]["epochs"] = 15
else:
    from google.colab import drive

    drive.mount("/content/drive")
Path(OUT_DIR).mkdir(parents=True, exist_ok=True)
subprocess.run(
    [sys.executable, "-m", "pip", "install", "-q", "timm>=1.0", "onnx", "onnxruntime",
     "imagehash", "opencv-python-headless"],
    check=True,
)
import numpy as np, torch, timm, cv2, imagehash, onnx, onnxruntime as ort, sklearn
from PIL import Image, ImageOps, ImageFilter

gpu = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
                     capture_output=True, text=True).stdout.strip()
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
print("GPU:", gpu or "none", "| device:", DEVICE)
if DEVICE == "cpu":
    print("WARNING: no GPU. Training will be very slow; switch the runtime to GPU.")
ENV = {
    "python": platform.python_version(), "torch": torch.__version__, "timm": timm.__version__,
    "cuda": torch.version.cuda, "gpu": gpu, "onnx": onnx.__version__,
    "onnxruntime": ort.__version__, "numpy": np.__version__, "sklearn": sklearn.__version__,
    "pillow": Image.__version__, "opencv": cv2.__version__,
}
random.seed(SEED); np.random.seed(SEED); torch.manual_seed(SEED)

# %%
# ---- Get the data ----
def mendeley_zip(ds, ver, dest, tries=120):
    """Mendeley's zip service sometimes answers 502 (JSON, not a zip): wait and retry, then check the zip."""
    for i in range(tries):
        subprocess.run(["wget", "-q", "-O", str(dest), f"https://data.mendeley.com/public-api/zip/{ds}/download/{ver}"])
        if Path(dest).exists() and Path(dest).stat().st_size > 1_000_000 and open(dest, "rb").read(2) == b"PK":
            return True
        print(f"Mendeley {ds} not ready (try {i + 1}); waiting 90 s"); time.sleep(90)
    return False
RAW = Path("/content/data/raw")
if not RAW.exists() or not any(RAW.iterdir()):
    RAW.mkdir(parents=True, exist_ok=True)
    if DATA_SOURCE == "mendeley":
        for name, (ds, ver, _) in MENDELEY.items():
            z = RAW / f"{name}.zip"
            assert mendeley_zip(ds, ver, z), f"Mendeley {name} unavailable"
            (RAW / name).mkdir()
            subprocess.run(["unzip", "-q", "-o", str(z), "-d", str(RAW / name)], check=True)
            z.unlink()
        subprocess.run("apt-get -qq install -y p7zip-full > /dev/null", shell=True, check=True)
        for _ in range(3):  # archives nest (zip in zip, 7z in zip)
            for inner in [*RAW.rglob("*.zip"), *RAW.rglob("*.7z")]:
                subprocess.run(["7z", "x", "-y", "-bd", f"-o{inner.parent}", str(inner)],
                               check=True, stdout=subprocess.DEVNULL)
                inner.unlink()
        for f in RAW.rglob("*"):  # refuse anything an archive placed outside RAW (symlinks too)
            assert f.resolve().is_relative_to(RAW.resolve()), f"unsafe path {f}"
    if DATA_SOURCE == "ieee_zip" and not Path(IEEE_ZIP).exists():
        # The IEEE DataPort "download" link (signed, short-lived; copied while logged in) fetched
        # straight into Drive so the zip never passes through a laptop. Same file, same licence.
        from google.colab import userdata
        url = userdata.get("PADDY_DOCTOR_URL")
        Path(IEEE_ZIP).parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["wget", "-q", "--show-progress", "-O", IEEE_ZIP + ".part", url], check=True)
        os.replace(IEEE_ZIP + ".part", IEEE_ZIP)
    if DATA_SOURCE == "ieee_zip":
        assert Path(IEEE_ZIP).exists(), f"Put the IEEE DataPort zip at {IEEE_ZIP}"
        with zipfile.ZipFile(IEEE_ZIP) as z:
            for m in z.infolist():  # refuse path traversal inside the archive
                target = (RAW / m.filename).resolve()
                assert str(target).startswith(str(RAW.resolve())), f"unsafe path {m.filename}"
            z.extractall(RAW)
        for inner in list(RAW.rglob("*.zip")):  # DataPort zips sometimes nest a zip
            with zipfile.ZipFile(inner) as z:
                z.extractall(inner.parent)
            inner.unlink()
    elif DATA_SOURCE == "kaggle":
        print("WARNING: the Kaggle competition copy's terms are not verified for this project.")
        from google.colab import userdata
        os.environ["KAGGLE_USERNAME"] = userdata.get("KAGGLE_USERNAME")
        os.environ["KAGGLE_KEY"] = userdata.get("KAGGLE_KEY")
        subprocess.run(["kaggle", "competitions", "download", "-c", "paddy-disease-classification",
                        "-p", str(RAW)], check=True)
        for z in RAW.glob("*.zip"):
            with zipfile.ZipFile(z) as zz:
                zz.extractall(RAW)
            z.unlink()
    elif DATA_SOURCE != "mendeley":
        raise ValueError(DATA_SOURCE)
DATA_LICENCE = {
    "mendeley": "CC BY 4.0 each (Mendeley Data licence field): "
                + "; ".join(f"{n} = data.mendeley.com/datasets/{d}/{v}" for n, (d, v, _) in MENDELEY.items()),
    "ieee_zip": "CC BY 4.0 (IEEE DataPort licence field 'Creative Commons Attribution' -> "
                "creativecommons.org/licenses/by/4.0/); DOI 10.21227/hz4v-af08",
    "kaggle": "UNVERIFIED (Kaggle competition rules not reviewed)",
}[DATA_SOURCE]

# %%
# ---- Index images, map labels, read optional metadata ----
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp"}
norm = lambda s: re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")
files = [p for p in RAW.rglob("*") if p.suffix.lower() in IMG_EXT
         and not any(norm(part) in EXCLUDE_FOLDERS for part in p.parts)
         and norm(p.parent.name) not in EXCLUDE_PARENTS]
folders = {}
for p in files:
    folders.setdefault(norm(p.parent.name), []).append(p)
print({k: len(v) for k, v in sorted(folders.items())})
unknown = sorted(set(folders) - set(LABEL_MAP))
if unknown:
    raise SystemExit(
        "Unmapped folders (add each to LABEL_MAP with a reviewed label, or to EXCLUDE_FOLDERS): "
        + ", ".join(f"{u} ({len(folders[u])})" for u in unknown))
CLASSES = sorted({LABEL_MAP[f][0] for f in folders})
KIND = {LABEL_MAP[f][0]: LABEL_MAP[f][1] for f in folders}
C = len(CLASSES)

meta = {}  # image file name -> {"variety":..., "age":...}
import csv
for csvp in RAW.rglob("*.csv"):
    with open(csvp, newline="", encoding="utf-8", errors="replace") as fh:
        rows = list(csv.DictReader(fh))
    if not rows:
        continue
    cols = {c.lower(): c for c in rows[0]}
    key = cols.get("image_id") or cols.get("image") or cols.get("filename")
    if not key:
        continue
    for r in rows:
        meta[Path(r[key]).name] = {k: r[cols[k]] for k in ("variety", "age") if k in cols}
print("metadata rows:", len(meta))

# %%
# ---- Integrity, exact and near-duplicate detection, quality stats ----
from concurrent.futures import ThreadPoolExecutor

def inspect(p):
    b = p.read_bytes()
    try:
        im = Image.open(p); im.verify()
        im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
    except Exception as e:  # corrupt files are reported, never trained on
        return {"path": str(p), "ok": False, "error": repr(e)}
    small = np.asarray(im.resize((256, int(256 * im.height / im.width))).convert("L"))
    th = im.copy(); th.thumbnail((256, 256))  # pHash works on 32x32: hashing a thumbnail is the same, faster
    return {
        "path": str(p), "ok": True, "sha256": hashlib.sha256(b).hexdigest(),
        "w": im.width, "h": im.height, "phash": int(str(imagehash.phash(th)), 16),
        "lap_var": float(cv2.Laplacian(small, cv2.CV_64F).var()), "luma": float(small.mean()),
        "label": LABEL_MAP[norm(p.parent.name)][0], **meta.get(p.name, {}),
        "source": p.relative_to(RAW).parts[0] if DATA_SOURCE == "mendeley" else DATA_SOURCE,
        # pHash of the 7 other rotations/flips: some published sets contain rotated copies of
        # one photo, which an ordinary pHash does not match and which would leak into the test split.
        "phash_dihedral": [int(str(imagehash.phash(th.transpose(t))), 16) for t in (
            Image.Transpose.ROTATE_90, Image.Transpose.ROTATE_180, Image.Transpose.ROTATE_270,
            Image.Transpose.FLIP_LEFT_RIGHT, Image.Transpose.FLIP_TOP_BOTTOM,
            Image.Transpose.TRANSPOSE, Image.Transpose.TRANSVERSE)],
    }

with ThreadPoolExecutor(16) as ex:
    recs = list(ex.map(inspect, files))
bad = [r for r in recs if not r["ok"]]
recs = [r for r in recs if r["ok"]]
print("corrupt:", len(bad), "| readable:", len(recs))

by_sha = {}
for r in recs:
    by_sha.setdefault(r["sha256"], []).append(r)
conflict_sha = {s for s, rs in by_sha.items() if len({r["label"] for r in rs}) > 1}
exact_dupes = sum(len(rs) - 1 for rs in by_sha.values())
recs = [rs[0] for s, rs in by_sha.items() if s not in conflict_sha]  # one copy, conflicts dropped
print("exact duplicate copies removed:", exact_dupes, "| conflicting-label hashes dropped:",
      len(conflict_sha))

# Union-find over pHash Hamming distance <= NEAR_DUP_BITS, comparing each photo with every other
# photo in all 8 orientations: near-identical photos share a group, so they always land in the
# same split (the data has no farm or session id).
N = len(recs)
H = np.array([r["phash"] for r in recs], dtype=np.uint64)
H8 = np.array([[r["phash"], *r["phash_dihedral"]] for r in recs], dtype=np.uint64)  # (N, 8)
POP = np.array([bin(i).count("1") for i in range(256)], dtype=np.uint8)
parent = np.arange(N)
def find(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]; i = parent[i]
    return i
for s in range(0, N, 64):
    x = (H[s:s + 64, None, None] ^ H8[None, :, :]).view(np.uint8).reshape(-1, N, 8, 8)
    d = POP[x].sum(-1).min(-1)
    for a, b in zip(*np.nonzero(d <= NEAR_DUP_BITS)):
        a += s
        if a < b:
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[rb] = ra
groups = np.array([find(i) for i in range(N)])
near_conflicts = sum(1 for g in np.unique(groups)
                     if len({recs[i]["label"] for i in np.nonzero(groups == g)[0]}) > 1)
print("near-duplicate groups:", len(np.unique(groups)), "for", N, "images;",
      "groups mixing labels (label-noise candidates, kept together):", near_conflicts)

# %%
# ---- Group-stratified split: train / validation / calibration / test ----
from sklearn.model_selection import StratifiedGroupKFold

y_all = np.array([CLASSES.index(r["label"]) for r in recs])
SOURCES = sorted({r["source"] for r in recs})
strata = np.array([CLASSES.index(r["label"]) * len(SOURCES) + SOURCES.index(r["source"]) for r in recs])
print("images per source:", {s: sum(r["source"] == s for r in recs) for s in SOURCES})
fold = np.empty(N, dtype=int)
for k, (_, idx) in enumerate(  # every class x source combination reaches every split
        StratifiedGroupKFold(n_splits=10, shuffle=True, random_state=SEED).split(np.zeros(N), strata, groups)):
    fold[idx] = k
SPLIT = np.where(fold <= 6, "train", np.where(fold == 7, "val", np.where(fold == 8, "calib", "test")))
for g in np.unique(groups):  # leakage guard
    assert len(set(SPLIT[groups == g])) == 1
counts = {s: {c: int(((SPLIT == s) & (y_all == i)).sum()) for i, c in enumerate(CLASSES)}
          for s in ("train", "val", "calib", "test")}
print(json.dumps(counts, indent=1))
with open(f"{OUT_DIR}/splits.csv", "w", newline="") as fh:
    w = csv.writer(fh); w.writerow(["file", "sha256", "label", "group", "split"])
    for r, g, s in zip(recs, groups, SPLIT):
        w.writerow([Path(r["path"]).name, r["sha256"], r["label"], int(g), s])
DATASET_SHA = hashlib.sha256("\n".join(sorted(f'{r["sha256"]} {r["label"]}' for r in recs)).encode()).hexdigest()
SPLIT_SHA = hashlib.sha256(Path(f"{OUT_DIR}/splits.csv").read_bytes()).hexdigest()

# %%
# ---- Preprocessing (the backend must reproduce this exactly) ----
# EXIF orientation -> RGB -> resize long side to IMG_SIZE (Pillow BICUBIC) -> centre on a square
# IMG_SIZE canvas filled with PAD_RGB -> float /255 -> ImageNet mean/std -> CHW.
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
PREPROCESS = {
    "version": "m04-letterbox-2026-12", "exif_transpose": True, "color": "RGB",
    "resize": {"long_side": IMG_SIZE, "filter": "PIL.Image.BICUBIC"},
    "pad": {"square": IMG_SIZE, "fill_rgb": list(PAD_RGB), "position": "centre, floor offset"},
    "scale": "1/255", "mean": MEAN.tolist(), "std": STD.tolist(), "layout": "NCHW float32",
}

def letterbox(img: Image.Image) -> np.ndarray:
    img = ImageOps.exif_transpose(img).convert("RGB")
    s = IMG_SIZE / max(img.size)
    w, h = max(1, round(img.width * s)), max(1, round(img.height * s))
    img = img.resize((w, h), Image.BICUBIC)
    canvas = Image.new("RGB", (IMG_SIZE, IMG_SIZE), PAD_RGB)
    canvas.paste(img, ((IMG_SIZE - w) // 2, (IMG_SIZE - h) // 2))
    return np.asarray(canvas, dtype=np.uint8)

def to_input(u8: np.ndarray) -> np.ndarray:
    return ((u8.astype(np.float32) / 255.0 - MEAN) / STD).transpose(2, 0, 1)

CACHE = Path(f"/content/cache_{IMG_SIZE}.u8")
if not CACHE.exists():  # decode once; training reads the letterboxed pixels from a memmap
    mm = np.lib.format.open_memmap(CACHE, mode="w+", dtype=np.uint8, shape=(N, IMG_SIZE, IMG_SIZE, 3))
    def fill(i):
        mm[i] = letterbox(Image.open(recs[i]["path"]))
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(fill, range(N)))
    mm.flush(); del mm
PIX = np.load(CACHE, mmap_mode="r")

# %%
# ---- Datasets and train-only augmentation ----
import torch.nn as nn, torch.nn.functional as F
from torch.utils.data import Dataset, DataLoader
from torchvision.transforms import v2 as T

pad_t = [v / 255 for v in PAD_RGB]
AUG = T.Compose([  # realistic only; hue is never changed because colour carries the symptom
    T.RandomResizedCrop(IMG_SIZE, scale=(0.7, 1.0), ratio=(0.9, 1.1), antialias=True),
    T.RandomHorizontalFlip(), T.RandomVerticalFlip(),
    T.RandomRotation(15, fill=pad_t),
    T.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.1, hue=0.0),
    T.RandomApply([T.GaussianBlur(5, sigma=(0.1, 1.5))], p=0.1),
])
MEAN_T, STD_T = torch.tensor(MEAN).view(3, 1, 1), torch.tensor(STD).view(3, 1, 1)

class Pix(Dataset):
    def __init__(self, idx, train):
        self.idx, self.train = np.asarray(idx), train
    def __len__(self):
        return len(self.idx)
    def __getitem__(self, k):
        i = self.idx[k]
        x = torch.from_numpy(np.array(PIX[i])).permute(2, 0, 1).float() / 255
        if self.train:
            x = AUG(x).clamp(0, 1)
        return (x - MEAN_T) / STD_T, int(y_all[i])

idx = {s: np.nonzero(SPLIT == s)[0] for s in ("train", "val", "calib", "test")}
loader = lambda s, train=False, bs=None: DataLoader(Pix(idx[s], train), batch_size=bs or BATCH, shuffle=train,
                                                    num_workers=2, pin_memory=True, drop_last=train)

# %%
# ---- Train with resume ----
from sklearn.metrics import f1_score, confusion_matrix

freq = np.bincount(y_all[idx["train"]], minlength=C).astype(np.float64)
CLASS_W = torch.tensor((freq.sum() / (C * freq)) ** 0.5, dtype=torch.float32)  # inverse sqrt frequency

@torch.inference_mode()
def logits_of(model, s):
    model.eval(); out = []
    for x, _ in loader(s):
        with torch.autocast(DEVICE, enabled=DEVICE == "cuda"):
            out.append(model(x.to(DEVICE, non_blocking=True)).float().cpu())
    return torch.cat(out).numpy()

def val_scores(model):
    p = logits_of(model, "val").argmax(1); y = y_all[idx["val"]]
    rec = np.diag(confusion_matrix(y, p, labels=range(C))) / np.maximum(np.bincount(y, minlength=C), 1)
    return float(f1_score(y, p, average="macro")), float(rec.min())

def train(arch):
    d = Path(OUT_DIR) / arch; d.mkdir(exist_ok=True)
    cfg = ARCH_CFG.get(arch, {"lr": 3e-4, "layer_decay": None, "batch": BATCH})
    model = timm.create_model(arch, pretrained=True, num_classes=C, **cfg.get("kwargs", {})).to(DEVICE)
    head = set(id(p) for p in model.get_classifier().parameters())
    groups = []
    if cfg["layer_decay"] and hasattr(model, "blocks"):  # ViT: per-block learning-rate scale
        depth = len(model.blocks) + 1
        def layer_of(name):
            if name.startswith("blocks."):
                return int(name.split(".")[1]) + 1
            return 0 if name.startswith(("cls_token", "reg_token", "pos_embed", "patch_embed")) else depth
        for n, prm in model.named_parameters():
            groups.append({"params": [prm], "scale": cfg["layer_decay"] ** (depth - layer_of(n)),
                           "weight_decay": 0.0 if prm.ndim == 1 else 0.05})
    else:
        groups = [{"params": list(model.parameters()), "scale": 1.0, "weight_decay": 0.05}]
    opt = torch.optim.AdamW(groups, lr=cfg["lr"])
    scaler = torch.amp.GradScaler(enabled=DEVICE == "cuda")
    state = {"epoch": 0, "best": -1.0, "best_epoch": -1, "history": []}
    if (d / "last.pt").exists():
        ck = torch.load(d / "last.pt", map_location=DEVICE, weights_only=False)
        model.load_state_dict(ck["model"]); opt.load_state_dict(ck["opt"])
        scaler.load_state_dict(ck["scaler"]); state = ck["state"]
        print(f"resumed {arch} at epoch {state['epoch']}")
    crit = nn.CrossEntropyLoss(weight=CLASS_W.to(DEVICE), label_smoothing=0.1)
    E = cfg.get("epochs", MAX_EPOCHS)  # a free Colab session lasts about 4 h: the ViT gets a shorter schedule
    while state["epoch"] < E and state["epoch"] - state["best_epoch"] <= PATIENCE:
        ep = state["epoch"]; t0 = time.time(); model.train()
        for p in model.parameters():  # epoch 0 trains the new head only
            p.requires_grad = ep > 0 or id(p) in head
        lr = cfg["lr"] * 0.5 * (1 + math.cos(math.pi * ep / E)) * (3.0 if ep == 0 else 1.0)
        for g in opt.param_groups:  # cosine per epoch, set directly so resume is exact
            g["lr"] = lr * g["scale"]
        total = 0.0
        for x, y in loader("train", True, cfg["batch"]):
            x, y = x.to(DEVICE, non_blocking=True), y.to(DEVICE, non_blocking=True)
            opt.zero_grad(set_to_none=True)
            with torch.autocast(DEVICE, enabled=DEVICE == "cuda"):
                loss = crit(model(x), y)
            scaler.scale(loss).backward(); scaler.step(opt); scaler.update()
            total += loss.item() * len(y)
        f1, min_rec = val_scores(model)
        state["history"].append({"epoch": ep, "loss": total / len(idx["train"]), "val_macro_f1": f1,
                                 "val_min_recall": min_rec, "seconds": round(time.time() - t0)})
        print(state["history"][-1])
        if f1 > state["best"]:
            state["best"], state["best_epoch"] = f1, ep
            torch.save(model.state_dict(), d / "best.pt")
        state["epoch"] = ep + 1
        torch.save({"model": model.state_dict(), "opt": opt.state_dict(),
                    "scaler": scaler.state_dict(), "state": state}, d / "last.pt")
    model.load_state_dict(torch.load(d / "best.pt", map_location=DEVICE))
    peak = torch.cuda.max_memory_allocated() / 2**20 if DEVICE == "cuda" else None
    return model, {**state, "peak_gpu_mb": peak}

runs = {a: train(a) for a in ARCHS}
# Selection uses validation only; the test split is untouched until here.
ARCH = max(runs, key=lambda a: runs[a][1]["best"])
model, train_state = runs[ARCH]
print("selected", ARCH, "val macro-F1", round(train_state["best"], 4))

# %%
# ---- Calibration (temperature) and abstention thresholds on the calibration split ----
from scipy.special import softmax, logsumexp

L = {s: logits_of(model, s) for s in ("val", "calib", "test")}
Y = {s: y_all[idx[s]] for s in L}

def fit_temperature(z, y):
    t = torch.zeros(1, requires_grad=True)
    zt, yt = torch.tensor(z), torch.tensor(y)
    opt = torch.optim.LBFGS([t], lr=0.1, max_iter=200)
    def step():
        opt.zero_grad(); loss = F.cross_entropy(zt / t.exp(), yt); loss.backward(); return loss
    opt.step(step)
    return float(t.exp())

TEMP = fit_temperature(L["calib"], Y["calib"])
prob = {s: softmax(L[s] / TEMP, axis=1) for s in L}
energy = {s: -TEMP * logsumexp(L[s] / TEMP, axis=1) for s in L}  # higher = less familiar
E_THR = float(np.quantile(energy["calib"], 0.95))  # 5% of in-distribution photos flagged

THR = {}
pc, yc = prob["calib"], Y["calib"]
for c in range(C):  # smallest confidence at which accepted answers for class c reach the target
    sel = pc.argmax(1) == c
    conf, right = pc[sel, c], (yc[sel] == c)
    order = np.argsort(-conf); conf, right = conf[order], right[order]
    best = None
    for k in range(MIN_ACCEPTED, len(conf) + 1):
        if right[:k].mean() >= TARGET_PRECISION:
            best = float(conf[k - 1])
    THR[CLASSES[c]] = best  # None: this class is never auto-accepted

def decide(p, e):
    c = int(p.argmax())
    if e > E_THR:
        return "UNSUPPORTED", c
    t = THR[CLASSES[c]]
    return ("ACCEPTED_TRIAGE" if t is not None and p[c] >= t else "UNCERTAIN"), c
print("temperature", round(TEMP, 3), "| energy threshold", round(E_THR, 3))
print("class thresholds", {k: (round(v, 3) if v else None) for k, v in THR.items()})

# %%
# ---- Locked test metrics ----
from sklearn.metrics import precision_recall_fscore_support, balanced_accuracy_score, roc_auc_score

def ece(p, y, bins=15):
    conf, pred = p.max(1), p.argmax(1); e = 0.0
    for lo in np.linspace(0, 1, bins, endpoint=False):
        m = (conf > lo) & (conf <= lo + 1 / bins)
        if m.any():
            e += m.mean() * abs((pred[m] == y[m]).mean() - conf[m].mean())
    return float(e)

def brier(p, y):
    return float(((p - np.eye(C)[y]) ** 2).sum(1).mean())

pt, yt = prob["test"], Y["test"]; pred = pt.argmax(1)
dec = [decide(p, e) for p, e in zip(pt, energy["test"])]
acc_mask = np.array([d == "ACCEPTED_TRIAGE" for d, _ in dec])
P, R, F1, S = precision_recall_fscore_support(yt, pred, labels=range(C), zero_division=0)
cm = confusion_matrix(yt, pred, labels=range(C))
spec = [(cm.sum() - cm[c].sum() - cm[:, c].sum() + cm[c, c]) / (cm.sum() - cm[c].sum()) for c in range(C)]

rng = np.random.default_rng(SEED)
tg = groups[idx["test"]]; ug = np.unique(tg)
boot_f1, boot_ap = [], []
for _ in range(1000):  # bootstrap over duplicate groups, not single images
    pick = np.concatenate([np.nonzero(tg == g)[0] for g in rng.choice(ug, len(ug))])
    boot_f1.append(f1_score(yt[pick], pred[pick], average="macro"))
    a = acc_mask[pick]
    if a.any():
        boot_ap.append((pred[pick][a] == yt[pick][a]).mean())
ci = lambda v: [float(np.quantile(v, 0.025)), float(np.quantile(v, 0.975))]

subgroups = {}
test_recs = [recs[i] for i in idx["test"]]
for key in ("source", "variety", "age"):
    vals = [r.get(key) for r in test_recs]
    if any(vals):
        if key == "age":
            def band(v):
                try:
                    a = float(v)
                except (TypeError, ValueError):
                    return None
                return "<=55d" if a <= 55 else "56-70d" if a <= 70 else ">70d"
            vals = [band(v) for v in vals]
        for v in sorted({v for v in vals if v}):
            m = np.array([x == v for x in vals])
            if m.sum() >= 30:
                subgroups[f"{key}={v}"] = {"n": int(m.sum()),
                                           "macro_f1": float(f1_score(yt[m], pred[m], average="macro")),
                                           "accuracy": float((yt[m] == pred[m]).mean())}

def run_np(x):  # batched inference on preprocessed NCHW float32
    out = []
    with torch.inference_mode():
        for s in range(0, len(x), BATCH):
            out.append(model.eval()(torch.tensor(x[s:s + BATCH]).to(DEVICE)).float().cpu().numpy())
    return np.concatenate(out)

# Stress: the same test photos made blurry or dark should be accepted far less often.
def stress(fn, n=300):
    sub = idx["test"][:n]
    z = run_np(np.stack([to_input(np.asarray(fn(Image.fromarray(np.array(PIX[i]))))) for i in sub]))
    p, e = softmax(z / TEMP, 1), -TEMP * logsumexp(z / TEMP, 1)
    return float(np.mean([decide(a, b)[0] == "ACCEPTED_TRIAGE" for a, b in zip(p, e)]))
stress_res = {
    "clean_accept_rate": float(acc_mask[:300].mean()),
    "blur_r6_accept_rate": stress(lambda im: im.filter(ImageFilter.GaussianBlur(6))),
    "dark_x0.25_accept_rate": stress(lambda im: Image.fromarray((np.asarray(im) * 0.25).astype(np.uint8))),
}

ood = {"status": "NOT_EVALUATED", "reason": f"no images in {OOD_DIR} and PlantDoc unavailable"}
ood_files = [p for p in Path(OOD_DIR).rglob("*") if p.suffix.lower() in IMG_EXT] if Path(OOD_DIR).exists() else []
PD = Path("/content/plantdoc")
try:  # leaves of other crops (no rice in PlantDoc), evaluation only
    if not PD.exists():
        subprocess.run(["wget", "-q", "-O", "/content/plantdoc.zip", PLANTDOC_ZIP], check=True)
        subprocess.run(["unzip", "-q", "/content/plantdoc.zip", "-d", str(PD)], check=True)
    pd_files = sorted(p for p in PD.rglob("*") if p.suffix.lower() in IMG_EXT)
    ood_files += list(np.random.default_rng(SEED).choice(pd_files, min(OOD_MAX, len(pd_files)), replace=False))
except Exception as e:
    print("PlantDoc not used:", repr(e))
def ood_load(p):
    try:
        return to_input(letterbox(Image.open(p)))
    except Exception:
        return None
ood_x = [x for x in map(ood_load, ood_files) if x is not None]
if len(ood_x) >= 30:
    ood_files = ood_x
    z = np.concatenate([run_np(np.stack(ood_files[i:i + 64])) for i in range(0, len(ood_files), 64)]); po, eo = softmax(z / TEMP, 1), -TEMP * logsumexp(z / TEMP, 1)
    lab = np.r_[np.zeros(len(energy["test"])), np.ones(len(eo))]
    ood = {"status": "EVALUATED", "n_ood": len(eo),
           "auroc_energy": float(roc_auc_score(lab, np.r_[energy["test"], eo])),
           "auroc_max_softmax": float(roc_auc_score(lab, -np.r_[pt.max(1), po.max(1)])),
           "false_accept_rate": float(np.mean([decide(a, b)[0] == "ACCEPTED_TRIAGE" for a, b in zip(po, eo)])),
           "flagged_unsupported_rate": float(np.mean(eo > E_THR))}

metrics = {
    "split_counts": counts, "selected_arch": ARCH,
    "val_macro_f1": train_state["best"],
    "test": {
        "n": int(len(yt)), "macro_f1": float(f1_score(yt, pred, average="macro")),
        "macro_f1_ci95": ci(boot_f1), "balanced_accuracy": float(balanced_accuracy_score(yt, pred)),
        "per_class": {CLASSES[c]: {"precision": float(P[c]), "recall": float(R[c]), "f1": float(F1[c]),
                                   "specificity": float(spec[c]), "support": int(S[c])} for c in range(C)},
        "confusion": cm.tolist(),
        "ece_raw": ece(softmax(L["test"], 1), yt), "ece_calibrated": ece(pt, yt),
        "brier_raw": brier(softmax(L["test"], 1), yt), "brier_calibrated": brier(pt, yt),
        "decisions": {k: int(sum(d == k for d, _ in dec)) for k in ("ACCEPTED_TRIAGE", "UNCERTAIN", "UNSUPPORTED")},
        "accepted_coverage": float(acc_mask.mean()),
        "accepted_precision": float((pred[acc_mask] == yt[acc_mask]).mean()) if acc_mask.any() else None,
        "accepted_precision_ci95": ci(boot_ap) if boot_ap else None,
        "subgroups": subgroups, "stress": stress_res,
    },
    "ood": ood,
}
print(json.dumps(metrics["test"] | {"per_class": "...", "confusion": "..."}, indent=1))
print(json.dumps(ood, indent=1))

# %%
# ---- Export ONNX, check parity, write the bundle ----
model.eval().cpu()
onnx_path = Path(OUT_DIR) / "m04_model.onnx"
torch.onnx.export(model, torch.zeros(1, 3, IMG_SIZE, IMG_SIZE), onnx_path, opset_version=17,
                  input_names=["input"], output_names=["logits"],
                  dynamic_axes={"input": {0: "n"}, "logits": {0: "n"}}, dynamo=False)
onnx.checker.check_model(str(onnx_path))
sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])

# Parity cases: original test files (CC BY 4.0) + expected letterbox pixels + expected logits.
pick = idx["test"][:: max(1, len(idx["test"]) // 16)][:16]
cases = {}
x_ref = np.stack([to_input(letterbox(Image.open(recs[i]["path"]))) for i in pick])
with torch.inference_mode():
    z_torch = model(torch.tensor(x_ref)).numpy()
z_onnx = sess.run(None, {"input": x_ref})[0]
parity = {"max_abs_logit_diff_torch_vs_onnx": float(np.abs(z_torch - z_onnx).max()),
          "argmax_agree": bool((z_torch.argmax(1) == z_onnx.argmax(1)).all())}
assert parity["argmax_agree"] and parity["max_abs_logit_diff_torch_vs_onnx"] < 1e-3, parity
for k, i in enumerate(pick):
    cases[f"file_{k}"] = np.frombuffer(Path(recs[i]["path"]).read_bytes(), dtype=np.uint8)
    cases[f"letterbox_{k}"] = letterbox(Image.open(recs[i]["path"]))
    cases[f"label_{k}"] = np.array(y_all[i])
cases["logits"] = z_onnx
np.savez_compressed(Path(OUT_DIR) / "m04_parity_cases.npz", **cases)

try:
    from huggingface_hub import model_info
    weights_licence = getattr(model_info(f"timm/{ARCH}").card_data, "license", None)
except Exception as e:
    weights_licence = f"UNREAD ({e!r})"

model_sha = hashlib.sha256(onnx_path.read_bytes()).hexdigest()
bundle = {
    "model_id": "M04", "task": "paddy leaf supported-class triage with abstention",
    "run_name": RUN_NAME, "arch": ARCH, "artifact": "m04_model.onnx", "artifact_sha256": model_sha,
    "classes": CLASSES, "class_kinds": KIND, "preprocess": PREPROCESS,
    "calibration": {"method": "temperature scaling on the calibration split", "temperature": TEMP},
    "decision": {
        "order": ["backend image gate fails -> BAD_IMAGE",
                  "energy > energy_threshold -> UNSUPPORTED",
                  "calibrated p[argmax] >= class_threshold[argmax] -> ACCEPTED_TRIAGE",
                  "otherwise UNCERTAIN (top-3 candidates may be shown as candidates only)"],
        "energy": "-T * logsumexp(logits / T)", "energy_threshold": E_THR,
        "class_thresholds": THR, "target_precision": TARGET_PRECISION, "min_accepted": MIN_ACCEPTED,
        "served_policy": "ACCEPTED_TRIAGE stays disabled until an AP field test with agronomist labels passes",
    },
    "metrics": metrics, "parity": parity,
    "training": {"seed": SEED, "img_size": IMG_SIZE, "batch": BATCH, "max_epochs": MAX_EPOCHS,
                 "patience": PATIENCE, "arch_cfg": {a: {k: v for k, v in ARCH_CFG.get(a, {}).items() if k != "kwargs"} for a in runs},
                 "optimizer": "AdamW wd 0.05 (0 on 1-D params for ViT), cosine per epoch from arch_cfg lr; "
                              "epoch 0 head only at 3x lr; ViT layer-wise lr decay per arch_cfg",
                 "loss": "cross-entropy, label smoothing 0.1, inverse-sqrt class weights",
                 "augmentation": "RandomResizedCrop(0.7-1), flips, rotation 15, brightness/contrast 0.2, "
                                 "saturation 0.1, no hue, blur p=0.1",
                 "history": {a: runs[a][1]["history"] for a in runs},
                 "peak_gpu_mb": train_state.get("peak_gpu_mb")},
    "data": {"source": DATA_SOURCE, "licence": DATA_LICENCE,
             "attribution": ({n: f"data.mendeley.com/datasets/{d}/{v} (CC BY 4.0)" for n, (d, v, _) in MENDELEY.items()}
                             if DATA_SOURCE == "mendeley" else
                             "Petchiammal, Kiruba B., Murugan, Arjunan P. Paddy Doctor: A Visual Image "
                             "Dataset for Automated Paddy Disease Classification and Benchmarking. "
                             "IEEE DataPort, doi:10.21227/hz4v-af08"),
             "geography": ({n: o for n, (_, _, o) in MENDELEY.items()} if DATA_SOURCE == "mendeley"
                           else "Tirunelveli district, Tamil Nadu, India; Feb-Apr 2021"),
             "images_per_source": {s_: sum(r["source"] == s_ for r in recs) for s_ in SOURCES}, "images_used": N,
             "corrupt": len(bad), "exact_duplicates_removed": exact_dupes,
             "conflicting_label_hashes_dropped": len(conflict_sha),
             "near_duplicate_bits": NEAR_DUP_BITS, "near_duplicate_groups": int(len(np.unique(groups))),
             "groups_mixing_labels": near_conflicts, "dataset_sha256": DATASET_SHA,
             "splits_sha256": SPLIT_SHA, "split_method": "StratifiedGroupKFold(10) by pHash group; "
             "folds 0-6 train, 7 val, 8 calib, 9 test",
             "limitation": "no farm/session ids in the source; groups are near-duplicate clusters only",
             "quality_stats": {"lap_var_p05": float(np.quantile([r['lap_var'] for r in recs], 0.05)),
                               "luma_p05": float(np.quantile([r['luma'] for r in recs], 0.05)),
                               "luma_p95": float(np.quantile([r['luma'] for r in recs], 0.95))}},
    "weights": {"pretrained": f"timm/{ARCH}", "licence_from_hf_card": weights_licence},
    "environment": ENV,
    "unsupported_use": ["diagnosis", "treatment or dosage advice", "crops other than paddy",
                        "panicle/stem-only photos unless the class is listed", "AP claims before a field test"],
}
Path(OUT_DIR, "m04_bundle.json").write_text(json.dumps(bundle, indent=1, default=float))
with zipfile.ZipFile(Path(OUT_DIR) / "m04_bundle.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for name in ("m04_model.onnx", "m04_bundle.json", "m04_parity_cases.npz", "splits.csv"):
        z.write(Path(OUT_DIR) / name, name)
print("DONE. Bring back:", Path(OUT_DIR) / "m04_bundle.zip", "| model sha256", model_sha)

# %% [markdown]
# ## External test: datasets the model never saw
#
# Five more CC BY 4.0 rice leaf datasets from other farms, phones and years. None of them is used for
# training, calibration or model choice. Any photo that is a near-copy (pHash, all 8 orientations) of
# a training photo is removed first, so this measures how the model does on genuinely new fields.

# %%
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
