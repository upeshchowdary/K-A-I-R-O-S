"""Local-only, bounded WAV speech worker. No audio/transcript files or request logs.

Telugu goes to AI4Bharat IndicConformer-Telugu (MIT, ONNX). The full-precision export is
used when present: on 80 FLEURS Telugu clips it scored 22.5% WER / 7.9% CER at 42 ms per
second of audio, against 25.5% / 8.5% at 111 ms for the int8 export. Its CTC output is
beam-decoded with a bonus for the app's own words (lib/voice/lexicon.json: districts,
crops, pages, commands), which on noisy spoken commands lifted key words heard from
92/120 to 108/120. English goes to faster-whisper. In automatic mode Whisper's language
detector picks the engine while the Telugu decode runs alongside it.
"""

import io
import json
import os
import re
import threading
import wave
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[2]
MODEL = os.environ.get("KAIROS_WHISPER_MODEL", "small")
DEVICE = os.environ.get("KAIROS_WHISPER_DEVICE", "cpu")
PORT = int(os.environ.get("KAIROS_ASR_PORT", "8791"))
# A Colab fine-tune (voice/colab/telugu_asr_finetune.ipynb), once checked, is unpacked next to the base model.
_FINETUNED = ROOT / "voice/artifacts/asr/indicconformer-te-kairos"
TELUGU_DIR = Path(
    os.environ.get(
        "KAIROS_TELUGU_ASR_DIR",
        _FINETUNED
        if (_FINETUNED / "model.onnx").is_file()
        else ROOT / "voice/artifacts/asr/indicconformer-te",
    )
)
LOCK = threading.Lock()
LEXICON = json.loads((ROOT / "frontend/lib/voice/lexicon.json").read_text(encoding="utf-8"))
# The names people say, not the official long forms ("Nellore", not "Sri Potti Sriramulu Nellore").
SPOKEN_DISTRICT = {
    "Alluri Sitharama Raju": "Alluri",
    "Ananthapuramu": "Anantapur",
    "Dr. B. R. Ambedkar Konaseema": "Konaseema",
    "Markapuram": "Markapur",
    "NTR": "Vijayawada",
    "Palnadu": "Palnadu",
    "Parvathipuram Manyam": "Parvathipuram",
    "Sri Potti Sriramulu Nellore": "Nellore",
    "Sri Sathya Sai": "Sathya Sai",
    "YSR Kadapa": "Kadapa",
}
DISTRICTS = ", ".join(
    sorted(
        {
            SPOKEN_DISTRICT.get(d, d)
            for d in json.loads(
                (ROOT / "frontend/lib/market-districts.json").read_text(encoding="utf-8")
            )["districts"].values()
        }
    )
)
# Farm and app words as a decoding prompt. With beam 5 this took English word errors on
# synthetic farm commands (3 voices, clean + noisy) from 14.0% to 1.3% (base: 2.4% at beam 1);
# distil-small.en was 3x slower here and looped with a prompt (voice/HANDOFF.md).
HOTWORDS = (
    "Andhra Pradesh, mandi, maize, paddy, tomato, chilli, cotton, onion, groundnut, urea, quintals, rupees, labour, "
    f"{DISTRICTS}, NDVI, satellite, PM Kisan, ledger, tasks page, schemes page, cash flow, weather, field, water stress"
)
BEAM = int(os.environ.get("KAIROS_WHISPER_BEAM", "5"))
TELUGU_SCRIPT = re.compile(r"[\u0C00-\u0C7F]")
TELUGU_WORDS = sorted(
    {
        w.replace(" ", "")
        for group in ("districts", "crops")
        for names in LEXICON[group].values()
        for w in names
        if TELUGU_SCRIPT.search(w)
    }
    | set(LEXICON["asrWords"])
)
MODEL_INSTANCE = WhisperModel(
    MODEL,
    device=DEVICE,
    compute_type="int8" if DEVICE == "cpu" else "int8_float16",
    cpu_threads=8,
    local_files_only=True,
)
POOL = ThreadPoolExecutor(max_workers=1)


def load_telugu():
    onnx = TELUGU_DIR / "model.onnx"
    # Full precision: weights beside the graph (model.onnx_data) or inside it (a fresh NeMo export).
    full = onnx.is_file() and (
        (TELUGU_DIR / "model.onnx_data").is_file() or onnx.stat().st_size > 50_000_000
    )
    if not full and not (TELUGU_DIR / "model.int8.onnx").is_file():
        return None, None
    try:
        import onnx_asr

        model = onnx_asr.load_model(
            "nemo-conformer-ctc", str(TELUGU_DIR), quantization=None if full else "int8"
        )
    except Exception as exc:  # the worker still serves English through Whisper
        print(f"Telugu IndicConformer could not load: {type(exc).__name__}", flush=True)
        return None, None
    try:
        from pyctcdecode import build_ctcdecoder

        labels = [
            line.split(" ")[0]
            for line in (TELUGU_DIR / "vocab.txt").read_text(encoding="utf-8").splitlines()
        ]
        labels = ["" if x == "<blk>" else ("\u2047" if x == "<unk>" else x) for x in labels]
        decoder = build_ctcdecoder(labels)
        # onnx-asr 0.13 internals; checked once here
        _ = (model.asr._preprocessor, model.asr._encode)
    except Exception as exc:
        print(
            f"Vocabulary-biased decoding unavailable, using greedy: {type(exc).__name__}",
            flush=True,
        )
        decoder = None
    return model, decoder


TELUGU, DECODER = load_telugu()
TELUGU_NAME = (
    TELUGU_DIR.name
    + ("-int8" if not (TELUGU_DIR / "model.onnx").is_file() else "")
    + ("+lexicon" if DECODER else "")
)
ENGINES = {"te": TELUGU_NAME if TELUGU else f"whisper-{MODEL}", "en": f"whisper-{MODEL}"}


RNG = np.random.default_rng(20261221)


NOISE_FLOOR = 0.01  # about -40 dBFS, a quiet room
HOTWORD_WEIGHT = float(
    os.environ.get("KAIROS_TE_HOTWORD_WEIGHT", "6.0")
)  # tuned on noisy, fast and slow spoken commands; 9+ starts inventing app words in noise
# The beam decoder splits case endings off boosted names ("గుంటూరు లో"); join them back.
SPLIT_ENDING = re.compile(r"(?<=[\u0C00-\u0C7F]) (లోనే|లోని|లోకి|లో|కి|కు|ని|ను|తో|లు|ల)(?= |$)")


def prepare_for_conformer(audio):
    """Trim dead air, normalise, and top the background up to a quiet-room noise floor.

    IndicConformer-Telugu is unstable at the start of an utterance that follows
    near-digital silence: on the same recording it returned "గుంటూరులో", "ూరులో" or nothing
    for the first word. Measured on browser captures, a floor of 0.01 RMS gave 10/10 full
    transcripts against 0-8/10 with faint or no noise. Recordings that are already noisier
    get nothing added.
    """
    loud = np.flatnonzero(np.abs(audio) > 0.01)
    if loud.size:
        pad = 4000  # 0.25 s either side
        audio = audio[max(0, loud[0] - pad) : loud[-1] + pad]
    audio = normalise(audio)
    frames = (
        audio[: len(audio) // 480 * 480].reshape(-1, 480)
        if len(audio) >= 480
        else audio.reshape(1, -1)
    )
    rms = np.sqrt(np.mean(frames**2, axis=1))
    floor = float(np.sqrt(np.mean(np.sort(rms)[: max(1, len(rms) // 5)] ** 2)))
    if floor < NOISE_FLOOR:
        audio = audio + RNG.normal(0, np.sqrt(NOISE_FLOOR**2 - floor**2), audio.shape)
    return audio.astype(np.float32)


def normalise(audio):
    """Bring quiet recordings up to a steady level (peak about -3 dBFS, at most +24 dB)."""
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    return audio * min(0.7 / peak, 16.0) if peak > 1e-4 else audio


def telugu_text(audio):
    audio = prepare_for_conformer(audio)
    if DECODER is None:
        return str(TELUGU.recognize(audio, sample_rate=16000)).strip()
    asr = TELUGU.asr
    features, lengths = asr._preprocessor(audio[None, :], np.array([audio.size], dtype=np.int64))
    logprobs, out_lengths = asr._encode(features, lengths)
    frames = logprobs[0, : int(out_lengths[0])]
    text = DECODER.decode(
        frames, beam_width=16, hotwords=TELUGU_WORDS, hotword_weight=HOTWORD_WEIGHT
    )
    LAST_CONFIDENCE.value = telugu_confidence(frames)
    return SPLIT_ENDING.sub(r"\1", " ".join(text.split())).strip()


LAST_CONFIDENCE = threading.local()
# Real Telugu speech scored 0.90-0.99 (FLEURS, 60 clips) and the call fixtures 0.90-1.00;
# English speech decoded as Telugu 0.12-0.93 (median 0.75); noise 0.07.
TE_MIN_CONFIDENCE = float(os.environ.get("KAIROS_TE_MIN_CONFIDENCE", "0.80"))
HALLUCINATION = re.compile(r"\W*(?:thank you|thanks for watching|please subscribe|you)\W*")


def telugu_confidence(frames):
    """Mean probability of the winning token over the frames that emit a letter (not blank).

    Clear Telugu speech scores high; English, noise, or KAIROS's own voice leaking back
    into the mic score low. The call asks the speaker to repeat instead of acting on it.
    """
    z = frames - frames.max(axis=1, keepdims=True)
    probs = np.exp(z) / np.exp(z).sum(axis=1, keepdims=True)
    best = probs.argmax(axis=1)
    letters = best != probs.shape[1] - 1  # <blk> is the last label
    if not letters.any():
        return 0.0
    return float(probs[letters, best[letters]].mean())


def whisper_text(audio, language):
    segments, info = MODEL_INSTANCE.transcribe(
        audio,
        language=language,
        beam_size=BEAM if language == "en" else 1,
        vad_filter=False,
        without_timestamps=True,
        condition_on_previous_text=False,
        hotwords=HOTWORDS if language != "te" else None,
        max_new_tokens=64,
    )  # a command is short; never let a noisy clip loop
    result = list(segments)
    text = " ".join(s.text.strip() for s in result).strip()
    # Unsure enough that acting on it would be a guess. Farm commands read clean scored
    # -0.07..-0.49 and with fan noise down to -0.84 (avg log-prob); Whisper's classic
    # silence hallucinations ("Thank you.") are caught by no-speech probability or by name.
    review = (
        any(s.avg_logprob < -0.9 for s in result)
        or any(s.no_speech_prob > 0.6 and s.avg_logprob < -0.5 for s in result)
        or HALLUCINATION.fullmatch(text.lower()) is not None
        or info.language_probability < 0.55
    )
    return text, info.language, review


def recognise(audio, requested):
    if MODEL.endswith(".en"):
        if requested == "te" and TELUGU is None:
            raise LookupError
        if requested == "te":
            return (
                telugu_text(audio),
                "te",
                getattr(LAST_CONFIDENCE, "value", 1.0) < TE_MIN_CONFIDENCE,
                ENGINES["te"],
            )
        text, _, review = whisper_text(audio, "en")
        return text, "en", review, ENGINES["en"]
    language, probability = requested, 1.0
    if requested == "te" and TELUGU is not None:
        text = telugu_text(audio)
        return text, "te", getattr(LAST_CONFIDENCE, "value", 1.0) < TE_MIN_CONFIDENCE, ENGINES["te"]
    if requested == "auto":
        # Decode Telugu while Whisper decides: most speech here is Telugu.
        early = POOL.submit(telugu_text, audio) if TELUGU is not None else None
        _, probability, ranked = MODEL_INSTANCE.detect_language(audio)
        scores = dict(ranked)
        # Only English and Telugu are supported: pick the likelier of the two.
        language = "te" if scores.get("te", 0) >= scores.get("en", 0) else "en"
        probability = scores.get(language, probability)
        if early is not None:
            text = early.result()
            if language == "te":
                return text, "te", probability < 0.5, ENGINES["te"]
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
            self.reply(
                200, {"text": text, "language": detected, "needsReview": review, "engine": engine}
            )
        except LookupError:
            self.reply(422, {"error": "Telugu requires the Telugu model or a multilingual model."})
        except Exception:
            self.reply(422, {"error": "Recognition failed."})
        finally:
            LOCK.release()


class LocalServer(ThreadingHTTPServer):
    allow_reuse_address = False


if __name__ == "__main__":
    print(f"Local speech recognition ready: {ENGINES}", flush=True)
    LocalServer(("127.0.0.1", PORT), Voice).serve_forever()
