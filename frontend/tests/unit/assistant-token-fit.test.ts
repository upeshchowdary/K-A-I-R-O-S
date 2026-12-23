import { describe, expect, it } from "vitest";
import { estimateRequestTokens, fitMessagesToBudget, type GroqMessage } from "@/lib/assistant/server/groq";

const reply = (n: number) => `Answer ${n}. ` + "Palamaner APMC, Chittoor: min 1,100 modal 1,300 max 1,500. ".repeat(45);

function longChat(): GroqMessage[] {
  const ms: GroqMessage[] = [{ role: "system", content: "SYSTEM RULES " + "x".repeat(14000) }];
  for (let i = 0; i < 6; i++) ms.push({ role: "user", content: `question ${i}` }, { role: "assistant", content: reply(i).slice(0, 2500) });
  ms.push({ role: "user", content: "Show the latest tomato and onion prices in Chittoor and Kurnool" });
  return ms;
}

describe("requests that no free Groq key could accept", () => {
  it("a long chat is fitted under the 8,000-token minute limit, keeping the rules and the new question", () => {
    const ms = longChat();
    expect(estimateRequestTokens(ms, undefined, 1600)).toBeGreaterThan(8000); // what Groq refused with 413
    const out = fitMessagesToBudget(ms, undefined, 1600, 8000);
    expect(estimateRequestTokens(out, undefined, 1600)).toBeLessThanOrEqual(8000 * 0.92);
    expect(out[0]).toEqual(ms[0]);
    expect(out.at(-1)).toEqual(ms.at(-1));
    expect(ms[2]!.content!.length).toBe(2500); // the caller's array is left as it was
  });

  it("shortens before it drops, oldest first, so the latest exchange survives whole when it can", () => {
    const ms = longChat();
    const limit = Math.ceil((estimateRequestTokens(ms, undefined, 1600) - 200) / 0.92); // just too big: one clip is enough
    const out = fitMessagesToBudget(ms, undefined, 1600, limit);
    expect(out).toHaveLength(ms.length);
    expect(out[2]!.content).toMatch(/earlier message shortened\]$/);
    expect(out.at(-2)!.content).toBe(ms.at(-2)!.content);
  });

  it("cuts this turn's biggest tool result when history alone is not enough", () => {
    const rows = JSON.stringify({ observations: Array.from({ length: 120 }, (_, i) => ({ market: `Market ${i}`, district: "Chittoor", modal: "1300" })) });
    const ms: GroqMessage[] = [
      { role: "system", content: "rules" },
      { role: "user", content: "all tomato prices" },
      { role: "assistant", content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "reported_market_prices", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "t1", content: rows },
    ];
    const out = fitMessagesToBudget(ms, undefined, 1600, 3000);
    expect(estimateRequestTokens(out, undefined, 1600)).toBeLessThanOrEqual(3000 * 0.92);
    expect(out[3]!.content).toMatch(/cut to fit/);
    expect(out[1]).toEqual(ms[1]);
  });

  it("leaves a request that already fits untouched", () => {
    const ms: GroqMessage[] = [{ role: "system", content: "rules" }, { role: "user", content: "hi" }];
    expect(fitMessagesToBudget(ms, undefined, 700, 8000)).toBe(ms);
  });
  it("ends even when the limit cannot be met (results just over 800 characters hung the server)", () => {
    const ms: GroqMessage[] = [
      { role: "system", content: "rules ".repeat(3000) },
      { role: "user", content: "prices" },
      { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "reported_market_prices", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "a", content: "r".repeat(850) },
      { role: "tool", tool_call_id: "b", content: "s".repeat(1700) },
    ];
    const started = Date.now();
    const out = fitMessagesToBudget(ms, undefined, 1600, 1000);
    expect(Date.now() - started).toBeLessThan(500);
    expect(out[3]!.content).toBe("r".repeat(850));
    expect(out[4]!.content!.startsWith("s".repeat(850))).toBe(true);
    expect(out[4]!.content).toMatch(/cut to fit/);
  });
});
