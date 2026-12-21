# F09 voice — hand-off (verified and extended by Claude, 2026-12-21)

ChatGPT's agent built the first slice (commits 18fed21…51576ce). Claude then verified it,
fixed what failed, extended it, and merged it into `feat/kairos-white` (Daylight).

## Call mode (2026-12-21, second pass)
The owner asked for "only one option, text or call", talking like a human with no repeated
clicks or permission prompts, better Telugu understanding, and replies within 1–2 s.
- **Text or Call on every page** (`components/assistant/VoiceCall.tsx`): header on wide
  screens, a floating pair on phones. Call opens the mic once (one permission) and keeps it
  open across page changes (`lib/voice/call.ts`, mounted in the workspace layout).
- **Turn-taking:** continuous level-based listening, 300 ms pre-roll, end of turn after
  600 ms quiet, barge-in (talk over KAIROS to stop it; higher bar while it speaks), "bye",
  "repeat", "stop" phrases, mute, language switch (తెలుగు default, remembered).
  The old voice bar (Speak/Done/review/Go) is gone; nothing waits for a tap except writes.
- **Telugu accuracy:** full-precision IndicConformer (22.5% WER / 7.9% CER on 80 FLEURS
  Telugu clips vs 25.5% / 8.5% for int8, and 2.6× faster); CTC beam search biased toward
  `frontend/lib/voice/lexicon.json` (key words heard on noisy commands 92→108 of 120);
  calls skip Whisper language detection, which misrouted ~1 in 12 Telugu clips.
- **Latency** (fake-mic e2e, from the end-of-turn decision, i.e. +600 ms from the last
  word): Telugu price question → Markets opens ~0.2 s, price spoken ~0.15 s; English
  ~0.65 s; assistant turns: filler ~0.1 s, answer ~0.9 s (gpt-oss with low reasoning).
  Draft recognition starts after 300 ms of quiet; market prices are read at start-up and
  every 15 min (`instrumentation.ts`) and served stale-while-refreshing (cold read ~26 s).
- "Training": no fine-tune was needed for these gains. The next step that needs Colab is
  a fine-tune on real farmer recordings (IndicVoices-te + consented field clips).

## What the voice agent did after the first pass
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
- The full assistant sometimes fails on Groq tool calls (GROQ_UPSTREAM_ERROR) and rotates
  keys; voice turns now take ~0.8–1 s when it works.
- Echo: barge-in relies on Chrome echo cancellation plus a higher bar while KAIROS speaks;
  on loud laptop speakers it may interrupt itself. Headphones avoid it.
- No Rust gateway or streaming ASR: decoding is per utterance (~0.1–0.2 s for Telugu),
  which already fits the 1–2 s target. English (Whisper base) is ~0.6 s.
- Piper Telugu voice is understandable but plain; Indic Parler-TTS is the upgrade candidate.

## Run
Setup once (voice venv): `uv venv --python 3.12 voice/.venv`,
`uv pip install --python voice/.venv/Scripts/python.exe -r voice/requirements.txt`,
`voice/.venv/Scripts/python.exe voice/fetch_models.py` (Telugu, ~482 MB full precision; `--int8` for 138 MB), Whisper "base" into
voice/artifacts/hf and Piper voices into voice/artifacts/tts (see docs/NEURAL_REPLY.md).

- This checkout: `voice/.venv/Scripts/python.exe voice/start.py` → http://127.0.0.1:3400/app/ask
- Any built checkout (e.g. Daylight on 3300): `voice/start.py --workers-only` here, then in that
  checkout's frontend: `KAIROS_LOCAL_VOICE=1 KAIROS_LOCAL_TTS=1 node node_modules/next/dist/bin/next start --port 3300`.
- Browser test: `voice/eval/make_fixtures.py` (TTS worker up), then
  `BASE=http://127.0.0.1:3400 node tests/voice-e2e.mjs` from frontend/.
