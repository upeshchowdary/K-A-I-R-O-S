"""Run the local voice workers, and optionally a KAIROS frontend; Ctrl+C stops only these.

  python voice/start.py                       workers + `next dev` of this checkout on :3500
  python voice/start.py --workers-only        workers only (8791 speech-to-text, 8792 reply voice)

To give another checkout's frontend voice, run the workers here and start that app with
KAIROS_LOCAL_VOICE=1 and KAIROS_LOCAL_TTS=1 (see voice/HANDOFF.md).
"""

import argparse
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def available(port):
    with socket.socket() as sock:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            sock.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers-only", action="store_true")
    parser.add_argument("--port", type=int, default=3500, help="frontend port (dev server)")
    args = parser.parse_args()
    asr_port = int(os.environ.get("KAIROS_ASR_PORT", "8791"))
    tts_port = int(os.environ.get("KAIROS_TTS_PORT", "8792"))
    tts_ready = any(
        m.stat().st_size > 1_000_000 for m in (ROOT / "voice/artifacts/tts").glob("piper-*/*.onnx")
    )
    wanted = (
        [asr_port] + ([tts_port] if tts_ready else []) + ([] if args.workers_only else [args.port])
    )
    busy = [p for p in wanted if not available(p)]
    if busy:
        raise SystemExit(f"Port(s) {busy} already in use. Nothing was stopped.")
    te_dir = ROOT / "voice/artifacts/asr/indicconformer-te"
    if not ((te_dir / "model.onnx_data").is_file() or (te_dir / "model.int8.onnx").is_file()):
        print(
            "Telugu model missing: Telugu falls back to Whisper (poor). Run voice/fetch_models.py.",
            flush=True,
        )
    env = dict(os.environ)
    env.setdefault("HF_HOME", str(ROOT / "voice/artifacts/hf"))
    env["HF_HUB_OFFLINE"] = "1"
    env["KAIROS_LOCAL_VOICE"] = "1"
    env["KAIROS_LOCAL_TTS"] = "1" if tts_ready else "0"
    env["KAIROS_ASR_PORT"], env["KAIROS_TTS_PORT"] = str(asr_port), str(tts_port)
    env.setdefault("KAIROS_WHISPER_MODEL", "base")
    children = []
    try:
        children.append(
            subprocess.Popen([sys.executable, "voice/workers/asr.py"], cwd=ROOT, env=env)
        )
        if tts_ready:
            children.append(
                subprocess.Popen([sys.executable, "voice/workers/tts.py"], cwd=ROOT, env=env)
            )
        if not args.workers_only:
            node = shutil.which("node")
            next_bin = ROOT / "frontend/node_modules/next/dist/bin/next"
            if not node or not next_bin.is_file():
                raise SystemExit("Install locked frontend dependencies first (see HANDOFF.md).")
            children.append(
                subprocess.Popen(
                    [
                        node,
                        str(next_bin),
                        "dev",
                        "--hostname",
                        "127.0.0.1",
                        "--port",
                        str(args.port),
                    ],
                    cwd=ROOT / "frontend",
                    env=env,
                )
            )
            print(
                f"KAIROS voice: http://127.0.0.1:{args.port}/app/ask (Ctrl+C stops these processes).",
                flush=True,
            )
        else:
            print(
                f"Voice workers on {asr_port} and {tts_port if tts_ready else '-'} (Ctrl+C stops them).",
                flush=True,
            )
        while all(p.poll() is None for p in children):
            time.sleep(0.3)
    except KeyboardInterrupt:
        pass
    finally:
        for p in reversed(children):
            if p.poll() is not None:
                continue
            if os.name == "nt":
                subprocess.run(
                    ["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True, check=False
                )
            else:
                p.terminate()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
