"""Compare two Telugu IndicConformer ONNX folders on the same audio before switching the app.

    voice/.venv/Scripts/python.exe voice/eval/compare_te_asr.py \
        --old voice/artifacts/asr/indicconformer-te --new voice/artifacts/asr/indicconformer-te-kairos

Each model is decoded in its own subprocess (one model in RAM at a time) through the
production code in voice/workers/asr.py: telugu_text() (prepare_for_conformer, encoder,
pyctcdecode beam 16 with the lexicon hotwords, case-ending rejoin) and, for reference,
onnx-asr's plain greedy decode of the same prepared audio. The noise floor that
prepare_for_conformer adds is re-seeded per clip, so both models hear identical input.

Test sets: FLEURS Telugu dev clips (--fleurs-dir: wav/ + dev.tsv) and the app's synthetic
call fixtures voice/artifacts/test/te-*.wav (texts from voice/eval/make_fixtures.py).
Metrics: WER, CER (corpus level, punctuation stripped), keyword accuracy for the Telugu
district/crop names in frontend/lib/voice/lexicon.json, mean confidence, decode ms per
audio second. Writes voice/eval/results/compare_te_asr.json.
"""

import argparse
import ast
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_FLEURS = (
    Path(os.environ.get("LOCALAPPDATA", "")) / "Temp/claude/s/563720088584/scratchpad/fleurs-te"
)
RESULTS = ROOT / "voice/eval/results/compare_te_asr.json"
TELUGU_SCRIPT = re.compile(r"[\u0C00-\u0C7F]")
SEED = 20261221


# ---------- data ----------


def fixture_texts():
    """CLIPS from make_fixtures.py, read without running it (it calls the TTS worker)."""
    tree = ast.parse((ROOT / "voice/eval/make_fixtures.py").read_text(encoding="utf-8"))
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(
            getattr(t, "id", None) == "CLIPS" for t in node.targets
        ):
            return {
                name: text
                for name, (text, locale) in ast.literal_eval(node.value).items()
                if locale == "te"
            }
    raise SystemExit("CLIPS not found in make_fixtures.py")


def test_sets(fleurs_dir):
    sets = {}
    tsv, wavs = fleurs_dir / "dev.tsv", fleurs_dir / "wav"
    if tsv.is_file() and wavs.is_dir():
        clips = []
        for line in tsv.read_text(encoding="utf-8").splitlines():
            cols = line.split("\t")
            # id, file, raw transcript, normalised transcript, characters, samples, gender
            if len(cols) >= 4 and (wavs / cols[1]).is_file():
                clips.append({"id": cols[1], "path": str(wavs / cols[1]), "ref": cols[3]})
        sets["fleurs"] = sorted({c["id"]: c for c in clips}.values(), key=lambda c: c["id"])
    else:
        print(f"FLEURS not found at {fleurs_dir}; skipping it.", file=sys.stderr)
    texts = fixture_texts()
    fixtures = [
        {"id": p.stem, "path": str(p), "ref": texts[p.stem]}
        for p in sorted((ROOT / "voice/artifacts/test").glob("te-*.wav"))
        if p.stem in texts
    ]
    if fixtures:
        sets["fixtures"] = fixtures
    return sets


def load_audio(path):
    """Any WAV (int or float, any rate/channels) -> 16 kHz mono float32."""
    import av
    import numpy as np

    out = []
    with av.open(path) as container:
        resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
        for frame in container.decode(audio=0):
            out += [f.to_ndarray().reshape(-1) for f in resampler.resample(frame)]
        out += [f.to_ndarray().reshape(-1) for f in resampler.resample(None)]
    return np.concatenate(out).astype(np.float32) if out else np.zeros(0, np.float32)


# ---------- worker: one model, run in a subprocess ----------


def worker(sets_file, out_file):
    import numpy as np

    sys.path.insert(0, str(ROOT / "voice/workers"))
    import asr  # loads Whisper (tiny, via env) and the model in KAIROS_TELUGU_ASR_DIR

    if asr.TELUGU is None:
        raise SystemExit(f"Telugu model did not load from {asr.TELUGU_DIR}")
    sets = json.loads(Path(sets_file).read_text(encoding="utf-8"))

    def prepared_greedy(audio):
        asr.RNG = np.random.default_rng(SEED)
        return " ".join(
            str(asr.TELUGU.recognize(asr.prepare_for_conformer(audio), sample_rate=16000)).split()
        )

    def beam(audio):
        asr.RNG = np.random.default_rng(SEED)
        return asr.telugu_text(audio)

    first = next(iter(sets.values()))[0]
    warm = asr.normalise(load_audio(first["path"]))
    beam(warm), prepared_greedy(warm)  # warm-up, untimed

    results = {}
    for name, clips in sets.items():
        rows = []
        for clip in clips:
            audio = asr.normalise(load_audio(clip["path"]))  # as do_POST does before recognise()
            seconds = audio.size / 16000
            t = time.perf_counter()
            hyp = beam(audio)
            beam_ms = (time.perf_counter() - t) * 1000
            confidence = getattr(asr.LAST_CONFIDENCE, "value", None)
            t = time.perf_counter()
            greedy = prepared_greedy(audio)
            greedy_ms = (time.perf_counter() - t) * 1000
            rows.append(
                {
                    "id": clip["id"],
                    "seconds": seconds,
                    "beam": hyp,
                    "beam_ms": beam_ms,
                    "greedy": greedy,
                    "greedy_ms": greedy_ms,
                    "confidence": confidence,
                }
            )
        results[name] = rows
    Path(out_file).write_text(
        json.dumps(
            {"model": str(asr.TELUGU_DIR), "engine": asr.TELUGU_NAME, "results": results},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def run_model(model_dir, sets_file):
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tmp:
        out = tmp.name
    env = dict(
        os.environ,
        KAIROS_TELUGU_ASR_DIR=str(model_dir),
        KAIROS_WHISPER_MODEL="tiny",
        HF_HOME=str(ROOT / "voice/artifacts/hf"),
        HF_HUB_OFFLINE="1",
        KAIROS_ASR_PORT="8799",
        PYTHONIOENCODING="utf-8",
    )
    try:
        subprocess.run(
            [sys.executable, str(Path(__file__).resolve()), "--worker", sets_file, out],
            env=env,
            check=True,
        )
        return json.loads(Path(out).read_text(encoding="utf-8"))
    finally:
        Path(out).unlink(missing_ok=True)


# ---------- metrics ----------


def clean(text):
    text = unicodedata.normalize("NFC", text).lower()
    text = "".join(" " if unicodedata.category(ch)[0] in "PSZC" else ch for ch in text)
    return text.split()


def edits(a, b):
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def keyword_groups():
    lexicon = json.loads((ROOT / "frontend/lib/voice/lexicon.json").read_text(encoding="utf-8"))
    return {
        f"{group}:{key}": [w.replace(" ", "") for w in names if TELUGU_SCRIPT.search(w)]
        for group in ("districts", "crops")
        for key, names in lexicon[group].items()
    }


def concepts(words, groups):
    """Concepts named in a word list; a name counts with any case ending after it (గుంటూరులో)."""
    return {
        key for key, names in groups.items() if any(w.startswith(n) for w in words for n in names)
    }


def score(refs, hyps, confidences, ms, seconds, groups):
    word_err = word_n = char_err = char_n = kw_hit = kw_n = 0
    for ref, hyp in zip(refs, hyps, strict=True):
        r, h = clean(ref), clean(hyp)
        word_err += edits(r, h)
        word_n += len(r)
        rc, hc = " ".join(r), " ".join(h)
        char_err += edits(rc, hc)
        char_n += len(rc)
        wanted = concepts(r, groups)
        kw_n += len(wanted)
        kw_hit += len(wanted & concepts(h, groups))
    conf = [c for c in confidences if c is not None]
    return {
        "clips": len(refs),
        "wer": word_err / max(word_n, 1),
        "cer": char_err / max(char_n, 1),
        "keywords_hit": kw_hit,
        "keywords_total": kw_n,
        "mean_confidence": sum(conf) / len(conf) if conf else None,
        "ms_per_audio_second": sum(ms) / max(sum(seconds), 1e-9),
    }


def summarise(run, sets, groups):
    out = {}
    for name, rows in run["results"].items():
        refs = [c["ref"] for c in sets[name]]
        secs = [r["seconds"] for r in rows]
        out[name] = {
            "beam+lexicon": score(
                refs,
                [r["beam"] for r in rows],
                [r["confidence"] for r in rows],
                [r["beam_ms"] for r in rows],
                secs,
                groups,
            ),
            "greedy": score(
                refs,
                [r["greedy"] for r in rows],
                [None] * len(rows),
                [r["greedy_ms"] for r in rows],
                secs,
                groups,
            ),
        }
    return out


# ---------- report ----------


def fmt(metric, value, summary=None):
    if value is None:
        return "-"
    if metric in ("wer", "cer"):
        return f"{value * 100:.2f}%"
    if metric == "keywords":
        return f"{summary['keywords_hit']}/{summary['keywords_total']}"
    if metric == "mean_confidence":
        return f"{value:.4f}"
    return f"{value:.1f}"


def delta(metric, old, new):
    if metric == "keywords":
        return f"{new['keywords_hit'] - old['keywords_hit']:+d}"
    a, b = old[metric], new[metric]
    if a is None or b is None:
        return "-"
    if metric in ("wer", "cer"):
        return f"{(b - a) * 100:+.2f} pt"
    return f"{b - a:+.4f}" if metric == "mean_confidence" else f"{b - a:+.1f}"


def table(old_sum, new_sum):
    labels = {
        "wer": "WER",
        "cer": "CER",
        "keywords": "keywords",
        "mean_confidence": "confidence",
        "ms_per_audio_second": "ms / audio s",
    }
    lines = [
        f"{'set':<9} {'decode':<13} {'metric':<13} {'old':>10} {'new':>10} {'delta':>11}",
        "-" * 70,
    ]
    for name in old_sum:
        for mode in old_sum[name]:
            o, n = old_sum[name][mode], new_sum[name][mode]
            for metric, label in labels.items():
                key = "keywords_hit" if metric == "keywords" else metric
                lines.append(
                    f"{name:<9} {mode:<13} {label:<13} {fmt(metric, o[key], o):>10} {fmt(metric, n[key], n):>10} "
                    f"{delta(metric, o, n):>11}"
                )
            lines.append("")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--old", default="voice/artifacts/asr/indicconformer-te")
    parser.add_argument("--new", default="voice/artifacts/asr/indicconformer-te-kairos")
    parser.add_argument("--fleurs-dir", default=str(DEFAULT_FLEURS))
    parser.add_argument("--out", default=str(RESULTS))
    parser.add_argument("--worker", nargs=2, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.worker:
        worker(*args.worker)
        return 0
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    dirs = {}
    for role in ("old", "new"):
        path = Path(getattr(args, role))
        path = path if path.is_absolute() else (Path.cwd() / path)
        if not (path / "vocab.txt").is_file() or not any(
            (path / f).is_file() for f in ("model.onnx", "model.int8.onnx")
        ):
            print(f"--{role} model folder not found or incomplete: {path}", file=sys.stderr)
            return 2
        dirs[role] = path.resolve()

    sets = test_sets(Path(args.fleurs_dir))
    if not sets:
        print("No test audio found.", file=sys.stderr)
        return 2
    groups = keyword_groups()
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
        json.dump(sets, tmp, ensure_ascii=False)
        sets_file = tmp.name
    try:
        runs = {}
        for role in ("old", "new"):
            print(f"Decoding with {role}: {dirs[role]} ...", flush=True)
            runs[role] = run_model(dirs[role], sets_file)
    finally:
        Path(sets_file).unlink(missing_ok=True)

    summary = {role: summarise(runs[role], sets, groups) for role in runs}
    print()
    print("  ".join(f"{name}: {len(clips)} clips" for name, clips in sets.items()))
    print(table(summary["old"], summary["new"]))
    same = all(
        a["beam"] == b["beam"] and a["greedy"] == b["greedy"]
        for name in sets
        for a, b in zip(runs["old"]["results"][name], runs["new"]["results"][name], strict=True)
    )
    print(f"Transcripts identical between old and new: {'yes' if same else 'no'}")

    clips = {
        name: [
            {
                "id": c["id"],
                "ref": c["ref"],
                "seconds": round(o["seconds"], 3),
                "old": {"beam": o["beam"], "greedy": o["greedy"], "confidence": o["confidence"]},
                "new": {"beam": n["beam"], "greedy": n["greedy"], "confidence": n["confidence"]},
            }
            for c, o, n in zip(
                sets[name],
                runs["old"]["results"][name],
                runs["new"]["results"][name],
                strict=True,
            )
        ]
        for name in sets
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(
            {
                "old": {"model": runs["old"]["model"], "engine": runs["old"]["engine"]},
                "new": {"model": runs["new"]["model"], "engine": runs["new"]["engine"]},
                "identical_transcripts": same,
                "summary": summary,
                "clips": clips,
            },
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )
    print(f"Wrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
