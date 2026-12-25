import { ttsUrl } from "@/lib/voice/ports";
import { cloudVoice, sarvamSpeak } from "@/lib/assistant/server/sarvam-tts";
import { refused } from "@/lib/server-guard";
import { z } from "zod";
export const runtime = "nodejs";
const schema = z.object({ text: z.string().trim().min(1).max(360), locale: z.enum(["en", "te"]) });
const headers = { "cache-control": "no-store" };

/** Natural cloud voice first (owner-approved, reply text only), then the local Piper voice. */
export async function POST(req: Request) {
  const local = process.env.KAIROS_LOCAL_TTS === "1";
  if (!local && !cloudVoice()) return new Response(null, { status: 503, headers });
  if (refused(req, "tts", 40)) return new Response(null, { status: 403, headers });
  const n = Number(req.headers.get("content-length"));
  if (!n || n > 4096) return new Response(null, { status: 400, headers });
  const value = schema.safeParse(await req.json().catch(() => null));
  if (!value.success) return new Response(null, { status: 400, headers });
  if (cloudVoice()) {
    const cloud = await sarvamSpeak(value.data.text, value.data.locale, req.signal);
    if (cloud.ok) return new Response(cloud.audio as BodyInit, { headers: { ...headers, "content-type": cloud.type, "x-kairos-voice": "cloud" } });
  }
  if (!local) return new Response(null, { status: 503, headers });
  try {
    const res = await fetch(ttsUrl("/speak"), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(value.data), cache: "no-store", signal: AbortSignal.any([req.signal, AbortSignal.timeout(4500)]),
    });
    if (!res.ok || res.headers.get("content-type") !== "audio/wav" || Number(res.headers.get("content-length")) > 4_000_000)
      return new Response(null, { status: 503, headers });
    return new Response(res.body, { headers: { ...headers, "content-type": "audio/wav", "x-kairos-voice": "local" } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
