/** A free key allows 8,000 tokens a minute. A chat of several questions must fit, and work that was done is never reported as a failure. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/assistant/route";
import { honestMap } from "@/lib/assistant/server/map-claims";
import { datePrices, pricesRead, rightWeekdays } from "@/lib/assistant/server/price-day";
import { factsNeeded } from "@/lib/assistant/server/scheme-guard";
import { ASSISTANT_TOOLS } from "@/lib/assistant/server/tools";
import { buildTypedSystemPrompt, guardSpokenClaims, voiceTools } from "@/lib/assistant/server/voice-brain";

const groq = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/assistant/server/groq", async (real) => ({ ...(await real<object>()), callGroqChat: groq.call }));
const ask = async (message: string, context = {}) => (await POST(new Request("http://localhost/api/assistant", { method: "POST", body: JSON.stringify({ message, context: { currentRoute: "/app/ask", locale: "en", farmId: "farm-kothapalli", seasonId: "ssn-rabi-2026", ...context } }) }))).json();
const call = (name: string, args: object) => ({ ok: true, fallbackUsed: false, message: { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name, arguments: JSON.stringify(args) } }] } });
const busy = { ok: false, fallbackUsed: true, errorCode: "GROQ_RATE_LIMITED" };
beforeEach(() => { groq.call.mockReset(); });

describe("a price keeps its own day", () => {
  const read = pricesRead([JSON.stringify({ latestReportedDay: "2026-12-25", observations: [{ modal: "3375.99", reportedDay: "2026-12-22" }, { modal: "2475.00", reportedDay: "2026-12-25" }, { modal: "2441" }], highestModal: null, lowestModal: null })]);
  it.each([
    ["Machilipatnam paid the highest price today, ₹3,376 a quintal.", "Machilipatnam paid the highest price on 22 Dec, ₹3,376 a quintal."],
    ["Today's best is ₹3 375.99. Vuyyur paid ₹2,475 today.", "the 22 Dec best is ₹3 375.99. Vuyyur paid ₹2,475 today."],
    ["No rain today.", "No rain today."], ["₹2,441 at Gannavaram today.", "₹2,441 at Gannavaram today."],
  ])("%s", (from, to) => expect(datePrices(from, read, "2026-12-25")).toBe(to));
  it.each([["On Thursday (28 Dec) a slight chance. Friday (29 Dec) more.", "On Monday (28 Dec) a slight chance. Tuesday (29 Dec) more."], ["Fri, 25 Dec and 1 Jan (Sat)", "Fri, 25 Dec and 1 Jan (Fri)"], ["Sold 28 bags on Monday.", "Sold 28 bags on Monday."]])("the weekday follows the date: %s", (from, to) => expect(rightWeekdays(from, "2026-12-25")).toBe(to));
  it("the map is not a farm practice", () => { expect(factsNeeded("turn on the groundwater layer")).toBeNull(); expect(factsNeeded("how do I dry chilli off the ground")).not.toBeNull(); });
});

describe("a chat of more than one question", () => {
  it("opens a page without asking the model", async () => {
    const r = await ask("go to market"); expect(groq.call).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: true, reply: "Markets is open. What would you like to know about it?", uiActions: [{ type: "navigate", route: "/app/markets", label: "Opened Markets" }] });
  });
  it("leaves everything else to the model", async () => { groq.call.mockResolvedValue({ ok: true, fallbackUsed: false, message: { role: "assistant", content: "Yes." } }); for (const x of ["should I go to market today?", "I sold 20 bags in Guntur market", "remember I sell in Guntur market"]) await ask(x); expect(groq.call).toHaveBeenCalledTimes(3); });
  it("a plain order takes one call, not two", async () => { groq.call.mockResolvedValue(call("navigate_and_control_ui", { route: "/app/money/cashflow", ui_target: "cashflow" })); const r = await ask("open my cash flow"); expect(groq.call).toHaveBeenCalledOnce(); expect(r).toMatchObject({ ok: true, reply: "Cash Flow is open." }); });
  it("what was done is not called a failure when the key runs out before the last sentence", async () => {
    groq.call.mockResolvedValueOnce(call("navigate_and_control_ui", { route: "/app/money/cashflow", ui_target: "cashflow", patch: { scenario: "delayed" } })).mockResolvedValue(busy);
    const r = await ask("open my cash flow and show what happens if the buyer pays late"); expect(r).toMatchObject({ ok: true, reply: "Cash Flow is open." }); expect(r.uiActions).toHaveLength(2);
  });
  it("never says added while the slip waits, and answers in the language of the question", async () => {
    groq.call.mockResolvedValueOnce(call("propose_consequential_action", { operation: "add_ledger_entry", title: "x", summary: "x", payload: { kind: "expense", amountRupees: 500, category: "labour", description: "Labour" } })).mockResolvedValue({ ok: true, fallbackUsed: false, message: { role: "assistant", content: "The expense has been added. [Steps: proposed]" } });
    const r = await ask("What if I add 500 rupees for labour?"); expect(r.reply).toBe("It is ready. Check it, then press Yes."); expect(JSON.stringify(groq.call.mock.calls[0]![0].messages)).toContain("[Reply in English]");
  });
  it("the map never claims to draw groundwater", () => {
    const data = [JSON.stringify({ dataReport: { groundwater: { nearestStations: [{ name: "Kaikalur", latestDepthMBgl: 6.52, date: "2026-05-19" }] } } })];
    expect(honestMap("Groundwater data is now displayed on the map, showing recent depths.", data)).toBe("The map does not draw groundwater. The nearest measured wells: Kaikalur, 6.52 m below the ground (2026-05-19).");
    for (const ok of ["The map cannot show groundwater.", "Water is shown on the map now.", "The soil needs lime."]) expect(honestMap(ok, data)).toBe(ok);
  });
  it("speaks of the map in plain words", async () => { groq.call.mockResolvedValue({ ok: true, fallbackUsed: false, message: { role: "assistant", content: "It shows sat_true_colour and surface_water. [Steps: looked]" } }); expect((await ask("what can the map show?")).reply).toBe("It shows photo and water."); });
  it("what to grow is looked up even when the model did not", async () => { groq.call.mockResolvedValue({ ok: true, fallbackUsed: false, message: { role: "assistant", content: "Mustard." } }); const r = await ask("What should I grow beside maize?"); expect(r.meta.tools).toEqual(["grow_suggestions"]); expect(r.reply).toContain("Our records have these beside maize"); expect(r.reply).not.toContain("Mustard"); });
  it("a list that begins with Added is a claim too", () => { expect(guardSpokenClaims("Added a ₹500 labour expense.\nCreated a task.", "en", 2)).not.toContain("Added"); expect(guardSpokenClaims("You added ₹500 last week.", "en", 0)).toBe("You added ₹500 last week."); });
  it("asks once more when the answer came in the wrong language", async () => {
    groq.call.mockResolvedValueOnce({ ok: true, fallbackUsed: false, message: { role: "assistant", content: "ఈరోజు వర్షం లేదు" } }).mockResolvedValue({ ok: true, fallbackUsed: false, message: { role: "assistant", content: "No rain." } });
    expect((await ask("Is it dry?")).reply).toBe("No rain."); expect(groq.call).toHaveBeenCalledTimes(2);
  });
  it("but nothing done stays a failure", async () => { groq.call.mockResolvedValue(busy); expect(await ask("which scheme helps a tenant?")).toMatchObject({ ok: false, errorCode: "GROQ_RATE_LIMITED" }); });
  it("the fixed part of a question stays under 3,800 tokens", () => {
    const text = buildTypedSystemPrompt({ currentRoute: "/app/ask", locale: "en", farmId: "farm-kothapalli", seasonId: "ssn-rabi-2026" } as never, undefined, "2026-12-25");
    expect(text.length / 3.6 + JSON.stringify(voiceTools(ASSISTANT_TOOLS)).length / 3.8).toBeLessThan(3800);
  });
});
