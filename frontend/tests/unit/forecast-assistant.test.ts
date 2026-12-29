// @vitest-environment node
/** "What will chilli price be next week in Guntur?" gets the panel's answer, and nothing the panel did not say. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ordinal } from "@/lib/forecast/features";
import type { Outlook } from "@/lib/forecast/types";

vi.mock("@/lib/forecast/server", () => ({ outlookSeries: vi.fn(), priceOutlook: vi.fn(), ready: vi.fn() }));
const server = await import("@/lib/forecast/server");
const { cropIn, outlookFacts, sayOutlook } = await import("@/lib/assistant/server/forecast-facts");
const { asksFuturePrice, guardForecastReply, outlookProblem } = await import("@/lib/assistant/server/forecast-guard");
const { ASSISTANT_TOOLS, executeTool } = await import("@/lib/assistant/server/tools");

const s = (market: string, crop: string, variety: string, n = 30) => {
  const days = Array.from({ length: n }, (_, i) => ordinal("2026-12-23") - n + 1 + i);
  return { market, crop, variety, grade: "faq", days, modal: days.map(() => 15000), low: days, high: days };
};
const GUNTUR = "IN-AP.mkt.guntur-apmc";
const outlook = (over: Partial<Outlook> = {}): Outlook => ({
  status: "ok", key: { market: GUNTUR, crop: "dry-chillies", variety: "dry-chillies.teja", grade: "faq" }, source: "AGMARKNET", today: "2026-12-24",
  last: { date: "2026-12-23", modal: 1_500_000 }, reports: { last28: 20, last90: 60 }, history: [], unread: [], version: "t", tested: { from: "2025-12-08", to: "2026-12-07" },
  points: [7, 14].map((days) => ({ days, date: days === 7 ? "2026-12-31" : "2027-01-07", low: 1_380_000, mid: 1_490_000, high: 1_620_000, method: "MODEL" as const, covered: 0.79, checked: 3000, same: 0.3, moved: 0.74 })),
  ...over,
});
const ctx = () => ({ session: { currentRoute: "/app/today", locale: "en", farmId: "f", seasonId: "s" }, steps: [], uiActions: [], cards: [], confirmation: null, contextPatch: {} }) as unknown as Parameters<typeof executeTool>[2];

beforeEach(() => {
  vi.mocked(server.outlookSeries).mockReturnValue({
    series: [s(GUNTUR, "dry-chillies", "dry-chillies.teja"), s("IN-AP.mkt.madanapalli-apmc", "tomato", "tomato.local"), s("IN-AP.mkt.duggirala-apmc", "turmeric", "turmeric.finger")],
    crops: { "dry-chillies": "chilli-dry", tomato: "tomato", turmeric: "turmeric" },
  });
  vi.mocked(server.priceOutlook).mockReturnValue(outlook());
});

describe("the tool", () => {
  it("is offered to the model and answers from the same outlook as the page", async () => {
    expect(ASSISTANT_TOOLS.map((t) => t.function.name)).toContain("price_outlook");
    const c = ctx();
    const out = JSON.parse(await executeTool("price_outlook", JSON.stringify({ crop: "chilli", place: "Guntur" }), c));
    expect(server.priceOutlook).toHaveBeenCalledWith(expect.objectContaining({ market: GUNTUR, crop: "dry-chillies" }), expect.any(Number));
    expect(out).toMatchObject({ priceOutlook: true, found: true, direction: "either", page: `/app/markets/${GUNTUR}` });
    expect(out.say).toContain("₹13,800 to ₹16,200 per quintal");
    expect(out.say).toContain("reported on 23 Dec 2026");
    expect(out.say).toContain("79 of 100");
    expect(c.cards[0]!.links![0]!.href).toBe(`/app/markets/${GUNTUR}`);
  });

  it("knows crops by their other names and does not mix green and dry chilli", () => {
    expect(cropIn("mirchi rate")).toBe("chilli-dry");
    expect(cropIn("green chilli price")).toBe("chilli-green");
    expect(cropIn("What will Black Gram fetch")).toBe("black-gram");
    expect(cropIn("sweet lime")).toBe("sweet-lime");
    expect(cropIn("dragon fruit")).toBeNull();
  });

  it("asks which mandi instead of picking one", () => {
    const out = outlookFacts({ crop: "tomato" });
    expect(out).toMatchObject({ found: false, direction: "none" });
    expect(out.say).toMatch(/Which mandi or district.*Madanapalli APMC/);
  });

  it("finds the mandi when its name is spelled a letter differently", () => {
    expect(outlookFacts({ crop: "tomato", place: "Madanapalle" }).page).toContain("madanapalli");
    expect(outlookFacts({ question: "will tomato price go up in Madanapalle next week" }).page).toContain("madanapalli");
    expect(outlookFacts({ crop: "tomato", place: "Bengaluru" }).say).toMatch(/Which mandi/);
  });

  it("finds a district when the place is not a mandi with that crop", () => {
    expect(outlookFacts({ crop: "turmeric", place: "Guntur" }).page).toContain("duggirala");
    expect(outlookFacts({ crop: "tomato", place: "Guntur" }).say).toMatch(/No mandi in Guntur district has reported tomato/);
  });

  it("says how the range did when the price moved, for a price that is mostly reported unchanged", () => {
    const o = outlook();
    expect(sayOutlook(o, "x")).not.toContain("had not changed");
    o.points[0] = { ...o.points[0]!, covered: 0.87, same: 0.72, moved: 0.54 };
    expect(sayOutlook(o, "x")).toContain("In 72 of 100 checks the price had not changed at all. When it did change, the range held 54 of 100 times.");
  });

  it("passes the panel's refusals on in its words", () => {
    vi.mocked(server.priceOutlook).mockReturnValue(outlook({ status: "few-reports", points: [], reports: { last28: 3, last90: 8 } }));
    const out = outlookFacts({ crop: "chilli", place: "Guntur" });
    expect(out).toMatchObject({ found: false, direction: "none" });
    expect(out.say).toMatch(/not enough recent reports\. This price was reported 3 times in the last 28 days and 8 times in the last 90/);
    expect(out.say).not.toMatch(/\{\w+\}/);
    vi.mocked(server.priceOutlook).mockReturnValue(outlook({ status: "not-read", points: [], unread: ["2026-12-23", "2026-12-22"] }));
    expect(outlookFacts({ crop: "chilli", place: "Guntur" }).say).toMatch(/newest reports are not read yet.*2 report days since 22 Dec 2026 have not been read/);
  });
});

describe("the reply check", () => {
  const facts = { priceOutlook: true, found: true, direction: "either", say: sayOutlook(outlook(), "Guntur APMC, dry chilli (teja, faq)"), page: "", note: "" };
  const results = [JSON.stringify(facts)], message = "What will chilli price be next week in Guntur?";
  const check = (reply: string) => guardForecastReply({ reply, message, results });

  it("knows a question about a future price", () => {
    for (const q of [message, "will tomato rate go up tomorrow", "should I wait to sell my paddy", "cotton price forecast for Adoni"]) expect(asksFuturePrice(q), q).toBe(true);
    for (const q of ["what is the chilli price in Guntur", "will it rain tomorrow", "how do I control thrips"]) expect(asksFuturePrice(q), q).toBe(false);
  });

  it("lets the outlook's own sentences and a fair short form through", () => {
    for (const r of [facts.say, "In Guntur it could go up or down. By 31 Dec 2026 the likely range is ₹13,800 to ₹16,200 per quintal."]) {
      expect(outlookProblem(r, { direction: "either" }, [message, ...results].join("\n")), r).toBeNull();
      expect(check(r)).toMatchObject({ replaced: false, reply: r });
    }
  });

  it.each([
    ["an invented price", "It may be around ₹17,500 by 31 Dec 2026."],
    ["an invented direction", "Chilli prices are likely to rise next week."],
    ["another invented direction", "The price will drop a little."],
    ["a calm it did not promise", "Prices should remain stable."],
    ["an invented percentage", "Expect about 6% change."],
    ["selling advice", "You should hold your stock and sell later."],
    ["a promise", "It will definitely be between ₹13,800 and ₹16,200."],
    ["a plain promise", "By 31 Dec 2026 the price will be between ₹13,800 and ₹16,200."],
    ["a direction in other words", "Rates should climb after the holidays."],
    ["'better prices'", "You may see better prices by January."],
    ["'go up'", "The price is likely to go up a little."],
    ["a price per kg", "It may be around ₹24 per kg next week."],
    ["the right figure with the wrong unit", "It may be ₹13,800 to ₹16,200 per kg by 31 Dec 2026."],
    ["a price in words", "Expect fifteen thousand rupees next week."],
    ["a short price", "Next week it may be about 15k."],
    ["a day number used as a price", "Next week it may be ₹79 to ₹100."],
    ["only the high end", "It could touch ₹16,200 by 31 Dec 2026."],
    ["advice as an order", "Hold your stock until January."],
    ["advice to sell", "Sell now, before the crowd."],
    ["a hint", "The trend looks positive for farmers."],
    ["an order without the word sell", "Take it to the mandi this week."],
    ["a hint without a direction", "Expect a correction."],
    ["a price in one word", "It could reach thirty by January."],
    ["a hint next to the right range", "It may be ₹13,800 to ₹16,200 by 31 Dec 2026, with some upside."],
    ["advice behind a disclaimer", "I can't tell you whether to sell or wait, but waiting looks wise."],
  ])("does not send %s", (_, reply) => {
    expect(check(reply)).toMatchObject({ replaced: true, reply: facts.say });
  });

  it("does not take a figure from the farmer's own question", () => {
    expect(guardForecastReply({ reply: "Yes, it may reach ₹20,000 next week.", message: "will chilli price reach 20000 next week in Guntur", results }).replaced).toBe(true);
  });

  it("does not take a reported price for a future one", () => {
    const reported = JSON.stringify({ modalInrPerQuintal: 14500 });
    const with2 = (reply: string) => guardForecastReply({ reply, message, results: [...results, reported] }).replaced;
    expect(with2("Next week it may be ₹14,500 to ₹16,200.")).toBe(true);
    expect(with2("The modal price reported was ₹14,500. By 31 Dec 2026 the likely range is ₹13,800 to ₹16,200 per quintal.")).toBe(false);
  });

  it("lets it say that it gives no selling advice", () => {
    for (const more of ["I can't tell you whether to sell or wait.", "Nobody can know that for a mandi.", "You can see the chart on the mandi's page.", "Should I look at another mandi?", "This is not an offer."]) {
      expect(check(`${facts.say} ${more}`).replaced, more).toBe(false);
    }
  });

  it("keeps the weather half of an answer to two questions", () => {
    expect(check(`${facts.say} Rain may increase tomorrow.`).replaced).toBe(false);
    expect(check(`${facts.say} Rain will push chilli prices up.`).replaced).toBe(true);
  });

  it("answers about two mandis with both outlooks", () => {
    const other = { ...facts, direction: "same", say: "Tenali APMC, dry chilli: Likely to stay about the same for the next 7 days." };
    const both = guardForecastReply({ reply: "Both should stay about the same.", message, results: [...results, JSON.stringify(other)] });
    expect(both).toMatchObject({ replaced: true, reply: `${facts.say}\n\n${other.say}` });
  });

  it("does not stop ordinary price answers", () => {
    const today = "In Guntur, Teja chilli was reported at ₹15,000 per quintal on 23 Dec 2026, up from ₹14,800 the day before.";
    for (const q of ["what is the chilli price in Guntur", "Will you tell me today's tomato price?", "What is the latest chilli rate? I am going to the mandi tomorrow.", "I will sell today, what is the rate now", "Which mandi is open tomorrow?", "Which market pays the highest price?"]) {
      expect(asksFuturePrice(q), q).toBe(false);
      expect(guardForecastReply({ reply: today, message: q, results: [] })).toEqual({ reply: today, facts: null, replaced: false });
    }
  });

  it("knows the question without the word price", () => {
    for (const q of ["will tomato go up next week", "Should I hold my chilli stock?", "sell now or wait?", "how much will cotton fetch in January", "will the market crash after Sankranti", "Is it a good time to sell turmeric?"]) expect(asksFuturePrice(q), q).toBe(true);
  });

  it("cuts a guess out of an ordinary price answer and keeps the rest", () => {
    const out = guardForecastReply({ reply: "Chilli was reported at ₹15,000 on 23 Dec 2026. Prices should climb next week.", message: "what is the chilli price in Guntur", results: [] });
    expect(out).toEqual({ reply: "Chilli was reported at ₹15,000 on 23 Dec 2026.", facts: null, replaced: true });
    for (const r of ["Rain may increase tomorrow, so cover the harvested paddy.", "The next PM-KISAN instalment of ₹2,000 may come in February.", "Prices rose from ₹14,000 to ₹15,000 last week.", "Do you want the price outlook for next week?"]) {
      expect(guardForecastReply({ reply: r, message: "tell me about my farm", results: [] }).reply, r).toBe(r);
    }
  });

  it("looks the outlook up itself when the model answered from memory", () => {
    const out = guardForecastReply({ reply: "Chilli usually goes up in January.", message, results: [] });
    expect(out.replaced).toBe(true);
    expect(out.reply).toContain("₹13,800 to ₹16,200");
  });

  it("never lets a direction through; 'about the same' only when the outlook says it", () => {
    for (const direction of ["same", "either", "none"] as const) expect(outlookProblem("It is likely to be higher.", { direction }, "")).toBe("direction up");
    expect(outlookProblem("It is likely to stay about the same.", { direction: "same" }, "")).toBeNull();
    expect(outlookProblem("It is likely to stay about the same.", { direction: "either" }, "")).toBe("direction same");
  });

  it("leaves other replies alone", () => {
    expect(guardForecastReply({ reply: "Rain may increase tomorrow.", message: "will it rain tomorrow", results: [] })).toEqual({ reply: "Rain may increase tomorrow.", facts: null, replaced: false });
  });
});

it("the assistant's server code never imports the client half of the word list", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["forecast-facts", "forecast-guard"]) expect(readFileSync(`lib/assistant/server/${f}.ts`, "utf8")).not.toMatch(/from "@\/lib\/i18n"/);
});
