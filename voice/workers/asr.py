"""Local-only, bounded WAV speech worker. No audio/transcript files or request logs.

Telugu goes to AI4Bharat IndicConformer (Telugu, MIT, ONNX int8) when its files are
present; English goes to faster-whisper. In automatic mode Whisper's language
detector picks the engine. Whisper alone writes Telugu speech in Tamil or Urdu
script, so it is only the Telugu fallback when IndicConformer is missing.
"""
import io
import json
import os
from pathlib import Path
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[2]
MODEL = os.environ.get("KAIROS_WHISPER_MODEL", "small")
DEVICE = os.environ.get("KAIROS_WHISPER_DEVICE", "cpu")
PORT = int(os.environ.get("KAIROS_ASR_PORT", "8791"))
TELUGU_DIR = Path(os.environ.get("KAIROS_TELUGU_ASR_DIR", ROOT / "voice/artifacts/asr/indicconformer-te"))
LOCK = threading.Lock()
LEXICON = ROOT / "frontend/lib/market-districts.json"
DISTRICTS = ", ".join(sorted(set(json.loads(LEXICON.read_text(encoding="utf-8"))["districts"].values())))
HOTWORDS = f"Andhra Pradesh, mandi, maize, paddy, tomato, chilli, cotton, onion, {DISTRICTS}"
MODEL_INSTANCE = WhisperModel(MODEL, device=DEVICE,
    compute_type="int8" if DEVICE == "cpu" else "int8_float16", cpu_threads=4, local_files_only=True)


def load_telugu():
    if not (TELUGU_DIR / "model.int8.onnx").is_file():
        return None
    try:
        import onnx_asr
        return onnx_asr.load_model("nemo-conformer-ctc", str(TELUGU_DIR), quantization="int8")
    except Exception as exc:  # the worker still serves English through Whisper
        print(f"Telugu IndicConformer could not load: {type(exc).__name__}", flush=True)
        return None


TELUGU = load_telugu()
ENGINES = {"te": "indicconformer-te" if TELUGU else f"whisper-{MODEL}", "en": f"whisper-{MODEL}"}


RNG = np.random.default_rng(20261221)


NOISE_FLOOR = 0.01  # about -40 dBFS, a quiet room


def prepare_for_conformer(audio):
    """Trim dead air, normalise, and top the background up to a quiet-room noise floor.

    IndicConformer-Telugu (int8) is unstable at the start of an utterance that follows
    near-digital silence: on the same recording it returned "గుంటూరులో", "ూరులో" or nothing
    for the first word. Measured on browser captures, a floor of 0.01 RMS gave 10/10 full
    transcripts against 0-8/10 with faint or no noise. Recordings that are already noisier
    get nothing added.
    """
    loud = np.flatnonzero(np.abs(audio) > 0.01)
    if loud.size:
        pad = 4000  # 0.25 s either side
        audio = audio[max(0, loud[0] - pad): loud[-1] + pad]
    audio = normalise(audio)
    frames = audio[: len(audio) // 480 * 480].reshape(-1, 480) if len(audio) >= 480 else audio.reshape(1, -1)
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    floor = float(np.sqrt(np.mean(np.sort(rms)[: max(1, len(rms) // 5)] ** 2)))
    if floor < NOISE_FLOOR:
        audio = audio + RNG.normal(0, np.sqrt(NOISE_FLOOR ** 2 - floor ** 2), audio.shape)
    return audio.astype(np.float32)


def normalise(audio):
    """Bring quiet recordings up to a steady level (peak about -3 dBFS, at most +24 dB)."""
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    return audio * min(0.7 / peak, 16.0) if peak > 1e-4 else audio


def telugu_text(audio):
    return str(TELUGU.recognize(prepare_for_conformer(audio), sample_rate=16000)).strip()


def whisper_text(audio, language):
    segments, info = MODEL_INSTANCE.transcribe(audio, language=language, beam_size=1, vad_filter=True,
        condition_on_previous_text=False, hotwords=HOTWORDS if language != "te" else None)
    result = list(segments)
    text = " ".join(s.text.strip() for s in result).strip()
    review = any(s.avg_logprob < -0.65 for s in result) or info.language_probability < 0.55
    return text, info.language, review


def recognise(audio, requested):
    if MODEL.endswith(".en"):
        if requested == "te" and TELUGU is None:
            raise LookupError
        if requested == "te":
            return telugu_text(audio), "te", False, ENGINES["te"]
        text, _, review = whisper_text(audio, "en")
        return text, "en", review, ENGINES["en"]
    language, probability = requested, 1.0
    if requested == "auto":
        detected, probability, ranked = MODEL_INSTANCE.detect_language(audio)
        scores = dict(ranked)
        # Only English and Telugu are supported: pick the likelier of the two.
        language = "te" if scores.get("te", 0) >= scores.get("en", 0) else "en"
        probability = scores.get(language, probability)
    if language == "te" and TELUGU is not None:
        return telugu_text(audio), "te", probability < 0.5, ENGINES["te"]
    text, _, review = whisper_text(audio, language)
    return text, language, review or probability < 0.5, ENGINES[language]


class Voice(BaseHTTPRequestHandler):
    def log_message(self, *args):
        return

    def reply(self, status, body):
        payload = json.dumps(body, ensure_ascii=False).encode()
        try:  # the browser aborts superseded live previews; that is normal
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return

    def do_GET(self):
        if self.path == "/health":
            self.reply(200, {"local": True, "engines": ENGINES})
        else:
            self.reply(404, {})

    def do_POST(self):
        if self.path != "/transcribe":
            self.reply(404, {})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            language = self.headers.get("X-Voice-Language", "auto")
            if not 44 <= size <= 820000 or language not in ("en", "te", "auto"):
                raise ValueError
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
            samples = normalise(np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768)
            text, detected, review, engine = recognise(samples, language)
            self.reply(200, {"text": text, "language": detected, "needsReview": review, "engine": engine})
        except LookupError:
            self.reply(422, {"error": "Telugu requires the Telugu model or a multilingual model."})
        except Exception:
            self.reply(422, {"error": "Recognition failed."})
        finally:
            LOCK.release()


class LocalServer(ThreadingHTTPServer):
    allow_reuse_address = False


print(f"Local speech recognition ready: {ENGINES}", flush=True)
LocalServer(("127.0.0.1", PORT), Voice).serve_forever()
