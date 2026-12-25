import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSarvamCacheForTest, cloudVoice, resetSarvamUsageForTest, sarvamBudget, sarvamSpeak } from "@/lib/assistant/server/sarvam-tts";

// Hermetic: read only what each test stubs, never the developer's ../.env (which may switch Sarvam on).
vi.mock("@/lib/assistant/server/env", () => ({
  readServerVar: (name: string) => process.env[name]?.trim() || undefined,
}));

// and never its count file: a test that plays "out of credit" once switched the real voice off for a day
vi.mock("@/lib/server/keep", async () => { const { tmpdir } = await import("node:os"), { join } = await import("node:path"); return { diskFile: (name: string) => join(tmpdir(), `kairos-test-${process.pid}-${name}`) }; });

describe("Sarvam cloud voice", () => {
  beforeEach(() => { clearSarvamCacheForTest(); resetSarvamUsageForTest(); vi.unstubAllEnvs(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("stays off unless the owner opts in with both settings", async () => {
    vi.stubEnv("KAIROS_CLOUD_TTS", "");
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(cloudVoice()).toBeNull();
    expect(await sarvamSpeak("నమస్తే", "te")).toEqual({ ok: false, status: 503 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends only the reply text, Telugu voice settings, and caches short lines", async () => {
    vi.stubEnv("KAIROS_CLOUD_TTS", "sarvam");
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ audios: [Buffer.from("ID3fake").toString("base64")] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const first = await sarvamSpeak("సరేనండి, ఓపెన్ చేశా.", "te");
    expect(first.ok && first.type).toBe("audio/mpeg");
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ text: "సరేనండి, ఓపెన్ చేశా.", language_code: "te-IN", model: "bulbul:v4-flash", speaker: "kavitha_te_conversation", output_audio_codec: "mp3" });
    expect(Object.keys(body).sort()).toEqual(["enable_preprocessing", "language_code", "model", "output_audio_codec", "pace", "speaker", "speech_sample_rate", "text"]);
    expect((init.headers as Record<string, string>)["api-subscription-key"]).toBe("test-key");
    await sarvamSpeak("సరేనండి, ఓపెన్ చేశా.", "te");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("reports a failure so the local voice can take over", async () => {
    vi.stubEnv("KAIROS_CLOUD_TTS", "sarvam");
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 402 })));
    expect(await sarvamSpeak("Okay, opening it.", "en")).toEqual({ ok: false, status: 402 });
  });

  it("steps aside before the free credit runs out, and after a no-quota reply", async () => {
    vi.stubEnv("KAIROS_CLOUD_TTS", "sarvam");
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    vi.stubEnv("SARVAM_CHAR_BUDGET", "30");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ audios: [Buffer.from("x").toString("base64")] }), { status: 200 })));
    expect((await sarvamSpeak("సరేనండి, మార్కెట్ ఓపెన్ చేశా ఇప్పుడు చూడండి", "te")).ok).toBe(true);
    expect(sarvamBudget().available).toBe(false);
    expect(cloudVoice()).toBeNull();
    resetSarvamUsageForTest(); vi.stubEnv("SARVAM_CHAR_BUDGET", "40000");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 402 })));
    await sarvamSpeak("Okay.", "en");
    expect(cloudVoice()).toBeNull();
  });
});
