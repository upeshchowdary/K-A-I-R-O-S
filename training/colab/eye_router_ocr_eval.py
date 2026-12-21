# %% [markdown]
# # Eye: router and label-reading test on real web photos (Colab, CPU is enough)
#
# Measures the two pretrained stages of Eye on photos fetched from a web image search:
# 1. **Router**: SigLIP 2 zero-shot ("what is this photo?") over leaf / pesticide / fertilizer /
#    other, alone and combined with the amount of label text OCR finds.
# 2. **Label reading**: RapidOCR (PP-OCRv5 models on ONNX Runtime) + rules that pull the active
#    ingredient, strength and formulation (pesticides) or the N-P-K grade (fertilizers).
#
# Ground truth is the search query (e.g. "Tricyclazole 75% WP"). Web results are noisy, so every
# miss is written to a contact sheet for a person to check before a number is trusted. Photos stay
# in this runtime for testing only: nothing is saved to Drive except scores and small contact sheets.

# %%
import subprocess, sys
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "ddgs", "rapidocr", "onnxruntime",
                "transformers>=4.49", "sentencepiece", "protobuf"], check=True)
import io, re, json, time, hashlib, random
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import numpy as np, requests, torch
from PIL import Image, ImageOps, ImageDraw
from ddgs import DDGS

OUT = Path("/content/drive/MyDrive/kairos/runs/eye-eval-2026-12");
from google.colab import drive
drive.mount("/content/drive")
OUT.mkdir(parents=True, exist_ok=True)
IMG = Path("/content/webimg"); IMG.mkdir(exist_ok=True)
random.seed(7)

PESTICIDES = ["Tricyclazole 75% WP", "Chlorpyrifos 20% EC", "Imidacloprid 17.8% SL", "Mancozeb 75% WP",
              "Glyphosate 41% SL", "Hexaconazole 5% EC", "Carbendazim 50% WP", "Thiamethoxam 25% WG",
              "Propiconazole 25% EC", "Fipronil 5% SC", "Acephate 75% SP", "Cartap Hydrochloride 50% SP"]
FERTILIZERS = {"Urea": "46-0-0", "DAP": "18-46-0", "MOP potash": "0-0-60", "10-26-26": "10-26-26",
               "20-20-0-13": "20-20-0-13", "19-19-19": "19-19-19", "Single Super Phosphate": "0-16-0",
               "12-32-16": "12-32-16"}
LEAF_Q = ["rice blast leaf symptoms", "paddy bacterial leaf blight leaf", "rice brown spot leaf",
          "rice tungro field", "paddy sheath blight", "healthy rice leaves field", "chilli leaf curl plant",
          "cotton leaf disease", "maize leaf blight", "tomato leaf disease", "groundnut leaf spot", "banana leaf"]
OTHER_Q = ["tractor in field india", "farmer portrait india", "village road india", "smartphone on table",
           "cow in village", "indian rupee notes", "shop receipt bill", "handwritten notebook page",
           "ploughed soil field", "water pump irrigation"]

def search(q, n):
    for attempt in range(3):
        try:
            return [r["image"] for r in DDGS().images(q, max_results=n, safesearch="moderate")]
        except Exception as e:
            time.sleep(4 + 4 * attempt)
    return []

def fetch(url):
    try:
        r = requests.get(url, timeout=15, headers={"User-Agent": "Mozilla/5.0 (research test)"})
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(r.content))).convert("RGB")
        if min(im.size) < 200:
            return None
        im.thumbnail((1600, 1600))
        p = IMG / (hashlib.sha1(r.content).hexdigest()[:16] + ".jpg")
        im.save(p, quality=90)
        return p
    except Exception:
        return None

_have_items = "items" in globals() and items and isinstance(items[0], tuple) and Path(str(items[0][0])).exists()
items = items if _have_items else []  # (path, kind, truth); reused when this runs again in the same session
jobs = [] if _have_items else ([(f"{q} pack", "pesticide", q) for q in PESTICIDES] +
        [(f"{k} fertilizer bag India", "fertilizer", g) for k, g in FERTILIZERS.items()] +
        [(q, "leaf", q) for q in LEAF_Q] + [(q, "other", q) for q in OTHER_Q])
for q, kind, truth in jobs:
    urls = search(q, 14)
    with ThreadPoolExecutor(8) as ex:
        paths = [p for p in ex.map(fetch, urls) if p]
    items += [(p, kind, truth) for p in paths[:10]]
    print(f"{kind:10s} {q[:40]:40s} {len(paths)}")
    time.sleep(1.5)
seen, uniq = set(), []
for it in items:  # the same picture often comes back for two queries
    if it[0].name not in seen:
        seen.add(it[0].name); uniq.append(it)
items = uniq
print("photos:", {k: sum(1 for _, x, _ in items if x == k) for k in ("leaf", "pesticide", "fertilizer", "other")})

# %%
# ---- Label text (OCR) on every photo: used by the router as a second signal and by the reader ----
from rapidocr import RapidOCR
ocr = RapidOCR()
def read_text(p):
    try:
        r = ocr(str(p))
        return [(t, float(s)) for t, s in zip(r.txts or [], r.scores or [])]
    except Exception:
        return []
t0 = time.time()
if not ("TEXT" in globals() and all(p in TEXT for p, _, _ in items)):
    TEXT = {p: read_text(p) for p, _, _ in items}
print(f"OCR {len(items)} photos in {time.time() - t0:.0f}s on CPU")

# %%
# ---- Router: SigLIP 2 zero-shot ----
from transformers import AutoModel, AutoProcessor
RID = "google/siglip2-base-patch16-224"
rmodel, rproc = AutoModel.from_pretrained(RID).eval(), AutoProcessor.from_pretrained(RID)
PROMPTS = {
    "leaf": ["a photo of a crop leaf", "a close-up photo of a diseased plant leaf", "a photo of rice plants in a field",
             "a photo of green leaves"],
    "pesticide": ["a photo of a pesticide bottle", "a photo of an insecticide packet", "a photo of a fungicide pack with a label",
                  "a photo of an agrochemical container"],
    "fertilizer": ["a photo of a fertilizer bag", "a photo of a sack of urea fertilizer", "a photo of a bag of DAP fertilizer",
                   "a photo of a fertilizer packet"],
    "other": ["a photo of a person", "a photo of a vehicle", "a photo of a document", "a photo of an animal",
              "a photo of a road", "a photo of money", "a photo of a phone", "a photo of bare soil"],
}
KINDS = list(PROMPTS)
with torch.inference_mode():
    tin = rproc(text=[p for k in KINDS for p in PROMPTS[k]], padding="max_length", max_length=64, return_tensors="pt")
    _feat = lambda o: o if isinstance(o, torch.Tensor) else getattr(o, "pooler_output", None) if getattr(o, "pooler_output", None) is not None else o[0]
    T = torch.nn.functional.normalize(_feat(rmodel.get_text_features(**tin)), dim=-1)
    owner = np.array([i for i, k in enumerate(KINDS) for _ in PROMPTS[k]])
def route_scores(paths):
    out = []
    with torch.inference_mode():
        for i in range(0, len(paths), 32):
            ims = [Image.open(p).convert("RGB") for p in paths[i:i + 32]]
            I = torch.nn.functional.normalize(_feat(rmodel.get_image_features(**rproc(images=ims, return_tensors="pt"))), dim=-1)
            sim = (I @ T.T).numpy()
            out.append(np.stack([sim[:, owner == k].max(1) for k in range(len(KINDS))], 1))
    return np.concatenate(out)
S = route_scores([p for p, _, _ in items])
truth = np.array([KINDS.index(k) for _, k, _ in items])
def softmax(x, t): e = np.exp((x - x.max(1, keepdims=True)) / t); return e / e.sum(1, keepdims=True)
P = softmax(S, 0.01)
textlen = np.array([sum(len(t) for t, s in TEXT[p] if s > 0.6) for p, _, _ in items])

def report(pred, conf, thr):
    ask = conf < thr
    ans = ~ask
    return {"answered": float(ans.mean()), "accuracy_when_answered": float((pred[ans] == truth[ans]).mean()) if ans.any() else None,
            "accuracy_all_counting_asks_as_wrong": float(((pred == truth) & ans).mean()),
            "per_kind": {k: {"n": int((truth == i).sum()), "acc_answered": float((pred[ans & (truth == i)] == i).mean()) if (ans & (truth == i)).any() else None,
                             "asked": float(ask[truth == i].mean())} for i, k in enumerate(KINDS)}}
pred = P.argmax(1); conf = P.max(1)
router = {"siglip_only": {f"thr={t}": report(pred, conf, t) for t in (0.0, 0.5, 0.7)}}
# second signal: a pack has label text; a leaf almost never does
P2 = P.copy()
P2[:, KINDS.index("leaf")] *= np.where(textlen > 40, 0.3, 1.0)
for k in ("pesticide", "fertilizer"):
    P2[:, KINDS.index(k)] *= np.where(textlen < 8, 0.5, 1.0)
P2 /= P2.sum(1, keepdims=True)
router["siglip_plus_text"] = {f"thr={t}": report(P2.argmax(1), P2.max(1), t) for t in (0.0, 0.5, 0.7)}
cm = np.zeros((4, 4), int)
for a, b in zip(truth, P2.argmax(1)): cm[a, b] += 1
router["confusion_rows_truth_cols_pred"] = {"labels": KINDS, "matrix": cm.tolist()}
print(json.dumps(router, indent=1))

# %%
# ---- Label reading: active ingredient + strength + formulation; fertilizer grade ----
FORMS = r"(WP|EC|SL|SC|WG|WDG|SP|GR|G|DF|FS|AS|CS|OD|SE|ZC|EW|ME|DS|SG)"
STRENGTH = re.compile(r"(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*(?:w/w|w/v)?\s*" + FORMS + r"\b", re.I)
GRADE = re.compile(r"\b(\d{1,2})\s*[-:–]\s*(\d{1,2})\s*[-:–]\s*(\d{1,2})(?:\s*[-:–]\s*(\d{1,2}))?\b")
def parse_pesticide(lines):
    text = " ".join(t for t, s in lines if s > 0.5)
    low = text.lower()
    actives = [q.split(" ")[0].lower() for q in PESTICIDES] + ["cartap"]
    found = [a for a in actives if a in low]
    m = STRENGTH.search(text)
    return {"active": found[0] if found else None,
            "strength": m.group(1).replace(",", ".") if m else None, "form": m.group(2).upper() if m else None, "text": text[:300]}
def parse_grade(lines):
    text = " ".join(t for t, s in lines if s > 0.5)
    if re.search(r"\burea\b", text, re.I) or re.search(r"46\s*%\s*N", text, re.I):
        return "46-0-0", text[:300]
    if re.search(r"\b(DAP|di-?ammonium)\b", text, re.I):
        return "18-46-0", text[:300]
    if re.search(r"\b(MOP|muriate|potash)\b", text, re.I) and re.search(r"60", text):
        return "0-0-60", text[:300]
    if re.search(r"super\s*phosphate|\bSSP\b", text, re.I):
        return "0-16-0", text[:300]
    m = GRADE.search(text)
    if m:
        return "-".join(x for x in m.groups() if x is not None), text[:300]
    return None, text[:300]

reads, misses = {"pesticide": [], "fertilizer": []}, []
for p, k, q in items:
    if k == "pesticide":
        r = parse_pesticide(TEXT[p]); want_a = q.split(" ")[0].lower(); want_s, want_f = re.search(r"([\d.]+)% (\w+)", q).groups()
        ok_a = r["active"] == want_a; ok_full = ok_a and r["strength"] == want_s and r["form"] == want_f
        reads["pesticide"].append({"photo": p.name, "query": q, "active_ok": ok_a, "full_ok": ok_full, "read": {x: r[x] for x in ("active", "strength", "form")}})
        if not ok_full: misses.append((p, f"{q} -> {r['active']} {r['strength']} {r['form']}"))
    elif k == "fertilizer":
        g, text = parse_grade(TEXT[p])
        reads["fertilizer"].append({"photo": p.name, "query": q, "grade_ok": g == q, "read": g})
        if g != q: misses.append((p, f"{q} -> {g}"))
label = {
    "pesticide": {"n": len(reads["pesticide"]), "active_found": float(np.mean([r["active_ok"] for r in reads["pesticide"]] or [0])),
                  "active_strength_form": float(np.mean([r["full_ok"] for r in reads["pesticide"]] or [0]))},
    "fertilizer": {"n": len(reads["fertilizer"]), "grade_correct": float(np.mean([r["grade_ok"] for r in reads["fertilizer"]] or [0]))},
}
print(json.dumps(label, indent=1))

# %%
# ---- Contact sheets of every miss, for a person to check whether the photo or the reader is wrong ----
def sheet(rows, name, per=24):
    for s in range(0, len(rows), per):
        chunk = rows[s:s + per]; W, H = 6, (len(chunk) + 5) // 6
        canvas = Image.new("RGB", (W * 260, H * 300), "white"); d = ImageDraw.Draw(canvas)
        for i, (p, cap) in enumerate(chunk):
            im = Image.open(p).convert("RGB"); im.thumbnail((250, 250))
            x, y = (i % W) * 260 + 5, (i // W) * 300 + 5
            canvas.paste(im, (x, y)); d.text((x, y + 255), cap[:42], fill="black"); d.text((x, y + 270), cap[42:84], fill="black")
        canvas.save(OUT / f"{name}_{s // per}.jpg", quality=85)
rmiss = [(p, f"{k} -> {KINDS[P2.argmax(1)[i]]} {P2.max(1)[i]:.2f} t{textlen[i]}") for i, (p, k, q) in enumerate(items) if P2.argmax(1)[i] != truth[i]]
sheet(rmiss, "router_miss"); sheet(misses, "label_miss")
json.dump({"router": router, "label": label, "reads": reads, "n_photos": len(items)}, open(OUT / "eye_eval.json", "w"), indent=1)
print("router misses:", len(rmiss), "| label misses:", len(misses), "| sheets in", OUT)
