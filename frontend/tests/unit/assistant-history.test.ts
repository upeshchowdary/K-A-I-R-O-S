import { describe, expect, it, vi } from "vitest";
import type { AssistantChatMessage } from "@/lib/assistant/store";

vi.mock("@/lib/assistant/server/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/assistant/server/env")>()),
  readServerVar: (name: string) => (name === "GROQ_API_KEY" ? "test-key" : undefined),
}));
vi.mock("@/lib/assistant/server/groq", async (orig) => ({
  ...(await orig<typeof import("@/lib/assistant/server/groq")>()),
  callGroqChat: vi.fn(async () => ({ ok: true, message: { role: "assistant", content: "Okay." }, model: "test", keySlot: 1, fallbackUsed: false })),
}));

const { historyForRequest } = await import("@/lib/assistant/executor");
const { POST } = await import("@/app/api/assistant/route");

const msg = (id: string, who: "you" | "kairos", text: string): AssistantChatMessage =>
  ({ id, who, text, createdAt: "2026-12-23T10:00:00.000Z", state: "done" }) as AssistantChatMessage;

const post = (history: unknown) =>
  POST(new Request("http://127.0.0.1/api/assistant", {
    method: "POST",
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    body: JSON.stringify({ message: "and tomorrow?", history, context: { currentRoute: "/app/today" } }),
  }));

describe("chat history sent to the assistant", () => {
  const longReply = "Guntur chilli: ".repeat(400); // ~6,000 characters, a long market answer
  const chat = [msg("1", "you", "chilli prices in all districts"), msg("2", "kairos", longReply)];

  it("a long earlier reply no longer blocks the next message", async () => {
    const history = historyForRequest(chat);
    expect(history[1]!.content.length).toBe(2500);
    const res = await post(history);
    expect(res.status).toBe(200);
    expect((await res.json()).reply).toBe("Okay.");
  });

  it("the route still refuses unclipped history (the old client's request)", async () => {
    const res = await post(chat.map((m) => ({ role: m.who === "you" ? "user" : "assistant", content: m.text })));
    expect(res.status).toBe(400);
  });

  it("keeps only the last 12 settled messages", () => {
    const many = Array.from({ length: 20 }, (_, i) => msg(String(i), i % 2 ? "kairos" : "you", `m${i}`));
    many.push({ ...msg("p", "kairos", "…"), state: "pending" } as AssistantChatMessage);
    const out = historyForRequest(many);
    expect(out).toHaveLength(12);
    expect(out.at(-1)!.content).toBe("m19");
  });
});
