"""Synthetic fake-microphone clips for frontend/tests/voice-e2e.mjs, made with the local
Piper reply voices (the TTS worker must be running on 8792). Each clip starts with 2 s of
silence because Chromium's fake microphone drops about the first second.
These prove the wiring, not accuracy on real speech: record consented real voices for that.
"""
import io
import json
from pathlib import Path
import urllib.request
import wave

OUT = Path(__file__).resolve().parents[1] / "artifacts/test"
CLIPS = {
    "te-guntur-maize": ("గుంటూరులో మొక్కజొన్న రేటు ఎంత", "te"),
    "te-maize-no-district": ("మొక్కజొన్న రేటు ఎంత", "te"),
    "te-kakinada": ("కాకినాడ", "te"),
    "en-open-weather": ("Open the weather page", "en"),
    "te-record-sale": ("పది బస్తాల వడ్లు అమ్మాను, నమోదు చేయి", "te"),
}

OUT.mkdir(parents=True, exist_ok=True)
for name, (text, locale) in CLIPS.items():
    req = urllib.request.Request("http://127.0.0.1:8792/speak", data=json.dumps({"text": text, "locale": locale}).encode(),
                                 headers={"Content-Type": "application/json"})
    with wave.open(io.BytesIO(urllib.request.urlopen(req).read())) as src:
        rate, pcm = src.getframerate(), src.readframes(src.getnframes())
    with wave.open(str(OUT / f"{name}.wav"), "wb") as out:
        out.setnchannels(1); out.setsampwidth(2); out.setframerate(rate)
        out.writeframes(b"\0\0" * int(rate * 2.0) + pcm + b"\0\0" * int(rate * 2.5))
    print(name)
