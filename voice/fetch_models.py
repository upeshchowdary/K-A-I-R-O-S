"""Download the Telugu speech model (AI4Bharat IndicConformer, MIT, full-precision ONNX, ~482 MB).

The full-precision export is both more accurate and faster on CPU than the int8 one
(see voice/workers/asr.py); pass --int8 for the smaller ~138 MB file on low-memory machines.

Run once with the voice venv:  voice/.venv/Scripts/python.exe voice/fetch_models.py
Files go to voice/artifacts/asr/indicconformer-te (git-ignored). The Whisper (English)
and Piper (reply voice) models are set up as voice/HANDOFF.md describes.
"""

import sys
import urllib.request
from pathlib import Path

REPO = "https://huggingface.co/OpenVoiceOS-Model-Exports/ai4bharat-indicconformer-te-onnx/resolve/main/"

FILES = ("config.json", "vocab.txt", "README.md") + (
    ("model.int8.onnx",) if "--int8" in sys.argv else ("model.onnx", "model.onnx_data")
)
TARGET = Path(__file__).resolve().parent / "artifacts/asr/indicconformer-te"


def main() -> int:
    TARGET.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        path = TARGET / name
        if path.is_file() and path.stat().st_size > 0:
            print(f"have {name}")
            continue
        print(f"fetching {name} …", flush=True)
        tmp = path.with_suffix(path.suffix + ".part")
        urllib.request.urlretrieve(REPO + name, tmp)
        tmp.replace(path)
    print(f"Telugu model ready in {TARGET}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
