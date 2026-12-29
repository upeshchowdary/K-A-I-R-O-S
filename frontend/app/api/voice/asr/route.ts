import { cloudEars, hear } from "@/lib/assistant/server/cloud-ears";
import { refused } from "@/lib/server-guard";
import { asrUrl } from "@/lib/voice/ports";
export const runtime = "nodejs";
const CAP = 820_000; // 15 seconds of 16 kHz speech, and some room

/** One spoken sentence in, its words out: from the programs on this computer, or online from a speech service. */
export async function POST(req: Request) {
  const fail = (message: string, status: number) => Response.json({ error: message }, { status, headers: { "cache-control": "no-store" } });
  const local = process.env.KAIROS_LOCAL_VOICE === "1";
  if (!local && !cloudEars()) return fail("Voice is not switched on here; you can still type.", 503);
  if (refused(req, "asr", 60)) return fail("Cross-origin audio is not accepted.", 403);
  const locale = req.headers.get("x-voice-language") ?? "auto";
  if (locale !== "en" && locale !== "te" && locale !== "auto") return fail("Unsupported speech language.", 400);
  const length = Number(req.headers.get("content-length") ?? NaN);
  if (length === 0 || length > CAP || req.headers.get("content-type") !== "audio/wav") return fail("Expected a bounded WAV recording.", 400);
  try {
    const audio = await req.arrayBuffer();
    if (!audio.byteLength || audio.byteLength > CAP || (length && audio.byteLength !== length)) return fail("Audio size mismatch.", 400);
    if (!local) {
      const heard = await hear(audio, locale === "en" ? "en" : "te", req.signal);
      return heard ? Response.json(heard, { headers: { "cache-control": "no-store" } }) : fail("Speech could not be turned into words. Say it again, or type.", 503);
    }
    const response = await fetch(asrUrl("/transcribe"), {
      method: "POST", body: audio, headers: { "content-type": "audio/wav", "x-voice-language": locale },
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(30000)]), cache: "no-store",
    });
    if (!response.ok) return fail("Local speech recognition could not finish. Type or try again.", response.status === 429 ? 429 : 503);
    return Response.json(await response.json(), { headers: { "cache-control": "no-store" } });
  } catch { return fail("Speech recognition is unavailable. You can still type.", 503); }
}
