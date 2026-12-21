"""Local-only, bounded WAV speech worker. No audio/transcript files or request logs."""
import io
import json
import os
from pathlib import Path
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from faster_whisper import WhisperModel

MODEL = os.environ.get("KAIROS_WHISPER_MODEL", "small")
DEVICE = os.environ.get("KAIROS_WHISPER_DEVICE", "cpu")
LOCK = threading.Lock()
LEXICON = Path(__file__).resolve().parents[2] / "frontend/lib/market-districts.json"
DISTRICTS = ", ".join(sorted(set(json.loads(LEXICON.read_text(encoding="utf-8"))["districts"].values())))
HOTWORDS = f"Andhra Pradesh, mandi, paddy, tomato, {DISTRICTS}"
MODEL_INSTANCE = WhisperModel(MODEL, device=DEVICE,
    compute_type="int8" if DEVICE == "cpu" else "int8_float16", cpu_threads=4, local_files_only=True)

class Voice(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def reply(self, status, body):
        payload = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            return

    def do_GET(self):
        self.reply(200 if self.path == "/health" else 404, {"local": True})

    def do_POST(self):
        if self.path != "/transcribe":
            self.reply(404, {})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            language = self.headers.get("X-Voice-Language", "auto")
            if not 44 <= size <= 820000 or language not in ("en", "te", "auto"):
                raise ValueError
            if MODEL.endswith(".en") and language == "te":
                self.reply(422, {"error": "Telugu requires a multilingual model."})
                return
            audio = self.rfile.read(size)
            with wave.open(io.BytesIO(audio)) as w:
                if (w.getnchannels(), w.getframerate(), w.getsampwidth()) != (1, 16000, 2):
                    raise ValueError
                pcm = w.readframes(w.getnframes())
        except (ValueError, wave.Error, EOFError):
            self.reply(400, {})
            return
        if not LOCK.acquire(blocking=False):
            self.reply(429, {})
            return
        try:
            selected = "en" if MODEL.endswith(".en") else None if language == "auto" else language
            segments, info = MODEL_INSTANCE.transcribe(np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768, language=selected,
                beam_size=1, vad_filter=True, condition_on_previous_text=False,
                hotwords=HOTWORDS if language != "te" else None)
            result = list(segments)
            text = " ".join(s.text.strip() for s in result).strip()
            review = any(s.avg_logprob < -0.65 for s in result) or info.language_probability < 0.55
            self.reply(200, {"text": text, "language": info.language, "needsReview": review})
        except Exception:
            self.reply(422, {"error": "Recognition failed."})
        finally:
            LOCK.release()

class LocalServer(ThreadingHTTPServer):
    allow_reuse_address = False

LocalServer(("127.0.0.1", 8791), Voice).serve_forever()
