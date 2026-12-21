/**
 * A voice call with KAIROS: one microphone permission and one open stream for the whole
 * call, kept across page changes. The call listens continuously, notices when the speaker
 * pauses, runs the request, speaks the reply and listens again. Talking over a reply
 * interrupts it. Nothing here writes records: writes stay proposals that need a tap.
 */
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { voiceSpeak, voiceStatus, voiceTranscribe } from "@/lib/api/client";
import { wav16 } from "./audio";
import { callLines } from "./lines";
import { prepareVoiceReply, sayVoiceReply, stopVoiceReply, subscribeVoiceReply, voiceReplyActive } from "./playback";
import { voiceSession } from "./session";
import { fillerLine, runVoiceTurn } from "./turn";

export type CallLang = "te" | "en";
export type CallStatus = "off" | "connecting" | "listening" | "hearing" | "thinking" | "speaking";
export type CallNote = "" | "micBlocked" | "micSilent" | "unavailable" | "failed";
export type CallState = { status: CallStatus; lang: CallLang; muted: boolean; heard: string; reply: string; note: CallNote };

const LANG_KEY = "kairos-call-lang";
const savedLang = (): CallLang => {
  try { return globalThis.localStorage?.getItem(LANG_KEY) === "en" ? "en" : "te"; } catch { return "te"; }
};

let state: CallState = { status: "off", lang: "te", muted: false, heard: "", reply: "", note: "" };
const listeners = new Set<() => void>();
function patch(next: Partial<CallState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}
export const callState = () => state;
export const serverCallState = (): CallState => SERVER_STATE;
const SERVER_STATE: CallState = { ...state };
export function subscribeCall(listener: () => void) {
  if (!listeners.size && state.status === "off") state = { ...state, lang: savedLang() };
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Is the local speech service running? Asked once per page load. */
let available: Promise<boolean> | null = null;
export const voiceAvailable = () => (available ??= voiceStatus().then(s => s.asr));

/** The page supplies routing for each turn; the call itself lives outside React. */
type Host = { router: AppRouterInstance; setLocale: (l: "en" | "te" | "hi") => void };
let host: Host | null = null;
export const bindCallHost = (next: Host | null) => { host = next; };

let meter: HTMLElement | null = null;
export const bindCallMeter = (el: HTMLElement | null) => { meter = el; };

/** One audio engine per page; building it on the tap cost about a second. */
let engine: Promise<AudioContext> | null = null;
export function audioEngine(): Promise<AudioContext> {
  engine ??= (async () => {
    const context = new AudioContext();
    await context.audioWorklet.addModule("/voice/pcm-worklet.js");
    return context;
  })().catch(error => { engine = null; throw error; });
  return engine;
}

type Live = { context: AudioContext; media: MediaStream; node: AudioWorkletNode; source: MediaStreamAudioSourceNode };
let live: Live | null = null;
let epoch = 0;
let busy = false;
let queued: Blob | null = null;
let inflight: AbortController | null = null;

/*
 * Turn-taking by level. A start needs 90 ms above the room's noise (260 ms and a higher bar
 * while KAIROS is talking, so its own voice leaking back does not interrupt it). An end is
 * 600 ms of quiet. 300 ms before the start is kept so the first syllable is never cut.
 * After 300 ms of quiet the words so far are already sent for recognition; if the speaker
 * goes on, that draft is dropped, and if not, the text is ready when the turn ends.
 */
const DRAFT_MS = 300;
let draft: { controller: AbortController; text: Promise<string> } | null = null;
const PREROLL_MS = 300, START_MS = 90, BARGE_MS = 260, END_MS = 600, MIN_SPEECH_MS = 220, MAX_MS = 15000, SILENT_MIC_MS = 2000;
let noise = 0.004, onsetMs = 0, preMs = 0, speechMs = 0, quietMs = 0, totalMs = 0, peak = 0, heardMs = 0;
let pre: Float32Array[] = [];
let speech: Float32Array[] | null = null;

function resetTurnTaking() {
  draft?.controller.abort(); draft = null;
  onsetMs = preMs = speechMs = quietMs = totalMs = 0;
  pre = []; speech = null;
}

/** Status follows what is actually happening: the speaker, the work, or the reply. */
function refresh() {
  if (!live) return;
  const status: CallStatus = speech ? "hearing" : busy ? "thinking" : voiceReplyActive() ? "speaking" : "listening";
  if (status !== state.status) patch({ status });
}
let unsubscribePlayback: (() => void) | null = null;

function say(text: string, lang = state.lang) {
  void prepareVoiceReply().then(id => sayVoiceReply(text, lang, id));
  patch({ reply: text });
}

function onFrame(frame: Float32Array, rate: number) {
  const ms = frame.length / rate * 1000;
  let sum = 0;
  for (const v of frame) { sum += v * v; const a = v < 0 ? -v : v; if (a > peak) peak = a; }
  const rms = Math.sqrt(sum / frame.length);
  heardMs += ms;
  if (heardMs >= SILENT_MIC_MS && peak < 1e-5) { endCall("micSilent"); return; }
  meter?.style.setProperty("--lvl", state.muted ? "0" : Math.min(1, rms * 9).toFixed(2));
  if (state.muted) { if (speech) { resetTurnTaking(); refresh(); } return; }

  const talking = voiceReplyActive();
  if (!speech) {
    pre.push(frame); preMs += ms;
    while (pre.length > 1 && preMs - pre[0]!.length / rate * 1000 >= PREROLL_MS) preMs -= pre.shift()!.length / rate * 1000;
    const bar = talking ? Math.max(0.045, noise * 8) : Math.max(0.012, noise * 3.5);
    if (rms > bar) {
      onsetMs += ms;
      if (onsetMs >= (talking ? BARGE_MS : START_MS)) {
        if (talking) stopVoiceReply(); // talking over KAIROS interrupts it
        speech = pre; pre = []; speechMs = onsetMs; totalMs = preMs; quietMs = 0; preMs = 0; onsetMs = 0;
        refresh();
      }
    } else {
      onsetMs = 0;
      if (!talking) noise = Math.min(0.03, noise * 0.97 + rms * 0.03);
    }
    return;
  }
  speech.push(frame); totalMs += ms;
  if (rms > Math.max(0.009, noise * 2.5)) {
    speechMs += ms; quietMs = 0;
    if (draft) { draft.controller.abort(); draft = null; } // still talking: that draft is stale
  } else quietMs += ms;
  if (!draft && !busy && quietMs >= DRAFT_MS && speechMs >= MIN_SPEECH_MS) {
    const controller = new AbortController();
    draft = { controller, text: transcribe(wav16(speech, rate), state.lang, controller.signal) };
    draft.text.catch(() => {});
  }
  if (quietMs >= END_MS || totalMs >= MAX_MS) {
    const frames = speech, spoken = speechMs, early = draft?.text;
    draft = null;
    resetTurnTaking(); refresh();
    if (spoken >= MIN_SPEECH_MS) { mark("kairos-call-endpoint"); void utterance(wav16(frames, rate), early); }
  }
}

async function transcribe(audio: Blob, lang: CallLang, signal: AbortSignal): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const res = await voiceTranscribe(audio, lang, signal);
    if (res.ok) return String((await res.json() as { text?: unknown }).text ?? "").trim();
    if (res.status !== 429) break;
    await new Promise(done => setTimeout(done, 250));
  }
  throw new Error("speech service unavailable");
}

const END_WORDS = /\b(?:bye|good ?bye|end (?:the )?call|hang up|stop (?:the )?call|that'?s all)\b|బై|కాల్ ఆపు|కాల్ కట్|ఇంక చాలు|ఉంటాను|ఉంటానండి/iu;
const REPEAT_WORDS = /\b(?:repeat|say (?:that|it) again|come again|pardon)\b|మళ్ళీ చెప్పు|మళ్లీ చెప్పు|ఇంకోసారి చెప్పు|రిపీట్/iu;
const HUSH_WORDS = /^(?:stop|wait|hold on|ఆగు|ఆగండి|ఆపు|ఆపండి|ఒక్క నిమిషం)[.!]?$/iu;

/** Short call-control phrases are handled here; everything else is a request. */
export function callControl(text: string): "end" | "repeat" | "hush" | undefined {
  const words = text.split(/\s+/).length;
  if (HUSH_WORDS.test(text.trim())) return "hush";
  if (words <= 5 && END_WORDS.test(text)) return "end";
  if (words <= 5 && REPEAT_WORDS.test(text)) return "repeat";
}

/** Timing marks for tests and tuning (performance timeline only; nothing is sent). */
const mark = (name: string) => { performance.clearMarks(name); performance.mark(name); };

let lastReply = "";
async function utterance(audio: Blob, early?: Promise<string>) {
  if (busy) { queued = audio; return; } // said while KAIROS was working: answer it next
  busy = true; refresh();
  const token = epoch, lang = state.lang;
  const controller = new AbortController(); inflight = controller;
  try {
    const text = early && lang === state.lang
      ? await early.catch(() => transcribe(audio, lang, controller.signal))
      : await transcribe(audio, lang, controller.signal);
    if (token !== epoch) return;
    mark("kairos-call-heard");
    if (!text) { say(callLines[lang].notCaught); return; }
    patch({ heard: text, reply: "", note: "" });
    const action = callControl(text);
    if (action === "hush") { stopVoiceReply(); patch({ reply: "" }); return; }
    if (action === "repeat") { say(lastReply || callLines[lang].nothingYet); return; }
    if (action === "end") {
      const id = await prepareVoiceReply();
      sayVoiceReply(callLines[lang].bye, lang, id);
      window.setTimeout(() => { if (token === epoch) endCall(); }, 1600);
      return;
    }
    if (!host) throw new Error("no page");
    const id = await prepareVoiceReply();
    const speak = (line: string) => {
      if (token !== epoch) return;
      patch({ reply: line });
      sayVoiceReply(line, lang, id);
    };
    const reply = await runVoiceTurn({ text, locale: lang, router: host.router, setLocale: host.setLocale, onFollowUp: line => { if (line !== fillerLine(lang)) lastReply = line; speak(line); } });
    if (token !== epoch) return;
    if (reply) { lastReply = reply; speak(reply); }
  } catch {
    if (token === epoch && !controller.signal.aborted) say(callLines[lang].failed);
  } finally {
    if (inflight === controller) inflight = null;
    if (token === epoch) {
      busy = false; refresh();
      const next = queued; queued = null;
      if (next) { stopVoiceReply(); void utterance(next); }
    }
  }
}

/** Must be called from the tap that starts the call (audio needs a user gesture). */
export async function startCall() {
  if (state.status !== "off") return;
  const token = ++epoch;
  patch({ status: "connecting", note: "", heard: "", reply: "" });
  const replyReady = prepareVoiceReply();
  let media: MediaStream | undefined;
  try {
    const [context, stream] = await Promise.all([
      audioEngine().then(async ctx => { await ctx.resume(); return ctx; }),
      // Browser gain control and noise suppression squash the first word after silence and
      // hurt recognition; the worker normalises level instead. Echo cancellation stays on.
      navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: false } }),
    ]);
    media = stream;
    await replyReady;
    if (token !== epoch) { media.getTracks().forEach(t => t.stop()); return; }
    const node = new AudioWorkletNode(context, "kairos-pcm");
    const silent = context.createGain(); silent.gain.value = 0;
    const source = context.createMediaStreamSource(media);
    source.connect(node).connect(silent).connect(context.destination);
    live = { context, media, node, source };
    resetTurnTaking(); peak = 0; heardMs = 0; noise = 0.004; busy = false; queued = null; lastReply = "";
    node.port.onmessage = (event: MessageEvent<Float32Array | "flushed">) => {
      if (live?.node === node && event.data instanceof Float32Array) onFrame(event.data, context.sampleRate);
    };
    media.getAudioTracks()[0]?.addEventListener("ended", () => { if (token === epoch) endCall("unavailable"); });
    unsubscribePlayback = subscribeVoiceReply(refresh);
    patch({ status: "listening" });
    const lang = state.lang;
    say(callLines[lang].hello, lang);
    void voiceSpeak(fillerLine(lang), lang).catch(() => {}); // the worker keeps it ready
  } catch (error) {
    media?.getTracks().forEach(t => t.stop());
    if (token === epoch) {
      stopVoiceReply();
      patch({ status: "off", note: error instanceof DOMException && error.name === "NotAllowedError" ? "micBlocked" : "unavailable" });
    }
  }
}

export function endCall(note: CallNote = "") {
  epoch++;
  inflight?.abort(); inflight = null;
  queued = null; busy = false;
  stopVoiceReply();
  voiceSession.cancelReport();
  unsubscribePlayback?.(); unsubscribePlayback = null;
  if (live) {
    const { node, media, context, source } = live;
    live = null;
    node.port.onmessage = null;
    source.disconnect(); node.disconnect();
    media.getTracks().forEach(t => t.stop());
    void context.suspend().catch(() => {});
  }
  resetTurnTaking();
  meter?.style.setProperty("--lvl", "0");
  patch({ status: "off", note, heard: "", reply: "" });
}

export function setCallMuted(muted: boolean) {
  if (muted) resetTurnTaking();
  patch({ muted });
  refresh();
}

export function setCallLang(lang: CallLang) {
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode: this call only */ }
  patch({ lang });
  if (live) void voiceSpeak(fillerLine(lang), lang).catch(() => {});
}

export const clearCallNote = () => patch({ note: "" });
