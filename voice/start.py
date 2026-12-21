"""Run only the isolated local ASR and KAIROS frontend; Ctrl+C stops both."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parent.parent
PORTS = (8791, 3400)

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
    if any(not available(p) for p in PORTS):
        raise SystemExit("Port 8791 or 3400 is already in use. Did not stop any existing service.")
    tts_assets = ROOT / "voice/artifacts/tts"
    tts_ready = any(model.stat().st_size > 1_000_000 for model in tts_assets.glob("piper-*/*.onnx"))
    if tts_ready and not available(8792):
        raise SystemExit("Port 8792 is already in use. Did not stop any existing service.")
    node = shutil.which("node")
    next_bin = ROOT / "frontend/node_modules/next/dist/bin/next"
    if not node or not next_bin.is_file():
        raise SystemExit("Install locked frontend dependencies first (see HANDOFF.md).")
    env = dict(os.environ)
    env.setdefault("HF_HOME",str(ROOT/"voice/artifacts/hf"))
    env["HF_HUB_OFFLINE"]="1"
    env["KAIROS_LOCAL_VOICE"]="1"
    env["KAIROS_LOCAL_TTS"]="1" if tts_ready else "0"
    env.setdefault("KAIROS_WHISPER_MODEL","base")
    frontend_env = dict(env)
    # Read only the dedicated voice key, never the legacy chat provider or other secrets.
    if not frontend_env.get("KAIROS_VOICE_GROQ_API_KEY") and (ROOT / ".env").is_file():
        for line in (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines():
            name, sep, value = line.partition("=")
            if sep and name.strip() == "KAIROS_VOICE_GROQ_API_KEY":
                frontend_env[name.strip()] = value.strip().strip("\"'")
                break
    children=[]
    try:
        children.append(subprocess.Popen([sys.executable,"voice/workers/asr.py"],cwd=ROOT,env=env))
        if tts_ready:
            children.append(subprocess.Popen([sys.executable,"voice/workers/tts.py"],cwd=ROOT,env=env))
        children.append(subprocess.Popen([node,str(next_bin),"dev","--hostname","127.0.0.1","--port","3400"],cwd=ROOT/"frontend",env=frontend_env))
        print("KAIROS voice test: http://127.0.0.1:3400/app/ask (Ctrl+C stops these owned processes).",flush=True)
        while all(p.poll() is None for p in children):
            time.sleep(.3)
    except KeyboardInterrupt:
        pass
    finally:
        for p in reversed(children):
            if p.poll() is not None:
                continue
            if os.name=="nt":
                subprocess.run(["taskkill","/PID",str(p.pid),"/T","/F"],capture_output=True,check=False)
            else:
                p.terminate()
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
