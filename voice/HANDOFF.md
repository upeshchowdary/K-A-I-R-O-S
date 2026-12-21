# F09 voice — hand-off (verified and extended by Claude, 2026-12-21)

ChatGPT's agent built the first slice (commits 18fed21…51576ce). Claude then verified it,
fixed what failed, extended it, and merged it into `feat/kairos-white` (Daylight).

## What the voice agent does now
- **Hears Telugu properly.** Telugu goes to AI4Bharat IndicConformer-Telugu (MIT, local ONNX,
  ~250 ms on CPU); English goes to faster-whisper. In Auto mode Whisper picks the language.
  The first slice sent Telugu to Whisper-base, which wrote it in Tamil/Urdu script.
- **Understands loosely, acts safely.** A strict grammar plus a forgiving parser
  (`frontend/lib/voice/understand.ts`) cover all 28 AP districts in Telugu and English (and
  towns such as Vijayawada, Vizag), crop slang (వడ్లు, మక్కలు, మిర్చి…), Telugu suffixes
  (గుంటూరులో), split words and Whisper slips ("Gunter"). Pages: markets, maps, weather,
  fields, tasks, money, ledger, inputs, schemes, knowledge, farm, today.
- **Does anything else through the full assistant.** Questions and tasks the quick path
  doesn't cover (compare districts, weather, sell-or-wait, record a sale, map controls, money)
  go to the existing assistant with its tools in *voice mode*, exactly as if typed. Writes
  remain on-screen proposals that need a tap: voice never saves or approves anything.
- **Talks like a person.** Voice mode (`lib/assistant/server/voice-style.ts`) asks for 1–3
  short sentences in everyday spoken Telugu (with the English words farmers use) or casual
  English, answer first, exact figures/date/source, one question back when unsure. Quick-path
  replies were rewritten the same way ("గుంటూరు… క్వింటాల్‌కి ₹2,450 పలికింది. ఇది ఈరోజు
  Agmarknet రేటు."). Slow assistant turns say "ఒక్క నిమిషం అండి, చూస్తున్నా" first.
- **Hands-free.** Stops when you pause, runs a clear transcript at once, speaks the reply,
  then listens again (gives up after 8 s of silence). Uncertain transcripts always wait.
- **Daylight UI.** Speak pill with a live level ring, Auto/తెలుగు/English segment, Hands-free
  and Speak-replies chips, strings in i18n (en + te). Hidden when no local speech service
  runs (e.g. the deployed site), via `/api/voice/status`.

## Verification (Claude)
- typecheck clean, `eslint` 0 errors (the slice had 4), 326 unit tests pass.
- ASR on synthetic Piper clips (not real farmers): Telugu commands transcribed word-for-word
  or near (one split/joined word); Whisper-base had produced wrong-script garbage.
- Browser end to end (`frontend/tests/voice-e2e.mjs`, fake mic, all 4 pass): Telugu
  question → transcript 0.9 s after Done → Markets filtered for Guntur maize 0.2–0.35 s
  after Go; hands-free English "Open the weather page" with no tap; missing district → one
  question back; spoken "record a sale" → assistant asks for amount/date, no write.
- Fixed along the way: first word lost (audio engine now prepared before the tap; browser
  AGC/noise suppression off, level normalised in the worker; dither + trim for IndicConformer,
  which drops syllables after exact digital silence).

## Known limits
- Not measured on real speech. Next: 50–100 consented recordings (Telugu, Tenglish, field
  noise) → per-language WER, entity accuracy, task success. Record with `/voice/recorder.html`.
- Single-word Telugu clips are weak ("కాకినాడ" → "కిన" on synthetic audio).
- The full assistant can take 5–25 s and sometimes fails on Groq tool calls
  (GROQ_UPSTREAM_ERROR, seen with and without voice mode). That is the existing assistant.
- No Rust gateway or streaming ASR: decoding is per utterance (partials every 2.5 s).
  Measured latency is fine for push-to-talk; revisit only if real use shows a need.
- Piper Telugu voice is understandable but plain; Indic Parler-TTS is the upgrade candidate.

## Run
Setup once (voice venv): `uv venv --python 3.12 voice/.venv`,
`uv pip install --python voice/.venv/Scripts/python.exe -r voice/requirements.txt`,
`voice/.venv/Scripts/python.exe voice/fetch_models.py` (Telugu), Whisper "base" into
voice/artifacts/hf and Piper voices into voice/artifacts/tts (see docs/NEURAL_REPLY.md).

- This checkout: `voice/.venv/Scripts/python.exe voice/start.py` → http://127.0.0.1:3400/app/ask
- Any built checkout (e.g. Daylight on 3300): `voice/start.py --workers-only` here, then in that
  checkout's frontend: `KAIROS_LOCAL_VOICE=1 KAIROS_LOCAL_TTS=1 node node_modules/next/dist/bin/next start --port 3300`.
- Browser test: `voice/eval/make_fixtures.py` (TTS worker up), then
  `BASE=http://127.0.0.1:3400 node tests/voice-e2e.mjs` from frontend/.
