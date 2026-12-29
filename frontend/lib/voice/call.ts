/**
 * A voice call with KAIROS: one microphone permission and one open stream for the whole
 * call, kept across page changes. The call listens continuously, notices when the speaker
 * pauses, runs the request, speaks the reply and listens again. Talking over a reply
 * interrupts it. Nothing here writes records: writes stay proposals that need a tap.
 */
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { voiceSpeak, voiceStatus, voiceTranscribe } from "@/lib/api/client";
import { wav16 } from "./audio";
import { callLines, fillerLine } from "./lines";
import { prepareVoiceReply, sayVoiceReply, stopVoiceReply, subscribeVoiceReply, voiceReplyActive } from "./playback";
import { voiceSession } from "./session";
import { forgetSpoken, isEcho, rememberSpoken } from "./echo";
import { useAssistant } from "@/lib/assistant/store";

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
let alone: ReturnType<typeof setTimeout> | undefined;
/** Going from the farm pages to Features or the front page hands the call over; with nobody to take it on, it ends. */
export const bindCallHost = (next: Host | null) => {
  host = next;
  clearTimeout(alone);
  if (!next) alone = setTimeout(() => { if (state.status !== "off") endCall(); }, 5000);
};

let meter: HTMLElement | null = null;
export const bindCallMeter = (el: HTMLElement | null) => { meter = el; };

/** What understands a turn and answers it weighs more than the page that shows the button: it is fetched with the first call. */
type Mind = { answer: typeof import("./turn").runVoiceTurn; stop: typeof import("@/lib/assistant/executor").cancelActiveAssistantTurn };
let mind: Mind | null = null, coming: Promise<Mind> | null = null;
const think = () => (coming ??= Promise.all([import("./turn"), import("@/lib/assistant/executor")]).then(([t, e]) => (mind = { answer: t.runVoiceTurn, stop: e.cancelActiveAssistantTurn }), (error) => { coming = null; throw error; }));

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
let inflight: AbortController | null = null;
/** Every heard utterance gets a number; only the newest one may act or speak. */
let turnSeq = 0;
/** When KAIROS last stopped talking: its echo and the room's reverb linger a moment. */
let talkEndedAt = 0;
let wasTalking = false;

/*
 * Turn-taking by level. A start needs 90 ms above the room's noise (450 ms and a much higher
 * bar while KAIROS is talking and for 350 ms after, so its own voice leaking back from the
 * speakers does not interrupt it; what still gets through is dropped as an echo by text). An end is
 * 600 ms of quiet. 300 ms before the start is kept so the first syllable is never cut.
 * After 300 ms of quiet the words so far are already sent for recognition; if the speaker
 * goes on, that draft is dropped, and if not, the text is ready when the turn ends.
 */
const DRAFT_MS = 300;
let draft: { controller: AbortController; text: Promise<Heard> } | null = null;
const PREROLL_MS = 300, START_MS = 90, BARGE_MS = 450, TAIL_MS = 350, END_MS = 600, MIN_SPEECH_MS = 220, MAX_MS = 15000, SILENT_MIC_MS = 2000;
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
  rememberSpoken(text);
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

  const replying = voiceReplyActive();
  if (wasTalking && !replying) talkEndedAt = performance.now();
  wasTalking = replying;
  const talking = replying || performance.now() - talkEndedAt < TAIL_MS;
  if (!speech) {
    pre.push(frame); preMs += ms;
    while (pre.length > 1 && preMs - pre[0]!.length / rate * 1000 >= PREROLL_MS) preMs -= pre.shift()!.length / rate * 1000;
    const bar = talking ? Math.max(0.06, noise * 10) : Math.max(0.012, noise * 3.5);
    if (rms > bar) {
      onsetMs += ms;
      if (onsetMs >= (talking ? BARGE_MS : START_MS)) {
        if (replying) stopVoiceReply(); // talking over KAIROS interrupts it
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
  if (!draft && quietMs >= DRAFT_MS && speechMs >= MIN_SPEECH_MS) {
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

type Heard = { text: string; unsure: boolean };
async function transcribe(audio: Blob, lang: CallLang, signal: AbortSignal): Promise<Heard> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const res = await voiceTranscribe(audio, lang, signal);
    if (res.ok) {
      const body = await res.json() as { text?: unknown; needsReview?: unknown };
      return { text: String(body.text ?? "").trim(), unsure: body.needsReview === true };
    }
    if (res.status !== 429) break;
    await new Promise(done => setTimeout(done, 250));
  }
  throw new Error("speech service unavailable");
}

/*
 * A control phrase counts only when nothing else is said with it. "బై" also stands inside ముంబై, బైట and మొబైల్, and
 * "that's all" inside "that's all my cotton": those are requests, and hanging up on them would be the worst answer.
 */
const END_WORDS = ["good bye", "goodbye", "bye", "end the call", "end call", "stop the call", "stop call", "cut the call", "cut call", "hang up", "thats all", "that is all", "బై", "కాల్ ఆపు", "కాల్ ఆపండి", "కాల్ ఆపేయండి", "కాల్ ఆపేయ్", "కాల్ కట్", "ఇంక చాలు", "ఇక చాలు", "ఉంటాను", "ఉంటానండి", "ఉంటా"];
const REPEAT_WORDS = ["repeat", "repeat that", "say that again", "say it again", "come again", "pardon", "once more", "మళ్లీ చెప్పు", "మళ్లీ చెప్పండి", "ఇంకోసారి చెప్పు", "ఇంకోసారి చెప్పండి", "రిపీట్"];
const POLITE_WORDS = ["ok", "okay", "alright", "thanks", "thank you", "please", "now", "then", "for now", "for today", "sorry", "me", "can you", "could you", "one more time", "the last answer", "kairos", "సరే", "సరేనండి", "అండి", "థాంక్స్", "థాంక్యూ", "ధన్యవాదాలు", "నేను", "మరి", "ఇక", "ఇంక", "ఇప్పుడు", "ఒకసారి", "చెయ్", "చేయి", "చెయ్యి", "చేయండి", "చెయ్యండి", "కైరోస్"];
const tokens = (text: string) => text.toLowerCase().normalize("NFC").replace(/[\u200b-\u200d'’]/g, "").replaceAll("ళ్ళ", "ళ్ల").replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
function onlySays(text: string, phrases: string[]): boolean {
  const said = tokens(text), lists = [phrases, POLITE_WORDS].map((l) => l.map((p) => p.split(" ")).sort((a, b) => b.length - a.length));
  let found = false;
  for (let i = 0; i < said.length;) {
    const at = lists.map((l) => l.find((p) => p.every((w, k) => said[i + k] === w))), hit = (at[0]?.length ?? 0) >= (at[1]?.length ?? 0) ? at[0] : at[1];
    if (!hit) return false;
    if (hit === at[0]) found = true;
    i += hit.length;
  }
  return found;
}
const HUSH_WORDS = /^(?:stop|wait|hold on|ఆగు|ఆగండి|ఆపు|ఆపండి|ఒక్క నిమిషం)[.!]?$/iu;

/** Short call-control phrases are handled here; everything else is a request. */
export function callControl(text: string): "end" | "repeat" | "hush" | undefined {
  if (HUSH_WORDS.test(text.trim())) return "hush";
  if (onlySays(text, END_WORDS)) return "end";
  if (onlySays(text, REPEAT_WORDS)) return "repeat";
}

/** Timing marks for tests and tuning (performance timeline only; nothing is sent). */
const mark = (name: string) => { performance.clearMarks(name); performance.mark(name); };

let lastReply = "";

/** Drop whatever KAIROS was still doing for an older request: no late page change, no late reply. */
async function dropCurrentTurn() {
  inflight?.abort(); inflight = null;
  voiceSession.cancelReport();
  mind?.stop();
  stopVoiceReply();
  for (let i = 0; i < 20 && useAssistant.getState().busy; i++) await new Promise(done => setTimeout(done, 25));
  busy = false;
}

async function utterance(audio: Blob, early?: Promise<Heard>) {
  const mine = ++turnSeq;
  const token = epoch, lang = state.lang;
  const listen = new AbortController();
  let heard: Heard;
  try {
    // Heard while KAIROS may still be working on the last request: that one keeps going
    // until we know what was said now.
    heard = early && lang === state.lang
      ? await early.catch(() => transcribe(audio, lang, listen.signal))
      : await transcribe(audio, lang, listen.signal);
  } catch {
    if (token === epoch && mine === turnSeq && !busy) say(callLines[lang].failed);
    return;
  }
  if (token !== epoch || mine !== turnSeq) return; // an even newer utterance took over
  mark("kairos-call-heard");
  const text = heard.text;
  // KAIROS's own voice coming back through the mic is not the farmer talking.
  if (text && isEcho(text)) return;
  if (!text) { if (!busy) say(callLines[lang].notCaught); return; }
  patch({ heard: text, note: "" });
  const action = callControl(text);
  if (action === "hush") {
    const wasBusy = busy;
    await dropCurrentTurn(); refresh();
    if (wasBusy) say(callLines[lang].dropped); else patch({ reply: "" });
    return;
  }
  if (action === "repeat") { say(lastReply || callLines[lang].nothingYet); return; }
  if (action === "end") {
    await dropCurrentTurn();
    const id = await prepareVoiceReply();
    rememberSpoken(callLines[lang].bye);
    sayVoiceReply(callLines[lang].bye, lang, id);
    window.setTimeout(() => { if (token === epoch) endCall(); }, 1600);
    return;
  }
  // Not heard clearly enough to act on: never guess. A request already running stays.
  if (heard.unsure) { if (!busy) say(callLines[lang].unclear); return; }
  // The newest request wins: a correction ("కాదు, కర్నూలు") replaces the old one.
  if (busy) await dropCurrentTurn();
  if (token !== epoch || mine !== turnSeq) return;
  busy = true; refresh();
  patch({ reply: "" });
  const controller = new AbortController(); inflight = controller;
  const current = () => token === epoch && mine === turnSeq && !controller.signal.aborted;
  try {
    if (!host) throw new Error("no page");
    let id = await prepareVoiceReply();
    let fillerSpoken = false;
    const speak = (line: string) => {
      if (!current()) return;
      rememberSpoken(line);
      patch({ reply: line });
      sayVoiceReply(line, lang, id);
    };
    const reply = await (await think()).answer({
      text, locale: lang, router: host.router, setLocale: host.setLocale,
      onFollowUp: line => {
        if (line === fillerLine(lang)) fillerSpoken = true; else lastReply = line;
        speak(line);
      },
    });
    if (!current()) return;
    if (reply) {
      lastReply = reply;
      // The answer is ready: cut the "one moment" filler instead of making them wait it out.
      if (fillerSpoken) id = await prepareVoiceReply();
      speak(reply);
    }
  } catch {
    if (current()) say(callLines[lang].failed);
  } finally {
    if (inflight === controller) { inflight = null; busy = false; refresh(); }
  }
}

/** Must be called from the tap that starts the call (audio needs a user gesture). */
export async function startCall() {
  if (state.status !== "off") return;
  const token = ++epoch;
  patch({ status: "connecting", note: "", heard: "", reply: "", muted: false }); // a new call hears, however the last one ended
  const replyReady = prepareVoiceReply();
  let media: MediaStream | undefined, over = false;
  try {
    const [context] = await Promise.all([
      audioEngine().then(async ctx => { await ctx.resume(); return ctx; }),
      // Browser gain control and noise suppression squash the first word after silence and
      // hurt recognition; the worker normalises level instead. Echo cancellation stays on.
      navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: false } }).then(stream => { if (over) stream.getTracks().forEach(t => t.stop()); else media = stream; }), // kept at once: whatever fails, before or after, the microphone is given back
      think(),
    ]);
    await replyReady;
    if (token !== epoch) { media!.getTracks().forEach(t => t.stop()); return; }
    const node = new AudioWorkletNode(context, "kairos-pcm");
    const silent = context.createGain(); silent.gain.value = 0;
    const source = context.createMediaStreamSource(media!);
    source.connect(node).connect(silent).connect(context.destination);
    live = { context, media: media!, node, source };
    resetTurnTaking(); peak = 0; heardMs = 0; noise = 0.004; busy = false; lastReply = ""; turnSeq = 0; talkEndedAt = 0; wasTalking = false; forgetSpoken();
    node.port.onmessage = (event: MessageEvent<Float32Array | "flushed">) => {
      if (live?.node === node && event.data instanceof Float32Array) onFrame(event.data, context.sampleRate);
    };
    media!.getAudioTracks()[0]?.addEventListener("ended", () => { if (token === epoch) endCall("unavailable"); });
    unsubscribePlayback = subscribeVoiceReply(refresh);
    patch({ status: "listening" });
    const lang = state.lang;
    say(callLines[lang].hello, lang);
    void voiceSpeak(fillerLine(lang), lang).catch(() => {}); // the worker keeps it ready
  } catch (error) {
    over = true;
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
  mind?.stop();
  busy = false; forgetSpoken();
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
