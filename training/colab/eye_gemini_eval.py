# %% [markdown]
# # Eye: vision models as the second opinion, measured side by side
#
# Candidates (each only if its Colab secret exists, keys never printed, one key per provider):
# Gemini (GEMINI_API_KEY), OpenAI (OPENAI_API_KEY), Groq (GROQ_API_KEY). Every candidate gets the
# same photos and the same question, and is scored on its own:
# 1. rice leaves from the five external datasets (never trained on), against their labels;
# 2. PlantDoc leaves of 13 other crops: is the crop right, is "healthy vs sick" right;
# 3. the web pack photos from eye_router_ocr_eval: what kind of photo, which active / grade.
# Then the "two opinions" rule on rice: M04 + each candidate, accuracy when they agree.
# Only test photos (public datasets, web search results) are sent, never a farmer's photo.

# %%
import base64, io, json, random, re, time
from pathlib import Path
import numpy as np, requests
from PIL import Image
from google.colab import userdata

def secret(name):
    try:
        return userdata.get(name)
    except Exception:
        return None

RICE = ["bacterial_leaf_blight", "blast", "brown_spot", "healthy", "hispa", "leaf_scald", "leaf_smut",
        "narrow_brown_spot", "neck_blast", "sheath_blight", "tungro"]
FIELDS = ["subject", "crop", "rice_condition", "condition_name", "confidence",
          "label_active_ingredient", "label_strength_formulation", "label_npk_grade"]
PROMPT = ("You are an agronomist checking a farmer's photo in Andhra Pradesh, India. Say what the photo shows. "
          "If it is a plant, name the crop and its main visible problem; for rice, choose the closest rice_condition "
          "or 'cannot_tell' when the photo does not show enough. If it is a pesticide or fertilizer pack, read the label "
          "exactly as printed and never guess label text. Reply with one JSON object with keys " + ", ".join(FIELDS) +
          ". subject is one of plant_leaf_or_crop, pesticide_pack, fertilizer_pack, other. rice_condition is one of "
          + ", ".join(RICE + ["other_problem", "not_rice", "cannot_tell"]) + ". confidence is your probability (0-1) "
          "that the crop and condition are both right. label_strength_formulation looks like '75% WP'; "
          "label_npk_grade looks like '18-46-0'; use '' when not readable.")

def jpeg_b64(path):
    im = Image.open(path).convert("RGB"); im.thumbnail((1024, 1024))
    buf = io.BytesIO(); im.save(buf, "JPEG", quality=88)
    return base64.b64encode(buf.getvalue()).decode()

def retrying(call, tries=6):
    # out of credit / daily quota is not worth waiting for: give up at once
    for i in range(tries):
        try:
            r = call()
        except requests.RequestException:
            time.sleep(5 * (i + 1)); continue
        if r.status_code == 200:
            return r
        if r.status_code == 429 and re.search(r"insufficient_quota|credit|PerDay|per day", r.text, re.I):
            print("quota exhausted:", r.text[:120].replace("\n", " ")); return None
        if r.status_code in (429, 500, 502, 503):
            time.sleep(min(60, 6 * 2 ** i)); continue
        print("api error", r.status_code, r.text[:160]); return None
    return None

PROVIDERS = {}
if (gk := secret("GEMINI_API_KEY")):
    GH = {"x-goog-api-key": gk, "Content-Type": "application/json"}
    gn = [m["name"].split("/")[-1] for m in requests.get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", headers=GH, timeout=30).json().get("models", [])
          if "generateContent" in m.get("supportedGenerationMethods", [])]
    GMODEL = next((m for p in (r"gemini-3(\.\d+)?-flash", r"gemini-2\.5-flash", r"gemini-flash-latest") for m in sorted(gn, reverse=True) if re.fullmatch(p, m)), None)
    def ask_gemini(path):
        body = {"contents": [{"parts": [{"text": PROMPT}, {"inline_data": {"mime_type": "image/jpeg", "data": jpeg_b64(path)}}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0}}
        r = retrying(lambda: requests.post(f"https://generativelanguage.googleapis.com/v1beta/models/{GMODEL}:generateContent", headers=GH, json=body, timeout=90))
        try:
            return json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"]) if r else None
        except Exception:
            return None
    if GMODEL: PROVIDERS[f"gemini:{GMODEL}"] = ask_gemini
def chat_provider(url, key, model):
    H_ = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    def ask_(path):
        body = {"model": model, "response_format": {"type": "json_object"},
                "messages": [{"role": "user", "content": [{"type": "text", "text": PROMPT},
                              {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + jpeg_b64(path)}}]}]}
        if "gpt-5" in model:
            body["reasoning_effort"] = "low"  # a quick look, like the app will use
        elif not model.startswith("o"):
            body["temperature"] = 0
        r = retrying(lambda: requests.post(url, headers=H_, json=body, timeout=120))
        try:
            return json.loads(r.json()["choices"][0]["message"]["content"]) if r else None
        except Exception:
            return None
    return ask_
if (ok_ := secret("OPENAI_API_KEY")):
    on = [m["id"] for m in requests.get("https://api.openai.com/v1/models", headers={"Authorization": f"Bearer {ok_}"}, timeout=30).json().get("data", [])]
    for OMODEL in [m for m in ("gpt-5.5", "gpt-5.4-mini") if m in on] or [m for m in ("gpt-4.1",) if m in on]:
        PROVIDERS[f"openai:{OMODEL}"] = chat_provider("https://api.openai.com/v1/chat/completions", ok_, OMODEL)
if (rk := secret("OPENROUTER_API_KEY")):  # one key, several vision models; measure each, never mix them
    om = {m["id"]: m for m in requests.get("https://openrouter.ai/api/v1/models", timeout=30).json().get("data", [])}
    credit = requests.get("https://openrouter.ai/api/v1/key", headers={"Authorization": f"Bearer {rk}"}, timeout=30).json().get("data", {})
    print("openrouter key: limit", credit.get("limit"), "usage", credit.get("usage"), "free tier", credit.get("is_free_tier"))
    vision = lambda m: "image" in (om[m].get("architecture", {}).get("input_modalities") or [])
    wanted = ["google/gemini-2.5-flash", "qwen/qwen2.5-vl-72b-instruct", "meta-llama/llama-4-maverick"]
    pool = [m for m in wanted if m in om and vision(m)] if not credit.get("is_free_tier") else []
    pool += [m for m in sorted(om) if m.endswith(":free") and vision(m) and any(x in m for x in ("gemini", "qwen", "llama-4", "gemma"))][:3]
    for m in pool:
        PROVIDERS[f"openrouter:{m}"] = chat_provider("https://openrouter.ai/api/v1/chat/completions", rk, m)
if (qk := secret("GROQ_API_KEY")):
    qn = [m["id"] for m in requests.get("https://api.groq.com/openai/v1/models", headers={"Authorization": f"Bearer {qk}"}, timeout=30).json().get("data", [])]
    QMODEL = next((m for p in ("llama-4-maverick", "llama-4-scout", "qwen/qwen3") for m in sorted(qn) if p in m), None)
    if QMODEL: PROVIDERS[f"groq:{QMODEL}"] = chat_provider("https://api.groq.com/openai/v1/chat/completions", qk, QMODEL)
# a provider that fails 5 times in a row (no credit, daily quota) is dropped for the rest of the run
FAILS = {}
def guarded(name, fn):
    def g(path):
        if FAILS.get(name, 0) >= 5:
            return None
        out = fn(path)
        FAILS[name] = 0 if out else FAILS.get(name, 0) + 1
        if FAILS[name] == 5: print("dropping", name, "after 5 failures in a row")
        return out
    return g
PROVIDERS = {n: guarded(n, f) for n, f in PROVIDERS.items()}
print("candidates:", list(PROVIDERS))
GOUT = Path(OUT_DIR) / "vision"; GOUT.mkdir(exist_ok=True)
rng = random.Random(11)

# %%
# ---- 1) rice: external datasets (`ext`, `pe`, `dec_e` from the external cell) ----
if "ext" not in globals() or not ext:  # outside datasets not downloaded (e.g. Mendeley outage): skip the rice part
    ext, pe, dec_e = [], np.zeros((0, 1)), []
    print("rice part skipped: no external rice photos in this session")
by_cls = {}
for i, r in enumerate(ext):
    by_cls.setdefault(r["label"], []).append(i)
# Gemini's free tier allows about 250 requests a day: 12 rice photos per class, 2 per PlantDoc class, 60 packs
rice_idx = [i for c, ix in sorted(by_cls.items()) for i in rng.sample(ix, min(12, len(ix)))]
rice = [{"i": i, "truth": ext[i]["label"], "source": ext[i]["source"], "m04": CLASSES[int(pe[i].argmax())],
         "m04_decision": dec_e[i], "vision": {}} for i in rice_idx]
for name, ask_ in PROVIDERS.items():
    for n_, row in enumerate(rice):
        row["vision"][name] = ask_(ext[row["i"]]["path"])
        if n_ % 50 == 0: print(name, "rice", n_, "/", len(rice))
    json.dump(rice, open(GOUT / "rice.json", "w"), indent=1)

def rice_summary(name):
    ok = [r for r in rice if r["vision"].get(name)]
    if not ok: return None
    said = [str(r["vision"][name].get("rice_condition", "")) for r in ok]
    g_right = np.array([s == r["truth"] for s, r in zip(said, ok)])
    m_right = np.array([r["m04"] == r["truth"] for r in ok])
    agree = np.array([s == r["m04"] for s, r in zip(said, ok)])
    m_acc = np.array([r["m04_decision"] == "ACCEPTED_TRIAGE" for r in ok])
    crop_rice = np.mean([bool(re.search(r"rice|paddy", str(r["vision"][name].get("crop", "")), re.I)) for r in ok])
    per = {}
    for c in sorted({r["truth"] for r in ok}):
        cc = [s for s, r in zip(said, ok) if r["truth"] == c]
        per[c] = {"n": len(cc), "acc": float(np.mean([s == c for s in cc]))}
    return {"n": len(ok), "crop_is_rice": float(crop_rice), "condition_acc": float(g_right.mean()),
            "m04_acc_same_photos": float(m_right.mean()), "agree_rate": float(agree.mean()),
            "acc_when_agree": float(m_right[agree].mean()) if agree.any() else None,
            "agree_and_m04_accepted_rate": float((agree & m_acc).mean()),
            "acc_when_agree_and_m04_accepted": float(m_right[agree & m_acc].mean()) if (agree & m_acc).any() else None,
            "per_class": per}
summary = {"rice": {n: rice_summary(n) for n in PROVIDERS}}
print(json.dumps(summary["rice"], indent=1))
json.dump(summary, open(GOUT / "summary.json", "w"), indent=1)

# %%
# ---- 2) other crops: PlantDoc test folders ("Tomato leaf late blight", "Corn rust leaf", ...) ----
pd_dirs = sorted({p.parent for p in Path("/content/plantdoc").rglob("*") if p.suffix.lower() in IMG_EXT and "/test/" in str(p).lower()})
crops = []
for d_ in pd_dirs:
    ims = sorted(x for x in d_.iterdir() if x.suffix.lower() in IMG_EXT)
    crops += [{"folder": d_.name, "path": str(p)} for p in rng.sample(ims, min(2, len(ims)))]
CROPWORD = {"corn": ["maize", "corn"], "bell_pepper": ["pepper", "capsicum"], "soyabean": ["soy"], "soybean": ["soy"], "grape": ["grape"],
            "squash": ["squash", "pumpkin"], "potato": ["potato"], "tomato": ["tomato"], "apple": ["apple"], "blueberry": ["blueberry"],
            "cherry": ["cherry"], "peach": ["peach"], "raspberry": ["raspberry"], "strawberry": ["strawberry"]}
def crop_ok(folder, said):
    f = folder.lower().replace(" ", "_")
    for k, words in CROPWORD.items():
        if f.startswith(k):
            return any(w in said.lower() for w in words)
    return said.lower()[:4] in f
def healthy_ok(folder, cond):
    sick = bool(re.search(r"blight|rust|spot|scab|mold|mildew|virus|rot|bacterial|mites|curl|mosaic", folder, re.I))
    return sick != ("healthy" in cond.lower())
summary["other_crops"] = {}
for name, ask_ in PROVIDERS.items():
    res = [(c["folder"], ask_(c["path"])) for c in crops]
    ok = [(f, g) for f, g in res if g]
    summary["other_crops"][name] = {"n": len(ok), "crop_correct": float(np.mean([crop_ok(f, str(g.get("crop", ""))) for f, g in ok])) if ok else None,
                                    "healthy_vs_sick_correct": float(np.mean([healthy_ok(f, str(g.get("condition_name", ""))) for f, g in ok])) if ok else None}
    json.dump(res, open(GOUT / f"plantdoc_{re.sub(r'[^a-z0-9]+', '_', name.lower())}.json", "w"), indent=1)
print(json.dumps(summary["other_crops"], indent=1))
json.dump(summary, open(GOUT / "summary.json", "w"), indent=1)

# %%
# ---- 3) packs from the web test (`items` from eye_router_ocr_eval) ----
norm_g = lambda s: re.sub(r"\s+", "", str(s or "")).replace("–", "-").lower()
summary["packs"] = {}
for name, ask_ in PROVIDERS.items():
    pk = [(p, k, q) for p, k, q in items if k in ("pesticide", "fertilizer")]
    rows = [(k, q, ask_(p)) for p, k, q in rng.sample(pk, min(60, len(pk)))]
    ok = [(k, q, g) for k, q, g in rows if g]
    pest = [(q, g) for k, q, g in ok if k == "pesticide"]; fert = [(q, g) for k, q, g in ok if k == "fertilizer"]
    summary["packs"][name] = {
        "kind_correct": float(np.mean([g.get("subject") == ("pesticide_pack" if k == "pesticide" else "fertilizer_pack") for k, _, g in ok])) if ok else None,
        "pesticide_active_correct": float(np.mean([q.split(" ")[0].lower() in str(g.get("label_active_ingredient", "")).lower() for q, g in pest])) if pest else None,
        "pesticide_strength_form_correct": float(np.mean([norm_g(" ".join(q.split(" ")[-2:])) == norm_g(g.get("label_strength_formulation")) for q, g in pest])) if pest else None,
        "fertilizer_grade_correct": float(np.mean([norm_g(g.get("label_npk_grade")) == q for q, g in fert])) if fert else None,
        "n_pesticide": len(pest), "n_fertilizer": len(fert)}
print(json.dumps(summary["packs"], indent=1))
json.dump(summary, open(GOUT / "summary.json", "w"), indent=1)
