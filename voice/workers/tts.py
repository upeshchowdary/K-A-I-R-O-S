"""Pretrained preset voices; local HTTP only, no text/audio logging or retention."""

import argparse
import contextlib
import io
import json
import os
import threading
import wave
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from piper_tts import PiperVoice, SynthesisConfig

ASSETS = Path(__file__).resolve().parents[1] / "artifacts" / "tts"
# Telugu: our Kaggle fine-tune "kairos" (maya warm-started on AI4Bharat Rasa, CC BY 4.0; the owner
# chose it by ear on 2026-12-22: 3.1% character errors heard back by our recogniser against 2.1% for
# maya, all colloquial blurs, and 25% faster), else "maya" (studio IndicTTS), else venkatesh (4.3%).
TE_CHOICES = [
    ("te_IN-kairos-medium.onnx", (0.5, 0.333)),
    ("te_IN-maya-medium.onnx", (0.5, 0.333)),
    ("te_IN-venkatesh-medium.onnx", (0.56, 0.65)),
]
TE_FILE, (TE_NOISE, TE_NOISE_W) = next(
    ((f, n) for f, n in TE_CHOICES if (ASSETS / "piper-te" / f).is_file()), TE_CHOICES[-1]
)
VOICES = {
    "en": ASSETS / "piper-en" / "en_US-lessac-medium.onnx",
    "te": ASSETS / "piper-te" / TE_FILE,
}
CONFIG = {
    "en": SynthesisConfig(length_scale=1.04, noise_scale=0.58, noise_w_scale=0.65, volume=0.88),
    "te": SynthesisConfig(
        length_scale=1.03, noise_scale=TE_NOISE, noise_w_scale=TE_NOISE_W, volume=0.88
    ),
}
LOCK = threading.Lock()
PORT = int(os.environ.get("KAIROS_TTS_PORT", "8792"))
# Short replies repeat ("ఒక్క నిమిషం అండి, చూస్తున్నా."): keep the last few clips in memory only.
CLIPS: "OrderedDict[tuple[str, str], bytes]" = OrderedDict()


def cached_synth(voice, text, locale):
    key = (locale, text)
    if key in CLIPS:
        CLIPS.move_to_end(key)
        return CLIPS[key]
    clip = synth(voice, text, locale)
    if len(text) <= 80:
        CLIPS[key] = clip
        while len(CLIPS) > 64:
            CLIPS.popitem(last=False)
    return clip


def load_voice(path):
    if not path.is_file() or path.stat().st_size < 1_000_000:
        return None
    return PiperVoice.load(str(path), use_cuda=False)


def synth(voice, text, locale):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as output:
        voice.synthesize_wav(text, output, syn_config=CONFIG[locale])
    return buf.getvalue()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--sample", action="store_true", help="Save only built-in synthetic comparison clips."
    )
    args = parser.parse_args()
    loaded = {}
    for locale, path in VOICES.items():
        try:
            voice = load_voice(path)
            if voice is not None:
                loaded[locale] = voice
        except Exception as exc:
            print(f"Local preset {locale} could not load: {type(exc).__name__}", flush=True)
    if not loaded:
        return 1
    if args.sample:
        lines = {
            "en": "I'll open the markets page. In Guntur, the reported maize price was two thousand four hundred and fifty rupees per quintal.",
            "te": "మార్కెట్ పేజీ తెరుస్తాను. గుంటూరులో మొక్కజొన్న ధర క్వింటాలుకు రెండు వేల నాలుగు వందల యాభై రూపాయలు.",
        }
        import time

        for locale, voice in loaded.items():
            start = time.perf_counter()
            audio = synth(voice, lines[locale], locale)
            path = ASSETS / f"synthetic-neural-{locale}.wav"
            path.write_bytes(audio)
            with wave.open(io.BytesIO(audio), "rb") as f:
                sec = f.getnframes() / f.getframerate()
            print(
                json.dumps(
                    {
                        "locale": locale,
                        "sample": path.name,
                        "latency_ms": round(1000 * (time.perf_counter() - start)),
                        "audio_seconds": round(sec, 2),
                    }
                )
            )
        return 0
    for locale, voice in loaded.items():
        synth(voice, "Ready." if locale == "en" else "నమస్కారం.", locale)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            return

        def send(self, status, data, kind):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with contextlib.suppress(BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                self.wfile.write(data)

        def do_GET(self):
            self.send(
                200 if self.path == "/health" else 404,
                json.dumps({"voices": list(loaded)}).encode(),
                "application/json",
            )

        def do_POST(self):
            if (
                self.path != "/speak"
                or self.headers.get("Content-Type", "").split(";")[0] != "application/json"
            ):
                self.send(404, b"", "text/plain")
                return
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 1 <= size <= 4096:
                    raise ValueError
                req = json.loads(self.rfile.read(size))
                text, locale = req["text"], req["locale"]
                if (
                    not isinstance(text, str)
                    or not 1 <= len(text.strip()) <= 360
                    or locale not in loaded
                ):
                    raise ValueError
            except (ValueError, TypeError, KeyError):
                self.send(400, b"", "text/plain")
                return
            # The next sentence is fetched while this one plays: wait for the voice rather than refuse.
            if not LOCK.acquire(timeout=3):
                self.send(429, b"", "text/plain")
                return
            try:
                clip = cached_synth(loaded[locale], text, locale)
                self.send(200, clip, "audio/wav")
            except Exception:
                self.send(503, b"", "text/plain")
            finally:
                LOCK.release()

    class Server(ThreadingHTTPServer):
        allow_reuse_address = False

    print("Local preset reply voices ready: " + ", ".join(loaded), flush=True)
    Server(("127.0.0.1", PORT), Handler).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
