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
ap.add_argument("--batch", type=int, default=16)
ap.add_argument("--smoke", action="store_true")
args = ap.parse_args()
WORK = Path(args.work); WORK.mkdir(parents=True, exist_ok=True)
random.seed(20261222)
SR = 22050
# Strong emotions would colour every reply; keep reading, conversation, news and mild styles.
SKIP_STYLES = {"ANGER", "DISGUST", "FEAR", "SAD", "SURPRISE"}
BASE_CKPT = "te/te_IN/maya/medium/epoch=3277-step=839202.ckpt"


def stage_data():
    import numpy as np, soundfile as sf, librosa
    from datasets import load_dataset
    target_s = (0.08 if args.smoke else args.hours) * 3600
    ds = load_dataset("ai4bharat/Rasa", "Telugu", split="train", streaming=True)
    wavs = WORK / "wavs"; wavs.mkdir(exist_ok=True)
    lines, total, styles, seen = [], 0.0, {}, 0
    for row in ds:
        seen += 1
        if row.get("gender") != "Female" or str(row.get("style", "")).upper() in SKIP_STYLES:
            continue
        text = " ".join(str(row["text"]).replace("|", " ").split())
        dur = float(row.get("duration") or 0)
        if not text or not (1.0 <= dur <= 15.0):
            continue
        a = row["audio"]
        audio = librosa.resample(np.asarray(a["array"], dtype=np.float32), orig_sr=a["sampling_rate"], target_sr=SR)
        peak = float(np.max(np.abs(audio))) or 1.0
        audio = audio / peak * 0.95
        name = f"{row['filename']}.wav"
        sf.write(wavs / name, audio, SR, subtype="PCM_16")
        lines.append(f"{name}|{text}")
        total += len(audio) / SR
        styles[row["style"]] = styles.get(row["style"], 0) + 1
        if len(lines) % 200 == 0:
            print(f"{len(lines)} clips, {total / 3600:.2f} h (scanned {seen})", flush=True)
        if total >= target_s:
            break
    random.shuffle(lines)
    (WORK / "metadata.csv").write_text("\n".join(lines) + "\n", encoding="utf-8")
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
    import torch
    devices = max(1, torch.cuda.device_count())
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
    if devices > 1:
        cmd += ["--trainer.strategy", "ddp"]
    print(" ".join(cmd), flush=True)
    rc = subprocess.run(cmd).returncode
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
