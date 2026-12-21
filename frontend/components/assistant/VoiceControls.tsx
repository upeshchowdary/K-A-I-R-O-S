"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, Square, Volume2, VolumeX } from "lucide-react";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { useI18n } from "@/lib/i18n";
import { voiceStatus, voiceTranscribe, type VoiceStatus } from "@/lib/api/client";
import { wav16 } from "@/lib/voice/audio";
import { PauseEndpoint } from "@/lib/voice/endpoint";
import { voiceReplyLocale } from "@/lib/voice/spoken";
import { voiceSession } from "@/lib/voice/session";
import { prepareVoiceReply, sayVoiceReply, stopVoiceReply, subscribeVoiceReply, voiceReplyActive } from "@/lib/voice/playback";

type SpeechLang = "auto" | "te" | "en";
type Phase = "idle" | "opening" | "listening" | "transcribing" | "review" | "running";
type Capture = {
  context: AudioContext; media: MediaStream; node: AudioWorkletNode; frames: Float32Array[];
  timer: number; poll: number; abort: AbortController; polling: boolean; finishing: boolean; flush?: () => void;
};
type Transcript = { text: string; language?: string; needsReview?: boolean; engine?: string };
type RunVoice = (text: string, onFollowUp?: (reply: string) => void, replyLocale?: "en" | "te" | "hi") => Promise<string | undefined>;

const MAX_MS = 25000;
/** Hands-free: give up quietly if nobody speaks within this window after re-listening. */
const NO_SPEECH_MS = 8000;

/**
 * One audio engine per page, prepared before the first tap: building it after the tap
 * cost about a second, and people who start talking at once lost their first word.
 */
let engine: Promise<AudioContext> | null = null;
function audioEngine(): Promise<AudioContext> {
  engine ??= (async () => {
    const context = new AudioContext();
    await context.audioWorklet.addModule("/voice/pcm-worklet.js");
    return context;
  })().catch(error => { engine = null; throw error; });
  return engine;
}

function release(c: Capture) {
  clearTimeout(c.timer); clearInterval(c.poll); c.abort.abort();
  c.node.port.onmessage = null; c.node.disconnect();
  c.media.getTracks().forEach(t => t.stop());
  void c.context.suspend().catch(() => {});
}

/** Resolves once nothing has been playing for a moment (a queued follow-up counts as playing). */
function untilQuiet(): Promise<void> {
  return new Promise(resolve => {
    let quietSince = voiceReplyActive() ? 0 : performance.now();
    const started = performance.now();
    const tick = window.setInterval(() => {
      const now = performance.now();
      if (voiceReplyActive()) quietSince = 0; else if (!quietSince) quietSince = now;
      if ((quietSince && now - quietSince > 700) || now - started > 30000) { clearInterval(tick); resolve(); }
    }, 100);
  });
}

export function VoiceControls({ locale, onRun }: { locale: "en" | "te" | "hi"; onRun: RunVoice }) {
  const { d } = useI18n();
  const l = d.voice;
  const [status, setStatusInfo] = useState<VoiceStatus | null>(null);
  const [phase, setPhaseState] = useState<Phase>("idle");
  const phaseRef = useRef<Phase>("idle");
  const setPhase = (next: Phase) => { phaseRef.current = next; setPhaseState(next); };
  const [lang, setLang] = useState<SpeechLang>(locale === "te" ? "te" : "auto");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [speak, setSpeak] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [engine, setEngine] = useState("");
  const playing = useSyncExternalStore(subscribeVoiceReply, voiceReplyActive, () => false);
  const detected = useRef<string | undefined>(undefined);
  const capture = useRef<Capture | null>(null), flight = useRef<AbortController | null>(null), epoch = useRef(0);
  const level = useRef<HTMLSpanElement>(null);
  const mounted = useRef(true);
  const id = useRef(`voice-${Math.random().toString(36).slice(2, 8)}`).current;

  useEffect(() => {
    mounted.current = true;
    const turns = epoch, inFlight = flight, live = capture;
    const ctrl = new AbortController();
    void voiceStatus(ctrl.signal).then(s => {
      if (ctrl.signal.aborted) return;
      setStatusInfo(s);
      if (s.tts) setSpeak(true);
      if (s.asr) void audioEngine().catch(() => {});
    });
    return () => {
      mounted.current = false; ctrl.abort(); turns.current++; inFlight.current?.abort();
      if (live.current) { release(live.current); live.current = null; }
    };
  }, []);

  if (!status?.asr) return null;

  const transcribe = async (data: Blob, signal: AbortSignal, retryWhenBusy = false): Promise<Transcript> => {
    // A live preview may still hold the single local worker; the final transcript waits up to ~10 s.
    for (let attempt = 0; attempt < (retryWhenBusy ? 40 : 1); attempt++) {
      const resp = await voiceTranscribe(data, lang, signal);
      if (resp.ok) return await resp.json() as Transcript;
      if (resp.status !== 429 || !retryWhenBusy) break;
      await new Promise<void>(resolve => setTimeout(resolve, 250));
      signal.throwIfAborted();
    }
    throw new Error("local asr unavailable");
  };

  async function run(text: string, continueAfter: boolean) {
    if (!text.trim()) return;
    setPhase("running"); setNote(l.thinking);
    try {
      const replyTurn = speak ? await prepareVoiceReply() : stopVoiceReply();
      const replyLocale = voiceReplyLocale(text, lang, detected.current, locale);
      const reply = await onRun(text, speak ? followUp => sayVoiceReply(followUp, replyLocale, replyTurn) : undefined, replyLocale);
      if (reply && speak) sayVoiceReply(reply, replyLocale, replyTurn);
      if (!mounted.current) return;
      setDraft(""); setNote(""); setPhase("idle");
      if (continueAfter) {
        if (speak) await untilQuiet(); else await new Promise(r => setTimeout(r, 1200));
        if (mounted.current && !capture.current) void begin(true);
      }
    } catch {
      if (mounted.current) { setNote(l.failed); setPhase("review"); setDraft(text); }
    }
  }

  async function finish() {
    const c = capture.current; if (!c || c.finishing) return;
    c.finishing = true; clearTimeout(c.timer); clearInterval(c.poll); c.abort.abort();
    const token = epoch.current;
    setPhase("transcribing"); setNote(l.transcribing);
    await new Promise<void>(resolve => {
      const timeout = window.setTimeout(resolve, 85);
      c.flush = () => { clearTimeout(timeout); resolve(); };
      c.node.port.postMessage("flush");
    });
    if (token !== epoch.current || capture.current !== c) return;
    capture.current = null;
    const audio = wav16(c.frames, c.context.sampleRate); release(c);
    const controller = new AbortController(); flight.current = controller;
    try {
      const res = await transcribe(audio, controller.signal, true);
      if (token !== epoch.current) return;
      detected.current = res.language;
      setEngine(res.engine ?? "");
      if (!res.text) { setNote(l.empty); setPhase("idle"); return; }
      setDraft(res.text);
      // Hands-free runs a clear request at once; an uncertain one always waits for a check.
      if (handsFree && !res.needsReview) { void run(res.text, true); return; }
      setNote(res.needsReview ? l.uncertain : l.review);
      setPhase("review");
    } catch {
      if (token === epoch.current) { setNote(l.unavailable); setPhase("idle"); }
    } finally {
      if (flight.current === controller) flight.current = null;
    }
  }

  function cancelCapture() {
    const c = capture.current; if (!c) return;
    epoch.current++; capture.current = null; release(c);
    setPhase("idle"); setNote("");
  }

  async function begin(again = false) {
    if (capture.current || phaseRef.current === "opening" || phaseRef.current === "transcribing") return;
    const token = ++epoch.current;
    voiceSession.cancelReport();
    detected.current = undefined;
    stopVoiceReply();
    setPhase("opening"); if (!again) setNote(""); setDraft("");
    let media: MediaStream | undefined;
    try {
      // Mic and engine start together; the engine is usually ready already.
      const [context, stream] = await Promise.all([
        audioEngine().then(async ctx => { await ctx.resume(); return ctx; }),
        // Browser gain control and noise suppression squash the first word after silence and
        // hurt recognition; the worker normalises level instead. Echo cancellation stays on.
        navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: false } }),
      ]);
      media = stream;
      if (token !== epoch.current) { media.getTracks().forEach(t => t.stop()); return; }
      const node = new AudioWorkletNode(context, "kairos-pcm");
      const mute = context.createGain(); mute.gain.value = 0;
      context.createMediaStreamSource(media).connect(node).connect(mute).connect(context.destination);
      const c: Capture = { context, media, node, frames: [], abort: new AbortController(), timer: 0, poll: 0, polling: false, finishing: false };
      capture.current = c;
      const endpoint = handsFree ? new PauseEndpoint() : null;
      const rate = context.sampleRate;
      // A muted or 0% microphone delivers exact zeros: say so instead of "listening" forever.
      let peak = 0, heardMs = 0;
      node.port.onmessage = (event: MessageEvent<Float32Array | "flushed">) => {
        if (capture.current !== c) return;
        if (event.data === "flushed") { c.flush?.(); return; }
        const frame = event.data;
        if (!c.frames.length) { setPhase("listening"); setNote(l.listening); }
        c.frames.push(frame);
        let sum = 0; for (const v of frame) { sum += v * v; if (v > peak) peak = v; else if (-v > peak) peak = -v; }
        heardMs += frame.length / rate * 1000;
        if (heardMs >= 1500 && peak < 1e-5 && !c.finishing) { cancelCapture(); setNote(l.micSilent); return; }
        level.current?.style.setProperty("--lvl", Math.min(1, Math.sqrt(sum / frame.length) * 9).toFixed(2));
        if (!c.finishing && endpoint?.push(frame, rate)) void finish();
      };
      c.timer = window.setTimeout(() => void finish(), MAX_MS);
      if (again && endpoint) {
        window.setTimeout(() => { if (capture.current === c && !c.finishing && !endpoint.heard) cancelCapture(); }, NO_SPEECH_MS);
      }
      // Live preview only when someone is watching the text; hands-free keeps the worker free.
      if (!handsFree) c.poll = window.setInterval(() => {
        if (c.finishing || c.polling || !c.frames.length || capture.current !== c) return;
        c.polling = true;
        void transcribe(wav16(c.frames, c.context.sampleRate), c.abort.signal)
          .then(x => { if (capture.current === c && x.text) setDraft(x.text); })
          .catch(() => {}).finally(() => { c.polling = false; });
      }, 2500);
    } catch (error) {
      media?.getTracks().forEach(t => t.stop());
      if (token === epoch.current) {
        setPhase("idle");
        setNote(error instanceof DOMException && error.name === "NotAllowedError" ? l.micBlocked : l.unavailable);
      }
    }
  }

  const listening = phase === "listening";
  const locked = phase === "opening" || phase === "transcribing" || phase === "running";
  const langs: [SpeechLang, string][] = [["auto", l.auto], ["te", "తెలుగు"], ["en", "English"]];

  return (
    <section className="voice-bar" aria-label={l.region} data-phase={phase}>
      <div className="voice-row">
        <button
          type="button"
          className={`btn btn-sm voice-mic ${listening ? "btn-primary" : "btn-secondary"}`}
          aria-pressed={listening}
          disabled={locked}
          onClick={() => void (listening ? finish() : begin())}
        >
          <span className="voice-dot" ref={level} aria-hidden>
            {listening ? <Square width={14} /> : <Mic width={15} />}
          </span>
          {listening ? l.stop : l.start}
        </button>
        <fieldset className="seg voice-seg" disabled={listening || locked}>
          <legend className="sr-only">{l.language}</legend>
          {langs.map(([value, name]) => (
            <label key={value} className="seg-opt">
              <input type="radio" name={`${id}-lang`} value={value} checked={lang === value} onChange={() => setLang(value)} />
              <span lang={value === "te" ? "te" : undefined}>{name}</span>
            </label>
          ))}
        </fieldset>
        <button type="button" className="chip" aria-pressed={handsFree} title={l.handsFreeHint} disabled={listening || locked} onClick={() => setHandsFree(v => !v)}>
          {l.handsFree}
        </button>
        {status.tts && (
          <button
            type="button"
            className="chip voice-speak"
            aria-pressed={speak}
            onClick={() => { if (speak) stopVoiceReply(); setSpeak(!speak); }}
          >
            {speak ? <Volume2 width={14} aria-hidden /> : <VolumeX width={14} aria-hidden />}
            {l.readReplies}
          </button>
        )}
        {playing && (
          <TactileButton type="button" variant="quiet" size="sm" onClick={() => stopVoiceReply()}>{l.stopReply}</TactileButton>
        )}
      </div>

      {listening && draft && <p className="voice-live" aria-live="polite">{draft}</p>}
      {note && <p role="status" className={phase === "review" && note === l.uncertain ? "voice-note voice-note-warn" : "voice-note"}>{note}</p>}

      {phase === "review" && (
        <div className="voice-review">
          <label className="sr-only" htmlFor={`${id}-draft`}>{l.review}</label>
          <textarea id={`${id}-draft`} className="textarea" rows={2} maxLength={1000} value={draft} onChange={e => setDraft(e.target.value)} />
          <div className="voice-row">
            <TactileButton type="button" variant="primary" size="sm" disabled={!draft.trim()} onClick={() => void run(draft, false)}>{l.run}</TactileButton>
            <TactileButton type="button" variant="quiet" size="sm" onClick={() => { setDraft(""); setNote(""); setPhase("idle"); }}>{l.discard}</TactileButton>
            {engine && <span className="meta voice-engine">{l.engine} {engine}</span>}
          </div>
        </div>
      )}
      {phase === "idle" && !note && <p className="meta voice-hint">{l.examples}</p>}
      {phase === "idle" && <p className="meta voice-privacy">{l.privacy}</p>}
      {listening && <button type="button" className="sr-only" onClick={cancelCapture}>{l.discard}</button>}
    </section>
  );
}
