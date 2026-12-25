import { cloudEars } from "@/lib/assistant/server/cloud-ears";
import { asrUrl, ttsUrl } from "@/lib/voice/ports";
import { latestMarketReport } from "@/lib/market-report-server";
import { cloudVoice, sarvamBudget } from "@/lib/assistant/server/sarvam-tts";
export const runtime = "nodejs";
const headers = { "cache-control": "no-store" };
async function probe(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(800) });
    return res.ok ? ((await res.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
/** Tells the browser whether anybody here can hear, so the call button only shows where it works. */
export async function GET() {
  if (process.env.KAIROS_LOCAL_VOICE !== "1") {
    // online: a speech service hears, and speaks; without its voice the visitor's own device reads the reply
    const ears = cloudEars();
    if (ears) void latestMarketReport().catch(() => {});
    return Response.json({ asr: ears, tts: ears && !!cloudVoice() }, { headers });
  }
  // A page that can call is about to be asked for prices: make sure they are in memory.
  void latestMarketReport().catch(() => {});
  const [asr, tts] = await Promise.all([
    probe(asrUrl("/health")),
    process.env.KAIROS_LOCAL_TTS === "1" ? probe(ttsUrl("/health")) : Promise.resolve(null),
  ]);
  const cloud = cloudVoice();
  return Response.json({
    asr: !!asr,
    tts: !!tts || !!cloud,
    ...(cloud ? { cloudVoice: `sarvam ${cloud.model} ${cloud.speaker}` } : {}),
    sarvamChars: sarvamBudget(),
    engines: asr?.engines ?? undefined,
    voices: Array.isArray(tts?.voices) ? tts.voices : [],
  }, { headers });
}
