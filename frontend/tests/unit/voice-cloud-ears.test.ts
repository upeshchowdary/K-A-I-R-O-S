import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/voice/asr/route";
import { cloudEars, resetCloudEarsForTest } from "@/lib/assistant/server/cloud-ears";

vi.mock("@/lib/assistant/server/env", () => ({
  readServerVar: (name: string) => process.env[name]?.trim() || undefined,
  getGroqRuntimeConfig: () => ({ keys: (process.env.GROQ_API_KEYS ?? "").split(",").filter(Boolean) }),
}));
const say = (language: string, headers = {}) => POST(new Request("https://site.test/api/voice/asr", { method: "POST", body: new Uint8Array(4000), headers: { "content-type": "audio/wav", "content-length": "4000", "x-voice-language": language, ...headers } }));
const asked: string[] = [];
const service = (answers: Record<string, () => Response>) => vi.stubGlobal("fetch", async (url: string, init: RequestInit) => { const who = url.includes("sarvam") ? "sarvam" : `groq ${(init.headers as Record<string, string>).Authorization}`; asked.push(who); return (answers[who] ?? answers[who.split(" ")[0]!]!)(); });

describe("hearing online", () => {
  beforeEach(() => { asked.length = 0; resetCloudEarsForTest(); vi.stubEnv("KAIROS_LOCAL_VOICE", ""); vi.stubEnv("KAIROS_CLOUD_ASR", "on"); vi.stubEnv("SARVAM_API_KEY", "s"); vi.stubEnv("GROQ_API_KEYS", "a,b"); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("is off until it is switched on", async () => { vi.stubEnv("KAIROS_CLOUD_ASR", ""); expect(cloudEars()).toBe(false); expect((await say("te")).status).toBe(503); });
  it("Telugu goes to Sarvam and English to Whisper", async () => {
    service({ sarvam: () => Response.json({ transcript: "గుంటూరులో మొక్కజొన్న రేటు ఎంత?" }), groq: () => Response.json({ text: " Open the weather page", segments: [{ no_speech_prob: 0.01, avg_logprob: -0.2 }] }) });
    expect(await (await say("te")).json()).toMatchObject({ text: "గుంటూరులో మొక్కజొన్న రేటు ఎంత?", engine: "sarvam", needsReview: false });
    expect(await (await say("en")).json()).toMatchObject({ text: "Open the weather page", engine: "groq-whisper" }); expect(asked).toEqual(["sarvam", "groq Bearer a"]);
  });
  it("Telugu falls back to Whisper when the credit is gone, and does not ask Sarvam again", async () => {
    service({ sarvam: () => new Response("", { status: 402 }), groq: () => Response.json({ text: "కాకినాడ", segments: [] }) });
    expect((await (await say("te")).json()).text).toBe("కాకినాడ"); await say("te"); expect(asked).toEqual(["sarvam", "groq Bearer a", "groq Bearer a"]);
  });
  it("a silent room is not a request, and a doubtful sentence is asked again", async () => {
    service({ groq: () => Response.json({ text: "Thank you.", segments: [{ no_speech_prob: 0.9 }] }) }); expect((await (await say("en")).json()).text).toBe("");
    service({ groq: () => Response.json({ text: "open the", segments: [{ no_speech_prob: 0.1, avg_logprob: -1.4 }] }) }); expect((await (await say("en")).json()).needsReview).toBe(true);
  });
  it("tries the next key when one is used up, and refuses other sites", async () => {
    service({ "groq Bearer a": () => new Response("", { status: 429 }), "groq Bearer b": () => Response.json({ text: "hi", segments: [] }) }); expect((await (await say("en")).json()).text).toBe("hi");
    expect((await say("en", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });
});
