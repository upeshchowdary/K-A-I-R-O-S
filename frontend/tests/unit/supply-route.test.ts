import { beforeEach, describe, expect, it, vi } from "vitest";
import { laterPriceQuestion, supplyFacts } from "@/lib/assistant/server/supply-facts";

/** what the chat model "says", one entry a call: the reply check is tested on the real route */
type Said = { content?: string; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] };
const script: Said[] = [];
vi.mock("@/lib/assistant/server/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/assistant/server/env")>()),
  readServerVar: (name: string) => (name === "GROQ_API_KEY" ? "test-key" : undefined),
}));
vi.mock("@/lib/assistant/server/groq", async (orig) => ({
  ...(await orig<typeof import("@/lib/assistant/server/groq")>()),
  callGroqChat: vi.fn(async () => ({ ok: true, message: { role: "assistant", content: "", ...(script.shift() ?? { content: "Okay." }) }, model: "test", keySlot: 1, fallbackUsed: false })),
}));
const { POST } = await import("@/app/api/assistant/route");

const call = (...tools: [string, object][]): Said => ({ tool_calls: tools.map(([name, args], i) => ({ id: `c${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) });
async function ask(message: string, ...said: Said[]): Promise<string> {
  script.splice(0, script.length, ...said);
  const res = await POST(new Request("http://127.0.0.1/api/assistant", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: JSON.stringify({ message, history: [], context: { currentRoute: "/app/today" } }) }));
  expect(res.status).toBe(200);
  return (await res.json()).reply;
}
beforeEach(() => { script.length = 0; });

describe("one reply, several checks", () => {
  const chilli = { crop: "chilli", harvest_month: "February" }, say = supplyFacts(chilli).say;
  it("harvest and price asked together: no month, fall or advice of the model's own", async () => {
    const q = "When should I harvest chilli and what will the price be?";
    for (const bad of ["Harvest in December, prices will be high then.", "Chilli crowds the mandis in June. Sell now.", "Prices usually fall 20% in February."])
      expect(await ask(q, call(["supply_outlook", chilli]), { content: bad }), bad).toBe(say);
    expect(await ask(q, call(["supply_outlook", chilli]), { content: say })).toBe(say);
  });
  it("with both tools each record speaks for itself", async () => {
    const reply = await ask("Will chilli be crowded in February and what will the price be next week?", call(["supply_outlook", chilli], ["price_outlook", { crop: "chilli", place: "Guntur" }]), { content: "Prices will rise next week, wait." });
    expect(reply.startsWith(say)).toBe(true);
    expect(reply).not.toMatch(/will rise next week, wait/);
    expect(reply.length).toBeGreaterThan(say.length + 20);
  });
  it("paddy cheap in January: no yes without proof, whichever tool the model picked", async () => {
    const q = "Will paddy be cheap in January?";
    for (const said of [[call(["supply_outlook", { crop: "paddy", harvest_month: "January" }]), { content: "Yes, paddy will be cheap in January." }], [{ content: "Yes, paddy will be cheap in January." }]])
      expect(await ask(q, ...said)).not.toMatch(/will be cheap/);
  });
  it("a scheme question about gram is not answered with the mandi record", async () => {
    const reply = await ask("Is there a scheme for storing gram?", call(["query_knowledge_and_schemes", { topic: "scheme for storing gram" }]), { content: "Ask at your Rythu Seva Kendra which scheme helps with storing gram." });
    expect(reply).not.toMatch(/crowds the mandis|Nobody publishes/);
  });
  it("a glut and a named scheme: the scheme check does not wipe out the mandi answer", async () => {
    const reply = await ask("Is there a glut of chilli in February and does crop insurance cover it?", { content: "Yes, a glut is coming. Crop insurance does not cover a low price." });
    expect(reply.startsWith(say)).toBe(true);
    expect(reply).not.toMatch(/glut is coming/);
    const promised = await ask("Is there a glut of chilli in February and does crop insurance cover it?", call(["supply_outlook", chilli], ["query_knowledge_and_schemes", { topic: "crop insurance" }]), { content: "February is the main rush. You will get ₹90,000 from crop insurance." });
    expect(promised).toMatch(/main rush|usually crowds the mandis/);
    expect(promised).not.toMatch(/90,000/);
  });
});

describe("a price in a later month", () => {
  // seen live on 24 December 2026: asked about March, the reply gave the 7-day range alone
  const q = "I will harvest chilli in March in Guntur. Will the price fall?";
  it("is answered from past years, not from the 14-day range", async () => {
    const reply = await ask(q, call(["price_outlook", { crop: "chilli", place: "Guntur" }]), { content: "Likely to stay about the same for the next 7 days." });
    expect(reply).toMatch(/price for March today: our tested price range reaches only 14 days ahead/);
    expect(reply).toContain(supplyFacts({ crop: "chilli", district: "Guntur", harvest_month: "March" }).say);
    expect(reply).not.toMatch(/next 7 days|₹/);
  });
  it("reads the month, not the word may, and leaves the past and the coming days alone", () => {
    expect(laterPriceQuestion(q, "2026-12-24")).toMatchObject({ harvest_month: "March" });
    expect(laterPriceQuestion("Will paddy be cheap in January? Should I sell now?", "2026-12-24")).toMatchObject({ harvest_month: "January" });
    for (const other of ["What is the dry chilli price in Guntur today?", "chilli prices may fall", "will chilli price go up next week in Guntur", "what was the chilli price in March", "chilli price in December", "how to sow chilli in June"])
      expect(laterPriceQuestion(other, "2026-12-24"), other).toBeNull();
  });
});
