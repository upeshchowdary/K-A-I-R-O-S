"""KAIROS Telugu voice fine-tune (Piper/VITS), run by voice/colab/telugu_tts_finetune.ipynb in a
Python 3.10 environment on Kaggle or Colab.

  python kairos_tts.py --stage data   --work DIR [--hours 4] [--smoke]
  python kairos_tts.py --stage train  --work DIR --piper-dir DIR [--max-time 00:05:20:00] [--smoke]
  python kairos_tts.py --stage export --work DIR --piper-dir DIR

Base: the "maya" Telugu Piper voice (rhasspy/piper-checkpoints, IIT Madras IndicTTS studio data).
Data: AI4Bharat Rasa, Telugu female speaker (CC BY 4.0, gated), calm and conversational styles.
"""
import argparse, json, os, random, subprocess, sys
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--stage", choices=["data", "train", "export"], required=True)
ap.add_argument("--work", required=True)
ap.add_argument("--piper-dir")
ap.add_argument("--hours", type=float, default=4.0)
ap.add_argument("--max-time", default="00:05:20:00")  # DD:HH:MM:SS, inside Kaggle's 12 h limit
ap.add_argument("--batch", type=int, default=12)
ap.add_argument("--smoke", action="store_true")
args = ap.parse_args()
WORK = Path(args.work); WORK.mkdir(parents=True, exist_ok=True)
random.seed(20261222)
SR = 22050
# Strong emotions would colour every reply; keep reading, conversation, news and mild styles.
SKIP_STYLES = {"ANGER", "DISGUST", "FEAR", "SAD", "SURPRISE", "PROPER NOUN"}  # name lists are not speech
# Version 1 ran out of GPU memory at step 3 (one 7 GB attention allocation, batch 16): attention grows
# with text length squared, so long or text-heavy clips go, and the batch is 12.
MAX_SECONDS, MAX_CHARS, MAX_CHARS_PER_SECOND = 11.0, 180, 20.0
QUOTES = str.maketrans({c: None for c in "\"“”„‟«»"})
BASE_CKPT = "te/te_IN/maya/medium/epoch=3277-step=839202.ckpt"


def stage_data():
    """Rasa's Telugu parquet shards one at a time (streaming row by row was too slow), keeping
    the female speaker's calm and conversational clips until the target hours are reached."""
    import io, numpy as np, soundfile as sf, librosa, pyarrow.parquet as pq
    from huggingface_hub import HfApi, hf_hub_download
    target_s = (0.08 if args.smoke else args.hours) * 3600
    shards = sorted(f for f in HfApi().list_repo_files("ai4bharat/Rasa", repo_type="dataset", revision="refs/convert/parquet")
                    if f.startswith("Telugu/train/") and f.endswith(".parquet"))
    print(len(shards), "Telugu shards", flush=True)
    wavs = WORK / "wavs"; wavs.mkdir(exist_ok=True)
    lines, total, styles = [], 0.0, {}
    for shard in shards:
        local = hf_hub_download("ai4bharat/Rasa", shard, repo_type="dataset", revision="refs/convert/parquet")
        table = pq.read_table(local, columns=["filename", "text", "gender", "style", "duration", "audio"])
        rows = table.to_pylist()
        kept_before = len(lines)
        for row in rows:
            if row.get("gender") != "Female" or str(row.get("style", "")).upper() in SKIP_STYLES:
                continue
            # Piper reads metadata.csv with csv.reader: a '"' opening the text swallowed the following lines
            # into one huge "sentence" (Versions 1 and 2 ran out of GPU memory on it), so quotes go.
            text = " ".join(str(row["text"]).replace("|", " ").translate(QUOTES).split())
            try:
                dur = float(row.get("duration") or 0)
            except ValueError:
                dur = 0
            if not text or not (1.0 <= dur <= MAX_SECONDS) or len(text) > MAX_CHARS or len(text) / dur > MAX_CHARS_PER_SECOND:
                continue
            audio_field = row["audio"] or {}
            data = audio_field.get("bytes") if isinstance(audio_field, dict) else None
            if not data:
                continue
            audio, sr = sf.read(io.BytesIO(data), dtype="float32")
            if audio.ndim > 1:
                audio = audio.mean(axis=1)
            audio = librosa.resample(audio, orig_sr=sr, target_sr=SR)
            audio = audio / (float(np.max(np.abs(audio))) or 1.0) * 0.95
            name = f"{row['filename']}.wav"
            sf.write(wavs / name, audio, SR, subtype="PCM_16")
            lines.append(f"{name}|{text}")
            total += len(audio) / SR
            styles[row["style"]] = styles.get(row["style"], 0) + 1
            if total >= target_s:
                break
        os.remove(local)  # keep the disk free; shards are large
        print(f"{shard}: +{len(lines) - kept_before} clips, total {len(lines)} clips, {total / 3600:.2f} h", flush=True)
        if total >= target_s:
            break
    random.shuffle(lines)
    (WORK / "metadata.csv").write_text("\n".join(lines) + "\n", encoding="utf-8")
    import csv  # read it back the way Piper does: one row per clip, or training would merge clips
    with open(WORK / "metadata.csv", encoding="utf-8", newline="") as f:
        parsed = list(csv.reader(f, delimiter="|"))
    assert len(parsed) == len(lines) and all(len(r) == 2 for r in parsed), f"metadata.csv parses as {len(parsed)} rows, not {len(lines)}"
    print("clips", len(lines), "hours", round(total / 3600, 2), "styles", styles, flush=True)


def piper_module():
    # piper1-gpl renamed the package from piper to piper_tts.
    for mod in ("piper_tts.train", "piper.train"):
        if subprocess.run([sys.executable, "-c", f"import {mod}"], capture_output=True).returncode == 0:
            return mod
    raise SystemExit("Piper training module not found")


def stage_train():
    from huggingface_hub import hf_hub_download
    ckpt = hf_hub_download("rhasspy/piper-checkpoints", BASE_CKPT, repo_type="dataset")
    mod = piper_module()
    # One GPU: two-GPU DDP crashed in NCCL setup on Kaggle (2026-12-22 smoke test).
    devices = 1
    cmd = [sys.executable, "-m", mod, "fit",
           "--data.voice_name", "te_IN-kairos",
           "--data.csv_path", str(WORK / "metadata.csv"),
           "--data.audio_dir", str(WORK / "wavs"),
           "--model.sample_rate", str(SR),
           "--data.espeak_voice", "te",
           "--data.cache_dir", str(WORK / "cache"),
           "--data.config_path", str(WORK / "config.json"),
           "--data.batch_size", str(args.batch),
           "--model.warmstart_ckpt", ckpt,
           "--trainer.default_root_dir", str(WORK / "runs"),
           "--trainer.devices", str(devices),
           "--trainer.max_epochs", "100000",
           "--trainer.max_time", "00:00:06:00" if args.smoke else args.max_time]
    print(" ".join(cmd), flush=True)
    rc = subprocess.run(cmd, env={**os.environ, "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True"}).returncode
    if rc != 0:
        raise SystemExit(f"training exited with {rc}")


def stage_export():
    ckpts = sorted((WORK / "runs").rglob("*.ckpt"), key=lambda p: p.stat().st_mtime)
    if not ckpts:
        raise SystemExit("no checkpoint was written")
    out = WORK / "te_IN-kairos"; out.mkdir(exist_ok=True)
    onnx = out / "te_IN-kairos-medium.onnx"
    mod = piper_module()
    subprocess.run([sys.executable, "-m", f"{mod}.export_onnx", "--checkpoint", str(ckpts[-1]), "--output-file", str(onnx)], check=True)
    (out / "te_IN-kairos-medium.onnx.json").write_text((WORK / "config.json").read_text(encoding="utf-8"), encoding="utf-8")
    # A few replies to listen to before switching the app.
    try:
        import wave
        try:
            from piper_tts import PiperVoice
        except ImportError:
            from piper import PiperVoice
        voice = PiperVoice.load(str(onnx))
        for k, line in enumerate(["సరేనండి, గుంటూరు మిర్చి రేట్లు ఓపెన్ చేశా.",
                                  "మంగళగిరి మార్కెట్‌లో మొక్కజొన్న క్వింటాల్‌కి రెండు వేల నాలుగు వందల యాభై రూపాయలు పలికింది.",
                                  "సరిగ్గా అర్థం కాలేదండి, ఇంకోసారి చెప్తారా?"]):
            with wave.open(str(out / f"sample-{k}.wav"), "wb") as w:
                voice.synthesize_wav(line, w)
    except Exception as e:  # samples are a convenience; the model is what matters
        print("samples skipped:", type(e).__name__, e, flush=True)
    (out / "TRAINING.json").write_text(json.dumps({"base": BASE_CKPT, "data": "AI4Bharat Rasa Telugu female (CC BY 4.0)",
        "checkpoint": ckpts[-1].name, "smoke": args.smoke}, ensure_ascii=False, indent=2), encoding="utf-8")
    print("EXPORTED", out, flush=True)


{"data": stage_data, "train": stage_train, "export": stage_export}[args.stage]()
