/**
 * Hearing for the site online, where the speech programs of the owner's computer do not run. Telugu goes to Sarvam, made for
 * Indian languages (five test clips on 25 December 2026: one crop word misspelt; Whisper garbled three). English goes to
 * Whisper at Groq, which is free, and Telugu too when Sarvam is out of credit. One sentence at a time; nothing is kept here.
 * On only with KAIROS_CLOUD_ASR=on, and never while the local programs are used (app/api/voice/asr/route.ts).
 */
import { getGroqRuntimeConfig, readServerVar } from "./env";

export interface Heard { text: string; language: "en" | "te"; needsReview: boolean; engine: string }
const HINT = {
  en: "KAIROS farm app, Andhra Pradesh: mandi price, paddy, maize, chilli, cotton, Guntur, Krishna, Kakinada, Kurnool, weather, expense.",
  te: "గుంటూరు, కృష్ణా, కాకినాడ, కర్నూలు, మొక్కజొన్న, వరి, మిర్చి, పత్తి, రేటు, క్వింటాల్, మార్కెట్ పేజీ ఓపెన్ చెయ్యి",
};
const day = 24 * 3600_000;
let sarvamOff = 0; // out of credit: leave it alone for a day

const sarvamKey = () => (Date.now() - sarvamOff < day ? undefined : readServerVar("SARVAM_API_KEY"));
export const cloudEars = () => readServerVar("KAIROS_CLOUD_ASR") === "on" && (!!sarvamKey() || getGroqRuntimeConfig().keys.length > 0);
export function resetCloudEarsForTest() { sarvamOff = 0; }

const form = (audio: ArrayBuffer, fields: Record<string, string>) => {
  const f = new FormData();
  f.append("file", new Blob([audio], { type: "audio/wav" }), "said.wav");
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const inTime = (signal: AbortSignal | undefined, ms: number) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

async function sarvam(audio: ArrayBuffer, language: "en" | "te", signal?: AbortSignal): Promise<Heard | null> {
  const key = sarvamKey();
  if (!key) return null;
  const res = await fetch("https://api.sarvam.ai/speech-to-text", { method: "POST", headers: { "api-subscription-key": key }, body: form(audio, { model: "saarika:v2.5", language_code: `${language}-IN` }), cache: "no-store", signal: inTime(signal, 6000) });
  if (res.status === 402 || res.status === 403) sarvamOff = Date.now();
  if (!res.ok) return null;
  const body = (await res.json()) as { transcript?: unknown };
  return { text: String(body.transcript ?? "").trim(), language, needsReview: false, engine: "sarvam" };
}

interface Segment { no_speech_prob?: number; avg_logprob?: number }
async function whisper(audio: ArrayBuffer, language: "en" | "te", signal?: AbortSignal): Promise<Heard | null> {
  for (const key of getGroqRuntimeConfig().keys) {
    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form(audio, { model: language === "te" ? "whisper-large-v3" : "whisper-large-v3-turbo", language, temperature: "0", response_format: "verbose_json", prompt: HINT[language] }), cache: "no-store", signal: inTime(signal, 8000) });
    if (res.status === 429 || res.status === 401) continue; // the next key
    if (!res.ok) return null;
    const body = (await res.json()) as { text?: unknown; segments?: Segment[] };
    const parts = body.segments ?? [];
    // Whisper writes "Thank you." over a silent room: what is hardly speech is nothing, and what it doubts is asked again
    const quiet = parts.length > 0 && parts.every((p) => (p.no_speech_prob ?? 0) > 0.6), doubt = parts.some((p) => (p.avg_logprob ?? 0) < -1);
    // the town, as Whisper likes to spell it
    const text = String(body.text ?? "").trim().replace(/\bGun(?:ter|tour|ther)\b/g, "Guntur");
    return { text: quiet ? "" : text, language, needsReview: doubt, engine: "groq-whisper" };
  }
  return null;
}

export async function hear(audio: ArrayBuffer, language: "en" | "te", signal?: AbortSignal): Promise<Heard | null> {
  for (const ears of language === "te" ? [sarvam, whisper] : [whisper, sarvam]) {
    const heard = await ears(audio, language, signal).catch(() => null);
    if (heard) return heard;
    if (signal?.aborted) return null;
  }
  return null;
}
