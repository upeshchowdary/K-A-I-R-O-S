# %% [markdown]
# # M01 mandi price forecast: LightGBM quantiles and Chronos-2 vs the repo baselines (Colab)
#
# MASTER_SPEC §9.3 and CD-P05-03. Target: daily AGMARKNET modal price, INR/kg, per
# market × commodity × variety × grade, at horizons 1/3/7/14 days. This is a mandi price, not a
# farmer's sale price.
#
# - Features, baselines and labels come from the repository itself (`farmmargin.intelligence.ml.forecast`,
#   cloned from the public GitHub branch), so training and the backend compute the same numbers.
# - Every candidate is scored on the **same** issue dates, horizons and labels as the naive baselines,
#   in monthly rolling-origin folds. A model only counts as better if it wins on paired errors
#   *and* its P10–P90 coverage is honest. Otherwise the verdict is KEEP_BASELINE.
# - Nothing here promotes a model. The backend registry still needs a reviewer.
#
# **Data:** AGMARKNET variety-wise daily prices via data.gov.in (resource 35985678-…),
# Government Open Data License – India. Attribution: "AGMARKNET / DMI via data.gov.in".
#
# **Before you run:**
# 1. In Colab's left bar, open the key icon (Secrets) and add `OGD_API_KEY` = your data.gov.in API key.
#    Turn on "Notebook access". The key never appears in the notebook or its outputs.
# 2. A GPU runtime makes the Chronos-2 step faster but is optional.
# 3. Run all cells. Downloads are cached in Drive, so a rerun continues where it stopped.
#
# **Bring back:** `m01_bundle.zip` from `OUT_DIR`.

# %%
# ---- Configuration (edit here only) ----
RUN_NAME = "m01-ap-2026-12"
REPO = "https://github.com/upeshchowdary/K-A-I-R-O-S.git"
REPO_BRANCH = "feat/farmmargin-backend"
OGD_BASE = "https://api.data.gov.in/resource"
OGD_RESOURCE = "35985678-0d79-46b4-9ed6-6f13308a1d24"
STATE = "Andhra Pradesh"
COMMODITIES = [  # names exactly as AGMARKNET writes them (data/reference/crops.yaml)
    "Paddy(Common)", "Cotton", "Maize", "Dry Chillies", "Groundnut", "Turmeric",
    "Black Gram(Urd Beans)(Whole)", "Green Gram(Moong)(Whole)", "Bengal Gram(Gram)(Whole)",
    "Tomato", "Onion",
]
PAGE = 5000
REQUEST_GAP_S = 6.5  # the repo manifest's conservative 10 requests/minute
CACHE_DIR = "/content/drive/MyDrive/kairos/ogd_cache"
OUT_DIR = f"/content/drive/MyDrive/kairos/runs/{RUN_NAME}"
MAX_SERIES = 80
MIN_REPORTED_3Y = 300  # reported days in the last 3 years for a series to be modelled
EVAL_DAYS = 365  # final year of data = rolling-origin evaluation period
TRAIN_STRIDE = 2  # every 2nd issue day before the evaluation period becomes a training row
RUN_CHRONOS = True
CHRONOS_MODEL = "amazon/chronos-2"
CHRONOS_CONTEXT = 512
QUANTILES = (0.1, 0.5, 0.9)
SEED = 20261221
# Publication assumption for historical rows (the API gives no publication time): a market day's
# price counts as known from 09:00 IST the next day, the backend's DEFAULT_ISSUE_CLOCK.
PUBLISH_LAG_DAYS = 1

# %%
import os, sys, subprocess, json, hashlib, time, re, math, platform, zipfile
from pathlib import Path
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

from google.colab import drive, userdata

drive.mount("/content/drive")
for d in (CACHE_DIR, OUT_DIR):
    Path(d).mkdir(parents=True, exist_ok=True)
if not Path("/content/repo").exists():
    subprocess.run(["git", "clone", "--depth", "1", "--branch", REPO_BRANCH, REPO, "/content/repo"], check=True)
REPO_SHA = subprocess.run(["git", "-C", "/content/repo", "rev-parse", "HEAD"], capture_output=True,
                          text=True).stdout.strip()
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "pydantic>=2.14,<3", "lightgbm>=4.3",
                "pyarrow"] + (["chronos-forecasting>=2.0"] if RUN_CHRONOS else []), check=True)
sys.path.insert(0, "/content/repo/src")

import numpy as np, pandas as pd, lightgbm as lgb, requests
from farmmargin.intelligence.ml.forecast import (
    FEATURE_VERSION, IST, METHODS, Forecaster, PriceRevision, SeriesHistory, SeriesKey, features, label, point,
)
from farmmargin.intelligence.ml.forecast.baselines import BASELINE_POLICY, DEFAULT_ISSUE_CLOCK
from farmmargin.intelligence.ml.forecast.backtest import _scale, backtest

API_KEY = userdata.get("OGD_API_KEY")
assert API_KEY and re.fullmatch(r"[A-Za-z0-9]{8,128}", API_KEY), "Add OGD_API_KEY in Colab Secrets"
ENV = {"python": platform.python_version(), "lightgbm": lgb.__version__, "pandas": pd.__version__,
       "numpy": np.__version__, "repo_sha": REPO_SHA, "feature_version": FEATURE_VERSION,
       "baseline_policy": BASELINE_POLICY}
print(ENV)

# %%
# ---- Download: one commodity at a time, paged, cached in Drive ----
def page_path(commodity, offset):
    return Path(CACHE_DIR) / f"{re.sub(r'[^A-Za-z0-9]+', '_', commodity)}_{offset:07d}.json"

def get_page(commodity, offset):
    p = page_path(commodity, offset)
    if p.exists():
        return json.loads(p.read_text())
    params = {"api-key": API_KEY, "format": "json", "offset": offset, "limit": PAGE,
              "filters[State]": STATE, "filters[Commodity]": commodity}
    for attempt in range(5):
        try:
            r = requests.get(f"{OGD_BASE}/{OGD_RESOURCE}", params=params, timeout=120)
            time.sleep(REQUEST_GAP_S)
            if r.status_code == 200:
                body = r.json()
                body.pop("api_key", None)  # never cache anything key-like
                keep = {"total": body.get("total"), "count": body.get("count"), "records": body.get("records", [])}
                p.write_text(json.dumps(keep))
                return keep
            print("HTTP", r.status_code, "retrying")
        except requests.RequestException as e:
            print("network error", type(e).__name__, "retrying")
        time.sleep(30 * (attempt + 1))
    raise RuntimeError(f"giving up on {commodity} offset {offset}")

raw, fetch_log = [], {}
for com in COMMODITIES:
    first = get_page(com, 0)
    total = int(first["total"] or 0)
    recs, offset = list(first["records"]), len(first["records"])
    while offset < total:
        nxt = get_page(com, offset)
        if not nxt["records"]:
            break
        recs += nxt["records"]; offset += len(nxt["records"])
    recs = [{k.lower(): v for k, v in r.items()} for r in recs]
    wrong = sum(r.get("state") != STATE or r.get("commodity") != com for r in recs)
    if wrong:  # the filter was ignored: refuse rather than mislabel rows
        raise SystemExit(f"{com}: {wrong} rows outside the filter; the API ignored a filter")
    fetch_log[com] = {"total": total, "fetched": len(recs), "complete": len(recs) >= total}
    print(com, fetch_log[com])
    raw += recs
RAW_SHA = hashlib.sha256(b"".join(p.read_bytes() for p in sorted(Path(CACHE_DIR).glob("*.json")))).hexdigest()

# %%
# ---- Clean into point-in-time revisions (no averaging, no forward fill) ----
slug = lambda s: re.sub(r"[^a-z0-9]+", "-", (s or "").strip().lower()).strip("-") or "unspecified"
drop = {"no_modal": 0, "nonpositive": 0, "bad_date": 0, "conflict_days": 0, "exact_dupes": 0,
        "modal_outside_min_max_kept": 0}
cells = {}
for r in raw:
    try:
        d = datetime.strptime(r["arrival_date"], "%d/%m/%Y").date()
    except (KeyError, ValueError):
        drop["bad_date"] += 1; continue
    try:
        modal = Decimal(str(r.get("modal_price", "")).strip())
    except InvalidOperation:
        drop["no_modal"] += 1; continue
    if modal <= 0:
        drop["nonpositive"] += 1; continue
    try:
        lo, hi = Decimal(str(r.get("min_price"))), Decimal(str(r.get("max_price")))
        if not lo <= modal <= hi:
            drop["modal_outside_min_max_kept"] += 1
    except InvalidOperation:
        pass
    key = (f"{slug(r.get('district'))}/{slug(r.get('market'))}", slug(r["commodity"]),
           slug(r.get("variety")), slug(r.get("grade")))
    cells.setdefault((key, d), set()).add(modal)

series = {}
for (key, d), vals in cells.items():
    if len(vals) > 1:  # two different modal prices for one series-day: keep neither
        drop["conflict_days"] += 1; continue
    series.setdefault(key, {})[d] = vals.pop() / 100  # INR/quintal -> INR/kg, exact
DATA_END = max(d for s in series.values() for d in s)
EVAL_START = DATA_END - timedelta(days=EVAL_DAYS)
LAST_ISSUE = DATA_END - timedelta(days=14)  # every horizon's target exists in the data
AS_OF = datetime.combine(DATA_END + timedelta(days=PUBLISH_LAG_DAYS + 1), DEFAULT_ISSUE_CLOCK, IST)
print("series", len(series), "| data", min(d for s in series.values() for d in s), "->", DATA_END, "|", drop)

def history(key):
    k = SeriesKey(market_id=key[0], crop_id=key[1], variety_id=key[2], grade_id=key[3])
    return SeriesHistory(k, [
        PriceRevision(key=k, market_date=d, revision=1, status="REPORTED", modal_inr_per_kg=v,
                      available_at=datetime.combine(d + timedelta(days=PUBLISH_LAG_DAYS), DEFAULT_ISSUE_CLOCK, IST))
        for d, v in series[key].items()])

three_years = DATA_END - timedelta(days=3 * 365)
eligible = [k for k, s in series.items()
            if sum(d >= three_years for d in s) >= MIN_REPORTED_3Y and max(s) >= DATA_END - timedelta(days=60)]
SELECTED = sorted(eligible, key=lambda k: -len(series[k]))[:MAX_SERIES]
print("eligible", len(eligible), "| modelled", len(SELECTED))
print(pd.Series([k[1] for k in SELECTED]).value_counts().to_dict())

# %%
# ---- Feature rows from the repository's own feature function ----
from multiprocessing import Pool
HORIZONS = (1, 3, 7, 14)
LAG_DAYS = (1, 3, 7, 14, 28)

def lr(x, anchor):
    return math.log(float(x) / anchor) if x is not None else np.nan

def rows_for(i):
    key = SELECTED[i]; h_ = history(key); fc = Forecaster(h_)
    first = min(series[key]) + timedelta(days=60)
    days = [first + timedelta(days=j) for j in range((LAST_ISSUE - first).days + 1)]
    issues = [d for j, d in enumerate(days) if d >= EVAL_START or j % TRAIN_STRIDE == 0]
    out = []
    for d in issues:
        t = fc.issue_time(d)
        for h in HORIZONS:
            row = features(h_, t, h)
            anchor = row.last_reported_modal if row.last_reported_modal is not None else row.median_28
            truth = label(h_, row.target_date, AS_OF).modal_inr_per_kg
            rec = {"series": i, "crop": key[1], "district": key[0].split("/")[0], "issue_date": d,
                   "target_date": row.target_date, "h": h, "eval": d >= EVAL_START,
                   "truth": float(truth) if truth is not None else np.nan,
                   **{m: (float(p) if (p := point(m, row)) is not None else np.nan) for m in METHODS}}
            if anchor is not None:
                a = float(anchor)
                rec.update({"anchor": a, "anchor_log": math.log(a), "anchor_is_last": row.last_reported_modal is not None,
                            **{f"lag{l.days}_lr": lr(l.modal_inr_per_kg, a) for l in row.lags},
                            **{f"lag{l.days}_closed": l.status == "SOURCE_CLOSED" for l in row.lags},
                            "med7_lr": lr(row.median_7, a), "med28_lr": lr(row.median_28, a),
                            "mad28_rel": float(row.mad_28) / a if row.mad_28 is not None else np.nan,
                            "same_wd_lr": lr(row.same_weekday_modal, a),
                            "last_age": row.last_reported_age_days if row.last_reported_age_days is not None else np.nan,
                            "reported_7": row.reported_7, "reported_28": row.reported_28,
                            "closed_28": row.closed_28, "reported_365": row.reported_365,
                            "target_weekday": row.target_weekday, "target_month": row.target_month,
                            "issue_month": d.month})
            out.append(rec)
    return out

t0 = time.time()
with Pool(os.cpu_count()) as pool:
    df = pd.DataFrame([r for rs in pool.map(rows_for, range(len(SELECTED))) for r in rs])
print(f"{len(df)} rows in {time.time() - t0:.0f}s")
FEATS = ["anchor_log", "anchor_is_last", *[f"lag{d}_lr" for d in LAG_DAYS], *[f"lag{d}_closed" for d in LAG_DAYS],
         "med7_lr", "med28_lr", "mad28_rel", "same_wd_lr", "last_age", "reported_7", "reported_28",
         "closed_28", "reported_365", "target_weekday", "target_month", "issue_month", "crop", "district"]
CROPS, DISTRICTS = sorted(df.crop.unique()), sorted(df.district.unique())
df["crop"] = pd.Categorical(df.crop, categories=CROPS)
df["district"] = pd.Categorical(df.district, categories=DISTRICTS)
for c in [f"lag{d}_closed" for d in LAG_DAYS] + ["anchor_is_last"]:
    df[c] = df[c].astype("float")
df["y"] = np.log(df.truth / df.anchor)

# %%
# ---- LightGBM quantile models in monthly rolling-origin folds ----
PARAMS = dict(learning_rate=0.03, num_leaves=31, min_data_in_leaf=50, feature_fraction=0.8,
              bagging_fraction=0.8, bagging_freq=1, lambda_l2=1.0, seed=SEED, verbose=-1, num_threads=os.cpu_count())
months = sorted({date(d.year, d.month, 1) for d in pd.date_range(EVAL_START, LAST_ISSUE).date})
origins = [EVAL_START] + [o for o in months if o > EVAL_START] + [LAST_ISSUE + timedelta(days=1)]
pred = {q: pd.Series(np.nan, index=df.index) for q in QUANTILES}
best_iters = {(h, q): [] for h in HORIZONS for q in QUANTILES}
usable = df.anchor.notna()
for o, o2 in zip(origins[:-1], origins[1:]):
    for h in HORIZONS:
        hm = usable & (df.h == h)
        tr = hm & (df.issue_date < o) & (df.target_date < o) & df.y.notna()  # labels published before o
        te = hm & (df.issue_date >= o) & (df.issue_date < o2)
        if te.sum() == 0 or tr.sum() < 500:
            continue
        cut = o - timedelta(days=60)
        fit, val = tr & (df.issue_date < cut), tr & (df.issue_date >= cut)
        for q in QUANTILES:
            m = lgb.train({**PARAMS, "objective": "quantile", "alpha": q},
                          lgb.Dataset(df.loc[fit, FEATS], df.loc[fit, "y"]), num_boost_round=2000,
                          valid_sets=[lgb.Dataset(df.loc[val, FEATS], df.loc[val, "y"])],
                          callbacks=[lgb.early_stopping(100, verbose=False)])
            best_iters[(h, q)].append(m.best_iteration)
            pred[q][te] = df.loc[te, "anchor"] * np.exp(m.predict(df.loc[te, FEATS], num_iteration=m.best_iteration))
    print("fold", o, "done")
qs = np.sort(np.column_stack([pred[q] for q in QUANTILES]), axis=1)  # rearrangement: no crossing
df["LGBM_P10"], df["LGBM_P50"], df["LGBM_P90"] = qs[:, 0], qs[:, 1], qs[:, 2]

# %%
# ---- Chronos-2 zero-shot on weekly issues (same labels, context known at the issue time) ----
chronos_note, chronos_ok = "not run", False
df["CHRONOS_P10"] = df["CHRONOS_P50"] = df["CHRONOS_P90"] = np.nan

def run_chronos():
    import torch
    from chronos import Chronos2Pipeline
    pipe = Chronos2Pipeline.from_pretrained(CHRONOS_MODEL, device_map="cuda" if torch.cuda.is_available() else "cpu")
    weekly = sorted(d for d in df.loc[df["eval"], "issue_date"].unique() if d.weekday() == 0)
    ffill_used = False

    def context(i, d):
        last = d - timedelta(days=PUBLISH_LAG_DAYS)  # newest market day published by 09:00 on d
        days = pd.date_range(last - timedelta(days=CHRONOS_CONTEXT - 1), last)
        s = series[SELECTED[i]]
        v = [float(s[x.date()]) if x.date() in s else np.nan for x in days]
        return pd.DataFrame({"id": str(i), "timestamp": days, "target": v})
    def qcol(frame, q):
        return next(c for c in frame.columns if str(c).replace("q", "") in (str(q), f"{q:.1f}"))
    for d in weekly:
        ctx = pd.concat([context(i, d) for i in range(len(SELECTED))])
        ctx = ctx[ctx.groupby("id").target.transform(lambda s: s.notna().cumsum() > 0)]  # drop leading gaps
        try:
            out = pipe.predict_df(ctx, prediction_length=15, quantile_levels=list(QUANTILES),
                                  id_column="id", timestamp_column="timestamp", target="target")
        except Exception:  # inputs only (never targets) are forward-filled if NaN context is refused
            ffill_used = True
            ctx["target"] = ctx.groupby("id").target.ffill()
            out = pipe.predict_df(ctx, prediction_length=15, quantile_levels=list(QUANTILES),
                                  id_column="id", timestamp_column="timestamp", target="target")
        out["date"] = pd.to_datetime(out["timestamp"]).dt.date
        for h in HORIZONS:
            tgt = d + timedelta(days=h)
            o = out[out.date == tgt].set_index("id")
            m = (df.issue_date == d) & (df.h == h)
            ids = df.loc[m, "series"].astype(str)
            for q, col in zip(QUANTILES, ("CHRONOS_P10", "CHRONOS_P50", "CHRONOS_P90")):
                df.loc[m, col] = ids.map(o[qcol(o, q)]).values
    cq = np.sort(df[["CHRONOS_P10", "CHRONOS_P50", "CHRONOS_P90"]].to_numpy(), axis=1)
    df["CHRONOS_P10"], df["CHRONOS_P50"], df["CHRONOS_P90"] = cq[:, 0], cq[:, 1], cq[:, 2]
    return (f"{CHRONOS_MODEL} zero-shot, context {CHRONOS_CONTEXT} days, Monday issues only; "
            f"NaN context {'forward-filled (inputs only)' if ffill_used else 'passed as missing'}. "
            "Public AGMARKNET data may be in its pretraining corpus: treat its score as optimistic.")

if RUN_CHRONOS:
    try:
        chronos_note, chronos_ok = run_chronos(), True
    except Exception as e:  # a failed challenger is reported, never silently dropped
        chronos_note = f"FAILED: {type(e).__name__}: {str(e)[:300]}"
        df["CHRONOS_P10"] = df["CHRONOS_P50"] = df["CHRONOS_P90"] = np.nan
print(chronos_note)

# %%
# ---- Paired scoring and the promotion gate ----
SCALE = {}
for i, key in enumerate(SELECTED):  # MASE scale exactly as the repo backtest defines it
    s, _ = _scale(Forecaster(history(key)), EVAL_START)
    SCALE[i] = float(s) if s is not None else np.nan
df["scale"] = df.series.map(SCALE)
rng = np.random.default_rng(SEED)

def score(sub, name):
    e = sub[f"{name}_P50" if f"{name}_P50" in sub else name] - sub.truth
    r = {"n": int(len(sub)), "mae": float(e.abs().mean()), "rmse": float(np.sqrt((e ** 2).mean())),
         "bias": float(e.mean()), "mase": float((e.abs() / sub.scale).mean())}
    if f"{name}_P10" in sub:
        lo, hi, y = sub[f"{name}_P10"], sub[f"{name}_P90"], sub.truth
        pin = [np.maximum(q * (y - sub[f"{name}_P{int(q*100)}"]), (q - 1) * (y - sub[f"{name}_P{int(q*100)}"])).mean()
               for q in QUANTILES]
        r |= {"pinball_mean": float(np.mean(pin)), "coverage_p10_p90": float(((lo <= y) & (y <= hi)).mean()),
              "mean_width": float((hi - lo).mean())}
    return r

def paired_ci(sub, cand, base, n=1000):
    d = (sub[f"{cand}_P50"] - sub.truth).abs() - (sub[base] - sub.truth).abs()
    wk = pd.to_datetime(sub.issue_date).dt.isocalendar()
    blocks = (wk.year.astype(str) + "-" + wk.week.astype(str)).to_numpy()
    ub = np.unique(blocks); by = {b: d.to_numpy()[blocks == b] for b in ub}
    boots = [np.concatenate([by[b] for b in rng.choice(ub, len(ub))]).mean() for _ in range(n)]
    return float(d.mean()), [float(np.quantile(boots, 0.025)), float(np.quantile(boots, 0.975))]

def compare(rows, cands, label_):
    res = {}
    for h in HORIZONS:
        cols = list(METHODS) + [f"{c}_P50" for c in cands] + [f"{c}_P10" for c in cands] + [f"{c}_P90" for c in cands]
        sub = rows[(rows.h == h) & rows.truth.notna()].dropna(subset=cols)
        if len(sub) < 100:
            res[h] = {"status": "TOO_FEW_PAIRED_ROWS", "n": int(len(sub))}; continue
        base_scores = {m: score(sub, m) for m in METHODS}
        best = min(base_scores, key=lambda m: base_scores[m]["mae"])
        entry = {"n_paired": int(len(sub)), "baselines": base_scores, "best_baseline": best, "candidates": {}}
        for c in cands:
            sc = score(sub, c); diff, ci = paired_ci(sub, c, best)
            per_crop = {}
            for crop, g in sub.groupby("crop", observed=True):
                if len(g) >= 200:
                    per_crop[crop] = {"n": int(len(g)), "mae": score(g, c)["mae"], "baseline_mae": score(g, best)["mae"]}
            worse_crops = [k for k, v in per_crop.items() if v["mae"] > 1.05 * v["baseline_mae"]]
            gates = {"beats_best_baseline": ci[1] < 0, "coverage_in_0.70_0.90": 0.70 <= sc["coverage_p10_p90"] <= 0.90,
                     "no_crop_worse_by_5pct": not worse_crops}
            entry["candidates"][c] = {**sc, "mae_diff_vs_best_baseline": diff, "mae_diff_ci95": ci,
                                      "per_crop": per_crop, "worse_crops": worse_crops, "gates": gates,
                                      "verdict": "CANDIDATE_PASSES_GATES" if all(gates.values()) else "KEEP_BASELINE"}
        res[h] = entry
    return {"comparison": label_, "by_horizon": res}

ev = df[df["eval"]]
report_daily = compare(ev, ["LGBM"], "LightGBM vs baselines, all daily issues in the evaluation year")
report_weekly = (compare(ev[pd.to_datetime(ev.issue_date).dt.weekday == 0], ["LGBM", "CHRONOS"],
                         "LightGBM and Chronos-2 vs baselines, Monday issues") if chronos_ok else None)
for rep in (report_daily, report_weekly):
    if rep:
        print(rep["comparison"])
        for h, e in rep["by_horizon"].items():
            if "candidates" in e:
                print(f"  h={h} best baseline {e['best_baseline']} MAE {e['baselines'][e['best_baseline']]['mae']:.3f} |",
                      {c: (round(v['mae'], 3), round(v['coverage_p10_p90'], 3), v['verdict']) for c, v in e["candidates"].items()})

# Repo-parity reference: the backend's own backtest (baselines with their residual intervals) on
# the three longest series, Monday issues only (it is slow by design: 90 past residuals per forecast).
parity_reports = []
for key in SELECTED[:3]:
    h_ = history(key)
    mondays = [d for d in pd.date_range(EVAL_START, LAST_ISSUE).date if d.weekday() == 0]
    parity_reports.append(backtest(Forecaster(h_), mondays, AS_OF).model_dump(mode="json"))

# %%
# ---- Final models on all labelled rows, bundle ----
mdir = Path(OUT_DIR) / "models"; mdir.mkdir(exist_ok=True)
final_rows = usable & df.y.notna()
model_files = {}
for h in HORIZONS:
    for q in QUANTILES:
        rounds = int(np.median(best_iters[(h, q)])) if best_iters[(h, q)] else 300
        m = lgb.train({**PARAMS, "objective": "quantile", "alpha": q},
                      lgb.Dataset(df.loc[final_rows & (df.h == h), FEATS], df.loc[final_rows & (df.h == h), "y"]),
                      num_boost_round=max(rounds, 50))
        p = mdir / f"m01_lgbm_h{h}_q{int(q * 100)}.txt"
        m.save_model(str(p))
        model_files[p.name] = {"rounds": max(rounds, 50), "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}

feature_spec = {
    "feature_version": FEATURE_VERSION, "repo_sha": REPO_SHA, "features": FEATS,
    "categoricals": {"crop": CROPS, "district": DISTRICTS},
    "anchor": "last_reported_modal if present else median_28; no anchor -> abstain",
    "transforms": {"*_lr": "log(value / anchor), NaN when the input is missing",
                   "*_closed": "1.0 if that lag day is SOURCE_CLOSED", "mad28_rel": "mad_28 / anchor",
                   "anchor_log": "log(anchor)", "issue_month": "issue_date.month"},
    "target": "log(truth / anchor); prediction = anchor * exp(model output)",
    "quantile_crossing": "the three quantile predictions are sorted (rearrangement)",
    "horizons": list(HORIZONS), "quantiles": list(QUANTILES), "lgbm_params": PARAMS,
}
manifest = {
    "source": "AGMARKNET variety-wise daily prices via data.gov.in", "resource": OGD_RESOURCE,
    "licence": "Government Open Data License - India", "attribution": "AGMARKNET / DMI via data.gov.in",
    "state": STATE, "commodities": COMMODITIES, "fetch": fetch_log, "raw_cache_sha256": RAW_SHA,
    "rows_raw": len(raw), "cleaning": drop, "series_total": len(series), "series_eligible": len(eligible),
    "series_modelled": [list(k) for k in SELECTED], "data_end": DATA_END.isoformat(),
    "eval_start": EVAL_START.isoformat(), "last_issue": LAST_ISSUE.isoformat(),
    "publication_assumption": f"available_at = market day + {PUBLISH_LAG_DAYS} day at {DEFAULT_ISSUE_CLOCK} IST "
                              "(the API gives no publication time; unverified for historical rows)",
    "closures": "not in the source history; every missing day is NOT_REPORTED",
    "units": "Modal_Price INR/quintal / 100 = INR/kg, exact decimal",
}
report = {"model_id": "M01", "run_name": RUN_NAME, "environment": ENV, "data": manifest,
          "folds": [o.isoformat() for o in origins], "train_stride": TRAIN_STRIDE,
          "daily": report_daily, "weekly": report_weekly, "chronos": chronos_note,
          "repo_backtest_reference": parity_reports, "models": model_files,
          "note": "No model is promoted here. KEEP_BASELINE means the served baseline stays."}
Path(OUT_DIR, "m01_report.json").write_text(json.dumps(report, indent=1, default=str))
Path(OUT_DIR, "m01_feature_spec.json").write_text(json.dumps(feature_spec, indent=1, default=str))
hist = pd.DataFrame([{"market": k[0], "crop": k[1], "variety": k[2], "grade": k[3], "market_date": d,
                      "modal_inr_per_kg": str(v)} for k, s in series.items() for d, v in s.items()])
hist.to_parquet(Path(OUT_DIR) / "ogd_ap_history.parquet", index=False)
with zipfile.ZipFile(Path(OUT_DIR) / "m01_bundle.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for name in ("m01_report.json", "m01_feature_spec.json", "ogd_ap_history.parquet"):
        z.write(Path(OUT_DIR) / name, name)
    for p in mdir.glob("*.txt"):
        z.write(p, f"models/{p.name}")
print("DONE. Bring back:", Path(OUT_DIR) / "m01_bundle.zip")
