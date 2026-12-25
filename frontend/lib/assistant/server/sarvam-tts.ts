/**
 * Natural cloud voice for KAIROS's spoken replies (Sarvam Bulbul, built for Indian
 * languages and Telugu–English code-mixing).
 *
 * Owner decision 2026-12-21: cloud TTS is allowed. Only the reply text KAIROS
 * wrote is sent, never the farmer's audio. It is off unless both KAIROS_CLOUD_TTS=sarvam
 * and SARVAM_API_KEY are set; without them, or when Sarvam fails, the local Piper voice
 * (or the device voice) speaks instead.
 */
import fs from "node:fs";
import path from "node:path";
import { diskFile } from "@/lib/server/keep";
import { readServerVar } from "./env";

const URL = "https://api.sarvam.ai/text-to-speech";
/**
 * bulbul:v4-flash with its Telugu conversational voice: measured 0.40-0.48 s per short
 * Telugu line against 0.77-1.20 s for bulbul:v3, made for dialogue, and the same voice
 * speaks en-IN, so the call sounds like one person in both languages.
 */
const DEFAULT_MODEL = "bulbul:v4-flash";
const DEFAULT_SPEAKER = "kavitha_te_conversation";
const CACHE_LIMIT = 64;
const cache = new Map<string, Uint8Array>();

export type CloudVoice = { model: string; speaker: string };

/**
 * The free credit is small (₹100 ≈ 45k characters on v4-flash), so usage is counted and the
 * cloud voice steps aside before it runs out, or for a day after Sarvam reports no quota
 * (402): replies then use the local voice. SARVAM_CHAR_BUDGET sets the ceiling.
 */
const USAGE_FILE = () => diskFile("kairos-sarvam-usage.json");
type Usage = { chars: number; exhaustedAt?: number };
let usage: Usage | undefined;
function readUsage(): Usage {
  if (usage) return usage;
  try { usage = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ USAGE_FILE(), "utf8")) as Usage; } catch { usage = { chars: 0 }; }
  return usage!;
}
function saveUsage() {
  try {
    fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(USAGE_FILE()), { recursive: true });
    fs.writeFileSync(/*turbopackIgnore: true*/ USAGE_FILE(), JSON.stringify(usage));
  } catch { /* counting is best effort; the 402 guard still applies */ }
}
export function sarvamBudget(): { used: number; limit: number; available: boolean } {
  const limit = Number(readServerVar("SARVAM_CHAR_BUDGET")) || 40_000;
  const u = readUsage();
  const coolingOff = u.exhaustedAt !== undefined && Date.now() - u.exhaustedAt < 24 * 3600_000;
  return { used: u.chars, limit, available: u.chars < limit && !coolingOff };
}
export function resetSarvamUsageForTest(): void { usage = { chars: 0 }; }

export function cloudVoice(): CloudVoice | null {
  if (readServerVar("KAIROS_CLOUD_TTS") !== "sarvam" || !readServerVar("SARVAM_API_KEY")) return null;
  if (!sarvamBudget().available) return null;
  return { model: readServerVar("SARVAM_TTS_MODEL") || DEFAULT_MODEL, speaker: readServerVar("SARVAM_TTS_SPEAKER") || DEFAULT_SPEAKER };
}

export type CloudSpeech = { ok: true; audio: Uint8Array; type: string } | { ok: false; status: number };

/** MP3 at 24 kHz: a tenth of the WAV size, decoded by every browser's Web Audio. */
export async function sarvamSpeak(text: string, locale: "en" | "te", signal?: AbortSignal): Promise<CloudSpeech> {
  const voice = cloudVoice();
  const key = readServerVar("SARVAM_API_KEY");
  if (!voice || !key) return { ok: false, status: 503 };
  const id = `${voice.model}|${voice.speaker}|${locale}|${text}`;
  const hit = cache.get(id);
  if (hit) {
    cache.delete(id);
    cache.set(id, hit);
    return { ok: true, audio: hit, type: "audio/mpeg" };
  }
  try {
    const res = await fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json", "api-subscription-key": key },
      body: JSON.stringify({
        text,
        language_code: locale === "te" ? "te-IN" : "en-IN",
        model: voice.model,
        speaker: voice.speaker,
        pace: 1.05,
        speech_sample_rate: 24000,
        output_audio_codec: "mp3",
        // Reads ₹, digits and English words inside Telugu the way people say them.
        enable_preprocessing: true,
      }),
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(2500)]) : AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      if (res.status === 402) { readUsage().exhaustedAt = Date.now(); saveUsage(); }
      return { ok: false, status: res.status };
    }
    const body = (await res.json()) as { audios?: unknown };
    const b64 = Array.isArray(body.audios) && typeof body.audios[0] === "string" ? body.audios[0] : "";
    if (!b64 || b64.length > 6_000_000) return { ok: false, status: 502 };
    const audio = new Uint8Array(Buffer.from(b64, "base64"));
    readUsage().chars += text.length; saveUsage();
    // Short lines (greeting, filler, "which district?") repeat; keep them for instant replay.
    if (text.length <= 120) {
      cache.set(id, audio);
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    }
    return { ok: true, audio, type: "audio/mpeg" };
  } catch {
    return { ok: false, status: 504 };
  }
}

export function clearSarvamCacheForTest(): void {
  cache.clear();
}
