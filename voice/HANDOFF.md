# F09 voice — hand-off (verified and extended by Claude, 2026-12-21)

ChatGPT's agent built the first slice (commits 18fed21…51576ce). Claude then verified it,
fixed what failed, extended it, and merged it into `feat/kairos-white` (Daylight).

## Doing what was said (2026-12-22, fourth pass)
The owner said replies were slow, it hallucinated, and it kept doing its own thing even
when they said something else, in Telugu and English. Causes found in the call code:
- **It heard itself.** On laptop speakers its reply leaked into the mic, passed the 260 ms
  barge-in bar, was transcribed and answered. Now: barge-in needs 450 ms well above the
  room (and for 350 ms after it stops talking), and `lib/voice/echo.ts` drops a heard turn
  that near-copies what it said in the last 12 s.
- **Corrections came too late.** Speech during a running turn was queued behind it, so the
  wrong action finished first. Now the newest request cancels the old one (no late page
  change or reply); "ఆగు"/"stop" drops it.
- **It acted on unclear speech.** The prompt said "act on the most plausible meaning". Now
  unclear speech is never acted on: Telugu CTC confidence (real speech 0.90–0.99 on 60
  FLEURS clips, noise 0.07, English-as-Telugu median 0.75; floor 0.80,
  `KAIROS_TE_MIN_CONFIDENCE`) and Whisper log-prob/no-speech checks make the call ask to
  repeat. The prompt says: exactly what was asked, nothing more; ask when unsure; follow
  corrections.
- **Speed:** screen-only turns (open, filter, map, proposal, memory) reply in fixed words
  without a second model call; the filler only plays after 0.9 s and is cut when the
  answer arrives; voice turns wait at most 2.5 s for a Groq rate-limit window and then say
  so. Eval median 1.1 s → 0.6 s.
- `keepFarmerWords` puts the farmer's own crop/place word back when the model bends it
  ("వడ్లు" came back as "పడ్డి") and drops bracketed text before it is read aloud.

## Conversation, slips and voice (2026-12-22, third pass)
The owner rated call mode ~30%: no follow-ups or complex tasks, weak memory, weak Telugu,
small recognition slips misleading it, robotic voice, English STT also inaccurate.
- **Measured first.** `frontend/tests/voice-agent-eval.mjs` plays 18 multi-turn Telugu,
  Tenglish and English scenarios against a running server (quick path → assistant, exactly
  like the call) and scores pages, filters, tools, proposals and reply language.
  Baseline 23/32 turns (72%); now 33–34/35 (94–97%) on the built app; a miss is usually
  a Groq rate limit when the eval fires turns back to back (~15 a minute vs ~6 the keys allow). The one miss: "అక్కడ వరి రేటు" after
  Tenali looks the price up but does not open Markets when no row exists.
- **Root cause of slow/failed replies:** each voice turn sent ~7k tokens (system prompt +
  full tool definitions) and each Groq key allows 8k tokens/minute per model, so two-call
  turns hit 429 and waited ~10 s or failed. Voice turns now use `lib/assistant/server/voice-brain.ts`
  (same tools and rules, ~3k tokens per call), and `groq.ts` sends each request to the
  key/model that has room this minute (from the x-ratelimit headers) instead of retrying.
  The three keys are independent (checked), so ~48k tokens/min across both models.
- **Memory and follow-ups:** spoken quick-path turns are real chat history with a
  [Steps: …] note of what they opened or set (they were ephemeral before), and a price
  thread continues locally for 3 minutes ("నిన్న ఎంత ఉంది", "మరి కృష్ణా జిల్లాలో").
- **Slips:** `tests/unit/voice-noise.test.ts` bends every quick command the ways the
  Telugu model slips (aspirates, vowel length, ణ/న, ళ/ల, dropped letter, split/joined
  words). Before: 44 of 483 one-slip variants did the wrong thing (e.g. misheard నిన్న gave
  the latest price, misheard పత్తి gave chilli). Now 0/483 and 0/2403 two-slip variants
  are wrong: transcript repair folds confusable sounds, a fuzzy name needs a unique closest
  match, and any word the quick path cannot place sends the request to the assistant with
  [Heard as: …] hints. 88% of one-slip variants still take the fast path.
- **English STT:** benchmark of 30 farm commands × 3 voices (SAPI David/Zira, Piper
  lessac) clean + noisy, `HOTWORDS` + beam: Whisper base 14.0% → 1.3% WER, keywords
  71 → 110 of 111, ~1.0 s per clip on this laptop. distil-small.en and small.en were
  downloaded with the owner's OK and dropped: 3× slower here, and distil looped with a prompt.
- **No false "saved":** `guardSpokenClaims` rewrites any spoken claim that a record was
  written ("రాశాను", "జోడించాను", "I've added") into "it's on screen, tap Confirm", or into
  a request for the missing detail when nothing was proposed. gpt-oss-120b stays the model:
  qwen3.8-27b (also on these keys) was slower, wordier, and once answered weather without
  calling the tool.
- **Natural voice:** Sarvam Bulbul cloud TTS (owner-approved; reply text only) in
  `lib/assistant/server/sarvam-tts.ts`, MP3 24 kHz, short lines cached; Piper is the
  fallback. Off until `.env` has `KAIROS_CLOUD_TTS=sarvam` and `SARVAM_API_KEY`.
- **Colab fine-tune:** `voice/colab/telugu_asr_finetune.ipynb` (owner runs it on a T4):
  FLEURS-te (real speech, replay) + Indic Parler-TTS synthetic farm commands in varied
  voices/rooms, measures before/after on a held-out voice and on FLEURS, refuses to package
  a model that got worse, exports the CTC head in the same onnx-asr layout and checks the
  ONNX output. Unzip the result to `voice/artifacts/asr/indicconformer-te-kairos`; the
  worker prefers that folder. Not yet run, so untested end to end.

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

## Own Telugu voice (2026-12-22)
- `voice/colab/kairos_tts.py` (Kaggle notebook `telugu_tts_finetune.ipynb`) fine-tunes Piper
  "maya" on AI4Bharat Rasa Telugu female speech (CC BY 4.0, credited in the app's credits line):
  2,725 clips, 62 epochs in 5 h 20 min on one T4, validation mel loss 0.51 → 0.45.
- Result `te_IN-kairos-medium.onnx` (+ `.json`) goes in `voice/artifacts/tts/piper-te/`;
  `workers/tts.py` prefers it over maya. Heard back by our recogniser on 12 farm lines: 3.1%
  character errors (maya 2.1%; the extra ones are spoken-style blurs such as తీసే → తీసి),
  269 ms to make each second of audio (maya 358). The owner chose it by ear.
- Sarvam cloud TTS stays the first choice when configured; this is the local voice and the
  fallback when the Sarvam budget runs out.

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
