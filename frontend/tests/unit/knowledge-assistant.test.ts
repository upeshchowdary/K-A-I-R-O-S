// Ask KAIROS on farm practices: the answer carries its proof, limits and source, and never a pesticide amount.
import { describe, expect, it } from "vitest";
import { ASSISTANT_TOOLS, executeTool, type ToolRunContext } from "@/lib/assistant/server/tools";
import { asksForDose, knowledgeFacts } from "@/lib/assistant/server/knowledge-facts";

const ctx = (): ToolRunContext => ({
  session: { currentRoute: "/app/ask", locale: "en", farmId: "farm-kothapalli", seasonId: "ssn-rabi-2026" },
  steps: [], uiActions: [], cards: [], confirmation: null, contextPatch: {},
});
const run = async (args: Record<string, unknown>) => { const c = ctx(); return { c, data: JSON.parse(await executeTool("query_knowledge_and_schemes", JSON.stringify(args), c)) }; };

describe("knowledge in the assistant", () => {
  it("answers with strength of proof, where it was tested, limits and a source link", async () => {
    const { c, data } = await run({ kind: "knowledge", topic: "alternate wetting and drying paddy" });
    const b = data.knowledge.best;
    expect(b.id).toBe("kn-awd-irrigation");
    expect(b.proof).toMatch(/step 5 of 5/);
    expect(b.tested).toBe("in Andhra Pradesh");
    // seen live on 24 Dec 2026: the model said the 56 pooled trials were "across Andhra Pradesh"
    expect(b.results.every((r: { place: string; result: string }) => r.place && r.result)).toBe(true);
    expect(b.results.find((r: { size: string; place: string }) => /56 studies/.test(r.size))!.place).toBe("World");
    expect(b.whenNotTo.length).toBeGreaterThan(0);
    expect(b.sources[0].url).toMatch(/^https:/);
    expect(data.knowledge.status).toMatch(/Not yet checked by an agronomist/);
    expect(data.schemes).toBeUndefined();
    expect(c.cards[0]?.links?.[0]?.href).toBe("/app/knowledge/kn-awd-irrigation");
    // small enough for the chat model's context
    expect(JSON.stringify(data).length).toBeLessThan(5000);
  });
  it("says a popular claim does not hold", () => {
    expect(knowledgeFacts({ topic: "nano urea instead of urea bag" }).best?.verdict).toMatch(/does not support/);
  });
  it("a dose question gets the label-and-officer rule, not a number", () => {
    const f = knowledgeFacts({ topic: "how much insecticide per tank for chilli thrips" });
    expect(f.doseQuestion).toMatch(/pack label/);
    expect(JSON.stringify(f)).not.toMatch(/\d\s*(ml|gm)\b/i);
    expect(asksForDose("how much urea for paddy")).toBe(false);
    expect(asksForDose("which medicine to spray on cotton")).toBe(true);
  });
  it("says so when the library has nothing", () => {
    const f = knowledgeFacts({ topic: "dragon fruit pruning" });
    expect(f.best).toBeNull();
    expect(f.nothingFound).toBeTruthy();
  });
  it("opens one card by id, also by an old id", () => {
    expect(knowledgeFacts({ id: "kn-pink-bollworm" }).best?.id).toBe("kn-pink-bollworm");
    expect(knowledgeFacts({ id: "kn-zinc-nursery" }).best?.id).toBe("kn-zinc-paddy");
  });
  it("a scheme question brings no practice card, and the tool still declares both parts", async () => {
    const { data } = await run({ kind: "schemes", topic: "pm kisan" });
    expect(data.knowledge).toBeUndefined();
    const tool = ASSISTANT_TOOLS.find((t) => t.function.name === "query_knowledge_and_schemes")!;
    expect(JSON.stringify(tool)).toContain("practice_id");
  });
});
